/* Leitor QR - Peppe · js/pix.js
 * Pix: dados salvos, máscaras, cobranças e WhatsApp.
 * Depende de: base.js, result.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * As instruções soltas (ligação de eventos e renders iniciais) rodam em PeppeGuard.step(): se uma falhar,
 * o erro é registrado em Ajustes > Diagnóstico e o resto do módulo continua.
 */
"use strict";
PeppeGuard.mod("pix");

/* ================= Pix ================= */
let pixProfile = jget("peppe-pixprofile", null);
PeppeGuard.step("pix#1", () => {
if (!pixProfile || typeof pixProfile.key !== "string" || !pixProfile.key) pixProfile = null;
});

let charges = jget("peppe-charges", []);
PeppeGuard.step("pix#2", () => {
if (!Array.isArray(charges)) charges = [];
charges = charges.filter(c => c && typeof c.id === "string" && Number.isFinite(c.amount)).slice(0, C.CHARGE_CAP);
});

const saveCharges = () => { jset("peppe-charges", charges); if (typeof syncScanPaid === "function") syncScanPaid(); if (typeof ctSyncCobrancas === "function") ctSyncCobrancas(); };
let pixShowKey = false, pixEditing = false, pixCharge = null;
const pixUsingProfile = () => !!pixProfile && !pixEditing;
const pixData = () => pixUsingProfile() ? pixProfile : { key: C.normalizePixKey($("pixKey").value), name: $("pixName").value, city: $("pixCity").value };
function renderPixProfile() {
  const has = pixUsingProfile();
  $("pixProfile").classList.toggle("hidden", !has);
  $("pixFields").classList.toggle("hidden", has);
  // Modo rápido: com os dados salvos, só o valor e "Gerar"; o resto fica em "Modo completo".
  const quick = has && settings.pixQuick !== false;
  $("pixQuickBtn").classList.toggle("hidden", !has);
  $("pixMore").classList.toggle("hidden", quick);
  $("pixQuickBtn").textContent = t(quick ? "pix_quick_off" : "pix_quick_on");
  $("pixQuickBtn").setAttribute("aria-pressed", String(quick));
  if (!has) return;
  $("ppName").textContent = pixProfile.name + " · " + pixProfile.city;
  $("ppKind").textContent = t("pk_" + (C.pixKeyKind(pixProfile.key) || "unknown"));
  $("ppKey").textContent = pixShowKey ? pixProfile.key : C.maskPixKey(pixProfile.key);
  $("ppEye").textContent = t(pixShowKey ? "pp_hide" : "pp_show"); $("ppEye").setAttribute("aria-pressed", String(pixShowKey));
}
PeppeGuard.step("pix#3", () => {
$("pixQuickBtn").onclick = () => { settings.pixQuick = settings.pixQuick === false; saveSettings(); renderPixProfile(); };
if (settings.pixValidity) $("pixValid").value = settings.pixValidity;
$("ppEye").onclick = () => { pixShowKey = !pixShowKey; renderPixProfile(); };
$("ppEdit").onclick = () => {
  const kind = C.pixKeyKind(pixProfile.key);
  pixEditing = true; $("pixKeyType").value = { email: "email", phone: "phone", cnpj: "cnpj", evp: "evp", cpf_phone: "cpf" }[kind] || "auto";
  $("pixKey").value = pixProfile.key; $("pixName").value = pixProfile.name; $("pixCity").value = pixProfile.city; $("pixSave").checked = true;
  applyKeyType(); renderPixProfile();
};
$("ppDelete").onclick = async () => {
  if (!(await uiConfirm(t("pp_delete_confirm"), { danger: true }))) return;
  pixProfile = null; pixEditing = false; pixShowKey = false;
  try { localStorage.removeItem("peppe-pixprofile"); } catch {}
  ["pixKey", "pixName", "pixCity"].forEach(i => { $(i).value = ""; }); $("pixKeyType").value = "auto"; applyKeyType();
  renderPixProfile(); toast(t("pp_deleted"));
};
});

const KEYPH = { cpf: "000.000.000-00", cnpj: "00.000.000/0000-00", phone: "(11) 99999-0000", email: "nome@email.com", evp: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" };
const KEYMODE = { cpf: "numeric", cnpj: "numeric", phone: "tel", email: "email", evp: "text", auto: "text" };
function pixKeyHint() {
  const ty = $("pixKeyType").value, v = $("pixKey").value, d = v.replace(/\D/g, "");
  if (ty === "cpf" && d.length === 11) return t(C.cpfValid(d) ? "kv_cpf_ok" : "kv_cpf_bad");
  if (ty === "cnpj" && d.length === 14) return t(C.cnpjValid(d) ? "kv_cnpj_ok" : "kv_cnpj_bad");
  const kind = C.pixKeyKind(C.normalizePixKey(v));
  return ty === "auto" && kind ? t("pixkey_" + kind) : "";
}
function applyKeyType() {
  const ty = $("pixKeyType").value;
  $("pixKey").placeholder = KEYPH[ty] || t("pix_key_ph");
  $("pixKey").inputMode = KEYMODE[ty] || "text";
  $("pixKey").value = C.keyMask(ty, $("pixKey").value);
  $("pixKeyHint").textContent = pixKeyHint();
}
PeppeGuard.step("pix#4", () => {
$("pixKeyType").onchange = applyKeyType;
$("pixKey").oninput = () => {
  const ty = $("pixKeyType").value;
  if (ty !== "auto") { const m = C.keyMask(ty, $("pixKey").value); if (m !== $("pixKey").value) $("pixKey").value = m; }
  $("pixKeyHint").textContent = pixKeyHint();
};
$("pixAmount").oninput = () => { const m = C.moneyMask($("pixAmount").value); if (m !== $("pixAmount").value) $("pixAmount").value = m; };
$("pixPhone").oninput = () => { const m = C.phoneMask($("pixPhone").value); if (m !== $("pixPhone").value) $("pixPhone").value = m; };
});

const fmtDateTime = iso => new Date(iso).toLocaleString(LANGTAG[lang], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const fmtHM = m => { const h = Math.floor(m / 60), mm = m % 60; return h ? h + " h" + (mm ? " " + String(mm).padStart(2, "0") + " min" : "") : mm + " min"; };
// Identificador automático (txid do Pix): PEP + AAMMDD + nº do dia. Mantém a contagem neste aparelho.
// Nome do vendedor para o código da venda: o digitado em Configurações, senão o usuário do servidor da festa, senão o nome do negócio.
function sellerName() { return (settings.seller || "").trim() || (typeof sync !== "undefined" && sync.user && sync.user.name) || (settings.biz && settings.biz.name) || ""; }
function nextRef() {
  const now = new Date(), day = C.chargeRef(now, 1).slice(0, 9), s = jget("peppe-chargeseq", {});
  const n = (s && s.d === day ? Number(s.n) || 0 : 0) + 1;
  jset("peppe-chargeseq", { d: day, n });
  return C.chargeRef(now, n);
}
function waGreet(now) { const h = (now instanceof Date ? now : new Date()).getHours(); return t(h < 5 ? "wa_g_x" : h < 12 ? "wa_g_m" : h < 18 ? "wa_g_t" : "wa_g_n"); }
function waItemsOn(c) { return settings.waItems !== false && Array.isArray(c.rodada) && c.rodada.length > 0; }
function waText(c, o) {
  const nm = (c.client || "").replace(/\s+/g, " ").trim().split(" "), first = (/^(dona|seu|sr|sra|dr|dra|tia|tio|vo|vovo|padre|pe|irma|irmao|madrinha|padrinho|prima|primo|mae|pai)\.?$/i.test(C.normTxt(nm[0])) && nm[1] ? nm.slice(0, 2).join(" ") : nm[0]) || "", hello = t("wa_hello", { g: waGreet(), n: first ? ", " + first : "" });
  // produtos primeiro, depois «Subtotal», depois os descontos/acréscimos (sem «1×») e o total: o cliente vê o valor cheio e quanto economizou
  const isAdj = i => Number(i.price) < 0 || /^(Desc\.|Desconto|Acr\.|Acréscimo)/.test(String(i.label)), rod = waItemsOn(c) ? c.rodada : [], prods = rod.filter(i => !isAdj(i)), adjs = rod.filter(isAdj);
  const sub = prods.reduce((a, i) => a + Math.round(i.price * 100) * i.qty, 0) / 100, saved = -adjs.reduce((a, i) => a + (Number(i.price) < 0 ? Math.round(i.price * 100) * (i.qty || 1) : 0), 0) / 100;
  const lines = rod.length ? prods.map(i => "• " + i.qty + "× " + i.label + (rod.length > 1 || i.qty > 1 ? " — " + fmtMoney(i.price * i.qty) : "")).concat(adjs.length ? ["", t("wa_subtotal", { v: fmtMoney(sub) })].concat(adjs.map(i => "• " + i.label + " — " + (Number(i.price) < 0 ? "−" : "+") + fmtMoney(Math.abs(i.price * (i.qty || 1))))) : []).join("\n") : "";
  const lead = (waItemsOn(c) ? t("wa_lead_items", { items: lines, amount: fmtMoney(c.amount) }) : t("wa_lead", { amount: fmtMoney(c.amount), desc: c.desc ? t("wa_desc", { x: c.desc }) : "" })) + (waItemsOn(c) && saved > 0 ? "\n" + t("wa_saved", { v: fmtMoney(saved) }) : "") + (Array.isArray(c.gifts) && c.gifts.length ? "\n" + c.gifts.map(x => t("wa_gift", { n: String(x.n), x: x.label })).join("\n") : "");
  const obsTxt = c.obsWa && c.obs ? "\n\n*Cálculo:*\n" + c.obs : "";
  // O WhatsApp dobra mensagens longas («Ler mais») e corta o link no meio, e aí o link abre «página não encontrada».
  // Por isso o link vai logo depois da conta; se a conta for grande, vai antes dela. Sempre dentro dos primeiros caracteres.
  const linkTxt = (c.link || (o && o.payLink)) ? t("wa_link", { l: c.link || o.payLink }) : "", headLen = String(hello).length + lead.length + obsTxt.length + linkTxt.length, early = headLen <= 600;
  return t(o && o.split ? "wa_msg_split" : "wa_msg", {
    hello: linkTxt && !early ? hello + linkTxt + "\n" : hello, lead: lead + obsTxt + (early ? linkTxt : ""), amount: fmtMoney(c.amount), desc: "", code: c.payload, name: c.name || "", key: c.key || "",
    ref: c.ref ? t("wa_ref", { r: c.ref }) : "", due: c.due ? t("wa_due", { d: fmtDate(c.due, true) }) : "",
    valid: c.expiresAt ? t("wa_valid", { d: fmtDateTime(c.expiresAt) }) : "",
    link: ""
  });
}
/* ---- Modelos de mensagem (cobrança leve) ---- */
const TPL_IDS = ["remind", "proof", "thanks"];
const tplBody = id => (settings.tpl && typeof settings.tpl[id] === "string" && settings.tpl[id].trim()) ? settings.tpl[id] : t("tpl_body_" + id);
function whenPhrase(iso) {
  const d = new Date(iso), n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 86400000), h = d.toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" });
  return diff === 0 ? t("tpl_w_today", { h }) : diff === 1 ? t("tpl_w_tomorrow", { h }) : diff === -1 ? t("tpl_w_yesterday", { h })
    : t("tpl_w_date", { d: d.toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" }), h });
}
function tplVars(c) {
  const created = new Date(c.ts), n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), diff = Math.round((day(n) - day(created)) / 86400000);
  let venc = "";
  if (c.expiresAt) venc = t(C.chargeState(c).state === "expired" ? "tpl_was_exp" : "tpl_will_exp", { w: whenPhrase(c.expiresAt) });
  else if (c.due) venc = t("tpl_due", { d: fmtDate(c.due) });
  return {
    negocio: (settings.biz && settings.biz.name) || "", recibofrase: c.receiptUrl ? t("tpl_receipt", { l: c.receiptUrl }) : "", linkfrase: c.link ? t("tpl_link", { l: c.link }) : "", link: c.link || "", saudacao: c.client ? ", " + c.client.split(" ")[0] : "", cliente: c.client || "", valor: fmtMoney(c.amount), descricao: c.desc ? t("tpl_desc", { d: c.desc }) : "", venc, ref: c.ref || "", nome: c.name || "",
    quando: diff <= 0 ? t("tpl_q_today") : diff === 1 ? t("tpl_q_yesterday") : t("tpl_q_date", { d: created.toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" }) })
  };
}
const tplText = (c, id) => C.fillTemplate(tplBody(id), tplVars(c));
/* Endereço público do app (https), para o link «Pagar com Pix»: o digitado em Ajustes, senão o da própria página quando ela está publicada (GitHub Pages). */
function publicBase() {
  const typed = C.payBase(settings.publicUrl || ""); if (typed) return typed;
  return location.protocol === "https:" ? C.payBase(location.href) : "";
}
/* Como a cobrança vai no WhatsApp: «link» = mensagem completa + link de um toque; «split» = conta numa mensagem e o código sozinho em outra; «one» = tudo numa mensagem só (antigo). */
function waModeOf() {
  const m = settings.waMode;
  if (m === "one" || m === "split") return m;
  return publicBase() ? "link" : "split";
}
/* Opções da prévia do WhatsApp: além da mensagem, o código Pix sozinho fica à mão para um 2º envio (obrigatório no modo «split», opcional nos outros). */
function waPreviewOpts(c, tpl) {
  const mode = tpl ? "one" : waModeOf(), has = !!c.payload;
  const payLink = mode === "link" && has && !c.link ? C.payLink(publicBase(), c.payload) : "";
  const split = mode === "split" && has;
  return { phone: c.phone || "", text: tpl ? tplText(c, tpl) : waText(c, { split, payLink }), who: c.client || "", code: has && mode !== "one" ? c.payload : "", split, charge: c, tpl: tpl || "" };
}
/* Aviso gentil antes de cobrar de novo uma cobrança já marcada como recebida (pode ter pago duas vezes). Devolve true para seguir. */
async function recvGuard(c) {
  if (!c || !c.received) return true;
  return uiConfirm(t("dup_ask", { a: fmtMoney(c.amount), d: c.receivedAt ? " " + t("dup_at", { d: fmtDateTime(c.receivedAt) }) : "" }), { ok: t("dup_ok"), cancel: t("dup_cancel") });
}
async function sendWa(c, tpl) {
  if ((!tpl || tpl === "remind") && !(await recvGuard(c))) return;
  // Com conta na nuvem, o link rastreado entra na mensagem (se a API falhar, segue sem ele)
  if (typeof cloudEnsureLink === "function") { try { await cloudEnsureLink(c); } catch { /* segue sem link */ } }
  const po = waPreviewOpts(c, tpl), text = po.text;
  if (typeof auditLog === "function") auditLog("msg", c, tpl || "cobranca");
  // Prévia editável antes de abrir o WhatsApp (se o módulo faltar, abre direto)
  if (typeof showWaPreview === "function") showWaPreview(po);
  else openUrl(C.waLink(c.phone, text), "peppe_wa");
}
function renderTplEditor() {
  const box = $("tplEditor"); if (!box) return;
  box.replaceChildren(...TPL_IDS.map(id => {
    const ta = el("textarea", { rows: "4", spellcheck: "false", "aria-label": t("tpl_" + id) });
    ta.value = tplBody(id);
    ta.oninput = () => { settings.tpl = Object.assign({}, settings.tpl); settings.tpl[id] = ta.value.slice(0, 600); saveSettings(); };
    return el("div", { class: "field" }, el("label", { text: t("tpl_" + id) }), ta);
  }));
}
PeppeGuard.step("pix#tpl", () => {
  $("tplReset").onclick = () => { delete settings.tpl; saveSettings(); renderTplEditor(); };
  renderTplEditor();
});
PeppeGuard.step("pix#5", () => {

$("makePix").onclick = () => {
  const { key, name, city } = pixData();
  const rawAmt = $("pixAmount").value.trim(), amount = C.moneyParse(rawAmt), typedTxid = $("pixTxid").value.trim();
  if (!key || !C.sanitizePixText(name, 25) || !C.sanitizePixText(city, 15)) { toast(t("pix_fill")); return; }
  const kty = $("pixKeyType").value;
  if (!pixUsingProfile() && ((kty === "cpf" && !C.cpfValid(key)) || (kty === "cnpj" && !C.cnpjValid(key)))) { toast(t(kty === "cpf" ? "kv_cpf_bad" : "kv_cnpj_bad")); return; }
  if (rawAmt && !amount) { toast(t("pix_amount_invalid")); return; }
  if (typedTxid && typedTxid !== "***" && !/^[A-Za-z0-9]{1,25}$/.test(typedTxid)) { toast(t("pix_txid_invalid")); return; }
  const autoRef = nextRef(), txid = typedTxid || autoRef;
  const seq = (jget("peppe-chargeseq", {}) || {}).n || 1;
  const saleCode = amount > 0 && settings.saleCode !== false ? C.saleCode(sellerName(), new Date(), seq) : "";
  const pixInfo = saleCode ? (saleCode + ($("pixDesc").value.trim() ? " " + $("pixDesc").value.trim() : "")) : "";
  settings.pixValidity = $("pixValid").value; saveSettings();   // o modo rápido reaproveita a última validade
  try {
    pixPayload = C.buildPix(key, name, city, amount, txid, pixInfo);
    const check = C.parsePix(pixPayload);
    if (!check || !check.crcOk) throw Error("pix self-check");
    makeQr(pixPayload, $("pixOutput"), 256, "M", "#000000", "#ffffff");
    $("pixPayload").textContent = pixPayload; $("pixPayload").classList.remove("hidden");
    $("copyPix").disabled = false; $("downloadPix").disabled = false; $("pixWa").disabled = false; $("pixProof").disabled = false; $("pixProofCam").disabled = false;
    if (!pixUsingProfile() && $("pixSave").checked) {
      pixProfile = { key, name: C.sanitizePixText(name, 25), city: C.sanitizePixText(city, 15) };
      jset("peppe-pixprofile", pixProfile); pixEditing = false; pixShowKey = false; renderPixProfile(); toast(t("pp_saved"));
    } else toast(t("pix_created"));
    // registra a cobrança na lista (precisa de valor); o QR e o botão do WhatsApp sempre funcionam
    pixCharge = C.newCharge({ amount, desc: $("pixDesc").value, due: $("pixDue").value, phone: $("pixPhone").value, payload: pixPayload, validityHours: $("pixValid").value, ref: txid, code: saleCode, seller: sellerName() });
    pixCharge.name = C.sanitizePixText(name, 25); pixCharge.key = key;
    try { const cl = typeof currentClient === "function" ? currentClient() : null; if (cl) pixCharge.client = cl.name; } catch {}
    if (pixCharge.amount > 0) { pixCharge.dirty = true; charges.unshift(pixCharge); charges = charges.slice(0, C.CHARGE_CAP); saveCharges(); if (typeof auditLog === "function") auditLog("created", pixCharge, fmtMoney(pixCharge.amount)); renderCharges(); if (typeof renderClosing === "function") renderClosing(); if (typeof cloudPush === "function") cloudPush(pixCharge).then(() => renderCharges()); }
    else toast(t("pix_need_amount"));
    if (pixCharge.expiresAt) {   // validade exata no aviso e na voz
      const u = fmtDateTime(pixCharge.expiresAt);
      toast(t("pix_created") + "\n" + t("pix_valid_until", { u }), 5000); say(t("say_pix_valid_until", { u }));
    }
  } catch (e) { toast(String(e.message || e)); }
};
$("copyPix").onclick = () => copyText(pixPayload, t("pix_copied"));
$("downloadPix").onclick = () => downloadTarget($("pixOutput"), "pix-leitor-qr-peppe.png");
$("pixWa").onclick = () => { if (pixCharge) sendWa(pixCharge); };
$("pixProof").onclick = () => { if (pixCharge && typeof proofPick === "function") proofPick(pixCharge, false); };
$("pixProofCam").onclick = () => { if (pixCharge && typeof proofPick === "function") proofPick(pixCharge, true); };
});

const chargeFor = text => charges.find(c => c.payload && c.payload === String(text || "").trim());
function chargeStatus(c) {
  const s = C.chargeState(c);
  const text = s.state === "received" ? t("ch_st_received") : s.state === "overdue" ? t("ch_st_overdue", { n: -s.days }) : s.state === "today" ? t("ch_st_today")
    : s.state === "valid" ? t("ch_st_valid", { t: fmtHM(s.minutes), u: fmtDateTime(c.expiresAt) }) : s.state === "expired" ? t("ch_st_expired", { t: fmtHM(s.minutes) })
    : s.state === "scheduled" ? t("ch_st_scheduled", { d: fmtDate(c.due), n: s.days }) : t("ch_st_pending");
  return pill(s.state === "received" ? "ok" : s.state === "overdue" || s.state === "expired" ? "bad" : "warn", text);
}
function tplPicker(c) {
  const ids = c.received ? ["thanks"] : ["remind", "proof"];
  const sel = el("select", { class: "small", "aria-label": t("tpl_pick") }, el("option", { value: "", text: t("tpl_pick") }), ...ids.map(id => el("option", { value: id, text: t("tpl_" + id) })));
  sel.onchange = () => { const v = sel.value; sel.value = ""; if (v) sendWa(c, v); };
  return sel;
}
/* ---- A devolver ao cliente: dinheiro que passou da cobrança. Fica visível até alguém marcar «Devolvido» (ou o cliente deixar de propósito) ---- */
function renderExcess() {
  const box = $("exBox"); if (!box) return; const list = charges.filter(c => c.excess && (c.excess.status === "devolver" || c.excess.status === "decidir")), body = $("exList");
  box.classList.toggle("hidden", !list.length); body.replaceChildren(); if (!list.length) return;
  $("exTitle").textContent = t("ex_title", { n: list.length, v: fmtMoney(list.reduce((a, c) => a + (Number(c.excess.amount) || 0), 0)) });
  const done = (c, st) => { c.excess.status = st; c.excess.doneAt = new Date().toISOString(); c.dirty = true; saveCharges(); if (typeof auditLog === "function") auditLog("excess_" + st, c, fmtMoney(c.excess.amount) + (c.excess.payer ? " · " + c.excess.payer : "")); renderCharges(); if (typeof renderClosing === "function") renderClosing(); };
  list.forEach(c => body.append(el("div", { class: "batch-item charge" },
    el("div", { class: "charge-top" }, el("b", { text: fmtMoney(c.excess.amount) + " · " + (c.excess.payer || c.client || t("ex_client")) }), el("span", { class: "hint", text: (c.desc || c.ref || "") })),
    el("div", { class: "actions" },
      el("button", { class: "small primary", type: "button", text: t("ex_done"), onclick: () => done(c, "devolvido") }),
      el("button", { class: "small", type: "button", text: t("ex_keep"), onclick: async () => { if (await uiConfirm(t("ex_keep_q", { v: fmtMoney(c.excess.amount) }), { ok: t("ex_keep_ok"), cancel: t("pr_part_no") })) done(c, "mantido"); } })))));
}
function renderCharges() {
  renderExcess();
  const f = $("chFilter").value, list = charges.filter(c => f === "all" || (f === "received") === !!c.received);
  const s = C.chargesSummary(charges);
  $("chSummary").textContent = t("ch_sum", { p: fmtMoney(s.pending), np: s.nPending, r: fmtMoney(s.received), nr: s.nReceived, over: s.nOverdue ? t("ch_sum_over", { n: s.nOverdue }) : "" });
  $("chList").replaceChildren();
  if (!list.length) { $("chList").append(el("p", { class: "hint", text: t("ch_empty") })); return; }
  list.forEach(c => {
    const act = (txt, fn) => el("button", { class: "small", type: "button", text: txt, onclick: fn });
    $("chList").append(el("div", { class: "batch-item charge" },
      el("div", { class: "charge-top" }, el("b", { text: (c.client ? c.client + " · " : "") + (c.desc || t("ch_noname")) }), el("b", { text: fmtMoney(c.amount) })),
      c.obs ? el("div", { class: "hint charge-obs", text: "🧮 " + c.obs.replace(/\n/g, " · ") }) : null,
      el("div", null, chargeStatus(c), " ", (typeof proofPill === "function" ? proofPill(c) : null), " ", (C.bankState(c, null) === "wait" ? pill("warn", "⏳ " + t("cf_s_wait_short")) : null), " ", el("span", { class: "hint", text: t("ch_created", { d: new Date(c.ts).toLocaleDateString(LANGTAG[lang]) }) + (c.ref ? " · " + t("ch_ref", { r: c.ref }) : "") + (c.opens ? " · " + t("ch_opened", { n: c.opens }) : "") + (c.bankPaid ? " · " + t("ch_bankpaid") : "") })),
      c.split ? el("div", { class: "hint", role: "status", text: "✂️ " + t("sp_progress", { p: String(C.splitInfo(c).paid), n: String(c.split.n), r: fmtMoney(C.splitInfo(c).rest) }) + (typeof spNoProof === "function" && spNoProof(c) ? " · ⚠ " + t("sp_noproof_n", { n: String(spNoProof(c)) }) : "") }) : null,
      !c.received && c.parts && c.parts.length ? el("div", { class: "hint", role: "status", text: "🧩 " + t("ch_paid_rest", { p: fmtMoney(C.payPaid(c)), r: fmtMoney(C.payRest(c)) }) + " (" + c.parts.map(x => t("pay_m_" + x.method) + " " + fmtMoney(x.amount)).join(" + ") + ")" }) : null,
      el("div", { class: "actions" },
        !c.received ? act(t("ch_parts_btn"), () => payOpen(c)) : null,
        typeof splitSetupOpen === "function" && !c.cancelled && (!c.received || c.split) ? act(c.split ? t("sp_btn_view") : t("sp_btn"), () => (c.split ? splitViewOpen(c) : splitSetupOpen(c))) : null,
        act(t(c.received ? "ch_unmark" : "ch_mark"), () => { c.received = !c.received; c.dirty = true; if (c.received) { if (!c.split) C.bankMark(c, null); } else { delete c.bankWait; delete c.bankOk; c.parts = []; if (c.split) C.splitReset(c); } c.receivedAt = c.received ? new Date().toISOString() : ""; saveCharges(); if (typeof auditLog === "function") { if (c.received) afterReceived(c, "manual"); else auditLog("unmarked", c, ""); } renderCharges(); if (typeof renderClosing === "function") renderClosing(); if (typeof cloudPush === "function") cloudPush(c); }),
        c.received && typeof makeReceipt === "function" ? act(t("rc_btn"), () => makeReceipt(c)) : null,
        typeof proofPick === "function" ? act(t("pr_btn_short"), () => proofPick(c, false)) : null,
        c.payload ? act(t("ch_wa"), () => sendWa(c)) : null,
        tplPicker(c),
        c.link ? act(t("ch_link_copy"), async () => { if (await recvGuard(c)) copyText(c.link, t("copied")); }) : null,
        c.payload ? act(t("ch_copy"), async () => { if (await recvGuard(c)) copyText(c.payload, t("pix_copied")); }) : null,
        act(t("ch_del"), async () => { if (!(await uiConfirm(t("ch_del_confirm"), { danger: true }))) return; if (typeof auditLog === "function") auditLog("deleted", c, fmtMoney(c.amount)); charges = charges.filter(x => x !== c); saveCharges(); if (typeof cloudDelete === "function") cloudDelete(c); renderCharges(); if (typeof renderClosing === "function") renderClosing(); }))));
  });
}
/* ---- Receber em partes: dinheiro, cartão, outro Pix (o restante de um Pix parcial ou qualquer parte) ---- */
let payCur = null;
function payOpen(c) { payCur = c; const rest = C.payRest(c); $("payInfo").textContent = t("pay_rest", { r: fmtMoney(rest), t: fmtMoney(c.amount) }); $("payAmt").value = C.moneyMask(String(Math.round(rest * 100))); $("payMethod").value = "dinheiro"; $("payModal").classList.remove("hidden"); $("payAmt").focus(); $("payAmt").select(); }
function payClose() { $("payModal").classList.add("hidden"); payCur = null; }
PeppeGuard.step("pix#pay", () => {
  $("payAmt").oninput = () => { $("payAmt").value = C.moneyMask($("payAmt").value.replace(/\D/g, "")); };
  $("payCancel").onclick = payClose; $("payModal").addEventListener("click", e => { if (e.target === $("payModal")) payClose(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("payModal").classList.contains("hidden")) payClose(); });
  $("payOk").onclick = () => {
    const c = payCur; if (!c) return; const v = C.moneyParse($("payAmt").value), rest = C.payRest(c);
    if (!(v > 0)) { toast(t("pay_bad")); return; } if (Math.round(v * 100) > Math.round(rest * 100)) { toast(t("pay_over", { r: fmtMoney(rest) }), 6000); return; }
    const m = $("payMethod").value, part = C.payAdd(c, { amount: v, method: m }); if (!part) return;
    const left = C.payRest(c); if (typeof auditLog === "function") auditLog("pay_part", c, t("pay_m_" + m) + " " + fmtMoney(part.amount) + " · " + t("ch_paid_rest", { p: fmtMoney(C.payPaid(c)), r: fmtMoney(left) }));
    saveCharges(); payClose(); toast(left > 0 ? t("pay_done", { m: t("pay_m_" + m), v: fmtMoney(part.amount), r: fmtMoney(left) }) : t("pay_full"), 6000);
    if (!left && typeof afterReceived === "function") afterReceived(c, "parts");
    renderCharges(); if (typeof renderClosing === "function") renderClosing(); if (typeof cloudPush === "function") cloudPush(c);
  };
});
PeppeGuard.step("pix#6", () => {
$("chFilter").onchange = renderCharges;
renderPixProfile(); renderCharges();
});
