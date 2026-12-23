/* Leitor QR - Peppe · js/dividir.js
 * Dividir a conta: um grupo compra tudo junto e paga em partes (2 a 12), cada uma na sua forma (Pix, dinheiro ou cartão).
 *  - A venda continua UMA (itens, brindes e estoque contam uma vez, na conta). Ela só fecha quando todas as partes estiverem pagas.
 *  - Cada parte em Pix tem o seu próprio QR (valor fixo) e aparece na Conferência como «3/4». Cada parte paga entra no caixa pela sua forma (c.parts).
 *  - Nome de quem pagou é opcional: sem janela por padrão («+ nome» na parte); em ⋮ dá para ligar «pedir o nome após cada parte».
 * Depende de: base.js, core.js, voce.js, recebimento.js, audit.js
 */
"use strict";
PeppeGuard.mod("dividir");

let spCur = null;          // conta (cobrança) aberta nas telas de divisão
let spDraft = { n: 2, mode: "equal", rows: [] };   // rascunho da tela «Dividir a conta»
let voceSplitNext = false; // «✂️ Dividir» no carrinho: depois de gerar a cobrança abre a divisão em vez do QR inteiro
const SP_M = ["pix", "dinheiro", "cartao"], spMName = m => t(m === "cartao" ? "pay_m_cartao" : m === "dinheiro" ? "pay_m_dinheiro" : "sp_m_pix");
const spCents = v => Math.round((Number(v) || 0) * 100);

/* ---------- 1. escolher em quantas partes ---------- */
function spDraftEqual() { const a = C.splitEqual(spCur.amount, spDraft.n); spDraft.rows = a.map((v, i) => ({ amount: v, method: (spDraft.rows[i] && spDraft.rows[i].method) || "pix", fixed: false })); }
function splitSetupOpen(c) {
  if (!c || c.received || c.cancelled) return;
  if (C.payPaid(c) > 0 || C.splitInfo(c).paid > 0) { toast(t("sp_err_paid"), 6000); if (c.split) splitViewOpen(c); return; }
  spCur = c; const ex = c.split && c.split.shares.length ? c.split.shares : null;
  spDraft = ex ? { n: ex.length, mode: "custom", rows: ex.map(s => ({ amount: s.amount, method: s.method, fixed: true })) } : { n: 2, mode: "equal", rows: [] };
  if (!ex) spDraftEqual();
  $("spTotal").textContent = t("sp_total", { v: fmtMoney(c.amount), d: c.desc || "" });
  $("spSetup").classList.remove("hidden"); spSetupRender(); $("spGo").focus();
}
let spMaxHint = "";
function spSetupRender() {
  spMaxHint = "";
  const c = spCur, d = spDraft, custom = d.mode === "custom";
  $("spN").textContent = String(d.n); $("spMinus").disabled = d.n <= 2; $("spPlus").disabled = d.n >= C.SPLIT_MAX;
  $("spEqual").classList.toggle("on", !custom); $("spCustom").classList.toggle("on", custom);
  $("spEqual").setAttribute("aria-pressed", String(!custom)); $("spCustom").setAttribute("aria-pressed", String(custom));
  const inputs = [];
  $("spRows").replaceChildren(...d.rows.map((r, i) => {
    const inp = el("input", { type: "text", inputmode: "numeric", autocomplete: "off", class: "sp-amt" + (custom && !r.fixed ? " auto" : ""), "aria-label": t("sp_part", { i: String(i + 1) }), value: C.moneyMask(String(spCents(r.amount))) });
    inputs.push(inp); inp.readOnly = !custom;
    inp.oninput = () => {
      inp.value = C.moneyMask(inp.value.replace(/\D/g, ""));
      const b = C.splitRebalance(spCur.amount, d.rows, i, C.moneyParse(inp.value) || 0);
      b.rows.forEach((x, k) => { d.rows[k].amount = x.amount; d.rows[k].fixed = x.fixed; if (k !== i || b.clamped) inputs[k].value = C.moneyMask(String(spCents(x.amount))); inputs[k].classList.toggle("auto", !x.fixed); });
      spMaxHint = b.clamped ? t("sp_max", { v: fmtMoney(b.max) }) : ""; spSetupCheck();
    };
    return el("div", { class: "sp-row" }, el("b", { class: "sp-n", text: t("sp_part", { i: String(i + 1) }) }),
      el("span", { class: "sp-chips" }, ...SP_M.map(m => el("button", { type: "button", class: "chip" + (r.method === m ? " on" : ""), "aria-pressed": String(r.method === m), text: spMName(m), onclick: () => { r.method = m; spSetupRender(); } }))), inp);
  }));
  spSetupCheck();
}
function spSetupCheck() {
  const tot = spCents(spCur.amount), sum = spDraft.rows.reduce((a, r) => a + spCents(r.amount), 0), diff = tot - sum, ok = diff === 0 && spDraft.rows.every(r => spCents(r.amount) > 0);
  $("spCheck").textContent = spMaxHint ? spMaxHint : ok ? t("sp_sum_ok", { v: fmtMoney(tot / 100) }) : diff > 0 ? t("sp_sum_less", { v: fmtMoney(diff / 100) }) : diff < 0 ? t("sp_sum_more", { v: fmtMoney(-diff / 100) }) : t("sp_err_zero");
  $("spCheck").classList.toggle("rc-bad", !ok); $("spGo").disabled = !ok;
}
function spStep(dn) { const n = Math.max(2, Math.min(C.SPLIT_MAX, spDraft.n + dn)); if (n === spDraft.n) return; spDraft.n = n; spDraft.mode = "equal"; spDraftEqual(); spSetupRender(); }
function spSetupGo() {
  const c = spCur; if (!c) return;
  const r = C.splitSet(c, spDraft.rows); if (!r.ok) { toast(t(r.why === "paid" ? "sp_err_paid" : "sp_err_sum", { v: fmtMoney(c.amount) }), 6000); return; }
  saveCharges(); if (typeof auditLog === "function") auditLog("split_make", c, (c.split.n + "× " + c.split.shares.map(s => fmtMoney(s.amount)).join(" + ")).slice(0, 200));
  if (typeof cloudPush === "function") cloudPush(c);
  $("spSetup").classList.add("hidden"); if (typeof closeVoceQr === "function" && !$("voceModal").classList.contains("hidden")) closeVoceQr();
  if (typeof renderCharges === "function") renderCharges(); if (typeof renderBx === "function") renderBx();
  splitViewOpen(c);
}

/* ---------- 2. acompanhar as partes ---------- */
function splitViewOpen(c) { spCur = c; $("spView").classList.remove("hidden"); splitRender(); }
function splitRefresh() { if (spCur && !$("spView").classList.contains("hidden")) splitRender(); }
function spLabel(s, c) { return t("sp_part_of", { i: String(s.i + 1), n: String(c.split.n) }); }
function splitRender() {
  const c = spCur; if (!c || !c.split) return;
  const inf = C.splitInfo(c);
  $("spVTitle").textContent = t("sp_v_title", { v: fmtMoney(c.amount) }); $("spVSub").textContent = [c.code, c.desc].filter(Boolean).join(" · ");
  $("spDots").replaceChildren(...inf.shares.map(s => el("span", { class: "sp-dot" + (s.state === "paid" ? " ok" : ""), "aria-label": spLabel(s, c) + (s.state === "paid" ? " ✓" : ""), text: String(s.i + 1) })));
  $("spBar").style.width = (inf.n ? Math.round(inf.paid / inf.n * 100) : 0) + "%";
  $("spProg").textContent = (inf.open ? t("sp_progress", { p: String(inf.paid), n: String(inf.n), r: fmtMoney(inf.rest) }) : t("sp_done", { v: fmtMoney(c.amount) })) + (spNoProof(c) ? " · ⚠ " + t("sp_noproof_n", { n: String(spNoProof(c)) }) : "");
  $("spVList").replaceChildren(...inf.shares.map(s => {
    const paid = s.state === "paid", m = s.method, rowCls = "sp-vrow" + (paid ? " ok" : "");
    const who = s.payer ? el("button", { type: "button", class: "sp-who", text: "🙏 " + s.payer, title: t("sp_edit_name"), onclick: () => spAskName(c, s.i) }) : el("button", { type: "button", class: "sp-who dim", text: t("sp_add_name"), onclick: () => spAskName(c, s.i) });
    const head = el("div", { class: "sp-vhead" }, el("b", { class: "sp-n", text: spLabel(s, c) }),
      el("span", { class: "pill " + (paid ? "ok" : "w"), text: paid ? t("sp_paid", { m: spMName(m) }) + (s.paidAt ? " · " + new Date(s.paidAt).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }) : "") : (m === "pix" ? t("sp_wait_pix") : t("sp_pending", { m: spMName(m) })) }),
      el("b", { class: "sp-v", text: fmtMoney(s.amount) }));
    const acts = paid ? el("div", { class: "actions sp-acts" }, el("button", { type: "button", class: "small", text: t("sp_undo"), onclick: () => spUndo(c, s.i) })) : el("div", { class: "actions sp-acts" },
      m === "pix" ? el("button", { type: "button", class: "small", text: t("sp_show_qr"), onclick: () => spShowQr(c, s.i) }) : null,
      el("button", { type: "button", class: "small primary", text: t(m === "pix" ? "voce_mark_paid" : "sp_receive"), onclick: () => spReceive(c, s.i) }),
      el("button", { type: "button", class: "small", text: t("sp_edit_amt"), onclick: () => spEditAmt(c, s.i) }),
      el("button", { type: "button", class: "small", text: t("sp_switch") + " ⟳", title: t("sp_switch"), onclick: () => { s.method = SP_M[(SP_M.indexOf(s.method) + 1) % SP_M.length]; c.dirty = true; saveCharges(); splitRender(); } }));
    const np = (c.proofIds || []).filter(id => { const pr = proofs.find(x => x.id === id); return pr && pr.share === s.i; }).length;
    const bw = s.state === "paid" && C.bankState(c, s.i) === "wait" ? el("span", { class: "pill w", text: "⏳ " + t("cf_s_wait_short") }) : null; if (bw) head.append(bw);
    const warn = spNeedsProof(c, s) ? el("span", { class: "pill w sp-noprf", text: "⚠ " + t("sp_noproof") }) : null; if (warn) head.append(warn);
    const prf = m === "pix" ? el("div", { class: "actions sp-acts sp-prf" }, el("button", { type: "button", class: "small", text: "📎 " + t("sp_proof") + (np ? " (" + np + ")" : ""), onclick: () => spProof(c, s.i, false) }), el("button", { type: "button", class: "small", text: "📷 " + t("sp_photo"), onclick: () => spProof(c, s.i, true) }), np ? proofEye({ id: c.id, share: s.i }) : null) : null;
    const pfl = m === "pix" || paid ? rowPf({ id: c.id, share: s.i }) : [];
    const pfe = pfl.length ? el("div", { class: "pxb-note div sp-pf", text: "🔍 " + pfl.join(" · ") }) : null;
    return el("div", { class: rowCls }, head, who, pfe, acts, prf);
  }));
}
function spAfterPaid(c, i, how) {
  saveCharges(); if (typeof renderCharges === "function") renderCharges(); if (typeof renderClosing === "function") renderClosing(); if (typeof renderBx === "function") renderBx();
  if (typeof cloudPush === "function") cloudPush(c);
  const s = c.split.shares[i];
  if (typeof auditLog === "function") auditLog("split_pay", c, (spLabel(s, c) + " " + fmtMoney(s.amount) + " " + spMName(s.method) + (how ? " · " + how : "")).slice(0, 200));
  if (c.received && typeof afterReceived === "function") afterReceived(c, "dividida");
  splitRender();
  if (c.received) toast(t("sp_done", { v: fmtMoney(c.amount) }) + ((() => { const n = c.split.shares.map(x => x.payer).filter(Boolean); return n.length ? " · " + t("sp_closed_names", { l: n.join(", ") }) : ""; })()), 8000);
  (async () => {
    if (settings.splitName === true && !s.payer) await spAskName(c, i);
    if (settings.splitProof !== false && s.method === "pix" && !spHasProof(c, i)) spProofAsk(c, i);   // cartão: a foto já é pedida na própria tela do cartão
  })();
}
async function spReceive(c, i) {
  const s = c.split.shares[i]; if (!s || s.state === "paid" || c.received) return;
  if (s.method === "pix") {
    if (!(await uiConfirm(t("sp_confirm_pix", { v: fmtMoney(s.amount), i: String(i + 1), n: String(c.split.n) }), { ok: t("sp_got") }))) return;
    if (!C.splitPay(c, i, { method: "pix" })) return; $("spQr").classList.add("hidden"); spAfterPaid(c, i, "");
  } else if (typeof rcShareOpen === "function") rcShareOpen(c, i, s.method);   // dinheiro (troco) ou cartão: usa as mesmas telas do recebimento
}
async function spEditAmt(c, i) {
  const s = c.split.shares[i], v = await uiPrompt(t("sp_edit_prompt", { i: String(i + 1), n: String(c.split.n) }), C.moneyMask(String(spCents(s.amount))), { placeholder: "0,00" });
  if (v === null || v === undefined) return;
  const val = C.moneyParse(C.moneyMask(String(v).replace(/\D/g, ""))) || 0, old = s.amount, r = C.splitAdjust(c, i, val);
  if (!r.ok) { toast(t(r.why === "one" ? "sp_edit_one" : "sp_err_sum", { v: fmtMoney(c.amount) }), 6000); return; }
  saveCharges(); if (typeof cloudPush === "function") cloudPush(c); if (typeof renderBx === "function") renderBx();
  if (typeof auditLog === "function") auditLog("split_adj", c, (spLabel(s, c) + " " + fmtMoney(old) + " → " + fmtMoney(s.amount)).slice(0, 200));
  toast(r.clamped ? t("sp_max", { v: fmtMoney(r.max) }) : t("sp_edit_ok", { v: fmtMoney(s.amount) }), 6000); splitRender();
}
const spHasProof = (c, i) => (c.proofIds || []).some(id => { const pr = proofs.find(x => x.id === id); return pr && pr.share === i; });
const spNeedsProof = (c, s) => s.state === "paid" && (s.method === "pix" || s.method === "cartao") && !spHasProof(c, s.i);   // sem foto/anexo naquela parte
const spNoProof = c => c && c.split ? c.split.shares.filter(s => spNeedsProof(c, s)).length : 0;
function spProofAsk(c, i) {   // logo após «Recebi»: foto, arquivo ou pular (nunca trava a venda)
  $("spPrfMsg").textContent = t("sp_prf_msg", { i: String(i + 1), n: String(c.split.n), v: fmtMoney(c.split.shares[i].amount) });
  const done = f => { $("spPrf").classList.add("hidden"); if (f) spProof(c, i, f === "cam"); };
  $("spPrfCam").onclick = () => done("cam"); $("spPrfFile").onclick = () => done("file"); $("spPrfSkip").onclick = () => done("");
  $("spPrf").classList.remove("hidden"); $("spPrfCam").focus();
}
// Comprovante / foto da parte em Pix: fica anexado à venda e marcado com o número da parte. NÃO muda valor nenhum: se o valor lido for outro, use «✎ Valor».
function spProof(c, i, cam) {
  const inp = el("input", { type: "file", accept: "image/*,application/pdf", multiple: "multiple", class: "hidden" }); if (cam) inp.setAttribute("capture", "environment");
  inp.onchange = async () => {
    const files = [...inp.files]; inp.remove(); if (!files.length) return;
    const before = new Set(c.proofIds || []); await svAddFiles(c, files);
    const fresh = (c.proofIds || []).filter(id => !before.has(id)); fresh.forEach(id => { const pr = proofs.find(x => x.id === id); if (pr) pr.share = i; });
    if (fresh.length) { saveProofs(); if (typeof auditLog === "function") auditLog("split_proof", c, (spLabel(c.split.shares[i], c) + " · " + fresh.length + " foto(s)").slice(0, 200)); toast(t("sp_proof_ok", { n: String(fresh.length) }) + " " + t("sp_proof_hint"), 7000); }
    splitRender();
  };
  document.body.appendChild(inp); inp.click();
}
async function spUndo(c, i) {
  const s = c.split.shares[i]; if (!s || s.state !== "paid") return;
  if (!(await uiConfirm(t("sp_undo_ask", { i: String(i + 1), n: String(c.split.n), v: fmtMoney(s.amount), m: spMName(s.method) }), { ok: t("sp_undo_ok") }))) return;
  const was = spLabel(s, c) + " " + fmtMoney(s.amount) + " " + spMName(s.method);
  if (!C.splitUndo(c, i)) { toast(t("sp_undo_no"), 6000); return; }
  saveCharges(); if (typeof cloudPush === "function") cloudPush(c);
  if (typeof renderCharges === "function") renderCharges(); if (typeof renderClosing === "function") renderClosing(); if (typeof renderBx === "function") renderBx();
  if (typeof auditLog === "function") auditLog("split_undo", c, was.slice(0, 200));
  toast(t("sp_undo_done"), 5000); splitRender();
}
async function spAskName(c, i) {
  const s = c.split.shares[i], v = await uiPrompt(t("sp_name_prompt", { i: String(i + 1), n: String(c.split.n) }), s.payer || "", { placeholder: t("sp_name_ph") });
  if (v === null || v === undefined) return;
  C.splitPayer(c, i, v); saveCharges(); if (typeof cloudPush === "function") cloudPush(c); splitRender();
  if (s.payer) { toast(t("sp_thanks", { n: s.payer }), 6000); say(t("sp_thanks", { n: s.payer })); if (typeof auditLog === "function") auditLog("split_name", c, (spLabel(s, c) + " " + s.payer).slice(0, 200)); }
}

/* ---------- 3. QR Pix de cada parte (valor fixo, referência própria) ---------- */
function spPayload(c, s) {
  if (s.payload) return s.payload;
  const prof = typeof pixProfile !== "undefined" && pixProfile ? pixProfile : {}, key = c.key || prof.key, name = c.name || prof.name, city = prof.city || "";
  if (!key || !name || !city) throw Error(t("pix_fill"));
  const txid = ((c.ref || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 21) || "PEP") + "P" + (s.i + 1), info = (c.code ? c.code + " " : "") + (s.i + 1) + "/" + c.split.n;
  const p = C.buildPix(key, name, city, s.amount, txid, info), chk = C.parsePix(p); if (!chk || !chk.crcOk) throw Error("pix self-check");
  s.payload = p; s.ref = txid; c.dirty = true; saveCharges(); return p;
}
function spShowQr(c, i) {
  const s = c.split.shares[i]; let p; try { p = spPayload(c, s); } catch (e) { toast(String(e.message || e), 6000); return; }
  spQrCur = { c, i, p };
  $("spQrBiz").textContent = (settings.biz && settings.biz.name) || ""; $("spQrT").textContent = t("sp_qr_title", { i: String(i + 1), n: String(c.split.n) }); $("spQrAmt").textContent = fmtMoney(s.amount);
  $("spQrDesc").textContent = [c.code, c.desc].filter(Boolean).join(" · ");
  try { makeQr(p, $("spQrBox"), 280, "M", "#000000", "#ffffff"); } catch (e) { PeppeGuard.log("split:qr", e); }
  $("spQrCash").classList.toggle("hidden", settings.payCash !== true); $("spQrCard").classList.toggle("hidden", settings.payCard !== true);
  $("spQr").classList.remove("hidden"); $("spQrOk").focus();
}
let spQrCur = null;
/* WhatsApp da parte: o «extrato da conta» (itens, total, situação de cada parte) + a parte do cliente; o Pix copia e cola da parte vai sozinho na 2ª mensagem. */
function spWaText(c, s) {
  const rod = Array.isArray(c.rodada) ? c.rodada : [], items = rod.length ? rod.map(i => "• " + i.qty + "× " + i.label + (i.price != null ? " — " + fmtMoney(i.price * i.qty) : "")).join("\n") : "• " + (c.desc || c.code || "");
  const nm = (c.client || "").trim().split(/\s+/)[0], hello = t("wa_hello", { g: waGreet(), n: nm ? ", " + nm : "" });
  const parts = c.split.shares.map(x => t("sp_wa_part", { i: String(x.i + 1), v: fmtMoney(x.amount), st: t(x.state === "paid" ? "sp_wa_paid" : "sp_wa_open") }) + (x.i === s.i ? " 👈" : "")).join("\n");
  return t("sp_wa_msg", { hello, ref: c.code ? " " + c.code : "", items, total: fmtMoney(c.amount), parts, i: String(s.i + 1), n: String(c.split.n), amt: fmtMoney(s.amount) });
}
function spSendWa(c, i) {
  const s = c.split.shares[i]; let p; try { p = spPayload(c, s); } catch (e) { toast(String(e.message || e), 6000); return; }
  if (typeof auditLog === "function") auditLog("msg", c, "parte " + (i + 1) + "/" + c.split.n);
  if (typeof showWaPreview === "function") showWaPreview({ phone: c.phone || "", text: spWaText(c, s), who: c.client || "", code: p, split: true, charge: c, tpl: "" });
}

/* ---------- ligações ---------- */
PeppeGuard.step("dividir#1", () => {
  $("spMinus").onclick = () => spStep(-1); $("spPlus").onclick = () => spStep(1);
  $("spEqual").onclick = () => { spDraft.mode = "equal"; spDraft.rows.forEach(r => { r.fixed = false; }); spDraftEqual(); spSetupRender(); };
  $("spCustom").onclick = () => { spDraft.mode = "custom"; spDraft.rows.forEach(r => { r.fixed = false; }); spSetupRender(); const f = $("spRows").querySelector("input"); if (f) f.focus(); };
  $("spGo").onclick = spSetupGo; $("spCancel").onclick = () => $("spSetup").classList.add("hidden");
  $("spVClose").onclick = $("spVClose2").onclick = () => $("spView").classList.add("hidden");
  $("spQrClose").onclick = () => $("spQr").classList.add("hidden");
  $("spQrOk").onclick = () => { if (spQrCur) spReceive(spQrCur.c, spQrCur.i); };
  $("spQrWa").onclick = () => { if (spQrCur) spSendWa(spQrCur.c, spQrCur.i); };
  $("spQrCash").onclick = () => { if (spQrCur) { const q = spQrCur; $("spQr").classList.add("hidden"); rcShareOpen(q.c, q.i, "dinheiro"); } };
  $("spQrCard").onclick = () => { if (spQrCur) { const q = spQrCur; $("spQr").classList.add("hidden"); rcShareOpen(q.c, q.i, "cartao"); } };
  $("spQrFile").onclick = () => { if (spQrCur) spProof(spQrCur.c, spQrCur.i, false); }; $("spQrCam").onclick = () => { if (spQrCur) spProof(spQrCur.c, spQrCur.i, true); };
  $("setSplitProof").checked = settings.splitProof !== false; $("setSplitProof").onchange = e => { settings.splitProof = e.target.checked; saveSettings(); };
  $("setProofRead").checked = settings.proofAutoRead !== false; $("setProofRead").onchange = e => { settings.proofAutoRead = e.target.checked; saveSettings(); };
  $("spQrCopy").onclick = () => { if (spQrCur) copyText(spQrCur.p, t("pix_copied")); };
  ["spSetup", "spView", "spQr"].forEach(id => $(id).addEventListener("click", e => { if (e.target === $(id)) $(id).classList.add("hidden"); }));
  document.addEventListener("keydown", e => { if (e.key !== "Escape" || !$("dlgModal").classList.contains("hidden")) return; for (const id of ["spPrf", "spQr", "spSetup", "spView"]) if (!$(id).classList.contains("hidden")) { $(id).classList.add("hidden"); break; } });
  // QR da venda: botão «Dividir a conta» / «Ver partes»
  const _open = openVoceQr; openVoceQr = function (c) {
    if (voceSplitNext && c && !c.received) { voceSplitNext = false; splitSetupOpen(c); return; }
    const r = _open.apply(this, arguments); spQrBtn(c); return r;
  };
  $("voceQrSplit").onclick = () => { const c = voceCur; if (!c) return; if (c.split && C.splitInfo(c).paid) { closeVoceQr(); splitViewOpen(c); } else splitSetupOpen(c); };
  // ⋮ «pedir o nome após cada parte» (liga/desliga, também em Ajustes)
  $("setSplitName").checked = settings.splitName === true; $("setSplitName").onchange = e => { settings.splitName = e.target.checked; saveSettings(); };
});
function spQrBtn(c) {
  const b = $("voceQrSplit"); if (!b) return; const open = !!c && !c.received && !c.cancelled;
  b.classList.toggle("hidden", !open); b.textContent = c && c.split && c.split.shares.length ? t("sp_btn_view") : t("sp_btn");
}
