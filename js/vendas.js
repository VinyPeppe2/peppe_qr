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
  salesTab = tab === "dash" ? "dash" : tab === "conf" ? "conf" : "list"; $("salesModal").classList.remove("hidden"); salesRender(); $("salesClose").focus();
}
function salesClose() { svPhotoClose(); svRevoke(); $("salesModal").classList.add("hidden"); }

/* ---------- Fotos da venda: miniaturas, visualizador e «anexar mais» (sem abrir a edição) ---------- */
let svUrls = [], svView = { c: null, i: 0, url: "" }, svAttachTo = null;
const svRevoke = () => { svUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* ok */ } }); svUrls = []; };
const saleProofs = c => proofs.filter(p => p.chargeId === c.id);
const svIsPdf = (p, f) => /pdf/i.test((f && f.type) || p.type || "") || /\.pdf$/i.test(p.name || "");
function svThumbs(c, box) {
  const list = saleProofs(c);
  list.slice(0, 4).forEach((p, i) => {
    const b = el("button", { type: "button", class: "sv-th", title: "Ver foto " + (i + 1) + " de " + list.length, "aria-label": "Ver foto " + (i + 1) + " de " + list.length, onclick: () => svPhotoOpen(c, i) }, svIsPdf(p) ? "📄" : "🖼");
    box.append(b);
    proofFiles.get(p.id).then(f => { if (!f || !b.isConnected || svIsPdf(p, f)) return; const u = URL.createObjectURL(f); svUrls.push(u); b.replaceChildren(el("img", { src: u, alt: "", onerror: () => b.replaceChildren("🖼") })); }).catch(() => { /* fica o ícone */ });
  });
  if (list.length > 4) box.append(el("button", { type: "button", class: "sv-th more", text: "+" + (list.length - 4), "aria-label": "Ver todas as " + list.length + " fotos", onclick: () => svPhotoOpen(c, 4) }));
}
async function svPhotoShow() {
  const c = svView.c, list = c ? saleProofs(c) : []; if (!list.length) { svPhotoClose(); return; }
  svView.i = Math.max(0, Math.min(svView.i, list.length - 1)); const p = list[svView.i], stage = $("svPhotoStage");
  if (svView.url) { try { URL.revokeObjectURL(svView.url); } catch { /* ok */ } svView.url = ""; }
  $("svPhotoTitle").textContent = (c.code ? c.code + " · " : "") + "Foto " + (svView.i + 1) + " de " + list.length;
  $("svPhotoInfo").textContent = (p.name || "foto") + " · " + fmtDateTime(p.ts) + " · " + (p.level === "anexo" ? "anexo" : lvText(p.level));
  { let wb = $("svPhotoWarn"); if (!wb) { wb = el("div", { id: "svPhotoWarn", class: "pf-warn hidden", role: "alert" }); $("svPhotoInfo").after(wb); }
    const fl = typeof proofFlagList === "function" ? proofFlagList(c, p) : [];
    wb.replaceChildren(); wb.classList.toggle("hidden", !fl.length);
    if (fl.length) wb.append(el("b", { text: "⚠ " + t("pf_review") }), el("p", { text: fl.map(proofFlagText).join(" · ") }), el("p", { class: "hint", text: t("pf_trace") }), el("div", { class: "actions" }, el("button", { type: "button", class: "small", text: "✔ " + t("pf_ack"), onclick: () => { proofAck(c, p); svPhotoShow(); } }), el("button", { type: "button", class: "small", text: "🗑 " + t("pf_remove_wrong"), onclick: () => $("svPhotoDel").click() }))); }
  $("svPrev").disabled = svView.i === 0; $("svNext").disabled = svView.i >= list.length - 1;
  stage.replaceChildren(el("p", { class: "hint", text: "Carregando…" }));
  const f = await proofFiles.get(p.id); if (svView.c !== c || saleProofs(c)[svView.i] !== p) return;
  if (!f) { stage.replaceChildren(el("p", { class: "hint", text: "O arquivo desta foto não está mais neste aparelho." })); $("svPhotoOpen").disabled = true; return; }
  $("svPhotoOpen").disabled = false; svView.url = URL.createObjectURL(f);
  stage.replaceChildren(svIsPdf(p, f) ? el("p", {}, "📄 PDF. ", el("button", { type: "button", class: "small", text: "Abrir o PDF", onclick: () => openUrl(svView.url) })) : el("img", { src: svView.url, alt: "Foto " + (svView.i + 1) + " da venda", onerror: () => stage.replaceChildren(el("p", { class: "hint", text: "Este aparelho não consegue mostrar esse tipo de imagem aqui. Use «Abrir em outra aba»." })) }));
}
function svPhotoOpen(c, i) { svView = { c, i: i || 0, url: "" }; $("svPhotoModal").classList.remove("hidden"); svPhotoShow(); $("svPhotoClose").focus(); }
function svPhotoClose() { if (svView.url) { try { URL.revokeObjectURL(svView.url); } catch { /* ok */ } } svView = { c: null, i: 0, url: "" }; $("svPhotoModal").classList.add("hidden"); }
async function svAddFiles(c, files) {
  let added = 0, dup = 0, bad = 0, big = 0; const freshIds = [];
  for (const f of files) {
    if (f.size > PROOF_MAX) { big++; continue; }
    let kind = ""; try { kind = C.sniffKind(new Uint8Array(await f.slice(0, 16).arrayBuffer())); } catch { /* usa o tipo informado */ }
    const isPdf = kind ? kind === "pdf" : (/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)), isImg = kind ? /^(png|jpeg|webp|gif|heic)$/.test(kind) : /^image\//i.test(f.type);
    if (!isPdf && !isImg) { bad++; continue; }
    const hash = await sha256Hex(f);
    if (hash && proofs.some(p => p.chargeId === c.id && p.hash === hash)) { dup++; continue; }
    const id = newId();
    await proofFiles.put(id, f);
    proofs.unshift({ id, chargeId: c.id, ts: new Date().toISOString(), name: String(f.name || "foto").slice(0, 80), type: f.type || (isPdf ? "application/pdf" : "image/jpeg"), size: f.size, hash, e2e: "", amount: c.amount, level: "anexo", warns: [], client: c.client || "", desc: c.desc || "", stored: proofFiles.persistent, extra: true });
    c.proofIds = (c.proofIds || []).concat(id).slice(-10); added++; freshIds.push(id);
  }
  if (added) {
    c.dirty = true; saveProofs(); saveCharges(); if (typeof renderProofs === "function") renderProofs(); if (typeof renderCharges === "function") renderCharges();
    if (typeof auditLog === "function") auditLog("proof_extra", c, added + " foto(s)"); if (typeof cloudPush === "function") cloudPush(c);
  }
  const parts = [added ? added + " foto(s) anexada(s) à venda." : "", dup ? dup + " já estava(m) anexada(s)." : "", bad ? bad + " não é imagem nem PDF." : "", big ? big + " passa(m) de 10 MB." : ""].filter(Boolean);
  toast(parts.join(" ") || "Nada para anexar.", 5000);
  salesRender(); if (svView.c === c) svPhotoShow();
  if (typeof proofReadBg === "function") freshIds.forEach(id => proofReadBg(id));   // lê em segundo plano e só AVISA (agendado, valor, data, ID repetido)
}
const svAttach = c => { svAttachTo = c; $("svFile").value = ""; $("svFile").click(); };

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
function salesDashEl(kind, src) {
  const d = C.salesDash(src || charges, new Date(), kind), k = d.cards, box = el("div", { class: "sales-dash" });
  const card = (v, l) => el("div", { class: "stat" }, el("b", { text: v }), el("span", { text: l }));
  box.append(el("div", { class: "stats" }, card(String(k.n), "vendas"), card(fmtMoney(k.total), "vendido"), card(fmtMoney(k.liquido), "recebido (líquido)"), card(fmtMoney(k.pendente), "aguardando"), card(fmtMoney(k.ticket), "ticket médio"), card(fmtMoney(k.devolvido), "devolvido")));
  try {   // quanto entrou por forma de pagamento (Pix, dinheiro, cartão, outro) — só vendas que continuam valendo
    const cs = C.closingSummary((src || charges).filter(c => !c.cancelled), new Date(), kind), bm = cs.byMethod || {}, names = [["pix", "Pix"], ["dinheiro", "💵 Dinheiro"], ["cartao", "💳 Cartão"], ["outro", "Outro"]], tot = names.reduce((a, [m]) => a + (bm[m] || 0), 0);
    if (tot > 0) box.append(el("div", { class: "stats sales-methods" }, ...names.filter(([m]) => bm[m]).map(([m, l]) => card(fmtMoney(bm[m]), l)), card(fmtMoney(tot), "Total recebido")));
  } catch (e) { PeppeGuard.log("vendas:formas", e); }
  if (k.nCancel) box.append(el("p", { class: "hint", text: k.nCancel + " venda(s) cancelada(s)/substituída(s) fora das contas." }));
  if (!k.n) { box.append(el("p", { class: "hint", text: "Sem vendas neste período." })); return box; }
  box.append(el("div", { class: "chart-block" }, el("h3", { text: "Linha do tempo" }), svLine(d.timeline), el("div", { class: "legend" }, el("span", {}, el("i", { class: "dot", style: "background:" + svColors[1] }), " vendido (acumulado)"), el("span", {}, el("i", { class: "dot", style: "background:" + svColors[0] }), " recebido (acumulado)"))));
  const tot = d.status.reduce((s, p) => s + p.v, 0);
  box.append(el("div", { class: "chart-block donut-row" }, svDonut(d.status), el("div", { class: "legend col" }, el("h3", { text: "Situação" }), ...d.status.map(p => el("span", {}, el("i", { class: "dot", style: "background:" + ({ recebido: svColors[0], pendente: svColors[1], devolvido: svColors[2] })[p.k] }), " " + statusName[p.k] + ": " + fmtMoney(p.v) + " (" + Math.round(p.v * 100 / tot) + "%)")))));
  const mx = Math.max(1, ...d.items.map(i => i.total));
  box.append(el("div", { class: "chart-block" }, el("h3", { text: "Mais vendidos" }), el("div", { class: "bars" }, ...d.items.map(i => el("div", { class: "bar-row", style: "grid-template-columns:110px 1fr 74px" }, el("span", { text: i.qty + "× " + i.label }), el("div", { class: "bar-track" }, el("div", { class: "bar-fill", style: "width:" + Math.max(3, Math.round(i.total * 100 / mx)) + "%" })), el("b", { text: fmtMoney(i.total) }))))));
  return box;
}

/* ---------- Ver venda (somente leitura) ---------- */
function saleView(c, r) {
  const old = document.getElementById("saleViewModal"); if (old) old.remove();
  const [cls, label] = SALE_PILL[r.status] || ["warn", r.status], row = (k, v) => v ? el("div", { class: "sv-row" }, el("span", { text: k }), el("b", { text: String(v) })) : null;
  const close = () => { m.remove(); document.removeEventListener("keydown", esc); }, esc = e => { if (e.key === "Escape") close(); };
  const items = Array.isArray(c.rodada) && c.rodada.length ? c.rodada.map(i => el("div", { class: "sv-row" }, el("span", { text: (Number(i.price) < 0 ? "" : i.qty + "× ") + i.label }), el("b", { text: fmtMoney(i.price * (Number(i.price) < 0 ? 1 : i.qty)) }))) : [el("div", { class: "hint", text: r.itens || c.desc || "Sem itens detalhados." })];
  const pay = [], PM = { pix: "Pix", dinheiro: t("pay_m_dinheiro"), cartao: t("pay_m_cartao"), outro: t("pay_m_outro") };
  const parts = Array.isArray(c.parts) ? c.parts : [], paidSum = Math.round(parts.reduce((a, x) => a + (Number(x.amount) || 0), 0) * 100) / 100;
  parts.forEach(x => {   // «Pix · parte 1 de 2 · 22:26 — R$ 5,00»: deixa claro que são pagamentos, não itens
    const m0 = x.method || "pix", sh = Number.isInteger(x.share) && c.split ? c.split.shares[x.share] : null, at = x.at ? salesHm(Date.parse(x.at)) : "";
    const bs = m0 === "pix" ? C.bankState(c, sh ? sh.i : null) : "", extra = m0 === "dinheiro" && (sh && sh.cash || c.cash) ? " (recebido " + fmtMoney((sh && sh.cash || c.cash).given) + " · troco " + fmtMoney((sh && sh.cash || c.cash).change) + ")" : m0 === "cartao" && (sh && sh.card || c.card) ? " (" + ((sh && sh.card || c.card).mode || "") + ((sh && sh.card || c.card).n > 1 ? " " + (sh && sh.card || c.card).n + "x" : "") + ")" : "";
    pay.push(el("div", { class: "sv-row" }, el("span", { text: (PM[m0] || m0) + (sh && c.split ? " · " + t("sp_part_of", { i: String(sh.i + 1), n: String(c.split.n) }) : "") + (at ? " · " + at : "") + extra + (bs ? "  " + (bs === "wait" ? "⏳ " + t("cf_s_wait_short") : "✔ " + t("cf_s_bank").replace(/^✔\s*/, "")) : "") }), el("b", { text: fmtMoney(x.amount) })));
  });
  if (!parts.length && c.received) { if (c.cash) pay.push(row("Dinheiro", "recebido " + fmtMoney(c.cash.given) + " · troco " + fmtMoney(c.cash.change))); else if (c.card) pay.push(row("Cartão", (c.card.mode || "") + (c.card.n ? " " + c.card.n + "x" : ""))); else pay.push(el("div", { class: "sv-row" }, el("span", { text: "Pix" + (C.bankState(c, null) === "wait" ? "  ⏳ " + t("cf_s_wait_short") : "") }), el("b", { text: fmtMoney(c.amount) }))); }
  const paidTot = parts.length ? paidSum : c.received ? Number(c.amount) : 0;
  const m = el("div", { id: "saleViewModal", class: "modal", style: "z-index:95", role: "dialog", "aria-modal": "true", "aria-label": "Ver venda" },
    el("div", { class: "modal-card", style: "max-width:560px" },
      el("div", { class: "history-head", style: "flex-direction:row;flex-wrap:nowrap;justify-content:space-between;align-items:center" }, el("h2", { style: "margin:0", text: "👁 " + (r.code || "Venda") }), el("button", { type: "button", class: "small", style: "width:auto", text: "✕", "aria-label": "Fechar", onclick: close })),
      el("div", { class: "sale-top" }, el("b", { text: salesWhen(r, "") + " · " + fmtMoney(r.amount) }), pill(cls, label)),
      row("Cliente", c.client), el("h4", { class: "sv-sec", text: "Itens" }), ...items,
      ...(c.obs ? [el("div", { class: "hint", text: "🧮 " + String(c.obs).replace(/\n/g, " · ") })] : []),
      ...(pay.length ? [el("h4", { class: "sv-sec", text: "Pagamentos" })] : []), ...pay.filter(Boolean),
      ...(pay.length ? [el("div", { class: "sv-row sv-tot" }, el("span", { text: "Total pago" }), el("b", { text: fmtMoney(paidTot) + " de " + fmtMoney(c.amount) + (Math.round(paidTot * 100) >= Math.round(c.amount * 100) ? " ✔" : "") }))] : []),
      ...(Array.isArray(c.gifts) && c.gifts.length ? c.gifts.map(x => row("🎁 Brinde", x.n + "× " + x.label)) : []),
      row("Recebida em", c.receivedAt ? salesDay(Date.parse(c.receivedAt)) + " " + salesHm(Date.parse(c.receivedAt)) : ""),
      el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "Fechar", onclick: close }))));
  m.addEventListener("click", e => { if (e.target === m) close(); }); document.addEventListener("keydown", esc); document.body.append(m);
}

/* ---------- Lista ---------- */
function salesCardEl(r, kind) {
  const c = salesFind(r.id), [cls, label] = SALE_PILL[r.status] || ["warn", r.status], acts = [];
  const btn = (txt, fn, primary) => el("button", { type: "button", class: "small" + (primary ? " primary" : ""), text: txt, onclick: fn });
  if (c) acts.push(btn("👁 Ver", () => saleView(c, r)));   // só olhar: nada aqui altera a venda
  if (c) {
    if (r.status === "pendente" || r.status === "foto") acts.push(btn("Reabrir QR", () => { salesClose(); voceCur = c; openVoceQr(c); }));
    if (r.status !== "cancelada") acts.push(btn("📎 Anexar foto", () => svAttach(c)));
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
  if (c && saleProofs(c).length) { const th = el("div", { class: "sv-thumbs" }); svThumbs(c, th); kids.push(th); }
  if (acts.length) kids.push(el("div", { class: "sale-acts" }, ...acts));
  return el("div", { class: "sale-card" + (r.status === "cancelada" || r.status === "devolvida" ? " dim" : "") }, ...kids);
}
/* Filtro coringa: cada palavra digitada precisa aparecer em algum campo da venda (código, vendedor, cliente, itens, telefone, valor, situação…). */
const SALE_WORD = { recebida: "recebida recebido pago paga", pendente: "pendente aguardando", foto: "foto anexada comprovante aguardando pendente", cancelada: "cancelada", devolvida: "devolvida devolucao", devolvida_parcial: "devolucao parcial devolvida" };
function salesHay(c) {
  const st = C.saleStatus(c), itens = Array.isArray(c.rodada) ? c.rodada.map(i => i.qty + "x " + i.label).join(" ") : "", slug = String(c.code || "").split("-")[0];
  return C.normTxt([c.code, slug, c.seller, c.client, c.desc, itens, c.obs, c.ref, String(c.phone || "").replace(/\D/g, ""), fmtMoney(c.amount), Number(c.amount).toFixed(2), SALE_WORD[st] || st].join(" "));
}
function salesFilterList() {
  const terms = C.normTxt($("salesSearch").value).split(/\s+/).filter(Boolean);
  return terms.length ? charges.filter(c => { const h = salesHay(c); return terms.every(x => h.includes(x)); }) : charges;
}
function salesRender() {
  svRevoke();
  const kind = $("salesPeriod").value || "day", body = $("salesBody"), src = salesFilterList(), filtering = src !== charges;
  $("salesTabList").setAttribute("aria-selected", String(salesTab === "list")); $("salesTabDash").setAttribute("aria-selected", String(salesTab === "dash"));
  $("salesFound").textContent = "";
  const conf = salesTab === "conf"; $("salesConf").classList.toggle("hidden", !conf); body.classList.toggle("hidden", conf); $("salesPeriod").classList.toggle("hidden", conf); $("salesSearch").closest(".field").classList.toggle("hidden", conf);
  $("salesTabConf").setAttribute("aria-selected", String(conf)); $("salesModal").classList.toggle("conf-full", conf); $("salesModal").querySelector(".sales-card").classList.toggle("conf-full", conf);
  if (conf) { if (typeof renderBx === "function") renderBx(); return; }
  if (salesTab === "dash") { body.replaceChildren(salesDashEl(kind, src)); return; }
  const rows = C.salesList(src, new Date(), kind).rows;
  if (filtering) $("salesFound").textContent = rows.length + " venda(s) neste período para «" + $("salesSearch").value.trim() + "».";
  body.replaceChildren(...(rows.length ? rows.map(r => salesCardEl(r, kind)) : [el("p", { class: "hint", text: filtering ? "Nenhuma venda com esse filtro neste período." : "Nenhuma venda neste período." })]));
}

/* ---------- Ações ---------- */
async function salesEdit(c) {
  if (c.received || c.cancelled) return;
  if (!(await uiConfirm("Editar esta venda?\n\nO Pix antigo continua válido no banco. Ao cobrar de novo, o app gera um NOVO Pix e marca o antigo como substituído. Se o cliente pagar o antigo, você verá no extrato."))) return;
  const its = Array.isArray(c.rodada) ? c.rodada : [], adj = i => Number(i.price) < 0 || /^(Desconto|Acréscimo|Desc\.|Acr\.)/.test(String(i.label));
  voceCart = its.length ? its.map((i, k) => adj(i) ? { key: "adj", label: i.label, price: Number(i.price), qty: 1, adj: true, pct: null } : { key: "e" + k + "-" + String(i.label).toLowerCase().replace(/[^a-z0-9]+/g, ""), label: i.label, price: Number(i.price), qty: Math.max(1, Number(i.qty) | 0) })
    : [{ key: "e0", label: c.desc || "Valor", price: Number(c.amount), qty: 1 }];
  voceNotes = c.obs ? String(c.obs).split("\n").filter(Boolean) : []; voceNotesWa = c.obsWa === true;
  voceWaPick(String(c.phone || "").replace(/\D/g, ""), c.client || "");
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
  $("salesTabList").onclick = () => { salesTab = "list"; salesRender(); }; $("salesTabDash").onclick = () => { salesTab = "dash"; salesRender(); }; $("salesTabConf").onclick = () => { salesTab = "conf"; salesRender(); };
  $("salesPeriod").onchange = salesRender; $("salesSearch").oninput = salesRender;
  $("svPhotoClose").onclick = svPhotoClose; $("svPhotoModal").addEventListener("click", e => { if (e.target === $("svPhotoModal")) svPhotoClose(); });
  $("svPrev").onclick = () => { svView.i--; svPhotoShow(); }; $("svNext").onclick = () => { svView.i++; svPhotoShow(); };
  $("svPhotoAdd").onclick = () => { if (svView.c) svAttach(svView.c); };
  $("svPhotoOpen").onclick = () => { if (svView.url) openUrl(svView.url); };
  $("svPhotoDel").onclick = async () => { const c = svView.c, p = c && saleProofs(c)[svView.i]; if (!p) return; await proofDelete(p); if (svView.c === c) { svView.i = Math.max(0, svView.i - 1); svPhotoShow(); } salesRender(); };
  $("svFile").onchange = () => { const fs = [...($("svFile").files || [])], c = svAttachTo; $("svFile").value = ""; if (c && fs.length) svAddFiles(c, fs); };
  $("refundClose").onclick = salesRefundClose; $("refundCancel").onclick = salesRefundClose; $("refundOk").onclick = salesRefundSave;
  $("refundAmount").oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); };
  $("refundModal").addEventListener("click", e => { if (e.target === $("refundModal")) salesRefundClose(); });
  document.addEventListener("keydown", e => {
    if (!$("svPhotoModal").classList.contains("hidden")) { if (e.key === "Escape") svPhotoClose(); else if (e.key === "ArrowLeft" && !$("svPrev").disabled) $("svPrev").click(); else if (e.key === "ArrowRight" && !$("svNext").disabled) $("svNext").click(); return; }
    if (e.key !== "Escape") return; if (!$("refundModal").classList.contains("hidden")) salesRefundClose(); else if (!$("salesModal").classList.contains("hidden")) salesClose(); });
});
