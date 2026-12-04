/* Leitor QR - Peppe · js/dialog.js
 * Caixas de diálogo do próprio app (no lugar de confirm/prompt do navegador, que são feias, bloqueiam a página e somem em alguns celulares).
 * uiConfirm(msg, {ok, cancel, danger}) → Promise<boolean> · uiPrompt(msg, valorInicial, {ok, cancel, inputmode, mask, password, placeholder}) → Promise<string|null>.
 * Fila: se dois diálogos forem pedidos juntos, aparecem um depois do outro. Esc cancela, Enter confirma, Tab fica dentro do diálogo, o foco volta para onde estava.
 * Depende de: base.js ($, t). Se este módulo faltar, base.js cai nos diálogos do navegador.
 */
"use strict";
PeppeGuard.mod("dialog");

const dlg = { queue: [], busy: false, cur: null, back: null };
function dlgAsk(kind, msg, def, o) { return new Promise(res => { dlg.queue.push({ kind, msg: String(msg == null ? "" : msg), def: def == null ? "" : String(def), o: o || {}, res }); if (!dlg.busy) dlgNext(); }); }
function dlgNext() {
  const q = dlg.queue.shift(); if (!q) { dlg.busy = false; return; }
  dlg.busy = true; dlg.cur = q; dlg.back = document.activeElement;
  $("dlgMsg").textContent = q.msg; $("dlgOk").textContent = q.o.ok || t("dlg_ok"); $("dlgCancel").textContent = q.o.cancel || t("dlg_cancel"); $("dlgOk").classList.toggle("danger", !!q.o.danger);
  const inp = $("dlgInput"), eye = inp.parentNode.querySelector(".pw-eye"); (inp.parentNode.classList.contains("pw-wrap") ? inp.parentNode : inp).classList.toggle("hidden", q.kind !== "prompt"); inp.classList.toggle("hidden", q.kind !== "prompt"); if (eye) { eye.classList.toggle("hidden", !q.o.password); eye.setAttribute("aria-pressed", "false"); eye.textContent = "👁"; }
  if (q.kind === "prompt") { inp.type = q.o.password ? "password" : "text"; inp.value = q.def; inp.placeholder = q.o.placeholder || ""; inp.setAttribute("inputmode", q.o.inputmode || "text"); inp.setAttribute("aria-label", q.msg); inp.autocomplete = q.o.password ? "current-password" : "off"; }
  $("dlgModal").classList.remove("hidden");
  setTimeout(() => { if (q.kind === "prompt") { inp.focus(); inp.select(); } else (q.o.danger ? $("dlgCancel") : $("dlgOk")).focus(); }, 20);
}
function dlgClose(ok) {
  const q = dlg.cur; if (!q) return; dlg.cur = null; $("dlgModal").classList.add("hidden");
  const val = q.kind === "prompt" ? (ok ? $("dlgInput").value : null) : !!ok; $("dlgInput").value = "";
  try { if (dlg.back && dlg.back.focus && document.contains(dlg.back)) dlg.back.focus(); } catch { /* */ }
  q.res(val); setTimeout(dlgNext, 0);
}
window.PeppeDialog = { confirm: (m, o) => dlgAsk("confirm", m, "", o), prompt: (m, d, o) => dlgAsk("prompt", m, d, o) };
PeppeGuard.step("dialog#1", () => {
  $("dlgOk").onclick = () => dlgClose(true); $("dlgCancel").onclick = () => dlgClose(false);
  $("dlgModal").addEventListener("click", e => { if (e.target === $("dlgModal")) dlgClose(false); });
  $("dlgInput").addEventListener("input", () => { const q = dlg.cur; if (q && q.o.mask) { const m = q.o.mask($("dlgInput").value); if (m !== $("dlgInput").value) $("dlgInput").value = m; } });
  $("dlgModal").addEventListener("keydown", e => {
    if (!dlg.cur) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dlgClose(false); }
    else if (e.key === "Enter" && e.target === $("dlgInput")) { e.preventDefault(); dlgClose(true); }
    else if (e.key === "Tab") { const f = [$("dlgInput"), $("dlgModal").querySelector(".pw-eye"), $("dlgCancel"), $("dlgOk")].filter(x => x && !x.closest(".hidden")); const i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
  }, true);
});
PeppeGuard.step("dialog#eyes", () => { document.querySelectorAll('input[type="password"]').forEach(attachPwEye); attachPwEye($("dlgInput")); });
