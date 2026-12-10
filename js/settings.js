/* Leitor QR - Peppe · js/settings.js
 * Ajustes: preferências, voz, banco e instalação.
 * Depende de: base.js, pix.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * As instruções soltas (ligação de eventos e renders iniciais) rodam em PeppeGuard.step(): se uma falhar,
 * o erro é registrado em Ajustes > Diagnóstico e o resto do módulo continua.
 */
"use strict";
PeppeGuard.mod("settings");

/* ================= Ajustes ================= */
function populateBank() {
  const sb = $("setBank");
  sb.replaceChildren(el("option", { value: "", text: t("set_bank_none") }));
  C.BANK_SITES.forEach(b => sb.append(el("option", { value: b.id, text: b.name })));
  sb.value = settings.bank || "";
}
PeppeGuard.step("settings#1", () => {
$("setBank").onchange = e => { settings.bank = e.target.value; saveSettings(); if (current) renderExtra(currentInfo); };
});

function bindSettings() {
  $("setVoice").checked = settings.voice;
  $("setBeep").checked = settings.beep; $("setVibrate").checked = settings.vibrate;
  $("setAutoOpen").checked = settings.autoOpen; $("setAutoLookup").checked = settings.autoLookup; $("setGuide").checked = settings.guide; $("setPhotoCoach").checked = settings.photoCoach !== false; $("setPayeeStrict").checked = settings.payeeStrict === true; $("setProofExpert").checked = settings.proofExpert !== false; $("setPayeeAliases").value = C.parseAliases(settings.payeeAliases).join("\n"); $("setProofQuick").checked = settings.proofQuick !== false; $("setCartFocus").checked = settings.cartFocus !== false; $("setKeepAwake").checked = settings.keepAwake !== false; $("setHideQty").checked = settings.hideQty !== false; $("setAdjPresets").value = C.adjPresetsText(C.parseAdjPresets(settings.adjPresets)); $("setWaObs").checked = settings.waObs === true; $("setWaItems").checked = settings.waItems !== false; $("setWaMode").value = ["link", "split", "one"].includes(settings.waMode) ? settings.waMode : ""; $("setPublicUrl").value = settings.publicUrl || ""; $("setHideDirect").checked = settings.hideDirect === true; $("setSoloVoce").checked = settings.soloVoce === true; if (window.PeppeAwake && !PeppeAwake.supported) $("setKeepAwakeDesc").textContent = t("set_keepawake_off"); $("setSaleCode").checked = settings.saleCode !== false; $("setSeller").value = settings.seller || ""; $("setWaDefault").value = settings.waDefault || ""; $("setSpeak").value = settings.speakLevel === "full" ? "full" : "short"; $("setBankFirst").value = ["copy", "app", "site"].includes(settings.bankOpen) ? settings.bankOpen : "copy";
  $("setRate").value = settings.rate; $("rateVal").textContent = Number(settings.rate).toFixed(2).replace(/0$/, "") + "×";
  $("scanMode").value = settings.mode; $("continuousToggle").checked = settings.continuous; $("batchToggle").checked = settings.batchMode;
  const noSynth = !synth;
  $("setVoice").disabled = $("setVoicePick").disabled = $("setRate").disabled = $("testVoice").disabled = noSynth;
  $("voiceBtn").classList.toggle("hidden", noSynth);
}
PeppeGuard.step("settings#2", () => {
$("setVoice").onchange = e => { settings.voice = e.target.checked; saveSettings(); updateVoiceBtn(); if (settings.voice) { primeVoice(); say(t("say_voice_on")); } else if (synth) synth.cancel(); };
$("setBeep").onchange = e => { settings.beep = e.target.checked; saveSettings(); };
$("setVibrate").onchange = e => { settings.vibrate = e.target.checked; saveSettings(); };
$("setAutoOpen").onchange = e => { settings.autoOpen = e.target.checked; saveSettings(); };
$("setAutoLookup").onchange = e => { settings.autoLookup = e.target.checked; saveSettings(); };
$("setBankFirst").onchange = e => { settings.bankOpen = e.target.value; saveSettings(); };
$("setSpeak").onchange = e => { settings.speakLevel = e.target.value; saveSettings(); };
$("setPhotoCoach").onchange = e => { settings.photoCoach = e.target.checked; saveSettings(); };
$("appVerTxt").textContent = "v" + APP_VERSION; $("updateNowBtn").onclick = () => atualizarApp();
$("setWaDefault").oninput = e => { const m = C.phoneMask(e.target.value); if (m !== e.target.value) e.target.value = m; settings.waDefault = C.waPhone(m) ? m : ""; saveSettings(); };
$("setSaleCode").onchange = e => { settings.saleCode = e.target.checked; saveSettings(); };
$("setSeller").oninput = e => { settings.seller = e.target.value.slice(0, 30); saveSettings(); };
$("setProofExpert").onchange = e => { settings.proofExpert = e.target.checked; saveSettings(); };
$("setPayeeAliases").onchange = e => { const l = C.parseAliases(e.target.value); settings.payeeAliases = l.join("\n"); e.target.value = settings.payeeAliases; saveSettings(); };
$("setWaItems").onchange = e => { settings.waItems = e.target.checked; saveSettings(); };
$("setWaMode").onchange = e => { settings.waMode = e.target.value; saveSettings(); };
$("setPublicUrl").onchange = e => {
  const raw = e.target.value.trim(), b = C.payBase(raw);
  if (raw && !b) { toast(t("set_publicurl_bad")); e.target.value = settings.publicUrl || ""; return; }
  settings.publicUrl = b; e.target.value = b; saveSettings();
};
$("setAdjPresets").onchange = e => { const l = C.parseAdjPresets(e.target.value); settings.adjPresets = C.adjPresetsText(l); e.target.value = settings.adjPresets; saveSettings(); if (typeof voceAdjPresetsRender === "function") voceAdjPresetsRender(); if (l.length === 0) toast("Atalhos padrão: −5%, −10%, +10%."); };
$("setWaObs").onchange = e => { settings.waObs = e.target.checked; saveSettings(); };
$("setHideQty").onchange = e => { settings.hideQty = e.target.checked; saveSettings(); renderVoce(); };
$("setHideDirect").onchange = e => { settings.hideDirect = e.target.checked; saveSettings(); renderVoce(); };
$("setSoloVoce").onchange = e => { settings.soloVoce = e.target.checked; saveSettings(); if (e.target.checked) { settings.hideDirect = true; $("setHideDirect").checked = true; settings.hideQty = true; $("setHideQty").checked = true; saveSettings(); voceFocus = settings.cartFocus !== false; renderVoce(); go("voce"); } else renderVoce(); };
$("setDivAlert").checked = settings.divAlert !== false;
$("setDivAlert").onchange = e => { settings.divAlert = e.target.checked; saveSettings(); };
$("setKeepAwake").onchange = e => { settings.keepAwake = e.target.checked; saveSettings(); if (window.PeppeAwake) PeppeAwake.sync(); };
$("setCartFocus").onchange = e => { settings.cartFocus = e.target.checked; saveSettings(); };
$("setProofQuick").onchange = e => { settings.proofQuick = e.target.checked; saveSettings(); };
$("setPayeeStrict").onchange = e => { settings.payeeStrict = e.target.checked; saveSettings(); };
$("setGuide").onchange = e => { settings.guide = e.target.checked; saveSettings(); if (running) startGuide(); };
$("setRate").oninput = e => { settings.rate = Number(e.target.value); $("rateVal").textContent = settings.rate.toFixed(2).replace(/0$/, "") + "×"; saveSettings(); };
$("setVoicePick").onchange = e => { if (e.target.value) settings.voices[lang] = e.target.value; else delete settings.voices[lang]; saveSettings(); updateVoiceUsing(); say(t("set_test_phrase")); };
$("testVoice").onclick = () => { const was = settings.voice; settings.voice = true; primeVoice(); say(t("set_test_phrase")); settings.voice = was; };
$("clearAll").onclick = async () => {
  if (!(await uiConfirm(t("set_clear_confirm"), { danger: true }))) return;
  try { Object.keys(localStorage).filter(k => k.startsWith("peppe-")).forEach(k => localStorage.removeItem(k)); } catch {}
  if (typeof voceBtns !== "undefined") { voceBtns = []; voceEdit = false; } if (typeof recurring !== "undefined") recurring = []; pixProfile = null; pixEditing = false; pixShowKey = false; charges = []; if (typeof clients !== "undefined") { clients = []; freqItems = []; }
  if (typeof cloud !== "undefined") { cloud = { api: "", token: "", email: "", hook: "", lastEvent: 0, pendingDel: [] }; if (typeof stopCloudPoll === "function") stopCloudPoll(); } historyItems = []; libraryItems = []; batch = C.newBatch(); lastBatch = null; expected = { items: [] }; buildExpectedMap(); $("invText").value = ""; settings = Object.assign({}, DEFAULTS, { voices: {} }); lang = "pt";
  $("language").value = lang; settings.features = C.cleanFeatures({}, C.featureDefaults(false)); settings.onboarded = false; bindSettings(); applyI18n(); toast(t("set_cleared"));
};
});
