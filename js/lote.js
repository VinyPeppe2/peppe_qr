/* Leitor QR - Peppe · js/lote.js
 * Conferência em lote: percorre os Pix que ainda não foram conferidos no banco, UM CARTÃO POR VEZ, em tela cheia.
 *  - Cada confirmação é manual (um toque / Enter) e vale como a «Confirmar no banco» da Conferência: auditoria por item.
 *  - Em cada cartão: ✔ confirmar e próximo · pular · ⚠ divergência (texto obrigatório) · 📝 nota · desfazer a última.
 *  - Filtros: período, situação, comprovante (com/sem), valor mínimo/máximo e texto. A fila é montada no início (e ao «Aplicar»).
 *  - NÃO existe «aprovar tudo»: o objetivo é olhar cada Pix com o extrato do banco ao lado.
 * Depende de: base.js, core.js, caixa.js (bxBaixa, bxFilter, bxHm, bxRef), vendas.js (saleProofs, svPhotoOpen), proof.js (proofFiles), audit.js
 */
"use strict";
PeppeGuard.mod("lote");

const lt = { period: "day", st: "open", pf: "all", min: 0, max: 0, q: "", queue: [], i: 0, ok: 0, div: 0, skip: 0, hist: [], url: "" };
const ltKey = r => r.key || r.id;
const ltCharge = r => charges.find(c => c.id === r.id);
function ltHasProof(r) { const c = ltCharge(r); if (!c) return false; const l = saleProofs(c); return (r.share !== undefined ? l.filter(p => p.share === r.share) : l).length > 0 || (r.share !== undefined && l.length > 0 && !l.some(p => p.share !== undefined)); }
function ltProofs(r) { const c = ltCharge(r); if (!c) return []; const l = saleProofs(c), mine = r.share !== undefined ? l.filter(p => p.share === r.share) : l; return mine.length ? mine : (r.share !== undefined && !l.some(p => p.share !== undefined) ? l : []); }

function ltRows() {   // linhas atuais (fresh) ordenadas por hora
  return C.pixLista(charges, new Date(), lt.period, false).rows;
}
function ltFiltered() {
  let rows = ltRows().filter(r => r.state !== "recebido");
  if (lt.st === "wait") rows = rows.filter(r => r.state === "aguardando");
  else if (lt.st === "pend") rows = rows.filter(r => r.state === "pendente" || r.state === "foto");
  else if (lt.st === "div") rows = rows.filter(r => r.note && r.note.kind === "div");
  if (lt.pf === "with") rows = rows.filter(ltHasProof); else if (lt.pf === "without") rows = rows.filter(r => !ltHasProof(r));
  if (lt.min > 0) rows = rows.filter(r => Math.round(r.amount * 100) >= Math.round(lt.min * 100));
  if (lt.max > 0) rows = rows.filter(r => Math.round(r.amount * 100) <= Math.round(lt.max * 100));
  return bxFilter(rows, lt.q);
}
function ltStart() {
  lt.queue = ltFiltered().map(ltKey); lt.i = 0; lt.ok = 0; lt.div = 0; lt.skip = 0; lt.hist = [];
  ltRender();
}
function ltCur() {   // próximo cartão ainda aberto a partir de lt.i
  const map = new Map(ltRows().map(r => [ltKey(r), r]));
  while (lt.i < lt.queue.length) { const r = map.get(lt.queue[lt.i]); if (r && r.state !== "recebido") return r; lt.i++; }
  return null;
}
function ltOpen() {
  lt.period = $("bxPeriod").value || "day"; lt.q = $("bxSearch").value || "";
  $("ltPeriod").value = lt.period; $("ltState").value = lt.st; $("ltProof").value = lt.pf; $("ltText").value = lt.q;
  $("ltMin").value = lt.min ? C.moneyMask(String(Math.round(lt.min * 100))) : ""; $("ltMax").value = lt.max ? C.moneyMask(String(Math.round(lt.max * 100))) : "";
  $("ltFilters").open = true; $("loteModal").classList.remove("hidden"); ltStart(); $("ltClose").focus();
}
function ltClose() { ltRevoke(); $("loteModal").classList.add("hidden"); renderBx(); }
function ltRevoke() { if (lt.url) { try { URL.revokeObjectURL(lt.url); } catch { /* ok */ } lt.url = ""; } }
function ltApply() {
  lt.period = $("ltPeriod").value; lt.st = $("ltState").value; lt.pf = $("ltProof").value; lt.q = $("ltText").value;
  lt.min = C.moneyParse($("ltMin").value) || 0; lt.max = C.moneyParse($("ltMax").value) || 0;
  ltStart();
}
function ltClear() {
  Object.assign(lt, { period: "day", st: "open", pf: "all", min: 0, max: 0, q: "" });
  $("ltPeriod").value = "day"; $("ltState").value = "open"; $("ltProof").value = "all"; $("ltMin").value = ""; $("ltMax").value = ""; $("ltText").value = ""; ltStart();
}

function ltRender() {
  ltRevoke();
  const r = ltCur(), n = lt.queue.length, body = $("ltBody"), acts = $("ltActs");
  $("ltStats").textContent = t("lt_stats", { a: String(lt.ok), b: String(lt.div), c: String(lt.skip) });
  $("ltBar").style.width = (n ? Math.round(Math.min(lt.i, n) / n * 100) : 0) + "%";
  if (!n) { $("ltProg").textContent = ""; body.replaceChildren(el("p", { class: "hint", text: t("lt_empty") })); acts.replaceChildren(el("button", { type: "button", text: t("rev_close"), onclick: ltClose })); return; }
  if (!r) {   // fim da fila
    $("ltProg").textContent = t("lt_end_title");
    body.replaceChildren(el("div", { class: "lt-end" }, el("p", { class: "lt-big", text: t("lt_end_msg", { a: String(lt.ok), b: String(lt.div), c: String(lt.skip) }) }), el("p", { class: "hint", text: t("lt_end_hint") })));
    acts.replaceChildren(
      lt.skip ? el("button", { type: "button", class: "primary", text: t("lt_review", { n: String(lt.skip) }), onclick: ltReview }) : null,
      el("button", { type: "button", text: t("lt_pdf"), onclick: () => $("bxPdf").click() }),
      el("button", { type: "button", text: t("lt_restart"), onclick: ltStart }),
      el("button", { type: "button", text: t("rev_close"), onclick: ltClose }));
    return;
  }
  $("ltProg").textContent = t("lt_prog", { i: String(lt.i + 1), n: String(n) });
  const c = ltCharge(r), sh = r.share !== undefined && c && c.split ? c.split.shares[r.share] : null, ps = ltProofs(r);
  const items = (r.items || []).length ? el("div", { class: "pxb-items lt-items" },
    el("div", { class: "pxb-it pxb-th" }, el("span", { text: t("cf_col_qty") }), el("span", { text: t("cf_col_item") }), el("span", { class: "v", text: t("cf_col_amt") })),
    ...r.items.map(i => el("div", { class: "pxb-it" + (i.v !== null && i.v < 0 ? " neg" : "") }, el("span", { class: "q", text: String(i.q) }), el("span", { text: i.label }), el("span", { class: "v", text: bxMoneyLine(i) })))) : null;
  const img = el("div", { class: "lt-proof" });
  if (ps.length) {
    img.append(el("button", { type: "button", class: "small", text: "📎 " + t("lt_photo", { n: String(ps.length) }), onclick: () => svPhotoOpen(c, saleProofs(c).indexOf(ps[0])) }));
    proofFiles.get(ps[0].id).then(f => { if (!f || !/^image\//.test(f.type || "") || lt.queue[lt.i] !== ltKey(r)) return; lt.url = URL.createObjectURL(f); img.prepend(el("img", { src: lt.url, alt: t("lt_photo", { n: "1" }), class: "lt-img", onclick: () => svPhotoOpen(c, saleProofs(c).indexOf(ps[0])) })); }).catch(() => { /* sem miniatura */ });
    const unread = ps.filter(x => !x.read);
    if (unread.length) img.append(el("button", { type: "button", class: "small", text: "🔍 " + t("pf_read_btn"), onclick: async () => { await Promise.all(unread.map(x => proofReadBg(x.id))); } }));
  } else img.append(el("p", { class: "pill w", text: "⚠ " + t("lt_noproof") }));
  const pfl = rowPf(r), hints = typeof stmtHints === "function" ? stmtHints(r) : [];
  const eye = proofEye(r), att = el("div", { class: "actions lt-att" }, el("button", { type: "button", class: "small", text: "📎 " + t("sp_proof"), onclick: () => bxAttach(r, false) }), el("button", { type: "button", class: "small", text: "📷 " + t("sp_photo"), onclick: () => bxAttach(r, true) }));
  const pfBox = pfl.length || hints.length ? el("div", { class: "lt-pf" }, eye, ...pfl.map(x => el("div", { class: "pxb-note div", text: "🔍 " + x })), ...hints.map(x => el("div", { class: "hint", text: "💡 " + x }))) : null;
  body.replaceChildren(el("div", { class: "lt-card" + (r.note && r.note.kind === "div" ? " div" : "") },
    el("div", { class: "lt-top" }, el("b", { class: "lt-amt", text: fmtMoney(r.amount) }), el("span", { class: "pill " + (r.state === "aguardando" ? "w" : ""), text: t(BX_STATE[r.state]) })),
    el("div", { class: "lt-when", text: bxHm(r.ts) + " · " + (r.code || "") }), el("div", { class: "hint", text: [r.client || r.desc, sh && sh.payer ? "🙏 " + sh.payer : ""].filter(Boolean).join(" · ") }),
    items, pfBox, att, r.note ? el("div", { class: "pxb-note" + (r.note.kind === "div" ? " div" : ""), text: (r.note.kind === "div" ? "⚠ " : "📝 ") + bxNoteText(r) }) : null, img));
  acts.replaceChildren(
    el("button", { type: "button", class: "primary lt-ok", id: "ltOk", text: t("lt_ok"), onclick: ltConfirm }),
    el("button", { type: "button", text: t("lt_skip"), onclick: ltSkip }),
    el("button", { type: "button", class: "warnb", text: "⚠ " + t("cf_div_btn"), onclick: ltDiv }),
    el("button", { type: "button", text: "📝 " + t("cf_note_btn"), onclick: ltNote }),
    el("button", { type: "button", text: t("lt_undo"), disabled: !lt.hist.length, onclick: ltUndo }));
  $("ltOk").focus();
}

const ltSnap = c => JSON.stringify(c);
function ltRestore(c, snap) { Object.keys(c).forEach(k => delete c[k]); Object.assign(c, JSON.parse(snap)); c.dirty = true; }
function ltAfter() { saveCharges(); renderCharges(); if (typeof renderClosing === "function") renderClosing(); ltRender(); }

async function ltConfirm() {
  const r = ltCur(); if (!r) return; const c = ltCharge(r), snap = ltSnap(c);
  const ok = await bxBaixa(ltKey(r), { batch: true }); if (!ok) { toast(t("lt_fail")); return; }
  if (typeof auditLog === "function") auditLog("bank_ok", c, ("lote " + (r.share !== undefined ? (r.share + 1) + "/" + c.split.n + " " : "") + fmtMoney(r.amount) + " Pix").slice(0, 200));
  lt.hist.push({ kind: "ok", key: ltKey(r), idx: lt.i, snap, id: c.id }); lt.ok++; lt.i++; ltAfter();
}
function ltSkip() { const r = ltCur(); if (!r) return; lt.hist.push({ kind: "skip", key: ltKey(r), idx: lt.i }); lt.skip++; lt.i++; ltRender(); }
async function ltDiv() {
  const r = ltCur(); if (!r) return; const c = ltCharge(r), snap = ltSnap(c);
  const v = await uiPrompt(t("cf_div_ask"), r.note && r.note.kind === "div" ? r.note.text : "", { placeholder: t("cf_div_ph") });
  if (v === null || v === undefined) return; if (!String(v).trim()) { toast(t("cf_div_need")); return; }
  C.bankNote(c, r.share !== undefined ? r.share : null, "div", v); if (typeof cloudPush === "function") cloudPush(c);
  if (typeof auditLog === "function") auditLog("bank_div", c, ("lote " + (r.share !== undefined ? (r.share + 1) + "/" + c.split.n + " " : "") + String(v).trim()).slice(0, 200));
  lt.hist.push({ kind: "div", key: ltKey(r), idx: lt.i, snap, id: c.id }); lt.div++; lt.i++; ltAfter();
}
async function ltNote() {
  const r = ltCur(); if (!r) return; await bxNote(ltKey(r), "nota"); ltRender();
}
function ltUndo() {
  const h = lt.hist.pop(); if (!h) return;
  if (h.kind === "skip") { lt.skip--; lt.i = h.idx; ltRender(); return; }
  const c = charges.find(x => x.id === h.id); if (!c) return;
  ltRestore(c, h.snap); if (typeof cloudPush === "function") cloudPush(c);
  if (typeof auditLog === "function") auditLog("bank_undo", c, ("lote " + h.kind).slice(0, 200));
  if (h.kind === "ok") lt.ok--; else lt.div--; lt.i = h.idx; ltAfter();
}
function ltReview() { const skipped = new Set(lt.hist.filter(h => h.kind === "skip").map(h => h.key)); lt.queue = lt.queue.filter(k => skipped.has(k)); lt.i = 0; lt.skip = 0; lt.hist = lt.hist.filter(h => h.kind !== "skip"); ltRender(); }

PeppeGuard.step("lote#1", () => {
  $("bxLoteBtn").onclick = ltOpen; $("ltClose").onclick = ltClose; $("ltApply").onclick = ltApply; $("ltClear").onclick = ltClear;
  let ltTm = 0; const ltLive = () => { clearTimeout(ltTm); ltTm = setTimeout(ltApply, 350); };   // filtra ao mexer em qualquer campo (texto/valores com pequena espera)
  ["ltPeriod", "ltState", "ltProof"].forEach(id => { $(id).onchange = ltApply; }); ["ltMin", "ltMax", "ltText"].forEach(id => $(id).addEventListener("input", ltLive));
  ["ltMin", "ltMax"].forEach(id => { $(id).oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); }; });
  $("ltText").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); ltApply(); } };
  document.addEventListener("keydown", e => {
    if ($("loteModal").classList.contains("hidden") || !$("dlgModal").classList.contains("hidden") || !$("svPhotoModal").classList.contains("hidden")) return;
    const tag = (e.target && e.target.tagName) || ""; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
    if (e.key === "Escape") { ltClose(); return; }
    if (!ltCur()) return;
    if (e.key === "Enter" && tag !== "BUTTON") { e.preventDefault(); ltConfirm(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); ltSkip(); }
    else if (/^[dD]$/.test(e.key)) { e.preventDefault(); ltDiv(); }
    else if (/^[nN]$/.test(e.key)) { e.preventDefault(); ltNote(); }
    else if (/^[zZ]$/.test(e.key) || e.key === "Backspace") { e.preventDefault(); ltUndo(); }
  });
});
