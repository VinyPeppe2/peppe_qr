/* Leitor QR - Peppe · js/voce.js
 * Modo Você: botões do que você vende; um toque abre o QR Pix em tela cheia.
 * Depende de: base.js, generate.js (makeQr), pix.js (perfil Pix, sendWa), clients.js (newId)
 * Script clássico: compartilha o escopo global com os demais módulos.
 */
"use strict";
PeppeGuard.mod("voce");

let voceBtns = C.cleanVoce(jget("peppe-voce", []));
const VOCE_MAX = 24;   // botões de valor que o dono pode criar
let voceEdit = false, voceCur = null;
let voceMode = jget("peppe-voce-modo", "direct") === "cart" ? "cart" : "direct";   // «direto»: 1 toque = QR; «somar vários»: caixa de supermercado
let voceCart = [];                                                                        // [{ key, label, price, qty }]
let voceMulti = 1, voceUndo = [], voceFocus = false, voceOptOpen = false;   // voceFocus: «modo maquininha» (tela cheia) do Somar vários
                                                        // «×N» do próximo toque (como no caixa) e pilha do «desfazer último»
// Ajuste (desconto/acréscimo em %) acompanha o subtotal dos produtos; em R$ fica fixo. Centavos inteiros: sem erro de arredondamento.
function voceAdjFix() { const sub = voceCart.reduce((a, i) => a + (i.adj ? 0 : Math.round(i.price * 100) * i.qty), 0); voceCart.forEach(i => { if (i.adj && i.pct != null) i.price = Math.round(sub * i.pct / 100) / 100; }); }
const voceCartSum = () => { voceAdjFix(); return voceCart.reduce((a, i) => a + Math.round(i.price * 100) * i.qty, 0) / 100; };
function voceCartUndo() { const u = voceUndo.pop(); if (!u) return; const it = voceCart.find(x => x.key === u.key); if (it) it.qty = Math.max(0, it.qty - u.n); voceCart = voceCart.filter(x => x.qty > 0); renderVoce(); }
const voceQtyHidden = () => settings.hideQty !== false;
function voceQtyToggle() { settings.hideQty = !voceQtyHidden(); saveSettings(); if (!voceQtyHidden()) voceMulti = 1; const c = $("setHideQty"); if (c) c.checked = voceQtyHidden(); renderVoce(); }
function voceMultiRender() {
  const box = $("voceMulti"); if (!box) return; if (voceQtyHidden()) voceMulti = 1;
  const items = [];
  if (!voceQtyHidden()) items.push(el("span", { class: "hint", text: "Quantidade do próximo toque:" }), ...[1, 2, 3, 5, 10].map(n => el("button", { type: "button", class: "multi-chip", "aria-pressed": String(voceMulti === n), text: "×" + n, onclick: () => { voceMulti = n; voceMultiRender(); } })));
  if (!voceFocus) { items.push(el("button", { id: "voceQtyToggle", type: "button", class: "multi-chip", text: voceQtyHidden() ? "Mostrar ×N" : "Ocultar ×N", onclick: voceQtyToggle })); items.push(el("button", { id: "voceOptBtn2", type: "button", class: "multi-chip", text: "＋ Opções", onclick: () => { voceOptOpen = !voceOptOpen; renderVoce(); } })); items.push(el("button", { id: "voceFocusBtn", type: "button", class: "multi-chip", text: "⛶ Tela cheia", onclick: () => { voceFocus = true; renderVoce(); } })); }
  box.replaceChildren(...items); box.classList.toggle("hidden", voceMode !== "cart" || !items.length);
  const qb = $("voceFocusQty"); qb.textContent = voceQtyHidden() ? "×N" : "×N ✓"; qb.setAttribute("aria-pressed", String(!voceQtyHidden())); qb.title = voceQtyHidden() ? "Mostrar quantidades (×2, ×3…)" : "Ocultar quantidades";
}
// «Modo simples»: só a aba Você (já no Somar vários, em tela cheia) e, opcionalmente, sem o botão «Direto»
function applySimple() {
  const solo = settings.soloVoce === true, only = solo || settings.hideDirect === true;
  document.body.classList.toggle("solo-voce", solo);
  $("voceModeSeg").classList.toggle("hidden", only);
  if (only && voceMode !== "cart") { voceMode = "cart"; jset("peppe-voce-modo", "cart"); }
  if (solo) { const q = document.querySelector('[data-vtab="quick"]'); if (q && q.getAttribute("aria-selected") !== "true") q.click(); }
}
function voceCartAdd(key, label, price, n) {
  const it = voceCart.find(x => x.key === key);
  if (it) it.qty = Math.max(0, Math.min(99, it.qty + (n || 1))); else voceCart.push({ key, label, price, qty: Math.max(1, Math.min(99, n || 1)) });
  voceCart = voceCart.filter(x => x.qty > 0); if (!voceCart.some(x => !x.adj)) voceCart = []; renderVoce();   // ajuste sozinho não existe: sem produto, some
}
// Opções: desconto/acréscimo como linha da conta (uma só por venda), calculadora e WhatsApp direto
function voceAdjSet(sign, mode, val) {
  const v = Math.abs(Number(val)); if (!(v > 0)) { toast("Digite um valor maior que zero."); return false; }
  if (!voceCart.some(x => !x.adj)) { toast("Some algum produto antes de aplicar desconto ou acréscimo."); return false; }
  const s = sign < 0 ? -1 : 1, nome = s < 0 ? "Desconto" : "Acréscimo", num = String(v).replace(".", ",");
  if (mode === "p" && v > 100) { toast("Percentual acima de 100%."); return false; }
  voceCart = voceCart.filter(x => !x.adj);
  const it = { key: "adj", label: mode === "p" ? nome + " " + num + "%" : nome, price: mode === "p" ? 0 : s * v, qty: 1, adj: true, pct: mode === "p" ? s * v : null };
  voceCart.push(it);
  if (voceCartSum() <= 0) { voceCart = voceCart.filter(x => !x.adj); toast("O desconto não pode zerar a conta."); renderVoce(); return false; }
  voceUndo = []; renderVoce(); return true;
}
let voceWaDigits = "";
function voceWaRecentRender() {
  const box = $("voceWaRecent"), list = Array.isArray(settings.waRecent) ? settings.waRecent : [];
  box.replaceChildren(...list.map(n => el("button", { type: "button", class: "small", text: C.phoneMask(n), onclick: () => { $("voceWaNum").value = C.phoneMask(n); voceWaDigits = n; } })));
}
function voceWaRemember(n) { if (!C.waPhone(n)) return; const l = (Array.isArray(settings.waRecent) ? settings.waRecent : []).filter(x => x !== n); l.unshift(n); settings.waRecent = l.slice(0, 5); saveSettings(); }
function voceCalcShow() {
  const raw = $("voceCalc").value, v = raw ? C.calcExpr(raw) : null;
  $("voceCalcOut").textContent = !raw ? "" : v === null ? "…" : "= " + fmtMoney(v); return v;
}
function voceCartTap(key, label, price) { const n = voceMulti; voceMulti = 1; voceUndo.push({ key, n }); if (voceUndo.length > 50) voceUndo.shift(); voceCartAdd(key, label, price, n); }
function voceCartDesc() { const d = voceCart.map(i => i.qty + "× " + i.label).join(", "); return d.length > 60 ? d.slice(0, 59) + "…" : d; }
function voceCartRender() {
  applySimple(); const box = $("voceCartBox"), on = voceMode === "cart"; if (!on) { voceFocus = false; voceOptOpen = false; } voceMultiRender();
  $("voceOpt").classList.toggle("hidden", !(on && voceOptOpen)); $("voceOptBtn").setAttribute("aria-expanded", String(on && voceOptOpen));
  $("voceQuick").classList.toggle("voce-focus", voceFocus); document.body.classList.toggle("voce-focus-on", voceFocus); $("voceFocusTot").textContent = fmtMoney(voceCartSum());
  $("voceModeDirect").setAttribute("aria-pressed", String(!on)); $("voceModeCart").setAttribute("aria-pressed", String(on));
  $("voceModeHint").textContent = on ? "Toque nos botões para somar (cada toque = 1). Ajuste as quantidades e cobre tudo de uma vez." : "Um toque no botão já mostra o QR Pix do valor.";
  box.classList.toggle("hidden", !on || !voceCart.length); if (!on || !voceCart.length) { box.replaceChildren(); return; }
  box.replaceChildren(el("div", { class: "cart-rows" }, ...voceCart.map(i => i.adj ? el("div", { class: "cart-row cart-adj" },
    el("span", { class: "grow", text: i.label }),
    el("button", { type: "button", "aria-label": "Tirar " + i.label, text: "✕", onclick: () => { voceCart = voceCart.filter(x => !x.adj); renderVoce(); } }),
    el("b", { text: (i.price < 0 ? "−" : "+") + fmtMoney(Math.abs(i.price)) })) : el("div", { class: "cart-row" },
    el("span", { class: "grow", text: i.label + " · " + fmtMoney(i.price) }),
    el("button", { type: "button", "aria-label": "Menos um " + i.label, text: "−", onclick: () => voceCartAdd(i.key, i.label, i.price, -1) }),
    el("b", { text: String(i.qty) }),
    el("button", { type: "button", "aria-label": "Mais um " + i.label, text: "+", onclick: () => voceCartAdd(i.key, i.label, i.price, 1) }),
    el("b", { text: fmtMoney(i.price * i.qty) })))),
    el("div", { class: "cart-total" }, el("span", { text: "Total" }), el("span", { id: "voceCartTotal", text: fmtMoney(voceCartSum()) })),
    el("div", { class: "actions" }, el("button", { id: "voceCartPay", class: "primary", type: "button", text: "Cobrar " + fmtMoney(voceCartSum()), onclick: voceCartPay }), el("button", { id: "voceCartUndo", type: "button", text: "↶ Desfazer último", onclick: voceCartUndo }), el("button", { id: "voceCartClear", type: "button", text: "Limpar", onclick: () => { voceCart = []; voceUndo = []; renderVoce(); } })));
  { const cr = box.querySelector(".cart-rows"); if (cr) cr.scrollTop = cr.scrollHeight; }   // a última linha (ex.: desconto) sempre aparece
}
function voceCartPay() {
  if (!voceCart.length) return;
  if (!(typeof pixProfile !== "undefined" && pixProfile)) { toast(t("voce_need_pix")); voceFocus = false; renderVoce(); go("pix"); return; }
  const tot = voceCartSum(); if (!(tot > 0)) { toast("O total precisa ser maior que zero."); return; }
  if (voceCharge({ desc: voceCartDesc(), items: voceCart.map(i => ({ label: i.label, qty: i.qty, price: i.price })) }, tot)) { voceCart = []; voceUndo = []; renderVoce(); }
}
const saveVoce = () => jset("peppe-voce", voceBtns);

function renderVoce() {
  const grid = $("voceGrid"); grid.replaceChildren();
  const prof = typeof pixProfile !== "undefined" && pixProfile;
  $("voceNeedPix").classList.toggle("hidden", !!prof);
  $("voceBiz").textContent = (settings.biz && settings.biz.name) || "";
  voceBtns.forEach(b => {
    const card = el("button", { class: "voce-btn", type: "button", onclick: () => voceTap(b) },
      el("span", { class: "voce-l", text: b.label }), el("span", { class: "voce-v", text: b.amount ? fmtMoney(b.amount) : t("voce_free") }));
    const inCart = voceCart.find(x => x.key === b.id); if (voceMode === "cart" && inCart) card.append(el("span", { class: "voce-n", text: String(inCart.qty) }));
    if (voceEdit) card.append(el("span", { class: "voce-x", role: "button", "aria-label": t("ch_del"), text: "✕", onclick: e => { e.stopPropagation(); voceBtns = voceBtns.filter(x => x !== b); saveVoce(); renderVoce(); } }));
    grid.append(card);
  });
  if (typeof lojaQuickSell === "function") store.products.filter(p => p.quick && !p.off).slice(0, 24).forEach(p => grid.append(el("button", { class: "voce-btn", type: "button", onclick: () => { if (!voceEdit) lojaQuickSell(p); } },
    prodThumb(p), el("span", { class: "voce-l", text: p.name }), el("span", { class: "voce-v", text: p.price ? fmtMoney(p.price) : t("voce_free") }))));
  if (voceBtns.length < VOCE_MAX) grid.append(el("button", { class: "voce-btn voce-add", type: "button", onclick: () => voceTap({ id: "free", label: t("voce_free_btn"), amount: 0, desc: "" }) },
    el("span", { class: "voce-l", text: "＋" }), el("span", { class: "voce-v", text: t("voce_free_btn") })));
  $("voceEditBtn").textContent = voceEdit ? t("voce_done") : t("voce_edit");
  $("voceForm").classList.toggle("hidden", !voceEdit);
  $("voceEmpty").classList.toggle("hidden", voceBtns.length > 0 || voceEdit);
  voceCartRender();
}
function voceAdd() {
  const label = $("voceLabel").value.replace(/\s+/g, " ").trim(), amount = C.moneyParse($("voceAmount").value);
  if (!label) { toast(t("voce_need_label")); return; }
  if (voceBtns.length >= VOCE_MAX) { toast(t("voce_full")); return; }
  voceBtns.push({ id: newId(), label: label.slice(0, 24), amount: amount || 0, desc: label.slice(0, 60) });
  saveVoce(); $("voceLabel").value = ""; $("voceAmount").value = ""; renderVoce();
}
function voceTap(b) {
  if (voceEdit) return;
  if (voceMode !== "cart" && !(typeof pixProfile !== "undefined" && pixProfile)) { toast(t("voce_need_pix")); go("pix"); return; }   // no «Somar vários» a chave só é exigida na hora de cobrar
  if (!b.amount) { $("voceFreeBox").classList.remove("hidden"); $("voceFreeAmount").value = ""; $("voceFreeAmount").focus(); voceFreeBtn = b; return; }
  if (voceMode === "cart") { voceCartTap(b.id, b.label, b.amount); return; }
  voceCharge(b, b.amount);
}
let voceFreeBtn = null;
function voceCharge(b, amount) {
  const before = charges.length ? charges[0].id : "";
  $("pixAmount").value = C.moneyMask(String(Math.round(amount * 100))); $("pixDesc").value = b.desc || ""; $("pixPhone").value = voceWaDigits ? C.phoneMask(voceWaDigits) : "";
  $("pixClient").value = ""; $("pixNewClient").classList.add("hidden");
  $("makePix").click();
  const made = charges.length && charges[0].id !== before ? charges[0] : null;
  if (!made) { if (!$("voceModal") || $("voceModal").classList.contains("hidden")) toast(t("voce_fail")); return false; }
  // Venda para o caixa do servidor (bingo/festa): itens × quantidade; o pagamento chega depois (rodada_paga). Só quando o aparelho está ligado ao servidor.
  try {
    made.rodada = (b.items || [{ label: b.label || b.desc || "Venda", qty: 1, price: amount }]).map(i => ({ label: String(i.label || "").slice(0, 24), qty: Math.max(1, i.qty | 0), price: Number(i.price) || 0 })).slice(0, 24);
    if (typeof syncEmit === "function") syncEmit("rodada", { chargeId: made.id, code: made.code || "", total: made.amount, items: made.rodada, seller: (typeof sellerName === "function" ? sellerName() : "") });
  } catch (e) { PeppeGuard.log("voce:rodada", e); }
  voceCur = made; $("voceFreeBox").classList.add("hidden");
  openVoceQr(made);
  if (voceWaDigits && C.waPhone(voceWaDigits)) {   // «＋ Opções»: o cliente não está nos contatos → abre a mensagem já para o número digitado
    const num = voceWaDigits; voceWaRemember(num); voceWaDigits = ""; $("voceWaNum").value = ""; voceWaRecentRender();
    try { showWaPreview({ phone: num, text: waText(made) }); } catch (e) { PeppeGuard.log("voce:wa", e); }
  }
  return true;
}
function openVoceQr(c) {
  $("voceQrBiz").textContent = (settings.biz && settings.biz.name) || "";
  $("voceQrAmt").textContent = fmtMoney(c.amount);
  $("voceQrDesc").textContent = [c.code, c.desc].filter(Boolean).join(" · ");
  $("voceQrTo").textContent = t("voce_to", { n: c.name || "" });
  $("voceQrValid").textContent = c.expiresAt ? t("pix_valid_until", { u: fmtDateTime(c.expiresAt) }) : "";
  try { makeQr(c.payload, $("voceQr"), 280, "M", "#000000", "#ffffff"); } catch (e) { PeppeGuard.log("voce:qr", e); }
  $("voceQrPaid").textContent = c.received ? t("voce_paid_done") : t("voce_mark_paid");
  $("voceQrPaid").disabled = !!c.received; $("voceQrNote").textContent = ((typeof DEMO !== "undefined" && DEMO) ? t("demo_qr") + " " : "") + (c.received ? "" : t("voce_manual_note"));
  $("voceModal").classList.remove("hidden"); $("voceQrClose").focus();
}
function closeVoceQr() { $("voceModal").classList.add("hidden"); voceCur = null; }
function voceMarkPaid() {
  const c = voceCur; if (!c || c.received) return;
  c.received = true; c.receivedAt = new Date().toISOString(); c.dirty = true; saveCharges(); renderCharges();
  if (typeof renderClosing === "function") renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  if (typeof afterReceived === "function") afterReceived(c, "voce");
  say(t("voce_say_paid", { v: fmtMoney(c.amount) })); openVoceQr(c);
}
PeppeGuard.step("voce#1", () => {
  $("voceEditBtn").onclick = () => { voceEdit = !voceEdit; renderVoce(); };
  ["voceAmount", "voceFreeAmount"].forEach(id => { $(id).oninput = () => { const m = C.moneyMask($(id).value); if (m !== $(id).value) $(id).value = m; }; });
  $("voceAddBtn").onclick = voceAdd;
  const setMode = m => { voceMode = m; voceFocus = m === "cart" && settings.cartFocus !== false; jset("peppe-voce-modo", m); renderVoce(); };
  $("voceModeDirect").onclick = () => setMode("direct");
  $("voceFocusQty").onclick = voceQtyToggle;
  const optToggle = () => { voceOptOpen = !voceOptOpen; renderVoce(); }; $("voceOptBtn").onclick = optToggle;
  $("voceWaNum").oninput = e => { const d = e.target.value.replace(/\D/g, ""); voceWaDigits = d; e.target.value = C.phoneMask(d); };
  $("voceWaClear").onclick = () => { voceWaDigits = ""; $("voceWaNum").value = ""; };
  document.querySelectorAll("[data-adj]").forEach(b => b.onclick = () => { const p = Number(b.dataset.adj); voceAdjSet(p, "p", Math.abs(p)); });
  document.querySelectorAll("[data-adjc]").forEach(b => b.onclick = () => { const [s, m] = b.dataset.adjc; const raw = Number(String($("voceAdjVal").value).replace(/[^\d,.]/g, "").replace(",", ".")); if (voceAdjSet(s === "-" ? -1 : 1, m, raw)) $("voceAdjVal").value = ""; });
  $("voceAdjOff").onclick = () => { voceCart = voceCart.filter(x => !x.adj); renderVoce(); };
  document.querySelectorAll(".ck[data-k]").forEach(b => b.onclick = () => { const k = b.dataset.k, inp = $("voceCalc"); if (k === "C") inp.value = ""; else if (k === "⌫") inp.value = inp.value.slice(0, -1); else if (inp.value.length < 60) inp.value += k; voceCalcShow(); });
  $("voceCalcEq").onclick = () => { const v = voceCalcShow(); if (v === null) { toast("Conta inválida."); return; } $("voceCalc").value = String(v).replace(".", ","); voceCalcShow(); };
  $("voceCalcUse").onclick = () => { const v = voceCalcShow(); if (v === null || !(v > 0)) { toast("Faça uma conta com resultado maior que zero."); return; } voceCartAdd("calc" + Date.now(), "Valor calculado", v, 1); $("voceCalc").value = ""; voceCalcShow(); };
  voceWaRecentRender();
  $("voceFocusExit").onclick = () => { voceFocus = false; renderVoce(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && voceFocus && $("previewModal").classList.contains("hidden") && !document.querySelector(".modal:not(.hidden)")) { voceFocus = false; renderVoce(); } });
  $("voceModeCart").onclick = () => setMode("cart");
  $("voceFreeGo").onclick = () => { const a = C.moneyParse($("voceFreeAmount").value); if (!a) { toast(t("pix_need_amount")); return; }
    if (voceMode === "cart") { voceCartAdd("free-" + Date.now(), voceFreeBtn && voceFreeBtn.id !== "free" ? voceFreeBtn.label : "Outro valor", a, 1); $("voceFreeBox").classList.add("hidden"); return; } voceCharge(voceFreeBtn || { desc: "" }, a); };
  $("voceQrClose").onclick = closeVoceQr;
  $("voceModal").addEventListener("click", e => { if (e.target === $("voceModal")) closeVoceQr(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("voceModal").classList.contains("hidden")) closeVoceQr(); });
  $("voceQrPaid").onclick = voceMarkPaid;
  $("voceQrProof").onclick = () => { if (voceCur && typeof proofPick === "function") proofPick(voceCur, false); };
  $("voceQrCam").onclick = () => { if (voceCur && typeof proofPick === "function") proofPick(voceCur, true); };
  $("voceQrWa").onclick = () => { if (voceCur && typeof sendWa === "function") sendWa(voceCur); };
  $("voceStart").checked = !!settings.voceStart;
  $("voceStart").onchange = () => { settings.voceStart = $("voceStart").checked; saveSettings(); };
  renderVoce();
  if (settings.voceStart) setTimeout(() => { if (typeof go === "function") go("voce"); }, 0);
});
