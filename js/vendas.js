"use strict";
/* Leitor QR - Peppe · js/vendas.js
 * Tela «Vendas» (🧾) da aba Você: lista do período com ações (reabrir QR, reenviar WhatsApp, editar, cancelar, devolução)
 * e «Painel» com cartões + linha do tempo + rosca + barras (SVG próprio, sem biblioteca, tudo no aparelho).
 * O app só REGISTRA: o Pix já gerado continua válido no banco e o estorno é feito no banco. */
PeppeGuard.mod("vendas");

let salesTab = "list", salesRefundId = "";
const SV = "http://www.w3.org/2000/svg";
const svNode = (tag, attrs, ...kids) => { const n = document.createElementNS(SV, tag); Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v))); kids.forEach(k => k && n.append(k)); return n; };
const SALE_PILL = { recebida: ["ok", "Recebida"], pendente: ["warn", "Aguardando"], foto: ["warn", "Foto anexada"], cancelada: ["bad", "Cancelada"], devolvida: ["bad", "Devolvida"], devolvida_parcial: ["bad", "Devolução parcial"] };
const salesHm = iso => new Date(iso).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" });
const salesDay = iso => new Date(iso).toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" });
const salesWhen = (r, kind) => (kind === "day" ? "" : salesDay(r.ts) + " ") + salesHm(r.ts);
const salesFind = id => charges.find(c => c.id === id);

function salesOpen(tab) {
  salesTab = tab === "dash" ? "dash" : "list"; $("salesModal").classList.remove("hidden"); salesRender(); $("salesClose").focus();
}
function salesClose() { $("salesModal").classList.add("hidden"); }

/* ---------- gráficos ---------- */
const svColors = ["var(--accent,#0a7d52)", "#e0a100", "#c0392b", "#2f6fdb", "#7a4fd0", "#16a39a"];
function svLine(pts) {
  const W = 320, H = 150, L = 8, R = 8, T = 10, B = 24;
  const max = Math.max(1, ...pts.map(p => p.vendido)), x = i => L + (pts.length < 2 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1)), y = v => T + (H - T - B) * (1 - v / max);
  const path = k => pts.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[k]).toFixed(1)).join(" ");
  const step = Math.max(1, Math.ceil(pts.length / 6));
  const svg = svNode("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", class: "sv", "aria-label": "Linha do tempo: vendido e recebido acumulados" },
    svNode("line", { x1: L, y1: H - B, x2: W - R, y2: H - B, stroke: "currentColor", "stroke-opacity": ".25" }),
    svNode("path", { d: path("vendido"), fill: "none", stroke: svColors[1], "stroke-width": 2.5, "stroke-linejoin": "round" }),
    svNode("path", { d: path("recebido"), fill: "none", stroke: svColors[0], "stroke-width": 2.5, "stroke-linejoin": "round" }),
    ...pts.map((p, i) => svNode("circle", { cx: x(i), cy: y(p.vendido), r: 3, fill: svColors[1] })),
    ...pts.map((p, i) => i % step === 0 || i === pts.length - 1 ? (() => { const tx = svNode("text", { x: x(i), y: H - 8, "text-anchor": "middle", "font-size": 10, fill: "currentColor", "fill-opacity": ".75" }); tx.textContent = p.label; return tx; })() : null));
  svg.append(svNode("title", {}, document.createTextNode("Vendido e recebido acumulados")));
  return svg;
}
function svDonut(parts) {
  const total = parts.reduce((s, p) => s + p.v, 0), R = 52, r = 32, cx = 60, cy = 60, svg = svNode("svg", { viewBox: "0 0 120 120", role: "img", class: "sv sv-donut", "aria-label": "Situação das vendas" });
  if (!total) { svg.append(svNode("circle", { cx, cy, r: (R + r) / 2, fill: "none", stroke: "currentColor", "stroke-opacity": ".15", "stroke-width": R - r })); return svg; }
  const col = { recebido: svColors[0], pendente: svColors[1], devolvido: svColors[2] }; let a0 = -Math.PI / 2;
  parts.forEach(p => {
    const frac = p.v / total, a1 = a0 + Math.min(frac, 0.9999) * 2 * Math.PI, big = frac > 0.5 ? 1 : 0, pt = (rr, a) => (cx + rr * Math.cos(a)).toFixed(2) + " " + (cy + rr * Math.sin(a)).toFixed(2);
    svg.append(svNode("path", { d: `M ${pt(R, a0)} A ${R} ${R} 0 ${big} 1 ${pt(R, a1)} L ${pt(r, a1)} A ${r} ${r} 0 ${big} 0 ${pt(r, a0)} Z`, fill: col[p.k] || svColors[3] })); a0 = a1;
  });
  return svg;
}
const statusName = { recebido: "Recebido (líquido)", pendente: "Aguardando", devolvido: "Devolvido" };

/* ---------- Painel ---------- */
function salesDashEl(kind) {
  const d = C.salesDash(charges, new Date(), kind), k = d.cards, box = el("div", { class: "sales-dash" });
  const card = (v, l) => el("div", { class: "stat" }, el("b", { text: v }), el("span", { text: l }));
  box.append(el("div", { class: "stats" }, card(String(k.n), "vendas"), card(fmtMoney(k.total), "vendido"), card(fmtMoney(k.liquido), "recebido (líquido)"), card(fmtMoney(k.pendente), "aguardando"), card(fmtMoney(k.ticket), "ticket médio"), card(fmtMoney(k.devolvido), "devolvido")));
  if (k.nCancel) box.append(el("p", { class: "hint", text: k.nCancel + " venda(s) cancelada(s)/substituída(s) fora das contas." }));
  if (!k.n) { box.append(el("p", { class: "hint", text: "Sem vendas neste período." })); return box; }
  box.append(el("div", { class: "chart-block" }, el("h3", { text: "Linha do tempo" }), svLine(d.timeline), el("div", { class: "legend" }, el("span", {}, el("i", { class: "dot", style: "background:" + svColors[1] }), " vendido (acumulado)"), el("span", {}, el("i", { class: "dot", style: "background:" + svColors[0] }), " recebido (acumulado)"))));
  const tot = d.status.reduce((s, p) => s + p.v, 0);
  box.append(el("div", { class: "chart-block donut-row" }, svDonut(d.status), el("div", { class: "legend col" }, el("h3", { text: "Situação" }), ...d.status.map(p => el("span", {}, el("i", { class: "dot", style: "background:" + ({ recebido: svColors[0], pendente: svColors[1], devolvido: svColors[2] })[p.k] }), " " + statusName[p.k] + ": " + fmtMoney(p.v) + " (" + Math.round(p.v * 100 / tot) + "%)")))));
  const mx = Math.max(1, ...d.items.map(i => i.total));
  box.append(el("div", { class: "chart-block" }, el("h3", { text: "Mais vendidos" }), el("div", { class: "bars" }, ...d.items.map(i => el("div", { class: "bar-row", style: "grid-template-columns:110px 1fr 74px" }, el("span", { text: i.qty + "× " + i.label }), el("div", { class: "bar-track" }, el("div", { class: "bar-fill", style: "width:" + Math.max(3, Math.round(i.total * 100 / mx)) + "%" })), el("b", { text: fmtMoney(i.total) }))))));
  return box;
}

/* ---------- Lista ---------- */
function salesCardEl(r, kind) {
  const c = salesFind(r.id), [cls, label] = SALE_PILL[r.status] || ["warn", r.status], acts = [];
  const btn = (txt, fn, primary) => el("button", { type: "button", class: "small" + (primary ? " primary" : ""), text: txt, onclick: fn });
  if (c) {
    if (r.status === "pendente" || r.status === "foto") acts.push(btn("Reabrir QR", () => { salesClose(); voceCur = c; openVoceQr(c); }));
    if (r.status !== "cancelada") acts.push(btn("WhatsApp", async () => { try { if (!(await recvGuard(c))) return; showWaPreview(waPreviewOpts(c)); } catch (e) { PeppeGuard.log("vendas:wa", e); toast("Não consegui abrir a mensagem."); } }));
    if (r.editable) acts.push(btn("Editar", () => salesEdit(c)), btn("Cancelar", () => salesCancel(c)));
    if (c.received && !c.cancelled && r.status !== "devolvida") acts.push(btn("Devolução", () => salesRefundOpen(c)));
  }
  const kids = [
    el("div", { class: "sale-top" }, el("b", { text: salesWhen(r, kind) + " · " + fmtMoney(r.amount) }), pill(cls, label)),
    el("div", { class: "sale-items", text: [r.code, r.itens].filter(Boolean).join(" · ") || "Venda" })];
  if (r.obs) kids.push(el("div", { class: "hint", text: "🧮 " + r.obs.replace(/\n/g, " · ") }));
  if (r.phone) kids.push(el("div", { class: "hint", text: "📱 " + C.phoneMask(String(r.phone).replace(/\D/g, "")) }));
  if (r.refund > 0) kids.push(el("div", { class: "hint", text: "↩️ Devolvido " + fmtMoney(r.refund) + (r.reason ? " · " + r.reason : "") }));
  else if (r.status === "cancelada" && r.reason) kids.push(el("div", { class: "hint", text: r.reason }));
  if (acts.length) kids.push(el("div", { class: "sale-acts" }, ...acts));
  return el("div", { class: "sale-card" + (r.status === "cancelada" || r.status === "devolvida" ? " dim" : "") }, ...kids);
}
function salesRender() {
  const kind = $("salesPeriod").value || "day", body = $("salesBody");
  $("salesTabList").setAttribute("aria-selected", String(salesTab === "list")); $("salesTabDash").setAttribute("aria-selected", String(salesTab === "dash"));
  if (salesTab === "dash") { body.replaceChildren(salesDashEl(kind)); return; }
  const rows = C.salesList(charges, new Date(), kind).rows;
  body.replaceChildren(...(rows.length ? rows.map(r => salesCardEl(r, kind)) : [el("p", { class: "hint", text: "Nenhuma venda neste período." })]));
}

/* ---------- Ações ---------- */
async function salesEdit(c) {
  if (c.received || c.cancelled) return;
  if (!(await uiConfirm("Editar esta venda?\n\nO Pix antigo continua válido no banco. Ao cobrar de novo, o app gera um NOVO Pix e marca o antigo como substituído. Se o cliente pagar o antigo, você verá no extrato."))) return;
  const its = Array.isArray(c.rodada) ? c.rodada : [], adj = i => Number(i.price) < 0 || /^(Desconto|Acréscimo)/.test(String(i.label));
  voceCart = its.length ? its.map((i, k) => adj(i) ? { key: "adj", label: i.label, price: Number(i.price), qty: 1, adj: true, pct: null } : { key: "e" + k + "-" + String(i.label).toLowerCase().replace(/[^a-z0-9]+/g, ""), label: i.label, price: Number(i.price), qty: Math.max(1, Number(i.qty) | 0) })
    : [{ key: "e0", label: c.desc || "Valor", price: Number(c.amount), qty: 1 }];
  voceNotes = c.obs ? String(c.obs).split("\n").filter(Boolean) : []; voceNotesWa = c.obsWa === true;
  voceWaDigits = String(c.phone || "").replace(/\D/g, ""); $("voceWaNum").value = voceWaDigits ? C.phoneMask(voceWaDigits) : "";
  voceEditing = c.id; voceUndo = []; voceMode = "cart"; jset("peppe-voce-modo", "cart"); voceFocus = settings.cartFocus !== false; voceTool = "";
  salesClose(); await go("voce"); renderVoce();
}
async function salesCancel(c) {
  if (!(await uiConfirm("Cancelar esta venda?\n\nO Pix já gerado continua válido no banco: o app só deixa de esperá-lo. Se o cliente pagar mesmo assim, você verá no extrato."))) return;
  c.cancelled = { at: new Date().toISOString(), reason: "Cancelada manualmente" }; c.dirty = true; saveCharges();
  if (typeof auditLog === "function") auditLog("sale_cancel", c, fmtMoney(c.amount)); toast("Venda cancelada."); salesRender();
}
function salesRefundOpen(c) {
  salesRefundId = c.id; $("refundInfo").textContent = (c.code ? c.code + " · " : "") + salesHm(c.ts) + " · " + fmtMoney(c.amount) + (c.refund ? " (já devolvido " + fmtMoney(c.refund.amount) + ")" : "");
  $("refundAmount").value = C.moneyMask(String(Math.round((c.amount - (c.refund ? Number(c.refund.amount) || 0 : 0)) * 100))); $("refundReason").value = ""; $("refundModal").classList.remove("hidden"); $("refundReason").focus();
}
function salesRefundClose() { $("refundModal").classList.add("hidden"); salesRefundId = ""; }
function salesRefundSave() {
  const c = salesFind(salesRefundId); if (!c) return;
  const v = Number(C.moneyParse($("refundAmount").value)), prev = c.refund ? Number(c.refund.amount) || 0 : 0, reason = $("refundReason").value.trim().slice(0, 80);
  if (!(v > 0)) { toast("Digite o valor devolvido."); return; }
  if (Math.round((prev + v) * 100) > Math.round(c.amount * 100)) { toast("A devolução passa do valor da venda."); return; }
  c.refund = { at: new Date().toISOString(), amount: Math.round((prev + v) * 100) / 100, reason: reason || (c.refund && c.refund.reason) || "" }; c.dirty = true; saveCharges();
  if (typeof auditLog === "function") auditLog("sale_refund", c, fmtMoney(v) + (reason ? " · " + reason : ""));
  salesRefundClose(); toast("Devolução registrada. Faça o Pix de devolução no seu banco."); salesRender();
}

PeppeGuard.step("vendas#1", () => {
  $("salesClose").onclick = salesClose; $("salesModal").addEventListener("click", e => { if (e.target === $("salesModal")) salesClose(); });
  $("salesTabList").onclick = () => { salesTab = "list"; salesRender(); }; $("salesTabDash").onclick = () => { salesTab = "dash"; salesRender(); };
  $("salesPeriod").onchange = salesRender;
  $("refundClose").onclick = salesRefundClose; $("refundCancel").onclick = salesRefundClose; $("refundOk").onclick = salesRefundSave;
  $("refundAmount").oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); };
  $("refundModal").addEventListener("click", e => { if (e.target === $("refundModal")) salesRefundClose(); });
  document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if (!$("refundModal").classList.contains("hidden")) salesRefundClose(); else if (!$("salesModal").classList.contains("hidden")) salesClose(); });
});
