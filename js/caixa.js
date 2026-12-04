/* Leitor QR - Peppe · js/caixa.js
 * Fechamento de caixa, CSV das cobranças e recibo em PDF.
 * Depende de: base.js, pix.js, pdf.js, report.js
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Instruções soltas rodam em PeppeGuard.step(): se uma falhar, o erro vai para Ajustes > Diagnóstico e o resto continua.
 */
"use strict";
PeppeGuard.mod("caixa");

/* ================= Fechamento de caixa ================= */
const clientName = n => n || t("cl_none");
function closingData() { return C.closingSummary(charges, new Date(), $("clPeriod").value || "day"); }
function renderClosing() {
  if (typeof renderBx === "function") renderBx();
  const s = closingData();
  const tiles = [[s.created.n + " · " + fmtMoney(s.created.total), t("cx_created")], [s.received.n + " · " + fmtMoney(s.received.total), t("cx_received")],
    [s.pending.n + " · " + fmtMoney(s.pending.total), t("cx_pending")], [String(s.overdue), t("cx_overdue")]];
  $("clStats").replaceChildren(...tiles.map(([b, l]) => el("div", { class: "stat" }, el("b", { text: b }), el("span", { text: l }))));
  const box = $("clClients"); box.replaceChildren();
  if (!s.byClient.length) { box.append(el("p", { class: "hint", text: t("cx_empty") })); return; }
  s.byClient.forEach(r => box.append(el("div", { class: "cl-row" }, el("b", { text: clientName(r.client) }),
    el("span", { text: t("cx_row", { p: fmtMoney(r.pending), np: r.pendingN, r: fmtMoney(r.received), nr: r.receivedN }) }))));
}
function closingText() {
  const s = closingData(), per = t("cx_" + ($("clPeriod").value || "day"));
  return [t("cx_title") + " — " + per, t("cx_created") + ": " + s.created.n + " · " + fmtMoney(s.created.total), t("cx_received") + ": " + s.received.n + " · " + fmtMoney(s.received.total),
    t("cx_pending") + ": " + s.pending.n + " · " + fmtMoney(s.pending.total) + (s.overdue ? " (" + t("cx_overdue") + ": " + s.overdue + ")" : "")]
    .concat(s.byClient.map(r => "• " + clientName(r.client) + ": " + t("cx_row", { p: fmtMoney(r.pending), np: r.pendingN, r: fmtMoney(r.received), nr: r.receivedN }))).join("\n");
}
function closingSpec() {
  const s = closingData(), now = new Date(), per = t("cx_" + ($("clPeriod").value || "day"));
  return { meta: { title: t("cx_title"), subject: "Leitor QR - Peppe" },
    footer: { left: "Leitor QR - Peppe v" + APP_VERSION, disclaimer: t("cx_disclaimer"), page: t("pdf_page", { p: "{p}", n: "{n}" }) },
    blocks: [
      { type: "title", title: t("cx_title"), subtitle: per, meta: t("pdf_generated", { d: now.toLocaleString(LANGTAG[lang]) }) },
      { type: "kv", items: [{ label: t("cx_created"), value: s.created.n + " · " + fmtMoney(s.created.total) }, { label: t("cx_received"), value: s.received.n + " · " + fmtMoney(s.received.total) },
        { label: t("cx_pending"), value: s.pending.n + " · " + fmtMoney(s.pending.total) }, { label: t("cx_overdue"), value: String(s.overdue) }] },
      { type: "heading", text: t("cx_by_client") },
      { type: "table", empty: t("cx_empty"), cols: [{ title: t("cl_label"), w: .4 }, { title: t("cx_pending"), w: .3, align: "right" }, { title: t("cx_received"), w: .3, align: "right" }],
        rows: s.byClient.map(r => ({ cells: [clientName(r.client), r.pendingN + " · " + fmtMoney(r.pending), r.receivedN + " · " + fmtMoney(r.received)] })) },
      { type: "note", text: t("cx_note") }] };
}
function receiptSpec(c) {
  const when = c.receivedAt ? new Date(c.receivedAt) : new Date();
  const items = [{ label: t("rc_amount"), value: fmtMoney(c.amount) }];
  if (c.client) items.push({ label: t("rc_from"), value: c.client });
  if (c.desc) items.push({ label: t("rc_for"), value: c.desc });
  if (c.name) items.push({ label: t("rc_to"), value: c.name });
  const biz = settings.biz || {};
  if (biz.name) items.push({ label: t("rc_issuer"), value: biz.name });
  if (biz.doc) items.push({ label: t("rc_doc"), value: biz.doc });
  if (biz.phone) items.push({ label: t("rc_contact"), value: biz.phone });
  const pr = typeof proofs !== "undefined" ? proofs.find(p => p.chargeId === c.id && p.e2e) : null;
  if (pr) items.push({ label: t("rc_proof"), value: pr.e2e });
  if (c.receiptCode) items.push({ label: t("rc_code"), value: c.receiptCode });
  if (c.ref) items.push({ label: t("rc_ref"), value: c.ref });
  items.push({ label: t("rc_date"), value: when.toLocaleString(LANGTAG[lang]) });
  return { meta: { title: t("rc_title"), subject: "Leitor QR - Peppe" },
    footer: { left: "Leitor QR - Peppe v" + APP_VERSION, disclaimer: t("rc_disclaimer"), page: t("pdf_page", { p: "{p}", n: "{n}" }) },
    blocks: [{ type: "title", title: t("rc_title"), subtitle: fmtMoney(c.amount), meta: t("pdf_generated", { d: new Date().toLocaleString(LANGTAG[lang]) }) },
      { type: "kv", items }, { type: "callout", level: "ok", text: t("rc_ok") },
      ...(c.receiptUrl && qrMatrix(c.receiptUrl) ? [{ type: "qr", matrix: qrMatrix(c.receiptUrl), caption: t("rc_sealed", { u: c.receiptUrl }) }] : [{ type: "callout", level: "warn", text: t("rc_unsealed") }]),
      { type: "note", text: t("rc_disclaimer") }] };
}
async function savePdf(spec, name, shareIt) {
  try {
    const JsPDF = await getJsPdf();
    const blob = window.PeppeReport.build(JsPDF, spec).output("blob");
    downloadBlob(blob, name); toast(t("pdf_done"));
  } catch (e) { console.warn("PDF", e); toast(t("pdf_fail")); }
}
function qrMatrix(text) {
  try { const q = new QRCode(document.createElement("div"), { text, width: 128, height: 128, correctLevel: QRCode.CorrectLevel.M })._oQRCode, n = q.getModuleCount(); return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, k) => q.isDark(r, k))); } catch { return null; }
}
async function makeReceipt(c) {
  // Com conta, pede o selo do servidor antes de gerar (espera pouco: sem conexão, sai sem selo)
  if (c.received && !c.receiptCode && typeof cloudReceipt === "function") { toast(t("rc_sealing")); await Promise.race([cloudReceipt(c), new Promise(r => setTimeout(r, 5000))]); }
  if (typeof auditLog === "function") auditLog("receipt", c, c.receiptCode || "sem selo");
  savePdf(receiptSpec(c), "recibo-" + (c.ref || c.id) + ".pdf");
}
/* ================= Conferência com o banco: Pix gerados em ordem, com «Recebi» para dar baixa com calma ================= */
const BX_STATE = { recebido: "cf_s_ok", foto: "cf_s_photo", pendente: "cf_s_pend" };
const bxHm = iso => new Date(iso).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" });
const bxWhen = r => (($("bxPeriod").value || "day") === "day" ? "" : new Date(r.ts).toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" }) + " ") + bxHm(r.ts);
function bxData() { return C.pixLista(charges, new Date(), $("bxPeriod").value || "day", $("bxOnlyPend").checked); }
async function bxBaixa(id) {
  const c = charges.find(x => x.id === id); if (!c || c.received) return;
  if (!(await uiConfirm(t("cf_confirm", { v: fmtMoney(c.amount), h: bxHm(c.ts) })))) return;
  c.received = true; c.receivedAt = new Date().toISOString(); c.dirty = true; saveCharges(); renderCharges(); renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  if (typeof afterReceived === "function") afterReceived(c, "conferência no banco");
  toast(t("cf_done", { v: fmtMoney(c.amount) })); renderBx();
}
function renderBx() {
  const d = bxData();
  $("bxStats").replaceChildren(...[[String(d.rows.length), t("cf_n")], [fmtMoney(d.total), t("cf_total")], [fmtMoney(d.recebido), t("cx_received")], [d.nPend + " · " + fmtMoney(d.pendente), t("cx_pending")]].map(([b, l]) => el("div", { class: "stat" }, el("b", { text: b }), el("span", { text: l }))));
  const box = $("bxList"); box.replaceChildren();
  if (!d.rows.length) { box.append(el("p", { class: "hint", text: t("cf_empty") })); return; }
  d.rows.forEach(r => box.append(el("div", { class: "cl-row", style: "align-items:center;gap:8px;flex-wrap:wrap" },
    el("span", { class: "grow", style: "min-width:200px;flex:1 1 220px" }, el("b", { text: r.n + ". " + bxWhen(r) + " · " + fmtMoney(r.amount) }),
      el("span", { class: "hint", text: " " + [r.code, r.client || r.desc].filter(Boolean).join(" · ") })),
    el("span", { class: r.state === "recebido" ? "ok" : r.state === "foto" ? "warn" : "", text: t(BX_STATE[r.state]) + (r.state === "recebido" && r.receivedAt ? " " + bxHm(r.receivedAt) : "") }),
    r.state === "recebido" ? null : el("button", { type: "button", class: "small primary", text: t("cf_got"), onclick: () => bxBaixa(r.id) }))));
}
function bxRowsText(d) { return d.rows.map(r => r.n + ". " + bxWhen(r) + " | " + fmtMoney(r.amount) + " | " + [r.code, r.client || r.desc].filter(Boolean).join(" · ") + " | " + t(BX_STATE[r.state])).join("\n"); }
function bxSpec() {
  const d = bxData(), now = new Date(), per = t("cx_" + ($("bxPeriod").value || "day"));
  return { meta: { title: t("cf_title"), subject: "Leitor QR - Peppe" },
    footer: { left: "Leitor QR - Peppe v" + APP_VERSION, disclaimer: t("cf_note"), page: t("pdf_page", { p: "{p}", n: "{n}" }) },
    blocks: [
      { type: "title", title: t("cf_title"), subtitle: per, meta: t("pdf_generated", { d: now.toLocaleString(LANGTAG[lang]) }) },
      { type: "kv", items: [{ label: t("cf_n"), value: String(d.rows.length) }, { label: t("cf_total"), value: fmtMoney(d.total) }, { label: t("cx_received"), value: fmtMoney(d.recebido) }, { label: t("cx_pending"), value: d.nPend + " · " + fmtMoney(d.pendente) }] },
      { type: "table", empty: t("cf_empty"), cols: [{ title: "#", w: .06 }, { title: t("cf_col_when"), w: .16 }, { title: t("cf_col_amt"), w: .16, align: "right" }, { title: t("cf_col_who"), w: .38 }, { title: t("cf_col_state"), w: .24 }],
        rows: d.rows.map(r => ({ cells: [String(r.n), bxWhen(r), fmtMoney(r.amount), [r.code, r.client || r.desc].filter(Boolean).join(" · "), t(BX_STATE[r.state]) + (r.state === "recebido" ? "" : "  ☐")] })) },
      { type: "note", text: t("cf_note") }] };
}
PeppeGuard.step("caixa#conf", () => {
  $("bxPeriod").onchange = renderBx; $("bxOnlyPend").onchange = renderBx;
  $("bxCopy").onclick = () => copyText(t("cf_title") + "\n" + bxRowsText(bxData()), t("cx_copied"));
  $("bxCsv").onclick = () => { const d = bxData(), rows = [["n", "data_hora", "valor", "codigo", "referencia", "cliente_ou_descricao", "situacao", "recebida_em"]].concat(d.rows.map(r => [r.n, r.ts, String(r.amount).replace(".", ","), r.code, r.ref, r.client || r.desc, r.state, r.receivedAt])); downloadBlob(new Blob(["\ufeff" + C.toCsv(rows)], { type: "text/csv;charset=utf-8" }), "pix-gerados-" + stamp() + ".csv"); };
  $("bxPdf").onclick = () => savePdf(bxSpec(), "pix-gerados-" + stamp() + ".pdf");
  renderBx();
});

PeppeGuard.step("caixa#1", () => {
  $("clPeriod").onchange = renderClosing;
  $("clCopy").onclick = () => copyText(closingText(), t("cx_copied"));
  $("clCsv").onclick = () => downloadBlob(new Blob(["\ufeff" + C.chargesToCsv(charges)], { type: "text/csv;charset=utf-8" }), "cobrancas-leitor-qr-peppe-" + stamp() + ".csv");
  $("clPdf").onclick = () => savePdf(closingSpec(), "fechamento-" + stamp() + ".pdf");
  renderClosing();
});
