/* Leitor QR - Peppe · js/recurring.js
 * Mensalidades: cobranças que se repetem todo mês, com lembrete no dia.
 * Depende de: base.js, pix.js, clients.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Instruções soltas rodam em PeppeGuard.step(): se uma falhar, o erro vai para Ajustes > Diagnóstico e o resto continua.
 */
"use strict";
PeppeGuard.mod("recurring");

/* ================= Mensalidades ================= */
let recurring = C.cleanRecurring(jget("peppe-recurring", []));
const saveRecurring = () => jset("peppe-recurring", recurring);
let recToastShown = false;

function recWho(p) { return p.client || p.desc || t("ch_noname"); }
function renderRecurring() {
  const list = $("recList"); list.replaceChildren();
  const now = new Date(), due = recurring.filter(p => C.recurringState(p, now).state === "due").length;
  $("recSummary").textContent = due ? t("rec_title_n", { n: due }) : t("rec_title");
  if (!recurring.length) { list.append(el("p", { class: "hint", text: t("rec_empty") })); return; }
  recurring.slice().sort((a, b) => a.day - b.day).forEach(p => {
    const s = C.recurringState(p, now);
    const label = s.state === "done" ? t("rec_done") : s.state === "due" ? (s.daysLate ? t("rec_late", { n: s.daysLate }) : t("rec_today")) : t("rec_upcoming", { n: s.daysTo });
    const kind = s.state === "done" ? "ok" : s.state === "due" ? (s.daysLate ? "bad" : "warn") : "";
    list.append(el("div", { class: "sv-row" },
      el("span", null, t("rec_row", { d: p.day, who: recWho(p), amount: fmtMoney(p.amount) }), " ", el("span", { class: "pill " + kind, text: label })),
      el("span", { class: "row" },
        el("button", { class: "small primary", type: "button", text: t("rec_gen"), onclick: () => recGenerate(p) }),
        el("button", { class: "small", type: "button", text: "🗑", "aria-label": t("ch_del"), onclick: async () => { if (!(await uiConfirm(t("rec_del_confirm"), { danger: true }))) return; recurring = recurring.filter(x => x !== p); saveRecurring(); renderRecurring(); } }))));
  });
}
function recSaveFromForm() {
  const amount = C.moneyParse($("pixAmount").value), day = Math.min(28, Math.max(1, parseInt($("recDay").value, 10) || 1));
  if (!amount) { toast(t("rec_need_amount")); return; }
  if (recurring.length >= 100) { toast(t("batch_full")); return; }
  const cl = typeof currentClient === "function" ? currentClient() : null;
  recurring.push({ id: newId(), client: cl ? cl.name : "", desc: $("pixDesc").value.replace(/\s+/g, " ").trim().slice(0, 60), amount, day, phone: $("pixPhone").value.trim(), last: "" });
  saveRecurring(); renderRecurring(); toast(t("rec_saved"));
}
// Gera a cobrança preenchendo o formulário do Pix (usa seus dados salvos e a última validade) e abre a prévia do WhatsApp
function recGenerate(p) {
  const before = charges.length ? charges[0].id : "";
  $("pixAmount").value = C.moneyMask(String(Math.round(p.amount * 100))); $("pixDesc").value = p.desc; $("pixPhone").value = p.phone;
  const cl = clients.find(c => c.name === p.client);
  $("pixClient").value = cl ? cl.id : ""; $("pixNewClient").classList.add("hidden");
  $("makePix").click();
  const made = charges.length && charges[0].id !== before ? charges[0] : null;
  if (!made) return;                                  // faltam os dados do Pix: o próprio formulário já avisou
  p.last = C.ymKey(new Date()); saveRecurring(); renderRecurring();
  sendWa(made);
}
PeppeGuard.step("recurring#1", () => {
  $("recSave").onclick = recSaveFromForm;
  renderRecurring();
  const due = recurring.filter(p => C.recurringState(p, new Date()).state === "due").length;
  if (due && !recToastShown) { recToastShown = true; setTimeout(() => toast(t("rec_due_toast", { n: due }), 6000), 1200); }
});
