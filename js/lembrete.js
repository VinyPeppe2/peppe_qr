/* Leitor QR - Peppe · js/lembrete.js
 * Lembrete gentil de backup: se faz N dias (padrão 3) que você não exporta e há dados no aparelho, mostra uma faixa
 * «Fazer backup agora / Depois» (Depois = só volta amanhã). Em Ajustes: Não lembrar / todo dia / 3 / 7 dias.
 * Depende de: base.js, main.js (botão bkExport)
 */
"use strict";
PeppeGuard.mod("lembrete");

const bkToday = () => { const n = new Date(); return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0"); };
const bkDaysSince = () => { const x = Date.parse(settings.lastBackup || ""); return Number.isFinite(x) ? Math.floor((Date.now() - x) / 86400000) : null; };
const bkHasData = () => (typeof charges !== "undefined" && charges.length > 0) || (typeof clients !== "undefined" && clients.length > 0) || (typeof promos !== "undefined" && promos.length > 0);
function bkLastText() {
  const off = !(Number(settings.bkRemind) > 0), d = bkDaysSince(); $("bkLast").textContent = (off ? t("bkr_off_line") + " " : "") + (d === null ? t("bkr_never") : t("bkr_last", { d: new Date(settings.lastBackup).toLocaleDateString(lang === "pt" ? "pt-BR" : lang === "es" ? "es" : "en-GB"), n: String(d) }));
}
function bkRemindCheck() {
  const bar = $("bkBar"), days = Math.max(0, Number(settings.bkRemind) || 0); bkLastText();
  if (!bar) return;
  const d = bkDaysSince(), due = days > 0 && bkHasData() && (d === null || d >= days) && settings.bkSnooze !== bkToday();
  if (due) $("bkBarText").textContent = d === null ? t("bkr_text_never") : t("bkr_text", { n: String(d) });
  bar.classList.toggle("hidden", !due);
}
PeppeGuard.step("lembrete#1", () => {
  $("setBkRemind").value = String(Math.max(0, Number(settings.bkRemind) || 0)); if (!$("setBkRemind").value) $("setBkRemind").value = "3";
  $("setBkRemind").onchange = e => { settings.bkRemind = Number(e.target.value) || 0; saveSettings(); bkRemindCheck(); };
  $("bkBarNow").onclick = () => $("bkExport").click();
  $("bkBarOff").onclick = async () => {   // «não lembrar mais»: desliga, mostra o caminho manual e deixa desfazer
    const prev = Number(settings.bkRemind) || 3; settings.bkRemind = 0; saveSettings(); $("setBkRemind").value = "0"; bkRemindCheck();
    if (!(await uiConfirm(t("bkr_off_msg"), { ok: t("bkr_off_ok"), cancel: t("bkr_off_undo") }))) { settings.bkRemind = prev; saveSettings(); $("setBkRemind").value = String(prev); bkRemindCheck(); }
  };
  $("bkBarLater").onclick = () => { settings.bkSnooze = bkToday(); saveSettings(); bkRemindCheck(); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) bkRemindCheck(); });
  setTimeout(bkRemindCheck, 3000); bkLastText();
});
