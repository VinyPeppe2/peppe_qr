/* Leitor QR - Peppe · js/chavepix.js
 * Janela «Cadastrar a chave Pix»: abre sozinha quando alguém tenta cobrar (Você, Loja) ou liga o modo simples sem chave salva,
 * no lugar de mandar a pessoa para a aba Pix. Guarda o mesmo perfil da aba Pix (peppe-pixprofile) e continua o que estava sendo feito.
 * Depende de: base.js, pix.js (pixProfile, renderPixProfile), core.js
 */
"use strict";
PeppeGuard.mod("chavepix");

let psAfter = null;
function psHint() {
  const ty = $("psType").value, v = $("psKey").value, d = v.replace(/\D/g, "");
  if (ty === "cpf" && d.length === 11) return t(C.cpfValid(d) ? "kv_cpf_ok" : "kv_cpf_bad");
  if (ty === "cnpj" && d.length === 14) return t(C.cnpjValid(d) ? "kv_cnpj_ok" : "kv_cnpj_bad");
  const kind = C.pixKeyKind(C.normalizePixKey(v));
  return ty === "auto" && kind ? t("pixkey_" + kind) : "";
}
function psType() {
  const ty = $("psType").value;
  $("psKey").placeholder = (typeof KEYPH !== "undefined" && KEYPH[ty]) || t("pix_key_ph");
  $("psKey").inputMode = (typeof KEYMODE !== "undefined" && KEYMODE[ty]) || "text";
  $("psKey").value = C.keyMask(ty, $("psKey").value); $("psKeyHint").textContent = psHint();
}
function pixSetupClose() { $("pixSetupModal").classList.add("hidden"); psAfter = null; }
function pixSetupOpen(after) {
  psAfter = typeof after === "function" ? after : null;
  $("psType").value = "auto"; $("psKey").value = ""; $("psMsg").textContent = ""; $("psKeyHint").textContent = ""; psType();
  const biz = (settings.biz && settings.biz.name) || "";   // só sugere: a pessoa confere
  $("psName").value = biz ? C.sanitizePixText(biz, 25) : ""; $("psCity").value = "";
  $("pixSetupModal").classList.remove("hidden"); $("psKey").focus();
}
function pixSetupSave() {
  const ty = $("psType").value, key = C.normalizePixKey($("psKey").value), name = C.sanitizePixText($("psName").value, 25), city = C.sanitizePixText($("psCity").value, 15);
  const fail = (m, f) => { $("psMsg").textContent = t(m); if (f) f.focus(); };
  if (!key) return fail("ps_need_key", $("psKey"));
  if ((ty === "cpf" && !C.cpfValid(key)) || (ty === "cnpj" && !C.cnpjValid(key))) return fail(ty === "cpf" ? "kv_cpf_bad" : "kv_cnpj_bad", $("psKey"));
  if (!name) return fail("ps_need_name", $("psName"));
  if (!city) return fail("ps_need_city", $("psCity"));
  pixProfile = { key, name, city }; jset("peppe-pixprofile", pixProfile); pixEditing = false; pixShowKey = false;
  try { renderPixProfile(); } catch (e) { PeppeGuard.log("chavepix:render", e); }
  if (typeof auditLog === "function") auditLog("pix_key_set", {}, "chave cadastrada");
  const go_ = psAfter; pixSetupClose(); toast(t("pp_saved")); if (go_) setTimeout(go_, 50);
}
PeppeGuard.step("chavepix#1", () => {
  $("psType").onchange = psType;
  $("psKey").oninput = () => { const ty = $("psType").value; if (ty !== "auto") { const m = C.keyMask(ty, $("psKey").value); if (m !== $("psKey").value) $("psKey").value = m; } $("psKeyHint").textContent = psHint(); $("psMsg").textContent = ""; };
  $("psSave").onclick = pixSetupSave; $("psCancel").onclick = $("psClose").onclick = pixSetupClose;
  $("pixSetupModal").addEventListener("click", e => { if (e.target === $("pixSetupModal")) pixSetupClose(); });
  $("pixSetupModal").addEventListener("keydown", e => { if (e.key === "Escape") pixSetupClose(); else if (e.key === "Enter" && e.target.tagName === "INPUT") pixSetupSave(); });
  const so = $("setSoloVoce"); if (so) so.addEventListener("change", () => { if (so.checked && !pixProfile) pixSetupOpen(); });   // modo simples precisa da chave
});
