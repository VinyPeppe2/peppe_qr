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
    el("button", { class: "small", type: "button", text: "🗑", title: t("cl_arch_btn"), "aria-label": t("cl_arch_btn"), onclick: () => clientArchive(c) }))));
  clientsArch.forEach(c => list.append(el("div", { class: "sv-row", style: "opacity:.75" }, el("span", { text: "🗄 " + c.name + (c.phone ? " · " + c.phone : "") + " · " + t("cl_arch_label") }),
    el("span", {}, el("button", { class: "small", type: "button", text: "↩", title: t("cl_restore"), "aria-label": t("cl_restore"), onclick: () => clientRestore(c) }),
      el("button", { class: "small", type: "button", text: "🗑", title: t("cl_del_forever"), "aria-label": t("cl_del_forever"), onclick: () => clientErase(c) })))));
  freqItems.forEach(i => list.append(el("div", { class: "sv-row" }, el("span", { text: "★ " + (i.desc || t("ch_noname")) + " · " + fmtMoney(i.amount) }),
    el("button", { class: "small", type: "button", text: "🗑", "aria-label": t("ch_del"), onclick: async () => { if (!(await uiConfirm(t("sv_del_confirm"), { danger: true }))) return; freqItems = freqItems.filter(x => x !== i); saveItems(); renderClients(); } }))));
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
