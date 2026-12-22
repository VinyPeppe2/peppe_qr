/* Leitor QR - Peppe · js/recebimento.js
 * Formas de recebimento além do Pix: 💵 dinheiro (com troco, como no caixa de supermercado) e 💳 cartão (maquininha, com foto do comprovante).
 * Ligadas em Ajustes (padrão: só Pix, nada muda na tela). Os botões aparecem na tela do QR Pix: se o cliente paga no Pix, nada muda;
 * se paga em dinheiro/cartão, o recebimento é registrado ali mesmo (à vista: sem conferência), na mesma lista de pagamentos da venda (c.parts).
 * A foto do comprovante da maquininha fica guardada na venda (mesmo armazenamento das fotos de Vendas).
 * Depende de: base.js, voce.js, vendas.js (svAddFiles, proofs), audit.js
 */
"use strict";
PeppeGuard.mod("recebimento");

const CARD_MODES = ["debito", "credito", "parcelado"];
const rcCents = n => Math.round((Number(n) || 0) * 100);
function rcWords(v) {   // valor para a voz: «doze reais e cinquenta centavos»
  const c = Math.round(v * 100), r = Math.floor(c / 100), ct = c % 100;
  const W = { pt: ["real", "reais", "centavo", "centavos", " e "], en: ["real", "reais", "cent", "cents", " and "], es: ["real", "reales", "centavo", "centavos", " y "] }[lang] || ["real", "reais", "centavo", "centavos", " e "];
  const a = r > 0 || ct === 0 ? r + " " + (r === 1 ? W[0] : W[1]) : "", b = ct > 0 ? ct + " " + (ct === 1 ? W[2] : W[3]) : "";
  return a && b ? a + W[4] + b : a || b;
}
const rcGuide = txt => { if (settings.cashGuide !== false) say(txt, { force: true }); };   // guia falado do recebimento (liga/desliga no próprio quadro)
let rcSayTimer = 0;
let rcCard = { file: null, hash: "" };
let rcCtx = null;   // quando é uma PARTE de conta dividida: { c, i, amount } (senão vale a venda inteira, voceCur)
const rcCur = () => rcCtx ? rcCtx.c : voceCur, rcAmt = () => rcCtx ? rcCtx.amount : (voceCur ? voceCur.amount : 0);
function rcShareOpen(c, i, method) { const s = c.split && c.split.shares[i]; if (!s || s.state === "paid") return; rcCtx = { c, i, amount: s.amount }; if (method === "cartao") rcCardOpen(); else rcCashOpen(); }

function rcRefresh() {   // mostra os botões só se a forma estiver ligada e a venda ainda não foi recebida
  const c = voceCur, box = $("voceQrOther"); if (!box) return;
  const open = !!c && !c.received && !c.cancelled;
  $("voceQrCash").classList.toggle("hidden", !(open && settings.payCash === true));
  $("voceQrCard").classList.toggle("hidden", !(open && settings.payCard === true));
  box.classList.toggle("hidden", !open || (settings.payCash !== true && settings.payCard !== true));
}
function rcFinish(c, msg, spoken) {   // pós-recebimento: avisos, caixa e nuvem
  saveCharges(); if (typeof renderCharges === "function") renderCharges(); if (typeof renderClosing === "function") renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  $("cashModal").classList.add("hidden"); $("cardModal").classList.add("hidden"); if (!rcCtx) closeVoceQr();
  toast(msg, 9000); if (spoken) rcGuide(spoken);
}

/* ---------- 💵 dinheiro com troco ---------- */
function rcCashCalc() {
  const c = rcCur(), total = c ? rcCents(rcAmt()) : 0, given = rcCents(C.moneyParse($("cashGiven").value)), diff = given - total;
  $("cashChange").textContent = diff >= 0 ? t("rc_change", { v: fmtMoney(diff / 100) }) : t("rc_missing", { v: fmtMoney(-diff / 100) });
  $("cashChange").classList.toggle("rc-bad", diff < 0); $("cashOk").disabled = !(given > 0 && diff >= 0);
  return { total, given, diff };
}
function rcCashOpen() {
  const c = rcCur(); if (!c || c.received) return; if (!rcCtx || rcCtx.c !== c) rcCtx = null;
  $("cashTotal").textContent = fmtMoney(rcAmt()); $("cashGiven").value = "";
  const total = rcCents(rcAmt()), notes = [5, 10, 20, 50, 100, 200].filter(n => n * 100 >= total).slice(0, 4);
  $("cashQuick").replaceChildren(el("button", { type: "button", class: "small", text: t("rc_exact"), onclick: () => { $("cashGiven").value = C.moneyMask(String(total)); rcCashCalc(); } }),
    ...notes.map(n => el("button", { type: "button", class: "small", text: fmtMoney(n), onclick: () => { $("cashGiven").value = C.moneyMask(String(n * 100)); rcCashCalc(); } })));
  rcCashCalc(); $("cashModal").classList.remove("hidden"); $("cashGiven").focus();
  $("cashGuideSw").checked = settings.cashGuide !== false; rcGuide(t("rc_say_total", { v: rcWords(rcAmt()) }));
}
function rcCashConfirm() {
  const c = rcCur(); if (!c || c.received) return; const k = rcCashCalc(); if (!(k.given > 0 && k.diff >= 0)) return;
  const ctx = rcCtx;
  if (ctx) {   // parte de conta dividida: fecha só aquela parte
    if (!C.splitPay(c, ctx.i, { method: "dinheiro" })) return; c.split.shares[ctx.i].cash = { given: k.given / 100, change: k.diff / 100 };
    rcFinish(c, t("rc_done_cash", { v: fmtMoney(k.diff / 100) }), t(k.diff > 0 ? "rc_say_done_change" : "rc_say_done_exact", { v: rcWords(k.diff / 100) })); rcCtx = null; spAfterPaid(c, ctx.i, t("rc_audit_cash", { g: fmtMoney(k.given / 100), c: fmtMoney(k.diff / 100) })); return;
  }
  if (!C.payAdd(c, { amount: c.amount, method: "dinheiro" })) return;
  c.cash = { given: k.given / 100, change: k.diff / 100 }; c.dirty = true;
  if (typeof afterReceived === "function") afterReceived(c, "dinheiro"); if (typeof auditLog === "function") auditLog("cash", c, t("rc_audit_cash", { g: fmtMoney(k.given / 100), c: fmtMoney(k.diff / 100) }));
  rcFinish(c, t("rc_done_cash", { v: fmtMoney(k.diff / 100) }), t(k.diff > 0 ? "rc_say_done_change" : "rc_say_done_exact", { v: rcWords(k.diff / 100) }));
}

/* ---------- 💳 cartão (maquininha) + foto do comprovante ---------- */
function rcCardModeSync() { $("cardNWrap").classList.toggle("hidden", $("cardMode").value !== "parcelado"); }
function rcCardOpen() {
  const c = rcCur(); if (!c || c.received) return; if (!rcCtx || rcCtx.c !== c) rcCtx = null;
  rcCard = { file: null, hash: "" }; $("cardTotal").textContent = fmtMoney(rcAmt()); $("cardMode").value = "debito"; $("cardN").value = "2"; $("cardFile").value = ""; $("cardPrev").textContent = t("rc_nophoto"); $("cardPrev").classList.remove("rc-ok");
  rcCardModeSync(); $("cardModal").classList.remove("hidden"); $("cardFileBtn").focus();
}
async function rcCardConfirm() {
  const c = rcCur(); if (!c || c.received) return; const ctx = rcCtx;
  const mode = CARD_MODES.includes($("cardMode").value) ? $("cardMode").value : "debito", n = mode === "parcelado" ? Math.max(2, Math.min(12, parseInt($("cardN").value, 10) || 2)) : 1;
  let semFoto = false;
  if (rcCard.file) {
    if (rcCard.hash && proofs.some(p => p.hash === rcCard.hash && p.chargeId !== c.id) && !(await uiConfirm(t("rc_dupfoto"), { ok: t("rc_dupfoto_ok") }))) return;
    const before = (c.proofIds || []).length, bset = new Set(c.proofIds || []); await svAddFiles(c, [rcCard.file]);
    if (ctx) (c.proofIds || []).filter(id => !bset.has(id)).forEach(id => { const pr = proofs.find(x => x.id === id); if (pr) pr.share = ctx.i; });   // foto do cartão fica marcada com o número da parte
    if (ctx && typeof saveProofs === "function") saveProofs();
    if ((c.proofIds || []).length <= before && !proofs.some(p => p.chargeId === c.id && p.hash && p.hash === rcCard.hash)) return;   // não era imagem/PDF ou passou do limite: o aviso já foi dado
  } else if (settings.cardPhoto !== false) {
    if (!(await uiConfirm(t("rc_nophoto_ask"), { ok: t("rc_nophoto_ok"), cancel: t("rc_nophoto_back") }))) return;
    semFoto = true;
  } else semFoto = true;
  const label = t("rc_mode_" + mode) + (n > 1 ? " " + n + "x" : "");
  if (ctx) {   // parte de conta dividida
    const part = C.splitPay(c, ctx.i, { method: "cartao" }); if (!part) return; c.split.shares[ctx.i].card = { mode, n };
    rcFinish(c, t("rc_done_card", { m: label }), t("rc_say_done_card")); rcCtx = null; spAfterPaid(c, ctx.i, label + (semFoto ? " · " + t("rc_audit_nofoto") : "")); return;
  }
  if (!C.payAdd(c, { amount: c.amount, method: "cartao" })) return;
  c.card = { mode, n }; c.dirty = true;
  if (typeof afterReceived === "function") afterReceived(c, "cartão"); if (typeof auditLog === "function") auditLog("card", c, (label + (semFoto ? " · " + t("rc_audit_nofoto") : "")).slice(0, 200));
  rcFinish(c, t("rc_done_card", { m: label }), t("rc_say_done_card"));
}

PeppeGuard.step("recebimento#1", () => {
  const _open = openVoceQr; openVoceQr = function () { const r = _open.apply(this, arguments); rcRefresh(); return r; };
  const _close = closeVoceQr; closeVoceQr = function () { const r = _close.apply(this, arguments); $("voceQrOther").classList.add("hidden"); return r; };
  $("setPayCash").checked = settings.payCash === true; $("setPayCard").checked = settings.payCard === true; $("setCardPhoto").checked = settings.cardPhoto !== false;
  $("setPayCash").onchange = e => { settings.payCash = e.target.checked; saveSettings(); rcRefresh(); };
  $("setPayCard").onchange = e => { settings.payCard = e.target.checked; saveSettings(); rcRefresh(); };
  $("setCardPhoto").onchange = e => { settings.cardPhoto = e.target.checked; saveSettings(); };
  $("voceQrCash").onclick = () => { rcCtx = null; rcCashOpen(); }; $("voceQrCard").onclick = () => { rcCtx = null; rcCardOpen(); };
  const rcSayChange = () => {   // fala o troco quando a pessoa para de digitar/tocar (não a cada número)
    clearTimeout(rcSayTimer); rcSayTimer = setTimeout(() => { const k = rcCashCalc(); if (!(k.given > 0)) return; rcGuide(k.diff > 0 ? t("rc_say_change", { g: rcWords(k.given / 100), v: rcWords(k.diff / 100) }) : k.diff === 0 ? t("rc_say_exact") : t("rc_say_missing", { v: rcWords(-k.diff / 100) })); }, 1100);
  };
  $("cashGiven").oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); rcCashCalc(); rcSayChange(); };
  $("cashQuick").addEventListener("click", e => { if (e.target.closest("button")) rcSayChange(); });
  $("cashGuideSw").onchange = e => { settings.cashGuide = e.target.checked; saveSettings(); $("setCashGuide").checked = e.target.checked; if (!e.target.checked && synth) try { synth.cancel(); } catch {} };
  $("setCashGuide").checked = settings.cashGuide !== false; $("setCashGuide").onchange = e => { settings.cashGuide = e.target.checked; saveSettings(); };
  $("cashOk").onclick = rcCashConfirm; $("cashClose").onclick = () => { clearTimeout(rcSayTimer); rcCtx = null; $("cashModal").classList.add("hidden"); };
  $("cardClose").onclick = () => { rcCtx = null; $("cardModal").classList.add("hidden"); }; $("cardMode").onchange = rcCardModeSync; $("cardOk").onclick = rcCardConfirm;
  $("cardFileBtn").onclick = () => $("cardFile").click();
  $("cardFile").onchange = async e => {
    const f = e.target.files && e.target.files[0]; rcCard = { file: f || null, hash: "" };
    if (f) { try { rcCard.hash = await sha256Hex(f); } catch { /* sem hash: só não detecta repetição */ } }
    $("cardPrev").textContent = f ? "📷 " + String(f.name || "foto").slice(0, 40) : t("rc_nophoto"); $("cardPrev").classList.toggle("rc-ok", !!f);
  };
  ["cashModal", "cardModal"].forEach(id => $(id).addEventListener("click", e => { if (e.target === $(id)) $(id).classList.add("hidden"); }));
  document.addEventListener("keydown", e => { if (e.key !== "Escape") return; ["cashModal", "cardModal"].forEach(id => { if (!$(id).classList.contains("hidden")) $(id).classList.add("hidden"); }); });
});
