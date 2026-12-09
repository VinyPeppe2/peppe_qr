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
    [s.pending.n + " · " + fmtMoney(s.pending.total), t("cx_pending")], [String(s.overdue), t("cx_overdue")]].concat(s.excess.n ? [[s.excess.n + " · " + fmtMoney(s.excess.total), t("ex_tile")]] : []);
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
  if (c.obs) items.push({ label: "Observações", value: c.obs });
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
const BX_PLAIN = { recebido: "cf_p_ok", foto: "cf_p_photo", pendente: "cf_p_pend" };   // sem emoji: a fonte do PDF não os desenha
const bxWho = r => [r.code, r.itens || r.client || r.desc].filter(Boolean).join(" · ");
const bxEsc = s => String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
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
const bxNorm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Filtra a lista pelo que a pessoa vê no extrato: valor exato (78,60), valor inteiro (10), final do código (003), ou texto (nome/item)
function bxFilter(rows, q) {
  q = String(q || "").trim(); if (!q) return rows;
  const money = /[.,]/.test(q) && /^[\sR$\d.,]+$/.test(q), digits = /^\d+$/.test(q), nq = bxNorm(q);
  return rows.filter(r => {
    if (money) { const v = Math.round(parseFloat(q.replace(/[^\d,.]/g, "").replace(/\./g, ",").replace(",", ".")) * 100); return Math.round(r.amount * 100) === v; }
    if (digits) return Math.round(r.amount) === Number(q) && r.amount === Math.round(r.amount) || String(r.code || "").toLowerCase().endsWith(q) || (q.length >= 3 && String(Math.round(r.amount * 100)).startsWith(q));
    return bxNorm([r.code, r.itens, r.client, r.desc, r.ref].join(" ")).includes(nq);
  });
}
function bxOldestIds(rows) { const seen = new Map(); rows.forEach(r => { if (r.state !== "recebido") { const k = String(r.amount); if (!seen.has(k)) seen.set(k, { id: r.id, n: 0 }); seen.get(k).n++; } }); return new Set([...seen.values()].filter(x => x.n > 1).map(x => x.id)); }
function bxEnter() {
  const d = bxData(), pend = bxFilter(d.rows, $("bxSearch").value).filter(r => r.state !== "recebido");
  if (!pend.length) { toast(t("cb_none")); return; }
  if (new Set(pend.map(r => r.amount)).size > 1) { toast(t("cb_many")); return; }
  bxBaixa(pend[0].id).then(() => { $("bxSearch").value = ""; renderBx(); $("bxSearch").focus(); });
}
function renderBx() {
  const d = bxData(), all = d.rows; d.rows = bxFilter(all, $("bxSearch").value); const oldest = bxOldestIds(d.rows);
  $("bxStats").replaceChildren(...[[String(d.rows.length), t("cf_n")], [fmtMoney(d.total), t("cf_total")], [fmtMoney(d.recebido), t("cx_received")], [d.nPend + " · " + fmtMoney(d.pendente), t("cx_pending")]].map(([b, l]) => el("div", { class: "stat" }, el("b", { text: b }), el("span", { text: l }))));
  const box = $("bxList"); box.replaceChildren();
  if (!d.rows.length) { box.append(el("p", { class: "hint", text: $("bxSearch").value.trim() ? t("cb_none") : t("cf_empty") })); return; }
  d.rows.forEach(r => box.append(el("div", { class: "cl-row", style: "align-items:center;gap:8px;flex-wrap:wrap" },
    el("span", { class: "grow", style: "min-width:200px;flex:1 1 220px" }, el("b", { text: r.n + ". " + bxWhen(r) + " · " + fmtMoney(r.amount) }), oldest.has(r.id) ? el("span", { class: "chip", text: " 👉 " + t("cf_oldest") }) : null,
      el("span", { class: "hint", text: " " + bxWho(r) })),
    el("span", { class: r.state === "recebido" ? "ok" : r.state === "foto" ? "warn" : "", text: t(BX_STATE[r.state]) + (r.state === "recebido" && r.receivedAt ? " " + bxHm(r.receivedAt) : "") }),
    r.state === "recebido" ? null : el("button", { type: "button", class: "small primary", text: t("cf_got"), onclick: () => bxBaixa(r.id) }))));
}
function bxRowsText(d) { return d.rows.map(r => r.n + ". " + bxWhen(r) + " | " + fmtMoney(r.amount) + " | " + bxWho(r) + " | " + t(BX_PLAIN[r.state])).join("\n"); }
function bxSpec() {
  const d = bxData(), now = new Date(), per = t("cx_" + ($("bxPeriod").value || "day"));
  return { meta: { title: t("cf_title"), subject: "Leitor QR - Peppe" },
    footer: { left: "Leitor QR - Peppe v" + APP_VERSION, disclaimer: t("cf_note"), page: t("pdf_page", { p: "{p}", n: "{n}" }) },
    blocks: [
      { type: "title", title: t("cf_title"), subtitle: per, meta: t("pdf_generated", { d: now.toLocaleString(LANGTAG[lang]) }) },
      { type: "kv", items: [{ label: t("cf_n"), value: String(d.rows.length) }, { label: t("cf_total"), value: fmtMoney(d.total) }, { label: t("cx_received"), value: fmtMoney(d.recebido) }, { label: t("cx_pending"), value: d.nPend + " · " + fmtMoney(d.pendente) }] },
      { type: "table", empty: t("cf_empty"), cols: [{ title: "#", w: .06 }, { title: t("cf_col_when"), w: .16 }, { title: t("cf_col_amt"), w: .16, align: "right" }, { title: t("cf_col_who"), w: .38 }, { title: t("cf_col_state"), w: .24 }],
        rows: d.rows.map(r => ({ cells: [String(r.n), bxWhen(r), fmtMoney(r.amount), bxWho(r), t(BX_PLAIN[r.state]) + (r.state === "recebido" ? "" : "  [   ]")] })) },
      { type: "note", text: t("cf_note") }] };
}
function bxHtml() {
  const d = bxData(), per = t("cx_" + ($("bxPeriod").value || "day")), now = new Date().toLocaleString(LANGTAG[lang]);
  const stat = (b, l) => '<div class="s"><b>' + bxEsc(b) + "</b><span>" + bxEsc(l) + "</span></div>";
  const rows = d.rows.map(r => '<tr class="' + r.state + '"><td class="n">' + r.n + "</td><td>" + bxEsc(bxWhen(r)) + '</td><td class="v">' + bxEsc(fmtMoney(r.amount)) + "</td><td>" + bxEsc(bxWho(r)) + "</td><td class=\"st\">" + bxEsc(t(BX_PLAIN[r.state]) + (r.state === "recebido" && r.receivedAt ? " " + bxHm(r.receivedAt) : "")) + '</td><td class="ck">' + (r.state === "recebido" ? "&#10003;" : "") + "</td></tr>").join("");
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + bxEsc(t("cf_title")) + '</title><style>' +
    '@page{size:A4;margin:12mm}*{box-sizing:border-box}body{margin:0;padding:16px;font:14px/1.4 system-ui,Segoe UI,Arial,sans-serif;color:#15202e;background:#fff}' +
    'h1{font-size:20px;margin:0}.sub{color:#5b6b80;margin:2px 0 12px}.sum{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0 14px}.s{border:1px solid #cfd6df;border-radius:10px;padding:8px 10px}.s b{display:block;font-size:18px}.s span{color:#5b6b80;font-size:12px}' +
    'table{width:100%;border-collapse:collapse}th,td{padding:7px 6px;border-bottom:1px solid #dde3ea;text-align:left;vertical-align:top}th{font-size:12px;color:#5b6b80;background:#f4f7fa}td.n{width:28px;color:#5b6b80}td.v{white-space:nowrap;font-weight:700;text-align:right}th.v{text-align:right}td.st{white-space:nowrap}td.ck{width:46px;text-align:center}' +
    'td.ck:empty::before{content:"";display:inline-block;width:16px;height:16px;border:1.5px solid #5b6b80;border-radius:3px}tr.recebido td.st{color:#0a7d5a;font-weight:600}tr.foto td.st{color:#b7791f;font-weight:600}tr.pendente td.st{color:#b4231b;font-weight:600}' +
    'tr{page-break-inside:avoid}.note{margin-top:14px;color:#5b6b80;font-size:12px}@media(max-width:560px){.sum{grid-template-columns:repeat(2,1fr)}}</style></head><body>' +
    "<h1>" + bxEsc(t("cf_title")) + '</h1><div class="sub">' + bxEsc(per) + " · " + bxEsc(t("pdf_generated", { d: now })) + "</div>" +
    '<div class="sum">' + stat(String(d.rows.length), t("cf_n")) + stat(fmtMoney(d.total), t("cf_total")) + stat(fmtMoney(d.recebido), t("cx_received")) + stat(d.nPend + " · " + fmtMoney(d.pendente), t("cx_pending")) + "</div>" +
    (d.rows.length ? '<table><thead><tr><th>#</th><th>' + bxEsc(t("cf_col_when")) + '</th><th class="v">' + bxEsc(t("cf_col_amt")) + "</th><th>" + bxEsc(t("cf_col_who")) + "</th><th>" + bxEsc(t("cf_col_state")) + "</th><th>" + bxEsc(t("cf_col_ok")) + "</th></tr></thead><tbody>" + rows + "</tbody></table>" : "<p>" + bxEsc(t("cf_empty")) + "</p>") +
    '<p class="note">' + bxEsc(t("cf_note")) + "</p></body></html>";
}
function bxOpenView() { $("bxFrame").srcdoc = bxHtml(); $("bxModal").classList.remove("hidden"); $("bxModalClose").focus(); }
function bxClose() { $("bxModal").classList.add("hidden"); $("bxFrame").srcdoc = ""; }
function bxPrint() { try { const w = $("bxFrame").contentWindow; w.focus(); w.print(); } catch { toast(t("cf_print_fail")); } }

PeppeGuard.step("caixa#conf", () => {
  $("bxPeriod").onchange = renderBx; $("bxOnlyPend").onchange = renderBx;
  $("bxSearch").oninput = renderBx; $("bxSearch").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); bxEnter(); } };
  $("bxView").onclick = bxOpenView; $("bxModalClose").onclick = bxClose; $("bxModalClose2").onclick = bxClose; $("bxPrint").onclick = bxPrint; $("bxPdf2").onclick = () => savePdf(bxSpec(), "pix-gerados-" + stamp() + ".pdf");
  $("bxWa").onclick = () => showWaPreview({ phone: "", who: "", text: t("cf_title") + "\n" + bxRowsText(bxData()) });
  $("bxModal").addEventListener("click", e => { if (e.target === $("bxModal")) bxClose(); });
  $("bxCopy").onclick = () => copyText(t("cf_title") + "\n" + bxRowsText(bxData()), t("cx_copied"));
  $("bxCsv").onclick = () => { const d = bxData(), rows = [["n", "data_hora", "valor", "codigo", "referencia", "cliente_ou_descricao", "situacao", "recebida_em"]].concat(d.rows.map(r => [r.n, r.ts, String(r.amount).replace(".", ","), r.code, r.ref, r.client || r.desc, r.state, r.receivedAt])); downloadBlob(new Blob(["\ufeff" + C.toCsv(rows)], { type: "text/csv;charset=utf-8" }), "pix-gerados-" + stamp() + ".csv"); };
  $("bxPdf").onclick = () => savePdf(bxSpec(), "pix-gerados-" + stamp() + ".pdf");
  renderBx();
});

/* ================= Painel de gestão: topo (fechamento), meio (Pix gerados) e fim (comprovantes) numa página só ================= */
function painelHtml(period) {
  const now = new Date(), cl = C.closingSummary(charges, now, period), pxd = C.pixLista(charges, now, period, false), px = pxd.rows, E = bxEsc, M = fmtMoney;
  const stat = (b, l) => '<div class="s"><b>' + E(b) + "</b><span>" + E(l) + "</span></div>";
  const hm = r => (period === "day" ? "" : new Date(r.ts).toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" }) + " ") + bxHm(r.ts);
  const top = '<div class="sum">' + stat(cl.created.n + " · " + M(cl.created.total), t("cx_created")) + stat(cl.received.n + " · " + M(cl.received.total), t("cx_received")) + stat(cl.pending.n + " · " + M(cl.pending.total), t("cx_pending")) + stat(String(cl.overdue), t("cx_overdue")) + "</div>" +
    (cl.byClient.length ? "<h3>" + E(t("pn_cli")) + "</h3><ul>" + cl.byClient.map(r => "<li>" + E(t("pn_cli_row", { c: clientName(r.client), p: M(r.pending), np: r.pendingN, r: M(r.received), nr: r.receivedN })) + "</li>").join("") + "</ul>" : "");
  const rec = px.filter(r => r.state === "recebido"), mid = '<div class="sum">' + stat(String(px.length), t("cf_n")) + stat(M(px.reduce((a, r) => a + r.amount, 0)), t("cf_total")) + stat(M(rec.reduce((a, r) => a + r.amount, 0)), t("cx_received")) + stat(px.length - rec.length + " · " + M(px.filter(r => r.state !== "recebido").reduce((a, r) => a + r.amount, 0)), t("cx_pending")) + "</div>" +
    (px.length ? '<table><thead><tr><th>#</th><th>' + E(t("pn_when")) + '</th><th class="v">' + E(t("pn_val")) + "</th><th>" + E(t("pn_client")) + "</th><th>" + E(t("pn_state")) + "</th></tr></thead><tbody>" +
      px.map(r => '<tr class="' + r.state + '"><td class="n">' + r.n + "</td><td>" + E(hm(r)) + '</td><td class="v">' + E(M(r.amount)) + "</td><td>" + E(bxWho(r)) + '</td><td class="st">' + E(t(BX_PLAIN[r.state]) + (r.state === "recebido" && r.receivedAt ? " " + bxHm(r.receivedAt) : "")) + "</td></tr>").join("") + "</tbody></table>" : "<p class=\"n\">" + E(t("cf_empty")) + "</p>");
  const [a, b] = [cl.from.getTime(), cl.to.getTime()], pf = (typeof proofs !== "undefined" ? proofs : []).filter(p => { const x = new Date(p.ts).getTime(); return x >= a && x < b; });
  const pr = C.proofRows(pf, fmtDateTime), sum = pr.reduce((x, r) => x + r.valor, 0), lv = { conferido: "ok", atencao: "wn", evidencia: "ev" }, ll = { conferido: "Conferido", atencao: "Atenção", evidencia: "Só evidência" };
  const exc = charges.filter(c => c.excess && !["devolvido", "mantido"].includes(c.excess.status) && new Date(c.excess.at).getTime() >= a && new Date(c.excess.at).getTime() < b);
  const end = '<div class="sum">' + stat(String(pr.length), t("pn_end")) + stat(M(sum), t("cf_total")) + stat(String(pr.filter(r => r.situacao === "atencao").length), "Atenção") + stat(exc.length ? exc.length + " · " + M(exc.reduce((x, c) => x + c.excess.amount, 0)) : "0", t("pn_excess_t")) + "</div>" +
    (exc.length ? "<ul>" + exc.map(c => "<li>" + E(t("pn_excess") + " " + M(c.excess.amount) + (c.excess.payer ? " — " + c.excess.payer : "") + " (" + (c.ref || c.code || "") + ")") + "</li>").join("") + "</ul>" : "") +
    (pr.length ? '<table><thead><tr><th>' + E(t("pn_when")) + "</th><th>" + E(t("pn_client")) + '</th><th class="v">' + E(t("pn_val")) + "</th><th>" + E(t("pn_state")) + "</th></tr></thead><tbody>" +
      pr.map(r => "<tr><td>" + E(r.data) + "</td><td><b>" + E(r.cliente) + "</b> " + E(r.descricao) + '</td><td class="v">' + E(M(r.valor)) + '</td><td class="st ' + (lv[r.situacao] || "ev") + '">' + E(ll[r.situacao] || "—") + "</td></tr>").join("") + "</tbody></table>" : "<p class=\"n\">" + E(t("pn_noproof")) + "</p>");
  const name = typeof pixProfile !== "undefined" && pixProfile && pixProfile.name ? pixProfile.name : "Leitor QR Peppe";
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + E(t("pn_title") + " — " + name) + "</title><style>" +
    "@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;padding:16px;font:14px/1.4 system-ui,Segoe UI,Arial,sans-serif;color:#15202e;background:#f4f6fb}.w{max-width:1050px;margin:0 auto}h1{font-size:22px;margin:0}.sub{color:#5b6b80;margin:2px 0 14px}" +
    "section{background:#fff;border:1px solid #d7dde7;border-radius:14px;padding:12px 14px;margin:0 0 14px}h2{font-size:16px;margin:0 0 8px;color:#1b4fd1}h3{font-size:14px;margin:10px 0 4px}ul{margin:4px 0 8px;padding-left:20px}" +
    ".sum{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:0 0 10px}.s{border:1px solid #cfd6df;border-radius:10px;padding:8px 10px;background:#fafbfd}.s b{display:block;font-size:18px}.s span{color:#5b6b80;font-size:12px}" +
    "table{width:100%;border-collapse:collapse}th,td{padding:6px;border-bottom:1px solid #e3e7ee;text-align:left;vertical-align:top}th{font-size:12px;color:#5b6b80;background:#f4f7fa}td.n{width:28px;color:#5b6b80}.v{text-align:right;white-space:nowrap;font-weight:700}" +
    "tr.recebido td.st,.ok{color:#0a7d5a;font-weight:600}tr.foto td.st,.wn{color:#b7791f;font-weight:600}tr.pendente td.st{color:#b4231b;font-weight:600}.ev{color:#6b7280}tr{page-break-inside:avoid}p.n{color:#5b6b80}.ft{color:#5b6b80;font-size:12px}" +
    "@media(max-width:620px){.sum{grid-template-columns:repeat(2,1fr)}}@media print{body{background:#fff;padding:0}section{break-inside:auto}}</style></head><body><div class=\"w\"><h1>" + E(t("pn_title")) + '</h1><div class="sub">' + E(name + " · " + t("cx_" + period) + " · " + t("pdf_generated", { d: now.toLocaleString(LANGTAG[lang]) })) + "</div>" +
    "<section><h2>" + E(t("pn_top")) + "</h2>" + top + "</section><section><h2>" + E(t("pn_mid")) + "</h2>" + mid + "</section><section><h2>" + E(t("pn_end")) + "</h2>" + end + '</section><p class="ft">' + E(t("pn_foot")) + "</p></div></body></html>";
}
function painelOpen() { $("pnFrame").srcdoc = painelHtml($("pnPeriod").value || "day"); $("pnModal").classList.remove("hidden"); $("pnClose").focus(); }
function painelClose() { $("pnModal").classList.add("hidden"); $("pnFrame").srcdoc = ""; }
PeppeGuard.step("caixa#painel", () => {
  $("pnPeriod").onchange = () => { $("pnFrame").srcdoc = painelHtml($("pnPeriod").value || "day"); };
  $("pnClose").onclick = painelClose; $("pnClose2").onclick = painelClose;
  $("pnPrint").onclick = () => { try { const w = $("pnFrame").contentWindow; w.focus(); w.print(); } catch { toast(t("cf_print_fail")); } };
  $("pnSave").onclick = () => downloadBlob(new Blob([painelHtml($("pnPeriod").value || "day")], { type: "text/html;charset=utf-8" }), "painel-leitor-qr-peppe-" + stamp() + ".html");
  $("pnModal").addEventListener("click", e => { if (e.target === $("pnModal")) painelClose(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("pnModal").classList.contains("hidden")) painelClose(); });
});

PeppeGuard.step("caixa#1", () => {
  $("clPeriod").onchange = renderClosing;
  $("clCopy").onclick = () => copyText(closingText(), t("cx_copied"));
  $("clCsv").onclick = () => downloadBlob(new Blob(["\ufeff" + C.chargesToCsv(charges)], { type: "text/csv;charset=utf-8" }), "cobrancas-leitor-qr-peppe-" + stamp() + ".csv");
  $("clPdf").onclick = () => savePdf(closingSpec(), "fechamento-" + stamp() + ".pdf");
  renderClosing();
});
