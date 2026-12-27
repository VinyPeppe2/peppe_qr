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
/* Conta no final: o que foi retirado dos botões do Você também baixa o estoque (linha ativa da conta; desfazer a linha devolve) */
function stockTabOut(k) { const out = []; if (typeof tabs === "undefined" || !Array.isArray(tabs)) return out; const pid = "btn:" + k; tabs.forEach(a => (a.lines || []).forEach(l => { if (!l.void && !l.disc && l.pid === pid) out.push({ ts: l.ts, q: Number(l.qty) || 0 }); })); return out; }
function stockSold(k) { let n = 0; stockLive().forEach(c => (c.stk || []).forEach(s => { if (s.k === k) n += Number(s.q) || 0; })); stockTabOut(k).forEach(x => { n += x.q; }); return n; }
const stockIn = k => stock.mv.reduce((a, m) => a + (m.k === k ? m.q : 0), 0);
const stockBal = k => stockIn(k) - stockSold(k);
const stockBase = k => stock.mv.reduce((a, m) => a + (m.k === k && m.q > 0 ? m.q : 0), 0);   // referência das faixas de aviso
function promoUsed(pid) { let n = 0; stockLive().forEach(c => (c.stk || []).forEach(s => { if (s.p === pid) n += Number(s.u) || 0; })); if (typeof store !== "undefined" && store && Array.isArray(store.sales)) store.sales.forEach(s => { if (!s.void) (s.items || []).forEach(i => { if (i.promo === pid) n += Number(i.qty) || 0; }); }); return n; }
const promoReserve = () => Math.max(50, Math.min(100, Number(settings.promoReserve) || 80));
const promoQty = p => !p ? 0 : p.qty > 0 ? p.qty : (stockCtl(p.key) && stockBase(p.key) > 0 ? stockBase(p.key) : 0);   // limite em branco + item com estoque = o próprio estoque cadastrado
const promoCap = p => { const q = promoQty(p); return !(q > 0) ? Infinity : (p.release ? q : Math.floor(q * promoReserve() / 100)); };
const promoAvail = p => Math.max(0, promoCap(p) - promoUsed(p.id));

function stockMove(k, q, why, note) {
  q = Math.round(q); if (!q) return null;
  const m = { id: newId(), ts: new Date().toISOString(), k, q, why: STOCK_WHY.includes(why) ? why : "ajuste", note: String(note || "").slice(0, 80) };
  stock.mv.push(m); stock.mv = stock.mv.slice(-STOCK_MV_MAX); saveStock();
  if (typeof auditLog === "function") auditLog("stock_" + m.why, { id: k }, ((q > 0 ? "+" : "") + q + " " + String(note || "")).slice(0, 100));
  return m;
}
const stockLabel = k => { if (String(k).startsWith("lj:") && typeof store !== "undefined") { const p = store.products.find(x => "lj:" + x.id === k); return p ? "🛍 " + p.name : k; } if (String(k).startsWith("gift:") && typeof gifts !== "undefined") { const g = gifts.find(x => "gift:" + x.id === k); return g ? "🎁 " + g.label : k; } const b = voceBtns.find(x => x.id === k); return b ? b.label : k; };

/* Faixas de aviso (50%, 20%, 10%, acabou) em vez de um toast a cada venda */
const STOCK_BANDS = [0.5, 0.2, 0.1, 0];
const stockBand = r => r <= 0 ? 3 : r <= 0.1 ? 2 : r <= 0.2 ? 1 : r <= 0.5 ? 0 : -1;
function stockAlert(k, before, after) {
  const mode = settings.stockAlert || "faixas"; if (mode === "off") return;
  const base = Math.max(1, stockBase(k)), name = stockLabel(k);
  const msg = after <= 0 ? t("stk_alert_out", { n: name }) : t("stk_alert_left", { n: name, q: String(after), p: String(Math.round(after / base * 100)) });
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
  if (!p || !(promoQty(p) > 0) || p.release || p.asked || promoUsed(p.id) < promoCap(p) || promoCap(p) >= promoQty(p)) return;
  p.asked = true; savePromos();
  if (await uiConfirm(t("stk_reserve_ask", { n: stockLabel(p.key), u: String(promoUsed(p.id)), q: String(promoQty(p)), r: String(promoQty(p) - promoCap(p)) }), { ok: t("stk_reserve_ok"), cancel: t("stk_reserve_no") })) { p.release = true; savePromos(); renderVoce(); if (typeof auditLog === "function") auditLog("promo_release", { id: p.id }, stockLabel(p.key).slice(0, 40)); }
}

/* Avisa JÁ na conta (não só na hora de pagar) quando o pedido passa do estoque */
const stockNoticed = new Set();
function stockCartNotice() {
  if (!stockOn()) return;
  if (!voceCart.length) { stockNoticed.clear(); return; }
  voceCart.filter(i => !i.adj && !i.promo && stockCtl(i.key)).forEach(i => {
    const bal = stockBal(i.key), tag = i.key + "|" + i.qty + "|" + bal; if (i.qty <= bal || stockNoticed.has(tag)) return; stockNoticed.add(tag);
    toast("⚠️ " + (stockBase(i.key) === 0 ? t("stk_cart_noinit", { n: i.label }) : t("stk_cart_short", { n: i.label, b: String(Math.max(0, bal)), q: String(i.qty) })), 7000);
  });
}

/* ---------- ações de estoque (usadas na janela de estoque E na tabela de promoções: mexem no mesmo lugar) ---------- */
async function stockAskNum(msg, def) { const v = await uiPrompt(msg, def, { inputmode: "numeric" }); if (v === null || v === undefined) return null; const n = Math.round(Number(String(v).replace(",", "."))); return Number.isFinite(n) ? n : NaN; }
function stockRefresh() {
  if (!$("stockModal").classList.contains("hidden")) stockRender();
  if (!$("promoModal").classList.contains("hidden") && typeof promoRender === "function") promoRender();
  if (typeof giftRender === "function" && $("giftModal") && !$("giftModal").classList.contains("hidden")) giftRender();
  renderVoce();
}
async function stockEnable(k, label) {   // marcar «Controla»: pergunta o saldo inicial (sem ele o estoque nasce negativo)
  const n = await stockAskNum(t("stk_init_ask", { n: label }), "0");
  if (n === null) { stockRefresh(); return false; }
  if (Number.isNaN(n) || n < 0) { toast(t("stk_bad")); stockRefresh(); return false; }
  stock.on[k] = true; if (n > 0) stockMove(k, n, "entrada", "saldo inicial"); saveStock();
  if (!stockOn()) { settings.stockOn = true; saveSettings(); $("setStockOn").checked = true; toast(t("stk_auto_on")); }
  stockRefresh(); return true;
}
async function stockEntry(k, label) { const n = await stockAskNum(t("stk_in_ask", { n: label }), "1"); if (n === null) return; if (n > 0) { stockMove(k, n, "entrada", "entrada"); stockRefresh(); } else toast(t("stk_bad")); }
async function stockCount(k, label) { const bal = stockBal(k), n = await stockAskNum(t("stk_count_ask", { n: label, q: String(bal) }), String(bal)); if (n === null) return; if (n >= 0) { if (n !== bal) stockMove(k, n - bal, "ajuste", "contagem " + n); stockRefresh(); } else toast(t("stk_bad")); }
async function stockLoss(k, label) { const n = await stockAskNum(t("stk_loss_ask", { n: label }), "1"); if (n === null) return; if (n > 0) { stockMove(k, -n, "perda", "perda/quebra"); stockRefresh(); } else toast(t("stk_bad")); }

/* ---------- janela de estoque ---------- */
function stockRender() {
  const body = $("stockBody"), items = voceBtns.filter(b => b.amount > 0);
  $("stockOffNote").classList.toggle("hidden", stockOn()); $("stockOnSw").checked = stockOn();
  if (!items.length) { body.replaceChildren(el("p", { class: "hint", text: t("pm_noitems") })); return; }
  body.replaceChildren(el("div", { class: "promo-wrap" }, el("table", { class: "promo-tb" },
    el("thead", {}, el("tr", {}, ...["stk_c_ctl", "pm_c_item", "stk_c_bal", ""].map(k => el("th", { text: k ? t(k) : "" })))),
    el("tbody", {}, ...items.map(b => {
      const on = el("input", { type: "checkbox", class: "sw", role: "switch", "aria-label": t("stk_c_ctl") + ": " + b.label }); on.checked = stock.on[b.id] === true;
      on.onchange = async () => { if (!on.checked) { delete stock.on[b.id]; saveStock(); stockRefresh(); return; } await stockEnable(b.id, b.label); };
      const bal = stock.on[b.id] ? stockBal(b.id) : null, base = Math.max(1, stockBase(b.id));
      const act = [["➕", "stk_in", () => stockEntry(b.id, b.label)], ["✏️", "stk_count", () => stockCount(b.id, b.label)], ["🗑", "stk_loss", () => stockLoss(b.id, b.label)]]
        .map(([ico, k, fn]) => el("button", { type: "button", class: "small", text: ico, title: t(k), "aria-label": t(k) + ": " + b.label, disabled: !stock.on[b.id], onclick: fn }));
      return el("tr", {}, el("td", {}, on), el("td", { text: b.label }), el("td", { class: "promo-d", text: bal === null ? "—" : String(bal) + (bal !== null && base > 1 && bal >= 0 ? " (" + Math.round(Math.max(0, bal) / base * 100) + "%)" : ""), style: bal !== null && bal < 0 ? "color:#b3261e;font-weight:700" : null }), el("td", { class: "promo-d" }, ...act));
    })))));
  $("stockNeg").classList.toggle("hidden", !items.some(b => stock.on[b.id] && stockBal(b.id) < 0));
  const last = stock.mv.slice(-12).reverse();
  $("stockHist").replaceChildren(...(last.length ? [el("p", { class: "hint", style: "font-weight:700;margin:8px 0 2px", text: t("stk_hist") })] : []), ...last.map(m => el("div", { class: "hint", text: fmtDateTime(m.ts) + " · " + stockLabel(m.k) + " · " + (m.q > 0 ? "+" : "") + m.q + " · " + t("stk_why_" + m.why) })));
}

/* ---------- fechamento do estoque: inicial + entradas − vendas − brindes − perdas ± contagem = final ---------- */
function stockClosing(kind, now) {
  let a = 0, b = Infinity;
  if (kind && kind !== "all") { const r = C.periodRange(kind, now || new Date()); a = r[0].getTime(); b = r[1].getTime(); }
  const ts = v => { const x = new Date(v).getTime(); return Number.isFinite(x) ? x : 0; };
  const keys = [...new Set([...Object.keys(stock.on).filter(k => stock.on[k] === true), ...stock.mv.map(m => m.k)])].filter(k => stock.on[k] === true);
  return keys.map(k => {
    const r = { k, label: stockLabel(k), ini: 0, ent: 0, vend: 0, brin: 0, perda: 0, ajuste: 0 };
    stock.mv.filter(m => m.k === k).forEach(m => { const x = ts(m.ts); if (x < a) r.ini += m.q; else if (x < b) { if (m.why === "perda") r.perda += -m.q; else if (m.why === "ajuste") r.ajuste += m.q; else r.ent += m.q; } });
    stockLive().forEach(c => (c.stk || []).forEach(sl => { if (sl.k !== k) return; const x = ts(c.ts), q = Number(sl.q) || 0; if (x < a) r.ini -= q; else if (x < b) { if (sl.g) r.brin += q; else r.vend += q; } }));
    stockTabOut(k).forEach(l => { const x = ts(l.ts); if (x < a) r.ini -= l.q; else if (x < b) r.vend += l.q; });
    r.fim = r.ini + r.ent + r.ajuste - r.perda - r.vend - r.brin;
    return r;
  });
}
function stockCloseOpen(kind) {
  kind = kind || "day"; const old = document.getElementById("stockCloseModal"); if (old) old.remove();
  const rows = stockClosing(kind), close = () => { m.remove(); document.removeEventListener("keydown", esc); }, esc = e => { if (e.key === "Escape") close(); };
  const per = el("select", { "aria-label": t("stk_cl_period") }, ...[["day", "stk_cl_day"], ["week", "stk_cl_week"], ["month", "stk_cl_month"], ["all", "stk_cl_all"]].map(([v, k]) => el("option", { value: v, text: t(k) }))); per.value = kind; per.onchange = () => stockCloseOpen(per.value);
  const cols = ["pm_c_item", "stk_cl_ini", "stk_cl_ent", "stk_cl_vend", "stk_cl_brin", "stk_cl_perda", "stk_cl_ajuste", "stk_cl_fim"];
  const n = v => (v > 0 ? "+" : "") + v, tbl = rows.length ? el("div", { class: "promo-wrap" }, el("table", { class: "promo-tb stk-close" },
    el("thead", {}, el("tr", {}, ...cols.map(k => el("th", { text: t(k) })))),
    el("tbody", {}, ...rows.map(r => el("tr", {}, el("td", { "data-label": t("pm_c_item"), text: r.label }), el("td", { "data-label": t("stk_cl_ini"), text: String(r.ini) }), el("td", { "data-label": t("stk_cl_ent"), text: r.ent ? "+" + r.ent : "0" }), el("td", { "data-label": t("stk_cl_vend"), text: r.vend ? "−" + r.vend : "0" }), el("td", { "data-label": t("stk_cl_brin"), text: r.brin ? "−" + r.brin : "0" }), el("td", { "data-label": t("stk_cl_perda"), text: r.perda ? "−" + r.perda : "0" }), el("td", { "data-label": t("stk_cl_ajuste"), class: r.ajuste ? "promo-neg" : "", text: r.ajuste ? n(r.ajuste) : "0" }), el("td", { "data-label": t("stk_cl_fim"), class: r.fim < 0 ? "promo-neg" : "", text: String(r.fim) })))))) : el("p", { class: "hint", text: t("stk_cl_none") });
  const m = el("div", { id: "stockCloseModal", class: "modal", style: "z-index:95", role: "dialog", "aria-modal": "true", "aria-label": t("stk_cl_title") },
    el("div", { class: "modal-card", style: "max-width:860px" },
      el("div", { class: "history-head", style: "flex-direction:row;flex-wrap:nowrap;justify-content:space-between;align-items:center" }, el("h2", { style: "margin:0", text: "📊 " + t("stk_cl_title") }), el("button", { type: "button", class: "small", style: "width:auto", text: "✕", "aria-label": t("rev_close"), onclick: close })),
      el("p", { class: "hint", text: t("stk_cl_hint") }), el("label", {}, el("span", { text: t("stk_cl_period") }), per), tbl,
      el("div", { class: "actions" }, el("button", { type: "button", text: "⬇ CSV", onclick: () => stockCloseCsv(rows) }), el("button", { type: "button", class: "primary", text: t("pm_done"), onclick: close }))));
  m.addEventListener("click", e => { if (e.target === m) close(); }); document.addEventListener("keydown", esc); document.body.append(m);
}
function stockCloseCsv(rows) {
  const q = x => '"' + String(x).replace(/"/g, '""') + '"', head = ["item", "inicial", "entradas", "vendas", "brindes", "perdas", "contagem_ajustes", "final"];
  const csv = "\ufeff" + [head.map(q).join(";")].concat(rows.map(r => [r.label, r.ini, r.ent, r.vend, r.brin, r.perda, r.ajuste, r.fim].map(q).join(";"))).join("\r\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: "fechamento-estoque-" + C.drawerKey(new Date()) + ".csv" }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function stockOpen() { stockRender(); $("stockModal").classList.remove("hidden"); }

PeppeGuard.step("estoque#1", () => {
  $("voceMenuStock").onclick = () => { $("voceMenu").classList.add("hidden"); stockOpen(); };
  $("stockCloseBtn").onclick = () => stockCloseOpen("day");
  $("setStockOpen").onclick = stockOpen; $("stockClose").onclick = () => $("stockModal").classList.add("hidden");
  $("stockDone").onclick = () => { $("stockModal").classList.add("hidden"); toast(t("pm_saved")); };
  $("stockOnSw").onchange = e => { settings.stockOn = e.target.checked; saveSettings(); $("setStockOn").checked = e.target.checked; stockRender(); };
  $("stockModal").addEventListener("click", e => { if (e.target === $("stockModal")) $("stockModal").classList.add("hidden"); });
  $("setStockOn").checked = settings.stockOn === true; $("setStockAlert").value = settings.stockAlert || "faixas"; $("setPromoReserve").value = String(promoReserve());
  $("setStockOn").onchange = e => { settings.stockOn = e.target.checked; saveSettings(); $("stockOnSw").checked = e.target.checked; };
  $("setStockAlert").onchange = e => { settings.stockAlert = ["faixas", "cada", "off"].includes(e.target.value) ? e.target.value : "faixas"; saveSettings(); };
  $("setPromoReserve").onchange = e => { const v = Math.max(50, Math.min(100, Math.round(Number(e.target.value) || 80))); settings.promoReserve = v; e.target.value = String(v); saveSettings(); renderVoce(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("stockModal").classList.contains("hidden")) $("stockModal").classList.add("hidden"); });
});
