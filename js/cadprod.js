/* Leitor QR - Peppe · js/cadprod.js
 * Cadastro de produtos direto do «Lote de leituras»: códigos de produto lidos que o estoque ainda não conhece.
 *  - Cada linha de produto no lote mostra o produto (nome, preço, estoque) ou o botão «Cadastrar produto».
 *  - Faixa no topo do lote: «N produto(s) sem cadastro» → abre o cadastro em sequência (um por vez, com «Pular»).
 *  - A quantidade lida no lote já vem como estoque inicial (a pessoa confere/ajusta). Nada é gravado sem tocar em «Salvar».
 * Depende de: base.js, core.js, loja.js (store, saveStore, emit), etiquetas.js (lbFind), batch.js (batch, renderBatch, batchChanged), audit.js
 */
"use strict";
PeppeGuard.mod("cadprod");

const CP_CODE = /^[\w.-]{1,24}$/;   // mesmo formato aceito no cadastro de produtos (core.cleanStore)
const cp = { queue: [], i: 0, saved: 0, add: false, manual: false };
const cpCodeCount = code => { const it = Object.values(batch.items).find(x => x.value === code); return it ? Math.max(1, it.count || 1) : 1; };
function cpPending() {
  const seen = new Set();
  return C.batchRows(batch, new Date()).filter(C.isProduct).map(r => String(r.item.value)).filter(v => CP_CODE.test(v) && !lbFind(v) && !seen.has(v) && seen.add(v));
}
function cpRowExtra(item) {
  const code = String(item.value), p = CP_CODE.test(code) ? lbFind(code) : null;
  if (p) return el("div", { class: "hint cp-known", text: "📦 " + t("cp_known", { p: p.name, v: fmtMoney(p.price), s: String(C.storeBalances(store)[p.id] ?? 0) }) });
  if (!CP_CODE.test(code)) return el("div", { class: "hint", text: t("cp_badcode") });
  return el("div", { class: "actions" }, el("button", { type: "button", class: "small primary", text: "➕ " + t("cp_row_btn"), onclick: () => cpOpen([code]) }));
}
function cpBar() {
  const box = $("cpBar"); if (!box) return; box.replaceChildren();
  const n = cpPending().length; if (!n) return;
  box.append(el("div", { class: "verdict warn cp-bar" }, el("b", { text: t("cp_bar", { n: String(n) }) }), el("button", { type: "button", class: "small primary", text: "➕ " + t("cp_go"), onclick: () => cpOpen(cpPending()) })));
}
function cpOpen(codes, addToCart) {
  const q = (codes || []).filter(c => CP_CODE.test(c) && !lbFind(c)); if (!q.length) { toast(t("cp_none")); return; }
  cp.queue = q; cp.i = 0; cp.saved = 0; cp.add = !!addToCart; cp.manual = false; $("cpModal").classList.remove("hidden"); cpShow();
}
function cpOpenManual() { cp.queue = [""]; cp.i = 0; cp.saved = 0; cp.add = false; cp.manual = true; $("cpModal").classList.remove("hidden"); cpShow(); }
function cpClose() { $("cpModal").classList.add("hidden"); cp.add = false; if (typeof batchChanged === "function") batchChanged(); if (typeof cxRender === "function") { cxRender(); if (typeof renderSell === "function") renderSell(); } if (typeof tbRender === "function") tbRender(); }
function cpShow() {
  while (cp.i < cp.queue.length && cp.queue[cp.i] && lbFind(cp.queue[cp.i])) cp.i++;   // já cadastrado no meio do caminho (outra aba, sincronização)
  if (cp.i >= cp.queue.length) { if (cp.saved) toast(t("cp_done", { n: String(cp.saved) }), 4000); cpClose(); return; }
  const code = cp.queue[cp.i];
  $("cpProg").textContent = t("cp_prog", { i: String(cp.i + 1), n: String(cp.queue.length) });
  $("cpCode").textContent = code || t("cp_no_code"); $("cpName").value = ""; $("cpPrice").value = ""; $("cpCost").value = ""; $("cpMin").value = ""; $("cpQty").value = code ? String(cpCodeCount(code)) : "0";
  $("cpQtyHint").textContent = code ? t("cp_qty_hint", { n: String(cpCodeCount(code)) }) : t("cp_qty_manual"); $("cpName").focus();
}
function cpSave() {
  const code = cp.queue[cp.i], name = $("cpName").value.replace(/\s+/g, " ").trim();
  if (!name) { toast(t("cp_need_name")); $("cpName").focus(); return; }
  if (store.products.length >= 200) { toast(t("lj_p_full")); return; }
  if (code && lbFind(code)) { toast(t("lj_code_dup")); cp.i++; cpShow(); return; }
  const price = Number(C.moneyParse($("cpPrice").value) || 0), cost = Number(C.moneyParse($("cpCost").value) || 0);
  const min = Math.max(0, Math.floor(Number($("cpMin").value) || 0)), qty = Math.max(0, Math.floor(Number($("cpQty").value) || 0));
  const p = C.cleanStore({ products: [{ id: newId(), name, price, cost, min, code }] }).products[0]; if (!p) { toast(t("cp_need_name")); return; }
  store.products.push(p); if (qty > 0) C.storeCount(store, p.id, qty, new Date());
  saveStore(); emit("product_set", { product: p }); if (typeof auditLog === "function") auditLog("prod_new", null, (p.name + " · " + code + " · est " + qty).slice(0, 200));
  if (cp.add && typeof ljAddCart === "function") ljAddCart(p);   // vindo do Modo caixa: o produto novo já entra na conta
  cp.saved++; cp.i++; cpShow();
}
function cpSkip() { cp.i++; cpShow(); }

PeppeGuard.step("cadprod#1", () => {
  if (!$("cpModal")) return;
  $("cpSave").onclick = cpSave; $("cpSkip").onclick = cpSkip; $("cpClose").onclick = cpClose;
  ["cpPrice", "cpCost"].forEach(id => { $(id).oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); }; });
  $("cpModal").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); cpSave(); } else if (e.key === "Escape") cpClose(); });
});
