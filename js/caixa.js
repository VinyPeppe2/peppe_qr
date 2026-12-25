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
    .concat(s.byClient.map(r => "• " + clientName(r.client) + ": " + t("cx_row", { p: fmtMoney(r.pending), np: r.pendingN, r: fmtMoney(r.received), nr: r.receivedN })), (typeof tbOpenLine === "function" && tbOpenLine()) ? [tbOpenLine()] : []).join("\n");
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
const BX_STATE = { aguardando: "cf_s_wait", recebido: "cf_s_ok", foto: "cf_s_photo", pendente: "cf_s_pend" };
const BX_PLAIN = { aguardando: "cf_p_wait", recebido: "cf_p_ok", foto: "cf_p_photo", pendente: "cf_p_pend" };   // sem emoji: a fonte do PDF não os desenha
const bxWho = r => [r.code, r.itens || r.client || r.desc].filter(Boolean).join(" · ");
const bxRef = r => [r.code, r.client || r.desc].filter(Boolean).join(" · ");   // sem os itens: eles vão em linhas próprias (Qtde · Item · Valor)
const bxMoneyLine = i => (i.v === null || i.v === undefined ? "—" : i.v < 0 ? "− " + fmtMoney(-i.v) : fmtMoney(i.v));   // preço desconhecido (cobrança antiga) não vira R$ 0,00
const bxEsc = s => String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const bxHm = iso => new Date(iso).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" });
const bxWhen = r => (($("bxPeriod").value || "day") === "day" ? "" : new Date(r.ts).toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" }) + " ") + bxHm(r.ts);
/* blocos de Pix para a página de visualizar/imprimir e para o Painel: título do Pix + linhas «Qtde · Item · Valor» */
/* modo econômico: tudo branco, linhas finas, texto preto (impressão em preto e branco quase sem tinta) */
const BX_SAVER_CSS = '@media print{*{background:transparent!important;color:#000!important;-webkit-print-color-adjust:economy;print-color-adjust:economy}.pxb{border:1px solid #666;border-radius:0}.pxb-h{border-bottom:1px solid #666}.pxb-note,.pxb-note.div{border-top:1px solid #999}.s{border:1px solid #666}th{border-bottom:1.5px solid #000}.pxb-h .ck{border:1.5px solid #000;width:18px;height:18px}}';
const BX_BLOCK_CSS = ".pxb{border:1px solid #cfd6df;border-radius:10px;margin:0 0 10px;overflow:hidden;page-break-inside:avoid;break-inside:avoid}.pxb-h{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:7px 10px;background:#eaf3ef;border-bottom:1px solid #cfd6df}.pxb-h .n{font-weight:800;color:#0a7d5a}.pxb-h .tot{margin-left:auto;font-weight:800;font-size:15px}.pxb-h .st{font-weight:700}.pxb.recebido .st{color:#0a7d5a}.aguardando .st{color:#b7791f}.pxb-note{padding:6px 10px;background:#fff7e0;border-top:1px solid #e9d9a6;font-size:13px}.pxb-note.div{background:#fdeceb;color:#9a1c14}.pvw{margin-left:6px;text-decoration:none}.cfl{margin-left:8px;font-size:12px;color:#087e5b;font-weight:600}@media print{.cfl,.pvw{display:none}}.pxb.foto .st{color:#b7791f}.pxb.pendente .st{color:#b4231b}.pxb-h .ck{display:inline-block;width:15px;height:15px;border:1.5px solid #5b6b80;border-radius:3px;text-align:center;line-height:12px;font-size:12px}.pxb-ref{padding:5px 10px 0;color:#5b6b80;font-size:12px}.pxb table{width:100%;border-collapse:collapse}.pxb th,.pxb td{padding:4px 10px;border-bottom:1px solid #eef2f7;text-align:left}.pxb th{font-size:11px;color:#5b6b80;background:none}.pxb td.q,.pxb th.q{width:56px}.pxb td.v,.pxb th.v{text-align:right;white-space:nowrap}.pxb tr.neg td{color:#b4231b}.pxb tr:last-child td{border-bottom:0}";
function bxBlocksHtml(rows, hm, withCheck, links) {
  const E = bxEsc;
  return rows.map(r => {
    const its = r.items || [], ref = bxRef(r);
    return '<div class="pxb ' + r.state + '"><div class="pxb-h"><span class="n">' + r.n + ".</span><span>" + E(hm(r)) + '</span><span class="st">' + E(t(BX_PLAIN[r.state]) + (r.state === "recebido" && r.receivedAt ? " " + bxHm(r.receivedAt) : "")) + '</span>' + (links && r.state !== "recebido" ? '<a href="#" class="cfl" data-k="' + E(r.key || r.id) + '">' + E(t("cf_check")) + "</a>" : "") + '<span class="tot">' + E(fmtMoney(r.amount)) + "</span>" + (withCheck ? '<span class="ck">' + (r.state === "recebido" ? "&#10003;" : "") + "</span>" : "") + "</div>" +
      (ref ? '<div class="pxb-ref">' + E(ref) + "</div>" : "") + (bxPfLine(r) ? '<div class="pxb-note div">' + E("🔍 " + bxPfLine(r)) + "</div>" : "") + (r.note ? '<div class="pxb-note' + (r.note.kind === "div" ? " div" : "") + '">' + E((r.note.kind === "div" ? "⚠ " : "📝 ") + bxNoteText(r)) + "</div>" : "") + (r.bankAt ? '<div class="pxb-ref">' + E(bxBankText(r)) + "</div>" : "") +
      (its.length ? '<table><thead><tr><th class="q">' + E(t("cf_col_qty")) + "</th><th>" + E(t("cf_col_item")) + '</th><th class="v">' + E(t("cf_col_amt")) + "</th></tr></thead><tbody>" + its.map(i => '<tr class="' + (i.v !== null && i.v < 0 ? "neg" : "") + '"><td class="q">' + i.q + "</td><td>" + E(i.label) + '</td><td class="v">' + E(bxMoneyLine(i)) + "</td></tr>").join("") + "</tbody></table>" : "") + "</div>";
  }).join("");
}
function bxData() { return C.pixLista(charges, new Date(), $("bxPeriod").value || "day", $("bxOnlyPend").checked); }
async function bxBaixa(key, o) {
  const quiet = !!(o && o.batch);   // em lote a própria tela de conferência já é a confirmação manual: sem janelas por item
  const [id, si] = String(key).split("#"), c = charges.find(x => x.id === id); if (!c) return false;
  const sh = si !== undefined && c.split ? c.split.shares[Number(si)] : null;
  if (si !== undefined && !sh) return false;
  if (C.bankState(c, sh ? sh.i : null) === "wait") {   // já marcado no balcão: aqui só se confirma que o dinheiro entrou no banco
    const amtW = sh ? sh.amount : c.amount;
    if (!quiet && !(await uiConfirm(t("cf_bank_ask", { v: fmtMoney(amtW), h: bxHm(c.ts) }) + (sh ? " (" + t("sp_part_of", { i: String(sh.i + 1), n: String(c.split.n) }) + ")" : "")))) return false;
    C.bankConfirm(c, sh ? sh.i : null, "conferência"); saveCharges(); if (typeof cloudPush === "function") cloudPush(c);
    if (typeof auditLog === "function") auditLog("bank_ok", c, (sh ? (sh.i + 1) + "/" + c.split.n + " " : "") + fmtMoney(amtW) + " Pix");
    if (!quiet) toast(t("cf_bank_done", { v: fmtMoney(amtW) })); renderCharges(); renderClosing(); renderBx(); if (typeof splitRefresh === "function") splitRefresh(); return true;
  }
  if (c.received || (sh && sh.state === "paid")) return false;
  const amt = sh ? sh.amount : c.amount;
  if (!quiet && !(await uiConfirm(t("cf_confirm", { v: fmtMoney(amt), h: bxHm(c.ts) }) + (sh ? " (" + t("sp_part_of", { i: String(sh.i + 1), n: String(c.split.n) }) + ")" : "")))) return false;
  if (sh) { if (!C.splitPay(c, sh.i, { method: "pix" })) return false; C.bankConfirm(c, sh.i, "conferência"); }
  else { c.received = true; c.receivedAt = new Date().toISOString(); c.dirty = true; C.bankConfirm(c, null, "conferência"); }   // baixa feita na Conferência = conferida no banco
  saveCharges(); renderCharges(); renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  if (typeof afterReceived === "function" && c.received) afterReceived(c, "conferência no banco"); else if (sh && typeof auditLog === "function") auditLog("split_pay", c, (sh.i + 1) + "/" + c.split.n + " " + fmtMoney(amt) + " Pix");
  if (!quiet) toast(t("cf_done", { v: fmtMoney(amt) })); renderBx();
  if (typeof splitRefresh === "function") splitRefresh();
  return true;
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
function bxOldestIds(rows) { const seen = new Map(); rows.forEach(r => { if (r.state !== "recebido") { const k = String(r.amount); if (!seen.has(k)) seen.set(k, { id: r.key || r.id, n: 0 }); seen.get(k).n++; } }); return new Set([...seen.values()].filter(x => x.n > 1).map(x => x.id)); }
function bxEnter() {
  const d = bxData(), pend = bxFilter(d.rows, $("bxSearch").value).filter(r => r.state !== "recebido");
  if (!pend.length) { toast(t("cb_none")); return; }
  if (new Set(pend.map(r => r.amount)).size > 1) { toast(t("cb_many")); return; }
  bxBaixa(pend[0].key || pend[0].id).then(() => { $("bxSearch").value = ""; renderBx(); $("bxSearch").focus(); });
}
function renderBx() {
  const d = bxData(), all = d.rows; d.rows = bxFilter(all, $("bxSearch").value); const oldest = bxOldestIds(d.rows);
  $("bxStats").replaceChildren(...[[String(d.rows.length), t("cf_n")], [fmtMoney(d.total), t("cf_total")], [fmtMoney(d.recebido), t("cx_received")]].concat(d.nAg ? [[d.nAg + " · " + fmtMoney(d.aguardando), t("cf_wait_stat")]] : [], [[d.nPend + " · " + fmtMoney(d.pendente), t("cx_pending")]]).map(([b, l]) => el("div", { class: "stat" }, el("b", { text: b }), el("span", { text: l }))));
  const box = $("bxList"); box.replaceChildren();
  if (!d.rows.length) { box.append(el("p", { class: "hint", text: $("bxSearch").value.trim() ? t("cb_none") : t("cf_empty") })); return; }
  d.rows.forEach(r => box.append(bxBlock(r, oldest.has(r.key || r.id))));
}
/* cada Pix é um bloco: título (n · hora · valor · situação · Recebi) + código/cliente + itens em linhas «Qtde · Item · Valor» */
function bxAttach(r, cam) {   // anexa comprovante/foto a uma linha da Conferência (a pessoa só lembra na hora de conferir)
  const c = charges.find(x => x.id === r.id); if (!c) return;
  const inp = el("input", { type: "file", accept: "image/*,application/pdf", multiple: "multiple", class: "hidden" }); if (cam) inp.setAttribute("capture", "environment");
  document.body.append(inp);
  inp.onchange = async () => {
    const files = [...inp.files]; inp.remove(); if (!files.length) return;
    const before = new Set(c.proofIds || []); await svAddFiles(c, files);
    const fresh = (c.proofIds || []).filter(id => !before.has(id));
    if (r.share !== undefined) fresh.forEach(id => { const pr = proofs.find(x => x.id === id); if (pr) pr.share = r.share; });
    if (fresh.length) { saveProofs(); if (typeof auditLog === "function") auditLog("conf_proof", c, ((r.share !== undefined ? (r.share + 1) + "/" + c.split.n + " " : "") + fresh.length + " foto(s)").slice(0, 200)); }
    renderBx(); if (typeof ltRender === "function" && !$("loteModal").classList.contains("hidden")) ltRender();
  };
  inp.click();
}
const bxPfLine = r => typeof rowPf === "function" && r.state !== "pendente" ? rowPf(r).join(" · ") : "";
const bxHintLine = r => typeof stmtHints === "function" && r.bank !== "ok" ? stmtHints(r).join(" · ") : "";
const bxNoteText = r => r.note ? (r.note.kind === "div" ? t("cf_div_lbl") : t("cf_note_lbl")) + ": " + r.note.text + " (" + bxHm(r.note.at) + ")" : "";
const bxBankText = r => r.bankAt ? t("cf_bank_at", { h: bxHm(r.bankAt), v: r.bankVia ? " · " + r.bankVia : "" }) : "";
async function bxNote(key, kind) {
  const [id, si] = String(key).split("#"), c = charges.find(x => x.id === id); if (!c) return;
  const sh = si !== undefined && c.split ? c.split.shares[Number(si)] : null, o = sh || c, cur = o.bankNote;
  const v = await uiPrompt(t(kind === "div" ? "cf_div_ask" : "cf_note_ask"), cur && cur.kind === kind ? cur.text : "", { placeholder: t(kind === "div" ? "cf_div_ph" : "cf_note_ph") });
  if (v === null || v === undefined) return;
  if (kind === "div" && !String(v).trim()) { toast(t("cf_div_need")); return; }
  C.bankNote(c, sh ? sh.i : null, kind, v); saveCharges(); if (typeof cloudPush === "function") cloudPush(c);
  if (typeof auditLog === "function") auditLog(kind === "div" ? "bank_div" : "bank_note", c, ((sh ? (sh.i + 1) + "/" + c.split.n + " " : "") + String(v).trim()).slice(0, 200));
  renderBx(); if (typeof splitRefresh === "function") splitRefresh();
}
function bxBlock(r, isOldest) {
  const items = r.items || [], many = items.length > 6; let open = !many;
  const list = el("div", { class: "pxb-items" });
  const draw = () => {
    const shown = open ? items : items.slice(0, 4); list.replaceChildren();
    if (!items.length) return;
    list.append(el("div", { class: "pxb-it pxb-th" }, el("span", { text: t("cf_col_qty") }), el("span", { text: t("cf_col_item") }), el("span", { class: "v", text: t("cf_col_amt") })),
      ...shown.map(i => el("div", { class: "pxb-it" + (i.v !== null && i.v < 0 ? " neg" : "") }, el("span", { class: "q", text: String(i.q) }), el("span", { text: i.label }), el("span", { class: "v", text: bxMoneyLine(i) }))));
    if (many) list.append(el("button", { type: "button", class: "small pxb-more", text: open ? t("cf_items_less") : t("cf_items_more", { n: String(items.length - 4) }), onclick: () => { open = !open; draw(); } }));
  };
  draw();
  const ref = bxRef(r);
  return el("div", { class: "cl-row pxb " + r.state },
    el("div", { class: "pxb-h" },
      el("b", { class: "grow", text: r.n + ". " + bxWhen(r) + " · " + fmtMoney(r.amount) }), isOldest ? el("span", { class: "chip", text: " 👉 " + t("cf_oldest") }) : null,
      el("span", { class: r.state === "recebido" ? "ok" : r.state === "foto" || r.state === "aguardando" ? "warn" : "", text: t(r.state === "recebido" && r.bank === "ok" ? "cf_s_bank" : BX_STATE[r.state]) + (r.state === "recebido" && r.receivedAt ? " " + bxHm(r.receivedAt) : "") }),
      r.state === "recebido" ? null : el("button", { type: "button", class: "small primary", text: t(r.state === "aguardando" ? "cf_bank_btn" : "cf_got"), onclick: () => bxBaixa(r.key || r.id) })),
    ref ? el("div", { class: "hint pxb-ref", text: ref }) : null, list,
    bxPfLine(r) ? el("div", { class: "pxb-note div", text: "🔍 " + bxPfLine(r) }) : null,
    el("div", { class: "actions pxb-acts" }, proofEye(r), el("button", { type: "button", class: "small", text: "📎 " + t("sp_proof"), onclick: () => bxAttach(r, false) }), el("button", { type: "button", class: "small", text: "📷 " + t("sp_photo"), onclick: () => bxAttach(r, true) })),
    bxHintLine(r) ? el("div", { class: "hint", text: "💡 " + bxHintLine(r) }) : null,
    r.note ? el("div", { class: "pxb-note" + (r.note.kind === "div" ? " div" : ""), text: (r.note.kind === "div" ? "⚠ " : "📝 ") + bxNoteText(r) }) : null,
    r.bankAt ? el("div", { class: "hint", text: bxBankText(r) }) : null,
    el("div", { class: "actions pxb-acts" }, el("button", { type: "button", class: "small" + (r.note && r.note.kind === "div" ? " warnb" : ""), text: "⚠ " + t("cf_div_btn"), onclick: () => bxNote(r.key || r.id, "div") }), el("button", { type: "button", class: "small", text: "📝 " + t("cf_note_btn"), onclick: () => bxNote(r.key || r.id, "nota") })));
}
function bxRowsText(d) { return d.rows.map(r => r.n + ". " + bxWhen(r) + " | " + fmtMoney(r.amount) + " | " + bxWho(r) + " | " + t(BX_PLAIN[r.state]) + (bxBankText(r) ? " | " + bxBankText(r) : "") + (r.note ? " | " + bxNoteText(r) : "")).join("\n"); }
function bxSpec() {
  const d = bxData(), now = new Date(), per = t("cx_" + ($("bxPeriod").value || "day")), money = v => v === null ? "-" : v < 0 ? "- " + fmtMoney(-v) : fmtMoney(v);
  const kv = [{ label: t("cf_n"), value: String(d.rows.length) }, { label: t("cf_total"), value: fmtMoney(d.total) }, { label: t("cx_received"), value: fmtMoney(d.recebido) }].concat(d.nAg ? [{ label: t("cf_wait_stat"), value: d.nAg + " · " + fmtMoney(d.aguardando) }] : [], [{ label: t("cx_pending"), value: d.nPend + " · " + fmtMoney(d.pendente) }]);
  return { ink: "saver", meta: { title: t("cf_title"), subject: "Leitor QR - Peppe" },
    footer: { left: "Leitor QR - Peppe v" + APP_VERSION, disclaimer: t("cf_note"), page: t("pdf_page", { p: "{p}", n: "{n}" }) },
    blocks: [
      { type: "title", title: t("cf_title"), subtitle: per, meta: t("pdf_generated", { d: now.toLocaleString(LANGTAG[lang]) }) },
      { type: "kv", items: kv },
      { type: "table", noZebra: true, empty: t("cf_empty"), cols: [{ title: "N\u00BA", w: .07 }, { title: t("cf_pdf_col_sale"), w: .61 }, { title: t("cf_col_amt"), w: .17, align: "right" }, { title: t("cf_pdf_col_ok"), w: .15, align: "center" }],
        rows: d.rows.flatMap(r => [{ head: true, cells: [r.n + ".", bxWhen(r) + " \u00B7 " + (bxRef(r) || "-") + " \u00B7 " + t(r.state === "recebido" && r.bank === "ok" ? "cf_p_bank" : BX_PLAIN[r.state]), fmtMoney(r.amount), r.state === "recebido" ? "[ X ]" : "[    ]"] }]
          .concat(r.note || r.bankAt ? [{ cells: ["", [r.note ? (r.note.kind === "div" ? "DIVERGENCIA: " : "Obs.: ") + r.note.text + " (" + bxHm(r.note.at) + ")" : "", bxBankText(r)].filter(Boolean).join("  |  "), "", ""] }] : [])
          .concat((r.items || []).map(i => ({ cells: ["", i.q + "x  " + i.label, money(i.v), ""] })))) }] };
}
function bxHtml() {
  const d = bxData(), per = t("cx_" + ($("bxPeriod").value || "day")), now = new Date().toLocaleString(LANGTAG[lang]);
  const stat = (b, l) => '<div class="s"><b>' + bxEsc(b) + "</b><span>" + bxEsc(l) + "</span></div>";
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + bxEsc(t("cf_title")) + '</title><style>' +
    '@page{size:A4;margin:12mm}*{box-sizing:border-box}body{margin:0;padding:16px;font:14px/1.4 system-ui,Segoe UI,Arial,sans-serif;color:#15202e;background:#fff}' +
    'h1{font-size:20px;margin:0}.sub{color:#5b6b80;margin:2px 0 12px}.sum{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0 14px}.s{border:1px solid #cfd6df;border-radius:10px;padding:8px 10px}.s b{display:block;font-size:18px}.s span{color:#5b6b80;font-size:12px}' +
    'table{width:100%;border-collapse:collapse}th,td{padding:7px 6px;border-bottom:1px solid #dde3ea;text-align:left;vertical-align:top}th{font-size:12px;color:#5b6b80;background:#f4f7fa}td.n{width:28px;color:#5b6b80}td.v{white-space:nowrap;font-weight:700;text-align:right}th.v{text-align:right}td.st{white-space:nowrap}td.ck{width:46px;text-align:center}' +
    'td.ck:empty::before{content:"";display:inline-block;width:16px;height:16px;border:1.5px solid #5b6b80;border-radius:3px}tr.aguardando td.st{color:#b7791f;font-weight:600}tr.recebido td.st{color:#0a7d5a;font-weight:600}tr.foto td.st{color:#b7791f;font-weight:600}tr.pendente td.st{color:#b4231b;font-weight:600}' +
    'tr{page-break-inside:avoid}.note{margin-top:14px;color:#5b6b80;font-size:12px}@media(max-width:560px){.sum{grid-template-columns:repeat(2,1fr)}}' + BX_BLOCK_CSS + BX_SAVER_CSS + '</style></head><body>' +
    "<h1>" + bxEsc(t("cf_title")) + '</h1><div class="sub">' + bxEsc(per) + " · " + bxEsc(t("pdf_generated", { d: now })) + "</div>" +
    '<div class="sum">' + stat(String(d.rows.length), t("cf_n")) + stat(fmtMoney(d.total), t("cf_total")) + stat(fmtMoney(d.recebido), t("cx_received")) + stat(d.nPend + " · " + fmtMoney(d.pendente), t("cx_pending")) + "</div>" +
    (d.rows.length ? bxBlocksHtml(d.rows, bxWhen, true) : "<p>" + bxEsc(t("cf_empty")) + "</p>") +
    '<p class="note">' + bxEsc(t("cf_note")) + "</p></body></html>";
}
function bxOpenView() { $("bxFrame").srcdoc = bxHtml(); $("bxModal").classList.remove("hidden"); $("bxModalClose").focus(); }
function bxClose() { $("bxModal").classList.add("hidden"); $("bxFrame").srcdoc = ""; }
function bxPrint() { try { const w = $("bxFrame").contentWindow; w.focus(); w.print(); } catch { toast(t("cf_print_fail")); } }

PeppeGuard.step("caixa#conf", () => {
  $("bxPeriod").onchange = renderBx; $("bxOnlyPend").onchange = renderBx;
  $("bxSearch").oninput = renderBx; $("bxSearch").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); bxEnter(); } };
  $("openConfBtn").onclick = () => { if (typeof salesOpen === "function") salesOpen("conf"); }; $("bxView").onclick = bxOpenView; $("bxModalClose").onclick = bxClose; $("bxModalClose2").onclick = bxClose; $("bxPrint").onclick = bxPrint; $("bxPdf2").onclick = () => savePdf(bxSpec(), "pix-gerados-" + stamp() + ".pdf");
  $("bxWa").onclick = () => showWaPreview({ phone: "", who: "", text: t("cf_title") + "\n" + bxRowsText(bxData()) });
  $("bxModal").addEventListener("click", e => { if (e.target === $("bxModal")) bxClose(); });
  $("bxCopy").onclick = () => copyText(t("cf_title") + "\n" + bxRowsText(bxData()), t("cx_copied"));
  $("bxCsv").onclick = () => { const d = bxData(), rows = [["n", "data_hora", "valor", "codigo", "referencia", "cliente_ou_descricao", "situacao", "recebida_em", "conferencia_bancaria", "conferido_em", "conferido_via", "divergencia", "observacao", "observacao_em", "alertas_comprovante"]].concat(d.rows.map(r => [r.n, r.ts, String(r.amount).replace(".", ","), r.code, r.ref, r.client || r.desc, r.state, r.receivedAt, r.bank === "ok" ? "conferido" : r.bank === "wait" ? "aguardando" : "", r.bankAt, r.bankVia, r.note && r.note.kind === "div" ? "sim" : "", r.note ? r.note.text : "", r.note ? r.note.at : "", bxPfLine(r)])); downloadBlob(new Blob(["\ufeff" + C.toCsv(rows)], { type: "text/csv;charset=utf-8" }), "pix-gerados-" + stamp() + ".csv"); };
  $("bxPdf").onclick = () => savePdf(bxSpec(), "pix-gerados-" + stamp() + ".pdf");
  renderBx();
});

/* ================= Painel de gestão: topo (fechamento), meio (Pix gerados) e fim (comprovantes) numa página só ================= */
function painelHtml(period) {
  const now = new Date(), cl = C.closingSummary(charges, now, period), pxd = C.pixLista(charges, now, period, false), px = pxd.rows, E = bxEsc, M = fmtMoney;
  const stat = (b, l, k) => '<div class="s' + (k ? " " + k : "") + '"><b>' + E(b) + "</b><span>" + E(l) + "</span></div>";
  const hm = r => (period === "day" ? "" : new Date(r.ts).toLocaleDateString(LANGTAG[lang], { day: "2-digit", month: "2-digit" }) + " ") + bxHm(r.ts);
  const bc = cl.byClient, sp = bc.reduce((a, r) => a + r.pending, 0), sr = bc.reduce((a, r) => a + r.received, 0), sn = bc.reduce((a, r) => a + r.pendingN + r.receivedN, 0);
  const meth = [["pix", "Pix"], ["dinheiro", t("pay_m_dinheiro")], ["cartao", t("pay_m_cartao")], ["outro", t("pay_m_outro")]].filter(([m]) => (cl.byMethod || {})[m]), mt = meth.reduce((a, [m]) => a + cl.byMethod[m], 0);
  const top = '<div class="sum">' + stat(M(cl.created.total), t("cx_created") + " (" + cl.created.n + ")") + stat(M(cl.received.total), t("cx_received") + " (" + cl.received.n + ")") + stat(M(cl.pending.total), t("cx_pending") + " (" + cl.pending.n + ")", cl.pending.n ? "sw" : "") + stat(String(cl.overdue), t("cx_overdue"), cl.overdue ? "sr" : "") + "</div>" +
    (bc.length ? "<h3>" + E(t("pn_cli")) + '</h3><table class="tb"><thead><tr><th>' + E(t("pn_c_cli")) + '</th><th class="v">' + E(t("pn_c_n")) + '</th><th class="v">' + E(t("cx_pending")) + '</th><th class="v">' + E(t("cx_received")) + "</th></tr></thead><tbody>" +
      bc.map(r => "<tr><td>" + E(clientName(r.client)) + '</td><td class="v">' + (r.pendingN + r.receivedN) + '</td><td class="v">' + E(M(r.pending)) + '</td><td class="v">' + E(M(r.received)) + "</td></tr>").join("") +
      '</tbody><tfoot><tr><td>' + E(t("pn_total")) + '</td><td class="v">' + sn + '</td><td class="v">' + E(M(sp)) + '</td><td class="v">' + E(M(sr)) + "</td></tr></tfoot></table>" : "") +
    (meth.length ? "<h3>" + E(t("pn_meth")) + '</h3><table class="tb"><thead><tr><th>' + E(t("pn_c_forma")) + '</th><th class="v">' + E(t("pn_c_val")) + "</th></tr></thead><tbody>" + meth.map(([m, l]) => "<tr><td>" + E(l) + '</td><td class="v">' + E(M(cl.byMethod[m])) + "</td></tr>").join("") + '</tbody><tfoot><tr><td>' + E(t("pn_total")) + '</td><td class="v">' + E(M(mt)) + "</td></tr></tfoot></table>" : "");
  const rec = px.filter(r => r.state === "recebido"), mid = '<div class="sum">' + stat(String(px.length), t("cf_n")) + stat(M(px.reduce((a, r) => a + r.amount, 0)), t("cf_total")) + stat(M(rec.reduce((a, r) => a + r.amount, 0)), t("cx_received")) + (pxd.nAg ? stat(pxd.nAg + " · " + M(pxd.aguardando), t("cf_wait_stat"), "sw") : "") + stat(px.filter(r => r.state !== "recebido" && r.state !== "aguardando").length + " · " + M(px.filter(r => r.state !== "recebido" && r.state !== "aguardando").reduce((a, r) => a + r.amount, 0)), t("cx_pending")) + "</div>" +
    (px.length ? bxBlocksHtml(px, hm, false, true) : "<p class=\"n\">" + E(t("cf_empty")) + "</p>");
  const [a, b] = [cl.from.getTime(), cl.to.getTime()], pf = (typeof proofs !== "undefined" ? proofs : []).filter(p => { const x = new Date(p.ts).getTime(); return x >= a && x < b; });
  const pr = C.proofRows(pf, fmtDateTime), sum = pr.reduce((x, r) => x + r.valor, 0), lv = { conferido: "ok", atencao: "wn", evidencia: "ev" }, ll = { conferido: "Conferido", atencao: "Atenção", evidencia: "Só evidência" };
  const exc = charges.filter(c => c.excess && !["devolvido", "mantido"].includes(c.excess.status) && new Date(c.excess.at).getTime() >= a && new Date(c.excess.at).getTime() < b);
  const end = '<div class="sum">' + stat(String(pr.length), t("pn_end")) + stat(M(sum), t("cf_total")) + stat(String(pr.filter(r => r.situacao === "atencao").length), "Atenção") + stat(exc.length ? exc.length + " · " + M(exc.reduce((x, c) => x + c.excess.amount, 0)) : "0", t("pn_excess_t")) + "</div>" +
    (exc.length ? "<ul>" + exc.map(c => "<li>" + E(t("pn_excess") + " " + M(c.excess.amount) + (c.excess.payer ? " — " + c.excess.payer : "") + " (" + (c.ref || c.code || "") + ")") + "</li>").join("") + "</ul>" : "") +
    (pr.length ? '<table class="tb"><thead><tr><th>' + E(t("pn_when")) + "</th><th>" + E(t("pn_client")) + '</th><th class="v">' + E(t("pn_val")) + "</th><th>" + E(t("pn_state")) + "</th></tr></thead><tbody>" +
      pr.map((r, i) => "<tr><td>" + E(r.data) + "</td><td><b>" + E(r.cliente) + "</b> " + E(r.descricao) + '</td><td class="v">' + E(M(r.valor)) + '</td><td class="st ' + (lv[r.situacao] || "ev") + '">' + E(ll[r.situacao] || "—") + (pf[i] && pf[i].id ? ' <a href="#" class="pvw" data-p="' + E(pf[i].id) + '" title="' + E(t("pf_eye")) + '">👁</a>' : "") + "</td></tr>").join("") + "</tbody></table>" : "<p class=\"n\">" + E(t("pn_noproof")) + "</p>");
  const name = typeof pixProfile !== "undefined" && pixProfile && pixProfile.name ? pixProfile.name : "Leitor QR Peppe";
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + E(t("pn_title") + " — " + name) + "</title><style>" +
    "@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;padding:16px;font:14px/1.4 system-ui,Segoe UI,Arial,sans-serif;color:#15202e;background:#f4f6fb}.w{max-width:1050px;margin:0 auto}h1{font-size:22px;margin:0}.sub{color:#5b6b80;margin:2px 0 14px}" +
    "section{background:#fff;border:1px solid #d7dde7;border-radius:14px;padding:12px 14px;margin:0 0 14px}h2{font-size:16px;margin:0 0 8px;color:#087e5b}h3{font-size:14px;margin:10px 0 4px}ul{margin:4px 0 8px;padding-left:20px}" +
    ".sum{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:0 0 10px}.s{border:1px solid #cfd6df;border-left:4px solid #087e5b;border-radius:10px;padding:8px 10px;background:#fafbfd}.s.sw{border-left-color:#d49a1a;background:#fff9ec}.s.sr{border-left-color:#c43d3d;background:#fff5f5}.s b{display:block;font-size:18px}.s span{color:#5b6b80;font-size:12px}" +
    "table{width:100%;border-collapse:collapse}th,td{padding:6px;border-bottom:1px solid #e3e7ee;text-align:left;vertical-align:top}th{font-size:12px;color:#5b6b80;background:#f4f7fa}td.n{width:28px;color:#5b6b80}.v{text-align:right;white-space:nowrap;font-weight:700}" +
    "tr.aguardando td.st{color:#b7791f;font-weight:600}tr.recebido td.st,.ok{color:#0a7d5a;font-weight:600}tr.foto td.st,.wn{color:#b7791f;font-weight:600}tr.pendente td.st{color:#b4231b;font-weight:600}.ev{color:#6b7280}tr{page-break-inside:avoid}p.n{color:#5b6b80}.ft{color:#5b6b80;font-size:12px}" +
    "table.tb th{background:#087e5b;color:#fff;font-size:12px}table.tb tbody tr:nth-child(even) td{background:#f5f9fc}table.tb tfoot td{background:#e7f5ef;font-weight:800;border-top:2px solid #087e5b}table.tb td.v,table.tb th.v{text-align:right;white-space:nowrap}" + "@media(max-width:620px){.sum{grid-template-columns:repeat(2,1fr)}}@media print{body{background:#fff;padding:0}section{break-inside:auto}}" + BX_BLOCK_CSS + "</style></head><body><div class=\"w\"><h1>" + E(t("pn_title")) + '</h1><div class="sub">' + E(name + " · " + t("cx_" + period) + " · " + t("pdf_generated", { d: now.toLocaleString(LANGTAG[lang]) })) + "</div>" +
    "<section><h2>" + E(t("pn_top")) + "</h2>" + top + "</section><section><h2>" + E(t("pn_mid")) + "</h2>" + mid + "</section><section><h2>" + E(t("pn_end")) + "</h2>" + end + '</section><p class="ft">' + E(t("pn_foot")) + "</p></div></body></html>";
}
function painelOpen() {
  const fr = $("pnFrame"), per = $("pnPeriod").value || "day"; fr.srcdoc = painelHtml(per); $("pnModal").classList.remove("hidden"); $("pnClose").focus();
  fr.onload = () => {   // «Conferir»: o Painel só mostra; quem age é a aba «Conferência bancária», já filtrada naquele item
    let d; try { d = fr.contentDocument; } catch { d = null; } if (!d) return;
    d.addEventListener("click", e => {
      const eye = e.target && e.target.closest ? e.target.closest("a.pvw") : null;
      if (eye) {   // 👁 só olha o comprovante (por cima do Painel); não altera nada
        e.preventDefault(); const p = proofs.find(x => x.id === eye.getAttribute("data-p")), c = p && charges.find(x => x.id === p.chargeId);
        if (c) svPhotoOpen(c, Math.max(0, saleProofs(c).indexOf(p))); else toast(t("pf_eye_none")); return;
      }
      const a = e.target && e.target.closest ? e.target.closest("a.cfl") : null; if (!a) return; e.preventDefault();
      const row = C.pixLista(charges, new Date(), per, false).rows.find(r => (r.key || r.id) === a.getAttribute("data-k"));
      $("pnModal").classList.add("hidden"); if ($("bxOnlyPend")) $("bxOnlyPend").checked = false;
      if ($("bxPeriod")) $("bxPeriod").value = per; if ($("bxSearch")) $("bxSearch").value = row ? row.code : "";
      if (typeof salesOpen === "function") salesOpen("conf");
    });
  };
}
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
