/* Leitor QR - Peppe · js/preview.js
 * Prévia da mensagem antes de abrir o WhatsApp (editável).
 * Depende de: base.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Instruções soltas rodam em PeppeGuard.step(): se uma falhar, o erro vai para Ajustes > Diagnóstico e o resto continua.
 */
"use strict";
PeppeGuard.mod("preview");

/* ================= Prévia do WhatsApp ================= */
let pvPhone = "", pvReturn = null;
function showWaPreview(o) {
  pvPhone = o.phone || ""; pvReturn = document.activeElement;
  const num = C.waPhone(pvPhone);
  $("pvTo").textContent = num ? t("pv_to", { who: (o.who ? o.who + " · " : "") + "+" + num }) : t("pv_nophone");
  $("pvText").value = o.text || "";
  $("previewModal").classList.remove("hidden");
  $("pvText").focus();
}
function closeWaPreview() {
  $("previewModal").classList.add("hidden");
  try { if (pvReturn && pvReturn.focus) pvReturn.focus(); } catch {}
}
PeppeGuard.step("preview#1", () => {
  $("pvClose").onclick = closeWaPreview;
  $("pvCopy").onclick = () => copyText($("pvText").value, t("pv_copied"));
  $("pvSend").onclick = () => { openUrl(C.waLink(pvPhone, $("pvText").value)); closeWaPreview(); };
  $("previewModal").addEventListener("click", e => { if (e.target === $("previewModal")) closeWaPreview(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("previewModal").classList.contains("hidden")) closeWaPreview(); });
});
