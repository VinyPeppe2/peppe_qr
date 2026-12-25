/* Leitor QR - Peppe · js/modocaixa.js
 * Modo caixa: na tela «Ler códigos», cada leitura de PRODUTO entra na conta (o mesmo carrinho da aba Vender).
 *  - código conhecido → soma 1 no carrinho (voz diz o nome); desconhecido → abre o cadastro de produto e, ao salvar, já entra na conta;
 *  - painel com a conta, +/−/✕ e os 3 botões de cobrança (Dinheiro com troco · Cartão · Pix com QR e cronômetro), que reusam lojaFinish();
 *  - ligado, a leitura fica contínua e o Modo lote desliga (um modo por vez). Não é salvo: ao abrir o app volta desligado.
 * Depende de: base.js, loja.js (cart, cartLines, cartTotal, ljAddCart, lojaFinish, renderSell), etiquetas.js (lbFind), cadprod.js (cp, cpOpen), camera.js (feedback)
 */
"use strict";
PeppeGuard.mod("modocaixa");

let cxOn = false;
function cxSet(on) {
  cxOn = !!on; $("cxToggle").checked = cxOn;
  if (cxOn && settings.batchMode) { settings.batchMode = false; saveSettings(); $("batchToggle").checked = false; if (typeof renderBatchBar === "function") renderBatchBar(); }
  if (typeof running !== "undefined" && running && typeof startHints === "function") startHints();
  if (cxOn) toast(t("cx_on"), 4000);
  cxRender();
}
function cxScan(text) {
  if (!$("cpModal").classList.contains("hidden")) return;   // cadastro aberto: não empilha leituras
  const raw = String(text || "").trim(), p = raw ? lbFind(raw) : null;
  if (p) { if (ljAddCart(p)) { if (typeof feedback === "function") feedback(); if (typeof say === "function") say(p.name); } cxRender(); if (typeof renderSell === "function") renderSell(); return; }
  if (typeof CP_CODE !== "undefined" && CP_CODE.test(raw)) { if (typeof feedback === "function") feedback(); cpOpen([raw], true); return; }
  toast(t("cx_not_product"));
}
function cxRender() {
  const box = $("cxPanel"); box.classList.toggle("hidden", !cxOn); $("cxToggleWrap").classList.toggle("on", cxOn);
  if (!cxOn) return; box.replaceChildren();
  const lines = cartLines(), plan = ljPlan(lines), total = cartTotal();
  box.append(el("div", { class: "cx-head" }, el("b", { text: "🧾 " + t("cxm_title") }), el("span", { class: "cx-total", text: fmtMoney(total) })));
  if (!lines.length) box.append(el("p", { class: "hint", text: t("cxm_empty") }));
  lines.forEach(l => {
    const p = store.products.find(x => x.id === l.pid);
    box.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: p.name }),
      el("button", { class: "small", type: "button", "aria-label": "−", text: "−", onclick: () => { if (l.qty <= 1) cart.delete(l.pid); else cart.set(l.pid, l.qty - 1); cxRender(); renderSell(); } }),
      el("b", { text: String(l.qty) }),
      el("button", { class: "small", type: "button", "aria-label": "+", text: "+", onclick: () => { cart.set(l.pid, l.qty + 1); cxRender(); renderSell(); } }),
      el("span", { text: fmtMoney(plan.filter(i => i.pid === l.pid).reduce((s, i) => s + i.qty * i.price, 0)) }),
      el("button", { class: "small", type: "button", "aria-label": t("ch_del"), text: "✕", onclick: () => { cart.delete(l.pid); cxRender(); renderSell(); } })));
  });
  const pay = (m, label) => el("button", { type: "button", class: "primary cx-pay", text: label, disabled: !lines.length, onclick: () => cxPay(m) });
  box.append(el("div", { class: "actions cx-actions" }, pay("dinheiro", "💵 " + t("cx_cash")), pay("cartao", "💳 " + t("cx_card")), pay("pix", "📲 " + t("cx_pix")),
    el("button", { type: "button", text: "🗑 " + t("cx_clear"), disabled: !lines.length, onclick: () => { cart.clear(); cxRender(); renderSell(); } })));
}
let cxBusy = false;
async function cxPay(method) {
  if (cxBusy) return; const lines = cartLines(); if (!lines.length) return; cxBusy = true;
  try {
    const total = cartTotal(); let recv = 0;
    if (method === "dinheiro") {
      const v = await uiPrompt(t("cx_recv", { v: fmtMoney(total) }), "", { inputmode: "decimal", mask: C.moneyMask }); if (v === null || v === undefined) return;
      recv = Number(C.moneyParse(v || "") || 0); if (recv > 0 && recv + 0.0001 < total) { toast(t("cx_recv_low")); return; }
    }
    $("lojaMethod").value = method; await lojaFinish();
    if (!cartLines().length && method === "dinheiro" && recv > total) toast(t("cx_change", { v: fmtMoney(Math.round((recv - total) * 100) / 100) }), 12000);
  } finally { cxBusy = false; cxRender(); }
}
PeppeGuard.step("modocaixa#1", () => { $("cxToggle").onchange = e => cxSet(e.target.checked); cxRender(); });
