/* Leitor QR - Peppe · js/estoque.js
 * Estoque opcional dos botões de venda, por MOVIMENTOS: saldo = entradas/ajustes − vendas (as vendas vêm das cobranças não canceladas).
 * Cancelar/substituir uma venda devolve o estoque sozinho, sem conta manual. Também guarda quantas unidades de cada promoção já saíram (limite com reserva).
 * Ligado em Ajustes › Estoque (padrão: desligado, nada muda). Dados em peppe-stock (entra no backup).
 * Depende de: base.js, voce.js, promocoes.js, audit.js
 */
"use strict";
PeppeGuard.mod("estoque");

const STOCK_MV_MAX = 3000, STOCK_WHY = ["entrada", "ajuste", "perda"];
function stockClean(o) {
  o = o && typeof o === "object" ? o : {};
  const on = {}; Object.keys(o.on || {}).slice(0, 200).forEach(k => { if (o.on[k] === true) on[String(k).slice(0, 40)] = true; });
  const mv = (Array.isArray(o.mv) ? o.mv : []).slice(-STOCK_MV_MAX).map(m => m && typeof m === "object" && Number.isFinite(Number(m.q)) && Number(m.q) !== 0 ? ({ id: String(m.id || newId()).slice(0, 40), ts: String(m.ts || "").slice(0, 30), k: String(m.k || "").slice(0, 40), q: Math.round(Number(m.q)), why: STOCK_WHY.includes(m.why) ? m.why : "ajuste", note: String(m.note || "").slice(0, 80) }) : null).filter(m => m && m.k);
  return { on, mv };
}
let stock = stockClean(jget("peppe-stock", {}));
const saveStock = () => jset("peppe-stock", stock);
const stockOn = () => settings.stockOn === true;
const stockCtl = k => stockOn() && stock.on[k] === true;
const stockLive = () => charges.filter(c => c && !c.cancelled);   // só vendas que continuam valendo
function stockSold(k) { let n = 0; stockLive().forEach(c => (c.stk || []).forEach(s => { if (s.k === k) n += Number(s.q) || 0; })); return n; }
const stockIn = k => stock.mv.reduce((a, m) => a + (m.k === k ? m.q : 0), 0);
const stockBal = k => stockIn(k) - stockSold(k);
const stockBase = k => stock.mv.reduce((a, m) => a + (m.k === k && m.q > 0 ? m.q : 0), 0);   // referência das faixas de aviso
function promoUsed(pid) { let n = 0; stockLive().forEach(c => (c.stk || []).forEach(s => { if (s.p === pid) n += Number(s.u) || 0; })); return n; }
const promoReserve = () => Math.max(50, Math.min(100, Number(settings.promoReserve) || 80));
const promoCap = p => !(p && p.qty > 0) ? Infinity : (p.release ? p.qty : Math.floor(p.qty * promoReserve() / 100));
const promoAvail = p => Math.max(0, promoCap(p) - promoUsed(p.id));

function stockMove(k, q, why, note) {
  q = Math.round(q); if (!q) return null;
  const m = { id: newId(), ts: new Date().toISOString(), k, q, why: STOCK_WHY.includes(why) ? why : "ajuste", note: String(note || "").slice(0, 80) };
  stock.mv.push(m); stock.mv = stock.mv.slice(-STOCK_MV_MAX); saveStock();
  if (typeof auditLog === "function") auditLog("stock_" + m.why, { id: k }, ((q > 0 ? "+" : "") + q + " " + String(note || "")).slice(0, 100));
  return m;
}
const stockLabel = k => { const b = voceBtns.find(x => x.id === k); return b ? b.label : k; };

/* Faixas de aviso (50%, 20%, 10%, acabou) em vez de um toast a cada venda */
const STOCK_BANDS = [0.5, 0.2, 0.1, 0];
const stockBand = r => r <= 0 ? 3 : r <= 0.1 ? 2 : r <= 0.2 ? 1 : r <= 0.5 ? 0 : -1;
function stockAlert(k, before, after) {
  const mode = settings.stockAlert || "faixas"; if (mode === "off") return;
  const base = Math.max(1, stockBase(k)), name = stockLabel(k);
  const msg = after <= 0 ? t("st_alert_out", { n: name }) : t("st_alert_left", { n: name, q: String(after), p: String(Math.round(after / base * 100)) });
  if (mode === "cada" || stockBand(after / base) > stockBand(before / base)) toast((after <= 0 ? "🚫 " : "⚠️ ") + msg, 7000);
}

/* Chamado depois de cada cobrança do «Somar vários»: guarda no próprio lançamento o que saiu (estoque e unidades de promoção) */
function stockSale(c, items, promoLines) {
  if (!c || !Array.isArray(items)) return;
  const stk = [];
  items.forEach(i => {
    const pl = (promoLines || []).find(p => p.of === i.key && !p.man && p.pid), e = { k: String(i.key).slice(0, 40), q: Math.max(1, i.qty | 0) };
    if (pl) { e.p = pl.pid; e.u = pl.units || e.q; }
    if (stockCtl(e.k) || e.p) stk.push(e);
  });
  if (!stk.length) return;
  const before = {}; stk.forEach(e => { if (stockCtl(e.k)) before[e.k] = stockBal(e.k); });   // ainda sem esta venda
  c.stk = stk; c.dirty = true; saveCharges();
  stk.forEach(e => { if (stockCtl(e.k)) stockAlert(e.k, before[e.k], before[e.k] - e.q); });
  stk.forEach(e => { if (e.p) promoReached(promos.find(p => p.id === e.p)); });
}
async function promoReached(p) {   // a promoção bateu na reserva (80%): você decide liberar o resto ou parar
  if (!p || !(p.qty > 0) || p.release || p.asked || promoUsed(p.id) < promoCap(p) || promoCap(p) >= p.qty) return;
  p.asked = true; savePromos();
  if (await uiConfirm(t("st_reserve_ask", { n: stockLabel(p.key), u: String(promoUsed(p.id)), q: String(p.qty), r: String(p.qty - promoCap(p)) }), { ok: t("st_reserve_ok"), cancel: t("st_reserve_no") })) { p.release = true; savePromos(); renderVoce(); if (typeof auditLog === "function") auditLog("promo_release", { id: p.id }, stockLabel(p.key).slice(0, 40)); }
}

/* ---------- janela de estoque ---------- */
function stockRender() {
  const body = $("stockBody"), items = voceBtns.filter(b => b.amount > 0);
  $("stockOffNote").classList.toggle("hidden", stockOn());
  if (!items.length) { body.replaceChildren(el("p", { class: "hint", text: t("pm_noitems") })); return; }
  body.replaceChildren(el("div", { class: "promo-wrap" }, el("table", { class: "promo-tb" },
    el("thead", {}, el("tr", {}, ...["st_c_ctl", "pm_c_item", "st_c_bal", ""].map(k => el("th", { text: k ? t(k) : "" })))),
    el("tbody", {}, ...items.map(b => {
      const on = el("input", { type: "checkbox", "aria-label": t("st_c_ctl") + ": " + b.label }); on.checked = stock.on[b.id] === true;
      on.onchange = () => { if (on.checked) stock.on[b.id] = true; else delete stock.on[b.id]; saveStock(); stockRender(); };
      const bal = stock.on[b.id] ? stockBal(b.id) : null, base = Math.max(1, stockBase(b.id));
      const num = async (msg, def) => { const v = await uiPrompt(msg, def); if (v === null || v === undefined) return null; const n = Math.round(Number(String(v).replace(",", "."))); return Number.isFinite(n) ? n : null; };
      const act = [
        ["➕", "st_in", async () => { const n = await num(t("st_in_ask", { n: b.label }), "1"); if (n > 0) { stockMove(b.id, n, "entrada", "entrada"); stockRender(); } else if (n !== null) toast(t("st_bad")); }],
        ["✏️", "st_count", async () => { const n = await num(t("st_count_ask", { n: b.label, q: String(bal) }), String(bal)); if (n !== null && n >= 0) { if (n !== bal) stockMove(b.id, n - bal, "ajuste", "contagem " + n); stockRender(); } else if (n !== null) toast(t("st_bad")); }],
        ["🗑", "st_loss", async () => { const n = await num(t("st_loss_ask", { n: b.label }), "1"); if (n > 0) { stockMove(b.id, -n, "perda", "perda/quebra"); stockRender(); } else if (n !== null) toast(t("st_bad")); }]
      ].map(([ico, k, fn]) => el("button", { type: "button", class: "small", text: ico, title: t(k), "aria-label": t(k) + ": " + b.label, disabled: !stock.on[b.id], onclick: fn }));
      return el("tr", {}, el("td", {}, on), el("td", { text: b.label }), el("td", { class: "promo-d", text: bal === null ? "—" : String(bal) + (bal !== null && base > 1 ? " (" + Math.round(Math.max(0, bal) / base * 100) + "%)" : "") }), el("td", { class: "promo-d" }, ...act));
    })))));
  const last = stock.mv.slice(-12).reverse();
  $("stockHist").replaceChildren(...(last.length ? [el("p", { class: "hint", style: "font-weight:700;margin:8px 0 2px", text: t("st_hist") })] : []), ...last.map(m => el("div", { class: "hint", text: fmtDateTime(m.ts) + " · " + stockLabel(m.k) + " · " + (m.q > 0 ? "+" : "") + m.q + " · " + t("st_why_" + m.why) })));
}
function stockOpen() { stockRender(); $("stockModal").classList.remove("hidden"); }

PeppeGuard.step("estoque#1", () => {
  $("voceMenuStock").onclick = () => { $("voceMenu").classList.add("hidden"); stockOpen(); };
  $("setStockOpen").onclick = stockOpen; $("stockClose").onclick = () => $("stockModal").classList.add("hidden");
  $("stockModal").addEventListener("click", e => { if (e.target === $("stockModal")) $("stockModal").classList.add("hidden"); });
  $("setStockOn").checked = settings.stockOn === true; $("setStockAlert").value = settings.stockAlert || "faixas"; $("setPromoReserve").value = String(promoReserve());
  $("setStockOn").onchange = e => { settings.stockOn = e.target.checked; saveSettings(); };
  $("setStockAlert").onchange = e => { settings.stockAlert = ["faixas", "cada", "off"].includes(e.target.value) ? e.target.value : "faixas"; saveSettings(); };
  $("setPromoReserve").onchange = e => { const v = Math.max(50, Math.min(100, Math.round(Number(e.target.value) || 80))); settings.promoReserve = v; e.target.value = String(v); saveSettings(); renderVoce(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("stockModal").classList.contains("hidden")) $("stockModal").classList.add("hidden"); });
});
