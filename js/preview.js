/* Leitor QR - Peppe · js/preview.js
 * Prévia da mensagem antes de abrir o WhatsApp (editável).
 * Depende de: base.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Instruções soltas rodam em PeppeGuard.step(): se uma falhar, o erro vai para Ajustes > Diagnóstico e o resto continua.
 */
"use strict";
PeppeGuard.mod("preview");

/* ================= Prévia do WhatsApp ================= */
let pvPhone = "", pvReturn = null, pvCodeVal = "", pvSplit = false;
function showWaPreview(o) {
  pvPhone = o.phone || ""; pvReturn = document.activeElement; const usingDef = !C.waPhone(pvPhone) && C.waPhone(settings.waDefault || ""); if (usingDef) pvPhone = settings.waDefault;
  const num = C.waPhone(pvPhone);
  $("pvTo").textContent = num ? t("pv_to", { who: (usingDef ? t("pv_default") + " · " : o.who ? o.who + " · " : "") + "+" + num }) : t("pv_nophone");
  $("pvShare").classList.toggle("hidden", !navigator.share);
  $("pvText").value = o.text || "";
  pvCodeVal = String(o.code || ""); pvSplit = !!(pvCodeVal && o.split);
  $("pvCodeBox").classList.toggle("hidden", !pvCodeVal); $("pvCode").value = pvCodeVal; $("pvStep").textContent = ""; $("pvCodeSend").classList.remove("primary");
  $("pvCodeTitle").textContent = t(pvSplit ? "pv_code_title" : "pv_code_title2");
  $("pvSend").textContent = t(pvSplit ? "pv_send1" : "pv_send"); $("pvSend").classList.add("primary");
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
  $("pvSend").onclick = () => {
    openUrl(C.waLink(pvPhone, $("pvText").value, { noAstral: pvDesktop() }), "peppe_wa");
    if (!pvCodeVal) { closeWaPreview(); return; }   // com código separado a prévia fica aberta para o 2º envio
    $("pvStep").textContent = t(pvSplit ? "pv_step1_done" : "pv_step1_opt"); $("pvSend").classList.remove("primary"); if (pvSplit) $("pvCodeSend").classList.add("primary");
  };
  $("pvCodeCopy").onclick = () => copyText(pvCodeVal, t("pv_code_copied"));
  $("pvCodeSend").onclick = () => { openUrl(C.waLink(pvPhone, pvCodeVal), "peppe_wa"); closeWaPreview(); };
  $("previewModal").addEventListener("click", e => { if (e.target === $("previewModal")) closeWaPreview(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("previewModal").classList.contains("hidden")) closeWaPreview(); });
});
