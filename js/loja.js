/* Leitor QR - Peppe · js/loja.js
 * Modo Você ampliado: produtos, estoque, venda com carrinho e resumo (cards + gráficos), sem sair da tela.
 * Depende de: base.js, voce.js (voceCharge, voceCur), clients.js (newId), caixa/pix (charges, pixProfile)
 * Script clássico: compartilha o escopo global com os demais módulos.
 */
"use strict";
PeppeGuard.mod("loja");

let storeKey = "peppe-store", store = C.cleanStore(jget(storeKey, null)), lojaTabNow = "quick", lojaGroup = "";
const cart = new Map(), saveStore = () => jset(storeKey, store), LOJA_IDS = { quick: "voceQuick", sell: "lojaSell", prod: "lojaProd", stock: "lojaStock", sum: "lojaSum", conf: "lojaConf", tab: "lojaTab", contas: "lojaContas", dre: "lojaDre" };
const ljReceived = () => new Set([...(typeof charges !== "undefined" ? charges : []).filter(c => c.received).map(c => c.id), ...store.paid]);
const emit = (kind, payload) => { if (typeof syncEmit === "function") syncEmit(kind, payload); };
// Conectado ao servidor: cada setor usa o seu próprio armazém local (os dados avulsos de antes ficam intocados)
function lojaUseStore(key) { storeKey = key; store = C.cleanStore(jget(key, null)); cart.clear(); lojaRender(); }
const ljNum = id => Math.floor(Number($(id).value));

function lojaTab(tab) {
  lojaTabNow = LOJA_IDS[tab] ? tab : "quick";
  document.querySelectorAll("[data-vtab]").forEach(b => b.setAttribute("aria-selected", b.dataset.vtab === lojaTabNow ? "true" : "false"));
  Object.entries(LOJA_IDS).forEach(([k, id]) => $(id).classList.toggle("hidden", k !== lojaTabNow));
  lojaRender();
}
function lojaRender() { if (typeof renderVoce === "function") renderVoce(); ({ sell: renderSell, prod: renderProd, stock: renderStock, sum: renderSum, conf: renderConf, contas: () => { if (typeof renderContas === "function") renderContas(); }, dre: () => { if (typeof renderDre === "function") renderDre(); }, tab: () => { if (typeof tbRender === "function") tbRender(); } }[lojaTabNow] || (() => {}))(); }
const cartLines = () => [...cart.entries()].map(([pid, qty]) => ({ pid, qty })).filter(l => store.products.some(p => p.id === l.pid));
/* Promoções da Loja (mesma tabela do «Você», item = «lj:id»): preço promocional nas unidades que o limite da promoção permitir; o resto vai a preço cheio. */
function ljPromoPrice(price, pr) { const u = Math.round(price * 100), d = pr.pct > 0 ? Math.round(u * pr.pct / 100) : Math.min(u, Math.round((pr.off || 0) * 100)); return Math.max(0, u - d) / 100; }
function ljPlan(lines) {
  const left = {}, out = [], now = new Date();
  (lines || cartLines()).forEach(l => {
    const p = store.products.find(x => x.id === l.pid); if (!p) return;
    const pr = typeof promoFor === "function" && !p.off ? promoFor("lj:" + p.id, now) : null, unit = pr ? ljPromoPrice(p.price, pr) : p.price;
    if (!pr || !(unit < p.price)) { out.push({ pid: p.id, qty: l.qty, price: p.price }); return; }
    if (!(pr.id in left)) left[pr.id] = typeof promoAvail === "function" ? promoAvail(pr) : Infinity;
    const u = Math.min(l.qty, left[pr.id]); left[pr.id] -= u;
    if (u > 0) out.push({ pid: p.id, qty: u, price: unit, promo: pr.id });
    if (l.qty - u > 0) out.push({ pid: p.id, qty: l.qty - u, price: p.price, cut: pr });
  });
  return out;
}
const cartTotal = () => Math.round(ljPlan().reduce((s, i) => s + i.qty * i.price, 0) * 100) / 100;

/* ---------- Vender ---------- */
function ljAddCart(p) { if (p.off) { toast(t("lj_paused_tap", { n: p.name })); return false; } cart.set(p.id, (cart.get(p.id) || 0) + 1); return true; }
/* Pausar/reativar: produto esgotado ou rodada que não está rolando some da venda (fica cinza), mas o estoque e o histórico continuam. */
function ljPause(list, off) {
  const ch = list.filter(p => !!p.off !== !!off); if (!ch.length) return;
  ch.forEach(p => { p.off = !!off; if (off) cart.delete(p.id); }); saveStore(); ch.forEach(p => emit("product_set", { product: p }));
  toast(t(off ? "lj_paused_ok" : "lj_resumed_ok", { n: ch.length === 1 ? ch[0].name : ch.length + " itens" })); lojaRender();
}
// Cadastro rápido ao bipar um código que o app ainda não conhece
async function ljLearnCode(code) {
  const name = ((await uiPrompt(t("lj_new_code") + " (" + code + ")")) || "").replace(/\s+/g, " ").trim(); if (!name) return null;
  if (store.products.length >= 200) { toast(t("lj_p_full")); return null; }
  const price = C.moneyParse((await uiPrompt(t("lj_new_price"), "", { inputmode: "decimal", mask: C.moneyMask })) || "") || 0;
  const p = C.cleanStore({ products: [{ id: newId(), name, price, code }] }).products[0]; if (!p) return null;
  store.products.push(p); saveStore(); emit("product_set", { product: p }); toast(t("lj_new_saved", { n: p.name })); return p;
}
// Cadastra um produto vindo de fora (consulta da florzinha): pergunta só o preço; recusa código repetido
async function lojaCreateProduct(name, code) {
  if (store.products.length >= 200) { toast(t("lj_p_full")); return null; }
  if (code && store.products.some(x => x.code === code)) { toast(t("lj_code_dup")); return null; }
  const price = C.moneyParse((await uiPrompt(t("lj_new_price") + " — " + name, "", { inputmode: "decimal", mask: C.moneyMask })) || "") || 0;
  const p = C.cleanStore({ products: [{ id: newId(), name, price, code: code || "" }] }).products[0]; if (!p) return null;
  store.products.push(p); saveStore(); emit("product_set", { product: p }); toast(t("lj_new_saved", { n: p.name })); renderSell(); return p;
}
const ljIsCode = q => /^\d{8,14}$/.test(q.replace(/\s+/g, ""));
async function ljSearchPick(q, onPick) {
  const hit = C.fuzzyFind(store.products, q, 1)[0];
  if (hit) { onPick(hit); return true; }
  if (ljIsCode(q)) { const p = await ljLearnCode(q.replace(/\s+/g, "")); if (p) { onPick(p); return true; } }
  toast(t("lj_no_found")); return false;
}
function renderSell() {
  const sq = $("ljSearch").value.trim();
  $("lojaNeedProd").classList.toggle("hidden", store.products.length > 0);
  const bal = C.storeBalances(store), groups = [...new Set(store.products.map(p => p.group || ""))].sort();
  if (lojaGroup && !groups.includes(lojaGroup)) lojaGroup = "";
  $("lojaGroups").replaceChildren(...(groups.length > 1 && !sq ? [["", t("lj_all_groups")]].concat(groups.map(g => [g, g || t("lj_no_group")])) : []).map(([g, label]) =>
    el("button", { type: "button", role: "tab", "aria-selected": lojaGroup === g ? "true" : "false", class: "tab" + (lojaGroup === g ? " on" : ""), text: label, onclick: () => { lojaGroup = g; renderSell(); } })));
  $("ljSearchClear").classList.toggle("hidden", !sq);
  const grid = $("lojaGrid"); grid.replaceChildren();
  const shown = sq ? C.fuzzyFind(store.products, sq, 60) : store.products.filter(p => !lojaGroup || p.group === lojaGroup);
  $("ljSearchInfo").textContent = sq ? (shown.length ? t("lj_found_n", { n: shown.length }) : "") : "";
  if (sq && !shown.length) grid.append(el("p", { class: "hint", text: t("lj_no_found") }));
  shown.forEach((p, i) => {
    const b = bal[p.id], low = b <= p.min && p.min > 0 || b < 0;
    grid.append(el("button", { class: "voce-btn" + (sq && i === 0 ? " voce-first" : "") + (p.off ? " is-off" : ""), type: "button", onclick: async () => { if (p.off) { if (await uiConfirm(t("lj_resume_q", { n: p.name }))) ljPause([p], false); return; } ljAddCart(p); if (sq) { $("ljSearch").value = ""; renderSell(); $("ljSearch").focus(); } else renderSell(); } },
      prodThumb(p), el("span", { class: "voce-l", text: (p.off ? "⏸ " : "") + p.name }), el("span", { class: "voce-v", text: p.off ? t("lj_paused") : (() => { const u = ljPlan([{ pid: p.id, qty: 1 }])[0]; return u && u.promo ? "🏷 " + fmtMoney(u.price) : fmtMoney(p.price); })() }),
      el("span", { class: "hint" + (low ? " loja-low" : ""), text: t("lj_balance") + " " + b + (cart.get(p.id) ? " · 🛒 " + cart.get(p.id) : "") })));
  });
  const box = $("lojaCart"); box.replaceChildren();
  const lines = cartLines();
  if (!lines.length) box.append(el("p", { class: "hint", text: t("lj_cart_empty") }));
  const plan = ljPlan(lines);
  lines.forEach(l => {
    const p = store.products.find(x => x.id === l.pid);
    box.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: p.name }),
      el("button", { class: "small", type: "button", "aria-label": "−", text: "−", onclick: () => { if (l.qty <= 1) cart.delete(l.pid); else cart.set(l.pid, l.qty - 1); renderSell(); } }),
      el("b", { text: String(l.qty) }),
      el("button", { class: "small", type: "button", "aria-label": "+", text: "+", onclick: () => { cart.set(l.pid, l.qty + 1); renderSell(); } }),
      el("span", { text: fmtMoney(plan.filter(i => i.pid === l.pid).reduce((s, i) => s + i.qty * i.price, 0)) + (plan.some(i => i.pid === l.pid && i.promo) ? " 🏷" : "") }),
      el("button", { class: "small", type: "button", "aria-label": t("ch_del"), text: "✕", onclick: () => { cart.delete(l.pid); renderSell(); } })));
  });
  for (const pr of [...new Map(plan.filter(i => i.cut).map(i => [i.cut.id, i.cut])).values()]) {   // aviso na hora: a promoção não cobre tudo (limite / reserva)
    const units = plan.filter(i => i.promo === pr.id).reduce((s, i) => s + i.qty, 0), rest = plan.filter(i => i.cut && i.cut.id === pr.id).reduce((s, i) => s + i.qty, 0), left = promoQty(pr) - promoCap(pr), label = stockLabel(pr.key).replace("🛍 ", "");
    const row = el("div", { class: "hint loja-cut", role: "status" }, el("span", { text: "⚠️ " + t("lj_cut_note", { n: label, a: String(units), r: String(rest) }) + " " }));
    if (!pr.release && left > 0) row.append(el("button", { class: "small", type: "button", text: t("lj_cut_release", { l: String(left) }), onclick: async () => {
      if (!(await uiConfirm(t("pm_cap_ask", { n: label, a: String(units), w: String(units + rest), r: String(rest), l: String(left), p: String(promoReserve()) }), { ok: t("stk_reserve_ok"), cancel: t("stk_reserve_no") }))) return;
      pr.release = true; savePromos(); if (typeof auditLog === "function") auditLog("promo_release", { id: pr.id }, label.slice(0, 40)); renderSell();
    } }));
    box.append(row);
  }
  $("lojaTotal").textContent = fmtMoney(cartTotal());
  $("lojaFinish").disabled = !lines.length;
}
async function lojaFinish() {
  let lines = cartLines(), plan = ljPlan(lines); if (!lines.length) return;
  for (const pr of [...new Map(plan.filter(i => i.cut).map(i => [i.cut.id, i.cut])).values()]) {   // o limite (80% até você liberar) não cobre tudo: pergunta antes de cobrar
    const units = plan.filter(i => i.promo === pr.id).reduce((s, i) => s + i.qty, 0), rest = plan.filter(i => i.cut && i.cut.id === pr.id).reduce((s, i) => s + i.qty, 0), left = promoQty(pr) - promoCap(pr), label = stockLabel(pr.key).replace("🛍 ", "");
    if (!pr.release && left > 0) {
      if (await uiConfirm(t("pm_cap_ask", { n: label, a: String(units), w: String(units + rest), r: String(rest), l: String(left), p: String(promoReserve()) }), { ok: t("stk_reserve_ok"), cancel: t("stk_reserve_no") })) { pr.release = true; savePromos(); if (typeof auditLog === "function") auditLog("promo_release", { id: pr.id }, label.slice(0, 40)); }
    }
  }
  plan = ljPlan(lines); const method = $("lojaMethod").value, total = Math.round(plan.reduce((s, i) => s + i.qty * i.price, 0) * 100) / 100;
  let chargeId = "";
  if (method === "pix") {
    if (!(total > 0)) { toast(t("lj_need_total")); return; }
    if (!(typeof pixProfile !== "undefined" && pixProfile)) { pixSetupOpen(); return; }
    const desc = C.storeCartDesc(lines.map(l => ({ qty: l.qty, name: store.products.find(p => p.id === l.pid).name })));
    voceCharge({ desc }, total);                       // abre o QR em tela cheia
    if (!voceCur) return; chargeId = voceCur.id;
  }
  const r = C.storeSell(store, plan.map(i => ({ pid: i.pid, qty: i.qty, price: i.price, promo: i.promo })), method, new Date(), chargeId); if (!r) return;
  saveStore(); emit("sale", { sale: r.sale, moves: r.moves }); cart.clear();
  toast(t("lj_sold_ok", { v: fmtMoney(r.sale.total) }) + (r.negative.length ? " " + t("lj_neg", { n: r.negative.map(x => x.name).join(", ") }) : ""));
  if (typeof say === "function" && method !== "pix") say(t("voce_say_paid", { v: fmtMoney(r.sale.total) }));
  renderSell();
}

/* ---------- Produtos ---------- */
function renderProd() {
  $("ljGroupList").replaceChildren(...[...new Set(store.products.map(p => p.group).filter(Boolean))].map(g => el("option", { value: g })));
  const box = $("lojaProdList"); box.replaceChildren();
  const gp = $("lojaGroupPause"); if (gp) { gp.replaceChildren(); const gs = [...new Set(store.products.map(p => p.group).filter(Boolean))];
    if (gs.length) gp.append(el("small", { class: "hint", text: t("lj_group_pause") })); gs.forEach(g => { const L = store.products.filter(p => p.group === g), allOff = L.every(p => p.off);
      gp.append(el("button", { class: "small", type: "button", text: (allOff ? "▶ " : "⏸ ") + g, "aria-label": (allOff ? t("lj_resume") : t("lj_pause")) + " " + g, onclick: () => ljPause(L, !allOff) })); }); }
  const semCusto = store.products.filter(x => !(x.cost > 0) && !x.off);
  if (semCusto.length) box.append(el("div", { id: "ljSemCusto", class: "card-sub" }, el("span", { class: "hint", text: semCusto.length + " produto(s) sem custo: sem ele o lucro deles não é calculado (o DRE usa o custo para saber quanto sobra de cada venda)." }), el("button", { class: "small primary", type: "button", id: "ljSemCustoBtn", text: "Preencher custos", onclick: ljCustosEmFalta })));
  store.products.forEach(p => box.append(el("div", { class: "loja-row" + (p.off ? " is-off" : "") }, prodThumb(p), el("span", { class: "grow" }, (p.off ? "⏸ " : "") + p.name + (p.group ? " · " + p.group : ""), (p.cost || p.ncm) ? el("small", { class: p.cost && p.price && p.price < p.cost ? "bad-line" : "hint", style: "display:block", text: [p.cost ? "custo " + fmtMoney(p.cost) + (p.price && p.cost ? " · margem " + Math.round((p.price / p.cost - 1) * 100) + "%" : "") : "", p.ncm ? "NCM " + p.ncm : ""].filter(Boolean).join(" · ") + (p.cost && p.price && p.price < p.cost ? " ⚠ abaixo do custo" : "") }) : null), el("b", { text: fmtMoney(p.price) }),
    el("button", { class: "small", type: "button", text: p.off ? "▶" : "⏸", "aria-label": p.off ? t("lj_resume") : t("lj_pause"), "aria-pressed": p.off ? "true" : "false", onclick: () => ljPause([p], !p.off) }),
    el("button", { class: "small", type: "button", text: "📷", "aria-label": t("lj_p_photo"), onclick: () => ljPhotoFor(p) }),
    el("button", { class: "small", type: "button", text: p.quick ? "⚡" : "☆", "aria-label": t("lj_p_quick"), "aria-pressed": p.quick ? "true" : "false", onclick: () => { p.quick = !p.quick; saveStore(); emit("product_set", { product: p }); toast(t(p.quick ? "lj_quick_on" : "lj_quick_off")); renderProd(); if (typeof renderVoce === "function") renderVoce(); } }),
    el("button", { class: "small", type: "button", text: "✏️", "aria-label": t("lj_p_price_edit"), onclick: async () => { const v = C.moneyParse((await uiPrompt(t("lj_p_price_edit"), String(p.price).replace(".", ","), { inputmode: "decimal", mask: C.moneyMask })) || ""); if (v > 0) { p.price = v; saveStore(); emit("product_set", { product: p }); renderProd(); } } }),
    el("button", { class: "small", type: "button", text: "💲", "aria-label": "Custo do produto", title: "Custo (quanto você paga por unidade)", onclick: () => ljCusto(p) }),
    el("button", { class: "small", type: "button", text: "✕", "aria-label": t("ch_del"), onclick: async () => { if (!(await uiConfirm(t("lj_p_del"), { danger: true }))) return; store.products = store.products.filter(x => x !== p); cart.delete(p.id); saveStore(); emit("product_del", { id: p.id }); renderProd(); } }))));
}
/* Custo por unidade: base do lucro no DRE. Vendas novas guardam o custo da hora da venda (se o custo mudar depois, o passado não muda). */
async function ljCusto(p, lote) {
  const v = await uiPrompt("Custo de «" + p.name + "» por unidade (o que você paga). Deixe vazio para tirar:", p.cost ? String(p.cost).replace(".", ",") : "", { inputmode: "decimal", mask: C.moneyMask });
  if (v === null || v === undefined) return false; const n = C.moneyParse(v || "") || 0;
  p.cost = Number(n) || 0; saveStore(); emit("product_set", { product: p }); if (!lote) renderProd(); return true;
}
async function ljCustosEmFalta() { for (const p of store.products.filter(x => !(x.cost > 0) && !x.off)) { if (!(await ljCusto(p, true))) break; } renderProd(); }
let ljNewImg = "";
function ljSetNewImg(d) { ljNewImg = d || ""; const pv = $("ljImgPrev"); pv.replaceChildren(); if (ljNewImg) pv.append(el("img", { class: "pt-img", src: ljNewImg, alt: "" })); $("ljImgClear").classList.toggle("hidden", !ljNewImg); }
async function ljPickImg(file) { if (!file) return ""; try { const d = await imgToThumb(file); if (!d) toast(t("lj_p_photo_big")); return d; } catch { toast(t("lj_p_photo_bad")); return ""; } }
function ljPhotoFor(p) {
  const inp = el("input", { type: "file", accept: "image/*", class: "hidden" });
  inp.onchange = async () => { const d = await ljPickImg(inp.files[0]); if (d) { p.img = d; saveStore(); emit("product_set", { product: p }); renderProd(); renderSell(); if (typeof renderVoce === "function") renderVoce(); toast(t("lj_p_photo_ok")); } };
  document.body.append(inp); inp.click(); setTimeout(() => inp.remove(), 60000);
}
function lojaAddProd() {
  const name = $("ljName").value.replace(/\s+/g, " ").trim(); if (!name) { toast(t("lj_need_name")); return; }
  if (store.products.length >= 200) { toast(t("lj_p_full")); return; }
  const p = { id: newId(), name: name.slice(0, 40), price: C.moneyParse($("ljPrice").value) || 0, cost: C.moneyParse($("ljCost").value) || 0, group: $("ljGroup").value.replace(/\s+/g, " ").trim().slice(0, 24), min: Math.max(0, ljNum("ljMin") || 0), quick: $("ljQuick").checked, alias: $("ljAlias").value.replace(/\s+/g, " ").trim(), code: $("ljCode").value, icon: $("ljIcon").value.trim(), img: ljNewImg };
  const cl = C.cleanStore({ products: [p] }).products[0]; p.code = cl.code; p.cost = cl.cost; p.icon = cl.icon; p.img = cl.img;
  if (p.code && store.products.some(x => x.code === p.code)) { toast(t("lj_code_dup")); return; }
  store.products.push(p); emit("product_set", { product: p }); const q0 = ljNum("ljQty0"); if (q0 > 0) { const mv = C.storeStockIn(store, p.id, q0, new Date()); if (mv) emit("stock_in", { move: mv }); }
  saveStore(); ["ljName", "ljPrice", "ljCost", "ljCode", "ljAlias", "ljIcon"].forEach(id => { $(id).value = ""; }); ljSetNewImg(""); $("ljQuick").checked = false; if (typeof renderVoce === "function") renderVoce(); $("ljQty0").value = "0"; renderProd(); $("ljName").focus();
}

/* ---------- Estoque ---------- */
function renderStock() {
  const bal = C.storeBalances(store), box = $("lojaStockList"); box.replaceChildren();
  if (!store.products.length) box.append(el("p", { class: "hint", text: t("lj_need_prod") }));
  const sq = $("ljStockSearch").value.trim(), list = sq ? C.fuzzyFind(store.products, sq, 30) : store.products;
  list.forEach(p => {
    const b = bal[p.id], inp = el("input", { type: "number", min: "0", step: "1", inputmode: "numeric", "aria-label": p.name });
    box.append(el("div", { class: "loja-row" + (p.off ? " is-off" : "") }, el("span", { class: "grow", text: (p.off ? "⏸ " : "") + p.name }), el("b", { class: b < 0 ? "loja-neg" : b <= p.min && p.min > 0 ? "loja-low" : "", text: String(b) }), inp,
      el("button", { class: "small", type: "button", text: p.off ? "▶" : "⏸", "aria-label": p.off ? t("lj_resume") : t("lj_pause"), onclick: () => ljPause([p], !p.off) }),
      el("button", { class: "small", type: "button", text: t("lj_in"), onclick: () => { const mv = C.storeStockIn(store, p.id, inp.value, new Date()); if (!mv) { toast(t("lj_qty_bad")); return; } saveStore(); emit("stock_in", { move: mv }); toast(t("lj_stock_in_ok")); renderStock(); } }),
      el("button", { class: "small", type: "button", text: t("lj_count"), onclick: () => { const rc = C.storeCount(store, p.id, inp.value, new Date()); if (rc === null) { toast(t("lj_qty_bad")); return; } saveStore(); if (rc.move) emit("stock_count", { move: rc.move }); toast(t("lj_count_ok", { d: (rc.d > 0 ? "+" : "") + rc.d })); renderStock(); } })));
  });
}

/* ---------- Resumo: cards + gráficos de barra (HTML/CSS, sem biblioteca) ---------- */
function ljRange() { const n = new Date(); return $("ljPeriod").value === "all" ? [null, null] : [new Date(n.getFullYear(), n.getMonth(), n.getDate()), new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999)]; }
function ljBars(box, rows, cls) {
  box.replaceChildren(); const max = Math.max(...rows.map(r => r.v), 0);
  if (!rows.length || !max) { box.append(el("p", { class: "hint", text: t("lj_none") })); return; }
  rows.forEach((r, i) => box.append(el("div", { class: "loja-bar " + (cls ? cls(i) : "") }, el("span", { text: r.label }), el("i", { style: "width:" + Math.max(2, Math.round(r.v / max * 100)) + "%" }), el("span", { text: r.text }))));
}
function renderSum() {
  const [from, to] = ljRange(), rec = ljReceived(), s = C.storeSummary(store, from, to, rec);
  const tiles = [[fmtMoney(s.revenue), t("lj_c_revenue")], [String(s.n), t("lj_c_sales")], [String(s.items), t("lj_c_items")], [fmtMoney(s.ticket), t("lj_c_ticket")], [fmtMoney(s.pending), t("lj_c_pending")], [String(s.voided), t("lj_c_void")]];
  $("ljCards").replaceChildren(...tiles.map(([b, l], i) => el("div", { class: "stat" + (i === 0 ? " hero" : i === 4 && s.pending > 0 ? " warn" : i === 5 ? " mute" : "") }, el("b", { text: b }), el("span", { text: l }))));
  ljBars($("ljChartProd"), s.byProduct.slice(0, 8).map(x => ({ label: x.name, v: x.qty, text: x.qty + " · " + fmtMoney(x.total) })));
  const meth = [["pix", t("lj_m_pix")], ["dinheiro", t("lj_m_cash")], ["cartao", t("lj_m_card")]];
  ljBars($("ljChartMethod"), meth.map(([k, label]) => ({ label, v: s.byMethod[k], text: fmtMoney(s.byMethod[k]) })), i => "m" + i);
  const low = C.storeLow(store); $("ljLow").replaceChildren(...(low.length ? [el("h3", { text: t("lj_low") }), ...low.map(x => el("p", { class: x.balance < 0 ? "loja-neg" : "loja-low", text: x.name + ": " + x.balance + (x.min ? " (min. " + x.min + ")" : "") }))] : []));
  const rows = store.sales.filter(x => { const ts = Date.parse(x.ts); return (!from || ts >= from.getTime()) && (!to || ts <= to.getTime()); }).slice(-10).reverse(), box = $("ljRecent"); box.replaceChildren();
  if (!rows.length) box.append(el("p", { class: "hint", text: t("lj_none") }));
  rows.forEach(x => {
    const pend = !x.void && x.method === "pix" && !rec.has(x.chargeId), st = x.void ? t("lj_voided") : pend ? t("lj_pending_tag") : x.method;
    box.append(el("div", { class: "loja-row sale-row" + (x.void ? " is-void" : "") },
      el("div", { class: "sale-main" }, el("span", { class: "hint", text: new Date(x.ts).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }) }), el("span", { class: "sale-desc", text: C.storeCartDesc(x.items) })),
      el("div", { class: "sale-side" }, el("b", { text: fmtMoney(x.total) }), el("span", { class: "ptag " + (x.void ? "b-void" : pend ? "b-pend" : "b-ok"), text: st }),
        x.void ? null : el("button", { class: "small", type: "button", text: t("lj_void"), onclick: async () => { if (!(await uiConfirm(t("lj_void_ask"), { danger: true, ok: t("lj_void") }))) return; const vv = C.storeVoid(store, x.id, new Date()); if (vv) emit("sale_void", vv); saveStore(); toast(t("lj_void_ok")); renderSum(); } }))));
  });
}

/* ---------- Conferir: vendas × maquininha × extrato × dinheiro ---------- */
let cfMachine = null, cfMachineName = "", cfStmt = null, cfStmtName = "";
function renderConf() {
  const n = new Date(), day = $("cfPeriod").value !== "all";
  const from = day ? new Date(n.getFullYear(), n.getMonth(), n.getDate()) : null, to = day ? new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999) : null;
  const cash = $("cfCash").value.trim() ? C.moneyParse($("cfCash").value) : null;
  $("cfMachineBtn").classList.toggle("loaded", !!cfMachine); $("cfStmtBtn").classList.toggle("loaded", !!cfStmt);
  $("cfFiles").textContent = t("cf_files", { m: cfMachineName || t("cf_none"), s: cfStmtName || t("cf_none") });
  const r = C.reconcileTotals({ store, receivedIds: ljReceived(), from, to, machine: cfMachine, stmt: cfStmt, cashCounted: cash });
  const names = { cartao: t("cf_card"), pix: t("cf_pix"), dinheiro: t("cf_cashl") }, box = $("cfResult"); box.replaceChildren();
  if (r.lines.some(l => l.status !== "sem_dado")) box.append(el("div", { class: "cf-banner " + (r.ok ? "ok" : "bad"), role: "status", text: (r.ok ? "✅ " : "⚠️ ") + t(r.ok ? "cf_all_ok" : "cf_diff_hint") }));
  r.lines.forEach(l => box.append(el("div", { class: "loja-row cf-line cf-" + l.status }, el("span", { class: "grow" }, el("b", { text: names[l.key] }), el("br"), el("span", { class: "hint", text: t("cf_exp") + " " + fmtMoney(l.expected) + (l.actual === null ? "" : " · " + t("cf_act") + " " + fmtMoney(l.actual)) })),
    pill(l.status === "ok" ? "ok" : l.status === "sem_dado" ? "warn" : "bad", l.status === "ok" ? t("cf_ok") : l.status === "sem_dado" ? t("cf_nodata") : t(l.status === "sobra" ? "cf_over" : "cf_under", { v: fmtMoney(Math.abs(l.diff)) })))));
  r.alerts.forEach(a => box.append(el("p", { class: "hint loja-low", text: "• " + t("cf_a_" + a.code, { n: a.n, v: fmtMoney(a.total || 0) }) })));
  const tb = $("cfTerm"); tb.replaceChildren();
  if (r.machine && Object.keys(r.machine.byTerminal).length) tb.append(el("h3", { text: t("cf_term") }), ...Object.entries(r.machine.byTerminal).map(([k, v]) => el("div", { class: "loja-row" }, el("span", { class: "grow", text: k }), el("b", { text: fmtMoney(v) }))));
}
async function cfLoad(kind, file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { toast(t("st_too_big")); return; }
  let text = ""; try { text = await stmtRead(file); } catch (e) { PeppeGuard.log("loja:cf", e); }
  if (kind === "machine") { const m = C.parseMachineReport(text); if (!m) { toast(t("cf_bad_machine")); return; } cfMachine = m; cfMachineName = file.name.slice(0, 40); }
  else { const p = C.parseStatement(text); if (!p.entries.length) { toast(t("cf_bad_stmt")); return; } cfStmt = p.entries; cfStmtName = file.name.slice(0, 40); }
  renderConf();
}
function lojaCsv() {
  const rec = ljReceived(), rows = [t("lj_csv_head").split(";")].concat(store.sales.map(x => [x.ts, C.storeCartDesc(x.items), x.method, x.total, x.void ? t("lj_voided") : x.method === "pix" && !rec.has(x.chargeId) ? t("lj_pending_tag") : "ok"]));
  downloadBlob(new Blob(["﻿" + C.toCsv(rows)], { type: "text/csv;charset=utf-8" }), "vendas-leitor-qr-peppe-" + stamp() + ".csv");
}

PeppeGuard.step("loja#1", () => {
  document.querySelectorAll("[data-vtab]").forEach(b => { b.onclick = () => lojaTab(b.dataset.vtab); });
  $("lojaFinish").onclick = lojaFinish; $("lojaClear").onclick = () => { cart.clear(); renderSell(); };
  $("ljAdd").onclick = lojaAddProd; $("ljPrice").oninput = () => { const m = C.moneyMask($("ljPrice").value); if (m !== $("ljPrice").value) $("ljPrice").value = m; };
  $("ljPeriod").onchange = renderSum; $("ljCsv").onclick = lojaCsv;
  $("cfPeriod").onchange = renderConf; $("cfCash").oninput = () => { const m = C.moneyMask($("cfCash").value); if (m !== $("cfCash").value) $("cfCash").value = m; renderConf(); };
  $("cfMachineBtn").onclick = () => $("cfMachineFile").click(); $("cfStmtBtn").onclick = () => $("cfStmtFile").click();
  [["cfMachineFile", "machine"], ["cfStmtFile", "stmt"]].forEach(([id, k]) => { $(id).onchange = () => { const f = $(id).files && $(id).files[0]; $(id).value = ""; cfLoad(k, f); }; });
});

// Botão rápido de um produto: gera o Pix e já baixa 1 unidade (mesma venda, mesmo cálculo da aba Vender)
function lojaQuickSell(p) {
  if (p.off) { toast(t("lj_paused_tap", { n: p.name })); return; }
  if (!(p.price > 0)) { toast(t("lj_need_total")); return; }
  if (!(typeof pixProfile !== "undefined" && pixProfile)) { pixSetupOpen(); return; }
  const plan = ljPlan([{ pid: p.id, qty: 1 }]), tot = plan.reduce((s, i) => s + i.qty * i.price, 0);
  voceCharge({ desc: p.name }, tot); if (!voceCur) return;
  const r = C.storeSell(store, plan.map(i => ({ pid: i.pid, qty: i.qty, price: i.price, promo: i.promo })), "pix", new Date(), voceCur.id); if (!r) return;
  saveStore(); emit("sale", { sale: r.sale, moves: r.moves }); toast(t("lj_quick_sold", { n: p.name }));
}
PeppeGuard.step("loja#2", () => {
  $("ljSearch").oninput = renderSell;
  $("ljSearchClear").onclick = () => { $("ljSearch").value = ""; renderSell(); $("ljSearch").focus(); };
  $("ljImgFile").onchange = async e => { ljSetNewImg(await ljPickImg(e.target.files[0])); e.target.value = ""; };
  $("ljImgClear").onclick = () => ljSetNewImg("");
  $("ljSearch").onkeydown = async e => { if (e.key !== "Enter") return; e.preventDefault(); const q = $("ljSearch").value.trim(); if (!q) return; if (await ljSearchPick(q, ljAddCart)) { $("ljSearch").value = ""; renderSell(); $("ljSearch").focus(); } };
  $("ljStockSearch").oninput = renderStock;
  $("ljStockSearch").onkeydown = async e => { if (e.key !== "Enter") return; e.preventDefault(); const q = $("ljStockSearch").value.trim(); if (!q) return;
    await ljSearchPick(q, p => { const mv = C.storeStockIn(store, p.id, 1, new Date()); if (mv) { saveStore(); emit("stock_in", { move: mv }); toast(t("lj_stock_in_ok") + " · " + p.name); } }); $("ljStockSearch").value = ""; renderStock(); $("ljStockSearch").focus(); };
  if (typeof renderVoce === "function") renderVoce();
});
