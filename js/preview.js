/* Leitor QR - Peppe · js/preview.js
 * Prévia da mensagem antes de abrir o WhatsApp (editável).
 * Depende de: base.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Instruções soltas rodam em PeppeGuard.step(): se uma falhar, o erro vai para Ajustes > Diagnóstico e o resto continua.
 */
"use strict";
PeppeGuard.mod("preview");

/* ================= Prévia do WhatsApp ================= */
let pvCharge = null, pvTpl = "", pvText0 = "", pvWho = "";
let pvPhone = "", pvReturn = null, pvCodeVal = "", pvSplit = false, pvStage = 1;   // pvStage 2 = (modo dois passos) o botão principal passa a enviar o código
function pvToRender(usingDef) {
  const num = C.waPhone(pvPhone);
  $("pvTo").textContent = num ? t("pv_to", { who: (usingDef ? t("pv_default") + " · " : pvWho ? pvWho + " · " : "") + "+" + num }) : t("pv_nophone");
  $("pvPhoneBtn").textContent = num ? t("pv_ph_btn2") : t("pv_ph_btn");
}
function showWaPreview(o) {
  pvPhone = o.phone || ""; pvReturn = document.activeElement; const usingDef = !C.waPhone(pvPhone) && C.waPhone(settings.waDefault || ""); if (usingDef) pvPhone = settings.waDefault;
  pvCharge = o.charge || null; pvTpl = o.tpl || ""; pvWho = o.who || ""; pvToRender(usingDef);
  $("pvShare").classList.toggle("hidden", !navigator.share);
  $("pvText").value = o.text || ""; pvText0 = $("pvText").value; $("pvPhoneModal").classList.add("hidden");
  pvCodeVal = String(o.code || ""); pvSplit = !!(pvCodeVal && o.split);
  $("pvCodeBox").classList.toggle("hidden", !pvCodeVal); $("pvCode").value = pvCodeVal; $("pvStep").textContent = ""; pvStage = 1; $("pvCodeModal").classList.add("hidden");
  $("pvCodeTitle").textContent = t(pvSplit ? "pv_code_title" : "pv_code_title2");
  $("pvSend").textContent = t(pvCodeVal ? "pv_send1" : "pv_send"); $("pvSend").classList.add("primary");
  $("previewModal").classList.remove("hidden");
  $("pvText").focus();
}
function closeWaPreview() {
  $("previewModal").classList.add("hidden");
  try { if (pvReturn && pvReturn.focus) pvReturn.focus(); } catch {}
}
PeppeGuard.step("preview#1", () => {
  $("pvClose").onclick = closeWaPreview;
  $("pvShare").onclick = async () => { try { await navigator.share({ text: $("pvText").value }); closeWaPreview(); } catch { /* cancelou */ } };
  $("pvCopy").onclick = () => copyText($("pvText").value, t("pv_copied"));
  const pvDesktop = () => !(navigator.userAgentData ? navigator.userAgentData.mobile : /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ""));
  const pvCodeClose = () => { $("pvCodeModal").classList.add("hidden"); try { $("pvCodeSend").focus(); } catch {} };
  const pvCodeSendNow = () => { openUrl(C.waLink(pvPhone, pvCodeVal), "peppe_wa"); pvCodeClose(); closeWaPreview(); };
  $("pvSend").onclick = () => {
    if (pvStage === 2) { pvCodeSendNow(); return; }   // modo dois passos: o MESMO botão principal agora envia o código
    openUrl(C.waLink(pvPhone, $("pvText").value, { noAstral: pvDesktop() }), "peppe_wa");
    if (!pvCodeVal) { closeWaPreview(); return; }   // com código separado a prévia fica aberta para o 2º envio
    $("pvStep").textContent = t(pvSplit ? "pv_step1_done" : "pv_step1_opt");
    if (pvSplit) { pvStage = 2; $("pvSend").textContent = t("pv_code_send"); }   // continua primário; sem 2º botão verde para confundir
  };
  $("pvCodeCopy").onclick = () => copyText(pvCodeVal, t("pv_code_copied"));
  $("pvCodeSend").onclick = () => {   // 👁 abre a janelinha: o cliente vê o código e só então envia (ou copia)
    $("pvCodeMTo").textContent = $("pvTo").textContent; $("pvCode").value = pvCodeVal; $("pvCodeModal").classList.remove("hidden"); $("pvCodeGo").focus();
  };
  $("pvCodeGo").onclick = pvCodeSendNow;
  /* 📱 Número/nome direto na prévia: busca (nome ou telefone) entre os clientes; se não tiver, cadastra ali mesmo */
  let phDigits = "";
  const phNorm = x => C.normTxt(String(x || ""));
  const phHits = q => {
    const toks = phNorm(q).split(/\s+/).filter(Boolean), dq = String(q).replace(/\D/g, "");
    return (typeof clients !== "undefined" ? clients : []).filter(c => { const h = phNorm(c.name), d = String(c.phone || "").replace(/\D/g, ""); return toks.length && toks.every(k => h.includes(k) || (/^\d+$/.test(k) && d.includes(k))) || (dq.length >= 3 && d.includes(dq)); }).slice(0, 8);
  };
  const phKnown = () => {
    const ok = !!C.waPhone(phDigits), hit = ok && typeof clientsByNum === "function" ? clientsByNum(phDigits)[0] : null;
    if (hit && !$("pvPhName").value.trim()) $("pvPhName").value = hit.name;
    $("pvPhKnown").textContent = hit ? t("cl_wa_known", { n: hit.name }) : ""; $("pvPhSave").disabled = !ok;
  };
  const phApply = async (digits, name) => {   // grava na venda e na lista de clientes e já usa
    if (!C.waPhone(digits)) { toast(t("pv_ph_bad")); return; }
    const nm = String(name || "").replace(/\s+/g, " ").trim().slice(0, 40);
    pvPhone = digits; if (nm) pvWho = nm;
    if (typeof voceWaRemember === "function") voceWaRemember(digits);
    if (nm && typeof clientUpsert === "function") { try { await clientUpsert(nm, digits); } catch (e) { PeppeGuard.log("pv:cliente", e); } }
    if (pvCharge) {   // a venda guarda número e nome; o texto é refeito (com «Olá, Nome») só se ainda não foi editado à mão
      pvCharge.phone = String(C.waPhone(digits)).slice(0, 15); if (nm) pvCharge.client = nm; pvCharge.dirty = true; if (typeof saveCharges === "function") saveCharges();
      if ($("pvText").value === pvText0 && typeof waPreviewOpts === "function") { const o = waPreviewOpts(pvCharge, pvTpl); $("pvText").value = o.text; pvText0 = o.text; }
      else if (nm) toast(t("pv_ph_keep"));
    }
    pvToRender(false); $("pvPhoneModal").classList.add("hidden"); toast(t("pv_ph_saved"));
    try { $("pvSend").focus(); } catch {}
  };
  const phFormShow = (name, digits) => { phDigits = digits; $("pvPhName").value = name; $("pvPhNum").value = C.phoneMask(digits); $("pvPhForm").classList.remove("hidden"); phKnown(); (digits ? $("pvPhName") : $("pvPhNum")).focus(); };
  const phRender = () => {
    const q = $("pvPhFind").value.trim(), box = $("pvPhRes"); $("pvPhForm").classList.add("hidden");
    const chip = (who, n, ph) => el("button", { type: "button", class: "small", text: (who ? "👤 " + who : t("pv_ph_noname")) + " · " + (ph || C.phoneMask(n)), onclick: () => phApply(n, who) });
    if (!q) {   // sem digitar: recentes, sempre identificados (nome ou «sem nome») para não ficar número solto
      const l = Array.isArray(settings.waRecent) ? settings.waRecent : [];
      box.replaceChildren(...(l.length ? [el("span", { class: "hint", text: t("pv_ph_recent") })] : []), ...l.map(n => chip(typeof clientsByNum === "function" ? ((clientsByNum(n)[0] || {}).name || "") : "", n)));
      return;
    }
    const hits = phHits(q), dq = q.replace(/\D/g, ""), onlyNum = /^[\d\s().+-]+$/.test(q);
    const items = hits.map(c => chip(c.name, String(c.phone || "").replace(/\D/g, ""), c.phone));
    items.push(el("button", { type: "button", class: "small", text: t("pv_ph_new", { q: q.slice(0, 30) }), onclick: () => phFormShow(onlyNum ? "" : q.slice(0, 40), onlyNum ? dq : "") }));
    box.replaceChildren(...(hits.length ? [] : [el("span", { class: "hint", text: t("pv_ph_none") })]), ...items);
  };
  $("pvPhoneBtn").onclick = () => {
    const cur = C.waPhone(pvPhone); $("pvPhCur").textContent = cur ? t("pv_ph_cur", { who: pvWho ? pvWho + " · " : "", n: "+" + cur }) : t("pv_nophone");
    $("pvPhFind").value = ""; phRender(); $("pvPhoneModal").classList.remove("hidden"); $("pvPhFind").focus();
  };
  $("pvPhFind").oninput = phRender;
  $("pvPhNum").oninput = e => { phDigits = e.target.value.replace(/\D/g, ""); e.target.value = C.phoneMask(phDigits); phKnown(); };
  $("pvPhClose").onclick = () => $("pvPhoneModal").classList.add("hidden");
  $("pvPhoneModal").addEventListener("click", e => { if (e.target === $("pvPhoneModal")) $("pvPhoneModal").classList.add("hidden"); });
  $("pvPhSave").onclick = () => phApply(phDigits, $("pvPhName").value);
  $("previewModal").addEventListener("click", e => { if (e.target === $("previewModal")) closeWaPreview(); });
  document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if (!$("pvPhoneModal").classList.contains("hidden")) { $("pvPhoneModal").classList.add("hidden"); return; } if (!$("pvCodeModal").classList.contains("hidden")) { $("pvCodeModal").classList.add("hidden"); return; } if (!$("previewModal").classList.contains("hidden")) closeWaPreview(); });
});
