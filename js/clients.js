/* Leitor QR - Peppe · js/clients.js
 * Clientes e itens frequentes para cobrar em poucos toques.
 * Depende de: base.js, pix.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Instruções soltas rodam em PeppeGuard.step(): se uma falhar, o erro vai para Ajustes > Diagnóstico e o resto continua.
 */
"use strict";
PeppeGuard.mod("clients");

/* ================= Clientes e itens frequentes ================= */
let clients = jget("peppe-clients", []), freqItems = jget("peppe-items", []), clientsArch = jget("peppe-clientsarch", []);   // arquivados (exclusão reversível); a chave só tem letras para entrar no backup
PeppeGuard.step("clients#1", () => {
  if (!Array.isArray(clients)) clients = [];
  if (!Array.isArray(freqItems)) freqItems = [];
  clients = clients.filter(c => c && typeof c.id === "string" && typeof c.name === "string").slice(0, 200);
  freqItems = freqItems.filter(i => i && typeof i.id === "string" && Number.isFinite(i.amount)).slice(0, 100);
});
const saveClients = () => { jset("peppe-clients", clients); jset("peppe-clientsarch", clientsArch); }, saveItems = () => jset("peppe-items", freqItems);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let selectedClient = null;
function renderClients() {
  const sel = $("pixClient"), cur = sel.value;
  sel.replaceChildren(el("option", { value: "", text: t("cl_none") }), ...clients.map(c => el("option", { value: c.id, text: c.name })), el("option", { value: "__new", text: t("cl_new") }));
  sel.value = clients.some(c => c.id === cur) || cur === "__new" ? cur : "";
  $("pixNewClient").classList.toggle("hidden", sel.value !== "__new");
  const chips = $("pixItems");
  chips.replaceChildren(...freqItems.map(i => el("button", { class: "small", type: "button", text: "★ " + (i.desc || t("ch_noname")) + " · " + fmtMoney(i.amount),
    onclick: () => { $("pixAmount").value = C.moneyMask(String(Math.round(i.amount * 100))); $("pixDesc").value = i.desc || ""; } })));
  const list = $("savedList"); list.replaceChildren();
  if (!clients.length && !freqItems.length) { list.append(el("p", { class: "hint", text: t("sv_empty") })); return; }
  clients.forEach(c => list.append(el("div", { class: "sv-row" }, el("span", { text: "👤 " + c.name + (c.phone ? " · " + c.phone : "") + (c.cpf ? " · CPF " + C.maskCpfDisplay(c.cpf) : "") }),
    el("span", {}, el("button", { class: "small", type: "button", text: "✏️", title: t("cl_edit_btn"), "aria-label": t("cl_edit_btn") + ": " + c.name, onclick: () => clientEdit(c) }),
      el("button", { class: "small", type: "button", text: "🗑", title: t("cl_arch_btn"), "aria-label": t("cl_arch_btn"), onclick: () => clientArchive(c) })))));
  clientsArch.forEach(c => list.append(el("div", { class: "sv-row", style: "opacity:.75" }, el("span", { text: "🗄 " + c.name + (c.phone ? " · " + c.phone : "") + " · " + t("cl_arch_label") }),
    el("span", {}, el("button", { class: "small", type: "button", text: "↩", title: t("cl_restore"), "aria-label": t("cl_restore"), onclick: () => clientRestore(c) }),
      el("button", { class: "small", type: "button", text: "🗑", title: t("cl_del_forever"), "aria-label": t("cl_del_forever"), onclick: () => clientErase(c) })))));
  freqItems.forEach(i => list.append(el("div", { class: "sv-row" }, el("span", { text: "★ " + (i.desc || t("ch_noname")) + " · " + fmtMoney(i.amount) }),
    el("button", { class: "small", type: "button", text: "🗑", "aria-label": t("ch_del"), onclick: async () => { if (!(await uiConfirm(t("sv_del_confirm"), { danger: true }))) return; freqItems = freqItems.filter(x => x !== i); saveItems(); renderClients(); } }))));
}
/* ---- Editar cliente (nome, telefone, CPF) ---- */
function clientEdit(c) {
  const old = document.getElementById("clEditModal"); if (old) old.remove();
  const name = el("input", { type: "text", maxlength: "40", value: c.name, placeholder: t("cl_ph_name"), autocomplete: "off", "aria-label": t("cl_edit_name") });
  const phone = el("input", { type: "tel", inputmode: "tel", value: c.phone || "", placeholder: t("cl_ph_phone"), autocomplete: "off", "aria-label": t("cl_edit_phone") });
  const cpf = el("input", { type: "text", inputmode: "numeric", value: c.cpf || "", placeholder: t("cl_ph_cpf"), autocomplete: "off", "aria-label": t("cl_edit_cpf") });
  phone.oninput = () => { const m = C.phoneMask(phone.value); if (m !== phone.value) phone.value = m; };
  cpf.oninput = () => { const m = C.cpfMask(cpf.value.replace(/\D/g, "").slice(0, 11)); if (m !== cpf.value) cpf.value = m; };
  const msg = el("p", { class: "hint", style: "color:#b3261e;font-weight:700", role: "alert" });
  const close = () => { m.remove(); document.removeEventListener("keydown", esc); }, esc = e => { if (e.key === "Escape") close(); };
  const save = async () => {
    const nm = name.value.replace(/\s+/g, " ").trim().slice(0, 40), digits = cpf.value.replace(/\D/g, "");
    if (!nm) { msg.textContent = t("cl_need_name"); name.focus(); return; }
    if (digits && !C.cpfValid(digits)) { msg.textContent = t("kv_cpf_bad"); cpf.focus(); return; }
    if (clients.some(x => x !== c && x.name.toLowerCase() === nm.toLowerCase())) { msg.textContent = t("cl_edit_dup"); name.focus(); return; }
    const oldName = c.name; let renameSales = false;
    if (nm !== oldName && charges.some(x => x && x.client === oldName)) renameSales = await uiConfirm(t("cl_edit_sales_ask", { a: oldName, b: nm }), { ok: t("cl_edit_yes"), cancel: t("cl_edit_no") });
    c.name = nm; c.phone = phone.value.trim(); if (digits) c.cpf = C.cpfMask(digits); else delete c.cpf;
    clients.sort((a, b) => a.name.localeCompare(b.name)); saveClients();
    if (renameSales) { charges.forEach(x => { if (x && x.client === oldName) { x.client = nm; x.dirty = true; } }); saveCharges(); }
    if (typeof auditLog === "function") auditLog("client_edit", { id: c.id }, (oldName === nm ? nm : oldName + " > " + nm).slice(0, 100));
    close(); renderClients(); if (typeof voceClientsRender === "function") voceClientsRender(); if (typeof voceWaKnown === "function") voceWaKnown(); toast(t("cl_edit_saved"));
  };
  const lab = (k, ctl) => el("label", {}, el("span", { text: t(k) }), ctl);
  const m = el("div", { id: "clEditModal", class: "modal", style: "z-index:95", role: "dialog", "aria-modal": "true", "aria-label": t("cl_edit_btn") },
    el("div", { class: "modal-card", style: "max-width:460px" },
      el("div", { class: "history-head", style: "flex-direction:row;flex-wrap:nowrap;justify-content:space-between;align-items:center" }, el("h2", { style: "margin:0", text: "✏️ " + t("cl_edit_btn") }), el("button", { type: "button", class: "small", style: "width:auto", text: "✕", "aria-label": t("rev_close"), onclick: close })),
      lab("cl_edit_name", name), lab("cl_edit_phone", phone), lab("cl_edit_cpf", cpf), msg,
      el("div", { class: "actions" }, el("button", { type: "button", text: t("cl_edit_cancel"), onclick: close }), el("button", { type: "button", class: "primary", text: t("cl_edit_save"), onclick: save }))));
  m.addEventListener("click", e => { if (e.target === m) close(); }); document.addEventListener("keydown", esc); document.body.append(m); name.focus();
}
// quem chama o cliente escolhido (usado ao gerar a cobrança)
const currentClient = () => clients.find(c => c.id === $("pixClient").value) || null;
PeppeGuard.step("clients#2", () => {
  $("pixClient").onchange = () => {
    const c = currentClient();
    $("pixNewClient").classList.toggle("hidden", $("pixClient").value !== "__new");
    if (c) { $("pixPhone").value = c.phone || ""; }
  };
  $("pixClientCpf").oninput = () => { const m = C.cpfMask($("pixClientCpf").value.replace(/\D/g, "").slice(0, 11)); if (m !== $("pixClientCpf").value) $("pixClientCpf").value = m; };
  $("pixClientPhone").oninput = () => { const m = C.phoneMask($("pixClientPhone").value); if (m !== $("pixClientPhone").value) $("pixClientPhone").value = m; };
  $("clientSave").onclick = () => {
    const name = $("pixClientName").value.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name) { toast(t("cl_need_name")); return; }
    if (clients.length >= 200) { toast(t("batch_full")); return; }
    const cpf = $("pixClientCpf").value.replace(/\D/g, "");
    if (cpf && !C.cpfValid(cpf)) { toast(t("kv_cpf_bad")); return; }
    const c = { id: newId(), name, phone: $("pixClientPhone").value.trim() }; if (cpf) c.cpf = C.cpfMask(cpf);
    clients.push(c); clients.sort((a, b) => a.name.localeCompare(b.name)); saveClients();
    $("pixClientName").value = ""; $("pixClientPhone").value = ""; $("pixClientCpf").value = "";
    renderClients(); $("pixClient").value = c.id; $("pixNewClient").classList.add("hidden"); $("pixPhone").value = c.phone; toast(t("cl_saved"));
  };
  $("itemSave").onclick = () => {
    const amount = C.moneyParse($("pixAmount").value), desc = $("pixDesc").value.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!amount) { toast(t("pix_amount_invalid")); return; }
    if (freqItems.length >= 100) { toast(t("batch_full")); return; }
    freqItems.push({ id: newId(), desc, amount }); saveItems(); renderClients(); toast(t("it_saved"));
  };
  renderClients();
});

/* ---- Dados do seu negócio (recibo, página do pagador e mensagens) ---- */
PeppeGuard.step("clients#biz", () => {
  settings.biz = Object.assign({ name: "", phone: "", doc: "" }, settings.biz);
  $("bizName").value = settings.biz.name; $("bizPhone").value = settings.biz.phone; $("bizDoc").value = settings.biz.doc;
  const save = () => { saveSettings(); if (typeof cloudOn === "function" && cloudOn()) { charges.forEach(c => { c.dirty = true; }); saveCharges(); } };
  $("bizName").oninput = () => { settings.biz.name = $("bizName").value.replace(/\s+/g, " ").slice(0, 60); save(); };
  $("bizPhone").oninput = () => { const m = C.phoneMask($("bizPhone").value); if (m !== $("bizPhone").value) $("bizPhone").value = m; settings.biz.phone = m; save(); };
  $("bizDoc").oninput = () => {
    const d = $("bizDoc").value.replace(/\D/g, "").slice(0, 14), m = d.length > 11 ? C.cnpjMask(d) : C.cpfMask(d);
    if (m !== $("bizDoc").value) $("bizDoc").value = m; settings.biz.doc = m; save();
  };
});
