"use strict";
/* Leitor QR - Peppe · js/voceclientes.js
 * Clientes na aba Você (📱): nome ou apelido ao lado do telefone, lista com busca e aviso de número repetido.
 * Usa a mesma lista «Clientes» das Configurações (peppe-clients), só neste aparelho. O nome vai para a venda e para a saudação do WhatsApp. */
PeppeGuard.mod("voceclientes");

const clientNum = c => C.waPhone(String((c && c.phone) || "").replace(/\D/g, ""));
const clientNameKey = s => C.normTxt(String(s || "")).replace(/\s+/g, " ").trim();
const clientsByNum = d => { const n = C.waPhone(d); return n ? clients.filter(c => clientNum(c) === n) : []; };

/* Cadastra (ou reaproveita) o cliente. Número já cadastrado com OUTRO nome: pergunta, e deixa seguir se a pessoa quiser. Devolve o cliente usado ou null. */
async function clientUpsert(name, digits) {
  name = String(name || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name || !C.waPhone(digits)) return null;
  const same = clientsByNum(digits);
  const mine = same.find(c => clientNameKey(c.name) === clientNameKey(name)); if (mine) return mine;
  const back = clientsArch.find(c => clientNum(c) === C.waPhone(digits) && clientNameKey(c.name) === clientNameKey(name)); if (back) { clientRestore(back); return clients.find(c => c.id === back.id) || null; }
  if (same.length && !(await uiConfirm(t("cl_dup_ask", { n: same[0].name, m: name, p: C.phoneMask(digits) }), { ok: t("cl_dup_ok"), cancel: t("cl_dup_no") }))) return same[0];
  if (clients.length >= 200) { toast(t("batch_full")); return null; }
  const c = { id: newId(), name, phone: C.phoneMask(digits) };
  clients.push(c); clients.sort((a, b) => a.name.localeCompare(b.name)); saveClients(); if (typeof renderClients === "function") renderClients();
  if (typeof auditLog === "function") auditLog("client_add", { id: c.id }, name.slice(0, 40));
  toast(t("cl_wa_saved", { n: name })); voceClientsRender();
  return c;
}
/* Arquivar = «apagar» reversível (soft delete): some das listas e do preenchimento automático, mas fica guardado e pode voltar em Configurações › Clientes. */
async function clientArchive(c) {
  if (!(await uiConfirm(t("cl_arch_confirm", { n: c.name }), { ok: t("cl_arch_btn") }))) return;
  clients = clients.filter(x => x !== c); clientsArch.unshift(Object.assign({}, c, { archivedAt: new Date().toISOString() })); clientsArch = clientsArch.slice(0, 200); saveClients();
  if (typeof auditLog === "function") auditLog("client_arch", { id: c.id }, String(c.name).slice(0, 40));
  if (typeof renderClients === "function") renderClients(); voceClientsRender(); voceWaKnown(); toast(t("cl_arch_toast", { n: c.name }), 6000);
}
function clientRestore(c) {
  if (clients.length >= 200) { toast(t("batch_full")); return; }
  clientsArch = clientsArch.filter(x => x !== c); const r = Object.assign({}, c); delete r.archivedAt; clients.push(r); clients.sort((a, b) => a.name.localeCompare(b.name)); saveClients();
  if (typeof auditLog === "function") auditLog("client_rest", { id: c.id }, String(c.name).slice(0, 40));
  if (typeof renderClients === "function") renderClients(); voceClientsRender(); voceWaKnown(); toast(t("cl_rest_toast", { n: c.name }));
}
async function clientErase(c) {
  if (!(await uiConfirm(t("cl_erase_confirm", { n: c.name }), { danger: true }))) return;
  clientsArch = clientsArch.filter(x => x !== c); saveClients(); if (typeof auditLog === "function") auditLog("client_erase", { id: c.id }, "");
  if (typeof renderClients === "function") renderClients();
}
/* Depois de cobrar: guarda o cliente novo (se tinha nome e WhatsApp válido). */
function voceClientAfter(name, digits) { if (name && digits) clientUpsert(name, digits).catch(e => PeppeGuard.log("voce:cliente", e)); }

function voceWaPick(digits, name) {
  voceWaDigits = String(digits || "").replace(/\D/g, ""); $("voceWaNum").value = voceWaDigits ? C.phoneMask(voceWaDigits) : "";
  voceWaName = String(name || "").slice(0, 40); $("voceWaName").value = voceWaName; voceWaKnown();
}
function voceWaKnown() {
  const same = clientsByNum(voceWaDigits), hint = $("voceWaKnown");
  if (same.length && !voceWaName) { voceWaName = same[0].name; $("voceWaName").value = voceWaName; }
  hint.textContent = same.length ? t("cl_wa_known", { n: same.map(c => c.name).join(", ") }) : "";
  $("voceWaSave").disabled = !(voceWaName.trim() && C.waPhone(voceWaDigits));
}
function voceClientsRender() {
  const box = $("voceWaClientList"); if (!box) return;
  const terms = clientNameKey($("voceWaFind").value).split(" ").filter(Boolean), digits = $("voceWaFind").value.replace(/\D/g, "");
  const list = clients.filter(c => { const h = clientNameKey(c.name) + " " + String(c.phone || "").replace(/\D/g, ""); return terms.every(x => h.includes(x)) || (digits.length >= 3 && h.includes(digits)); });
  box.replaceChildren(...(list.length ? list.slice(0, 30).map(c => el("span", { class: "voce-chip" }, el("button", { type: "button", class: "small", text: "👤 " + c.name + (c.phone ? " · " + c.phone : ""), onclick: () => { voceWaPick(String(c.phone || "").replace(/\D/g, ""), c.name); $("voceWaClients").classList.add("hidden"); $("voceWaList").setAttribute("aria-expanded", "false"); } }), el("button", { type: "button", class: "small chip-x", text: "🗑", title: t("cl_arch_btn"), "aria-label": t("cl_arch_btn") + ": " + c.name, onclick: () => clientArchive(c) }))) : [el("p", { class: "hint", text: clients.length ? t("cl_wa_nomatch") : t("cl_wa_none") })]));
  if (list.length > 30) box.append(el("p", { class: "hint", text: t("cl_wa_more", { n: list.length - 30 }) }));
}
PeppeGuard.step("voceclientes#1", () => {
  $("voceWaName").oninput = e => { voceWaName = e.target.value.slice(0, 40); $("voceWaSave").disabled = !(voceWaName.trim() && C.waPhone(voceWaDigits)); };
  const oldIn = $("voceWaNum").oninput; $("voceWaNum").oninput = e => { oldIn(e); voceWaKnown(); };
  $("voceWaClear").onclick = () => voceWaPick("", "");
  $("voceWaSave").onclick = async () => { const c = await clientUpsert(voceWaName, voceWaDigits); if (c) voceWaPick(String(c.phone).replace(/\D/g, ""), c.name); };
  $("voceWaList").onclick = () => { const open = $("voceWaClients").classList.toggle("hidden") === false; $("voceWaList").setAttribute("aria-expanded", String(open)); if (open) { $("voceWaFind").value = ""; voceClientsRender(); $("voceWaFind").focus(); } };
  $("voceWaFind").oninput = voceClientsRender;
  voceWaKnown(); voceWaRecentRender();   /* refaz os recentes já com os nomes (voce.js desenhou antes de este arquivo carregar) */
});
