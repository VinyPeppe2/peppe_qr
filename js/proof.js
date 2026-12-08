/* Leitor QR - Peppe · js/proof.js
 * Comprovantes: anexar PDF/foto a uma cobrança, conferir o que o PDF diz, confirmar o recebimento e guardar em "Meus comprovantes".
 * O arquivo fica no aparelho (IndexedDB; na demonstração, só em memória). A conferência NUNCA prova que o dinheiro entrou:
 * quem confirma o recebimento é você (ou, no futuro, o banco).
 * Depende de: base.js, core.js, pix.js (charges, renderCharges, sendWa), caixa.js (makeReceipt, opcional)
 * Script clássico: compartilha o escopo global com os demais módulos.
 */
"use strict";
PeppeGuard.mod("proof");

let proofs = jget("peppe-proofs", []);
if (!Array.isArray(proofs)) proofs = [];
const saveProofs = () => jset("peppe-proofs", proofs.slice(0, 300));
const PROOF_MAX = 10 * 1024 * 1024;

/* ---- arquivos: IndexedDB (ou memória, na demonstração ou se o navegador não tiver) ---- */
const proofFiles = (() => {
  const mem = new Map(), isDemo = typeof DEMO !== "undefined" && DEMO;
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    try {
      if (isDemo || !window.indexedDB) return no(new Error("sem idb"));
      const rq = indexedDB.open("peppe-files", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("files");
      rq.onsuccess = () => ok(rq.result); rq.onerror = () => no(rq.error);
    } catch (e) { no(e); }
  }));
  const run = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const tx = d.transaction("files", mode), r = fn(tx.objectStore("files")); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }); };
  return {
    persistent: !isDemo && !!window.indexedDB,
    async put(id, blob) { try { await run("readwrite", s => s.put(blob, id)); } catch { mem.set(id, blob); } },
    async get(id) { try { const v = await run("readonly", s => s.get(id)); if (v) return v; } catch { /* tenta memória */ } return mem.get(id) || null; },
    async del(id) { mem.delete(id); try { await run("readwrite", s => s.delete(id)); } catch { /* sem idb */ } }
  };
})();

async function sha256Hex(file) {
  try { const buf = await file.arrayBuffer(), h = await crypto.subtle.digest("SHA-256", buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join(""); } catch { return ""; }
}
function loadScriptOnce(src, retry) {
  return new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = retry ? src + (src.includes("?") ? "&" : "?") + "r=" + Date.now() : src; s.onload = ok;
    s.onerror = async () => {
      s.remove();
      if (!retry) { try { return ok(await loadScriptOnce(src, true)); } catch (e) { return no(e); } }   // 2ª tentativa fora do cache (arquivo velho/corrompido no celular)
      let why = "sem rede"; try { const r = await fetch(src, { cache: "no-store" }); why = r.ok ? "arquivo veio mas o navegador recusou" : "HTTP " + r.status; } catch { /* sem rede */ }
      no(new Error("script " + src + " (" + why + ")"));
    };
    document.head.append(s);
  });
}
// Lê o texto das primeiras páginas do PDF (pdf.js só é carregado quando precisa)
async function readPdfText(file) {
  if (!window.pdfjsLib) await loadScriptOnce("vendor/pdf.min.js");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let text = "";
  for (let i = 1; i <= Math.min(doc.numPages, 3); i++) { const pg = await doc.getPage(i), tc = await pg.getTextContent(); text += " " + tc.items.map(x => x.str).join(" "); }
  return text;
}

/* ---- conferência ---- */
let ps = null;      // sessão atual: { file, hash, rec, isPdf, matches, pre }
const lvText = lv => t("pr_lv_" + lv);
const lvKind = lv => lv === "conferido" ? "ok" : lv === "atencao" ? "bad" : "warn";
const chargeLabel = c => (c.code ? c.code + " · " : "") + (c.client ? c.client + " · " : "") + (c.desc || t("ch_noname")) + " · " + fmtMoney(c.amount) + (c.received ? " ✔" : "");
function proofPill(c) {
  if (c.received && c.stmtId) return pill("ok", t("st_pill"));
  if (!c.received || !c.proofLevel) return null;
  return pill(c.proofLevel === "conferido" ? "ok" : "warn", t("pr_pill_" + c.proofLevel));
}
function proofPick(c, cam) { proofPre = c ? c.id : ""; (cam ? $("proofCam") : $("proofFile")).click(); }
let proofPre = "";

async function proofStart(file) {
  if (!file) return;
  if (file.size > PROOF_MAX) { toast(t("pr_too_big")); return; }
  const isPdf = /pdf/i.test(file.type) || /\.pdf$/i.test(file.name), isImg = /^image\//i.test(file.type);
  if (!isPdf && !isImg) { toast(t("pr_bad_type")); return; }
  toast(t("pr_reading"));
  const hash = await sha256Hex(file);
  let rec = null;
  if (isPdf) { try { rec = C.parseReceipt(await readPdfText(file)); } catch (e) { PeppeGuard.log("proof:pdf", e); rec = null; } }
  if (rec && !rec.amount && !rec.e2e) rec = null;            // PDF sem texto aproveitável (ex.: escaneado): fica como evidência
  ps = { file, hash, rec, isPdf, pre: proofPre, ocrTexts: [], ocrUsed: false, edited: false };
  proofPre = "";
  openProofModal();
  if (isImg && typeof ocrScanImage === "function") proofOcr(ps);
}
// Leitura da foto no aparelho, em segundo plano: a tela se preenche a cada passada. O que o app lê NUNCA dá baixa sozinho.
function proofExpect() {
  const k = typeof pixProfile !== "undefined" && pixProfile ? pixProfile.key : "", kind = k ? C.pixKeyKind(k) : "";
  return { name: typeof pixProfile !== "undefined" && pixProfile ? pixProfile.name : "", doc: kind === "cnpj" || kind === "cpf" ? k : "" };
}
function proofApplyOcr(sess, m) {
  if (ps !== sess) return;
  sess.ocrUsed = true; sess.ocrMerged = m;
  if (!sess.edited) {
    if (m.amount > 0 || m.e2e) { sess.rec = Object.assign(C.parseReceipt(""), m, { text: m.text }); }
    $("prAmt").value = m.amount > 0 ? C.moneyMask(String(Math.round(m.amount * 100))) : "";
    $("prE2e").value = m.e2e || "";
  }
  sess.payee = C.ocrPayeeCheck(sess.ocrTexts, proofExpect());
  proofRefreshRead();
}
/* Mostra, só neste aparelho, o texto bruto que o leitor enxergou em cada passada: se o valor não aparece ali, o problema é a imagem; se aparece, é a regra de leitura. */
function proofRaw(texts) {
  const box = $("prRawBox"); if (!box) return; const ok = (texts || []).some(x => x && x.trim()); box.classList.toggle("hidden", !ok);
  const cal = (texts || []).map(x => C.ocrCalibScore(x));   // imagem de calibração (tests/ocr/calibracao-peppe.png): mostra a nota de cada passada
  const head = cal.some(Boolean) ? "📏 CALIBRAÇÃO\n" + cal.map((c, i) => c ? "passada " + (i + 1) + ": acerto " + c.acc + "% (letras " + c.letras + "% · números " + c.numeros + "% · símbolos " + c.simbolos + "%)" + (c.erros.length ? "\n   trocas: " + c.erros.join("  ") : "") : "passada " + (i + 1) + ": marcador não lido").join("\n") + "\n\n" : "";
  $("prRaw").textContent = head + (texts || []).map((x, i) => "— passada " + (i + 1) + " —\n" + (x || "").trim()).join("\n\n");
}
async function proofOcr(sess) {
  $("prOcr").classList.remove("hidden"); $("prOcrMsg").textContent = t("pr_ocr_run", { i: 1, n: 3 });
  try {
    const r = await ocrScanImage(sess.file, { isCancelled: () => ps !== sess, onPass: (m, i, n, texts) => { if (ps !== sess) return; sess.ocrTexts = texts; proofRaw(texts); $("prOcrMsg").textContent = t("pr_ocr_run", { i: Math.min(i + 1, n), n }); proofApplyOcr(sess, m); } });
    if (ps !== sess) return;
    sess.ocrTexts = r.texts; proofRaw(r.texts); if (r.merged) proofApplyOcr(sess, r.merged);
    if (r.fromFile) { $("prOcrMsg").textContent = t("pr_ocr_file"); return; }
    if (!r.merged && r.failed > 0 && !(r.texts && r.texts.length)) { $("prOcrMsg").textContent = t("pr_ocr_engine"); return; }   // o motor não carregou: a foto não é o problema, não pedir outra
    const m = r.merged, low = !m || !(m.amount > 0) || (m.ocr && m.ocr.conflicts.length);
    $("prOcrMsg").textContent = !m ? t("pr_ocr_fail") : low ? t("pr_ocr_low") : t("pr_ocr_done");
    const unsure = !m || !(m.amount > 0) || !(m.at) || (m.ocr && m.ocr.conflicts.length > 0);   // valor e data lidos sem conflito = não pede outra foto (faltar só o ID não é motivo)
    if (unsure && settings.photoCoach !== false) { $("prOcrMsg").textContent += " " + t("pr_ocr_tilt"); say(t("pr_ocr_tilt"), { queue: true }); }
  } catch (e) { PeppeGuard.log("proof:ocr", e); if (ps === sess) $("prOcrMsg").textContent = t("pr_ocr_engine"); }
}
function proofRefreshRead() {
  if (!ps) return;
  const keep = $("prCharge").value; ps.matches = proofCandidates();
  const sel = $("prCharge"); sel.replaceChildren(el("option", { value: "", text: t("pr_pick") }));
  ps.matches.forEach(m => { const c = charges.find(x => x.id === m.chargeId); if (c) sel.append(el("option", { value: c.id, text: chargeLabel(c) })); });
  sel.value = keep && ps.matches.some(m => m.chargeId === keep) ? keep : (ps.pre && ps.matches.some(m => m.chargeId === ps.pre) ? ps.pre : (ps.matches[0] && ps.matches[0].level === "conferido" ? ps.matches[0].chargeId : ""));
  const pc = ps.payee, mm = ps.ocrMerged, notes = [];
  const rd = mm && mm.payee, ex = proofExpect(), canCmp = !!(ex.doc || ex.name);
  notes.push(pc && pc.identity === "incerta" && rd ? t(canCmp ? "pr_py_read_no" : "pr_py_read_cfg", { n: rd }) : pc ? t(pc.identity === "cnpj" ? "pr_py_cnpj" : pc.identity === "outro" ? "pr_py_other" : pc.identity === "so_nome" ? "pr_py_name" : "pr_py_unk") : "");
  if (mm && mm.at) {
    notes.push(t("pr_ocr_time", { d: fmtDateTime(mm.at) }));
    const dt = Date.parse(mm.at), now = Date.now(), day = 86400000, sd = x => new Date(x).toDateString();
    if (Number.isFinite(dt)) notes.push(dt > now + 10 * 60000 && sd(dt) !== sd(now) ? t("pr_date_future") : sd(dt) === sd(now) ? t("pr_date_today") : t("pr_date_old"));
  }
  if (mm && mm.ocr && mm.ocr.timeDropped) notes.push(t("pr_ocr_time_drop"));
  $("prPayee").textContent = notes.filter(Boolean).join(" · ");
  renderProofResult();
}
function proofEdited() {
  if (!ps) return; ps.edited = true;
  const amt = C.moneyParse($("prAmt").value), id = $("prE2e").value.replace(/\s+/g, "").trim(), ok = C.e2eInfo(id).ok;
  if (!ps.rec) ps.rec = C.parseReceipt("");
  ps.rec.amount = amt || 0; ps.rec.ambiguous = false; ps.rec.e2e = ok ? id : "";
  if (!amt && !ps.rec.e2e) ps.rec = null;
  proofRefreshRead();
}
function proofCandidates() {
  const base = charges.filter(c => c.amount > 0).slice(0, 60);
  if (!ps.rec) return base.map(c => ({ chargeId: c.id, level: "evidencia", warns: [], notes: [], score: c.received ? 0 : 1 }));
  const pi = ps.payee && ps.payee.identity;
  return C.matchReceipt(ps.rec, base, proofs, new Date(), { quick: settings.proofQuick !== false, texts: ps.ocrTexts || [], dupHash: !!(ps.hash && proofs.some(p => p.hash === ps.hash)), docOk: pi === "cnpj", docOther: pi === "outro" });
}
function openProofModal() {
  ps.matches = proofCandidates();
  const sel = $("prCharge"); sel.replaceChildren(el("option", { value: "", text: t("pr_pick") }));
  ps.matches.forEach(m => { const c = charges.find(x => x.id === m.chargeId); if (c) sel.append(el("option", { value: c.id, text: chargeLabel(c) })); });
  const best = ps.pre && ps.matches.some(m => m.chargeId === ps.pre) ? ps.pre : (ps.matches[0] && ps.matches[0].level === "conferido" ? ps.matches[0].chargeId : "");
  sel.value = best;
  $("prFile").textContent = ps.file.name + " · " + Math.max(1, Math.round(ps.file.size / 1024)) + " KB" + (ps.hash ? " · SHA-256 " + ps.hash.slice(0, 12) + "…" : "");
  const r = ps.rec, rows = [];
  if (r) {
    rows.push([t("pr_amount"), r.amount ? fmtMoney(r.amount) : "—"], [t("pr_when"), r.at ? fmtDateTime(r.at) : "—"], [t("pr_to"), r.payee || "—"], [t("pr_from"), r.payer || "—"], [t("pr_e2e"), r.e2e || "—"]);
  }
  $("prRead").replaceChildren(...(r ? rows.map(([k, v]) => el("div", { class: "pr-row" }, el("span", { class: "hint", text: k }), el("b", { text: v }))) : [el("p", { class: "hint", text: ps.isPdf ? t("pr_pdf_unread") : t("pr_photo_hint") })]));
  { const oq = $("prQual"); if (oq) oq.remove(); }
  const img = $("prImg"); if (ps.imgUrl) URL.revokeObjectURL(ps.imgUrl);
  if (!ps.isPdf) { ps.imgUrl = URL.createObjectURL(ps.file); img.src = ps.imgUrl; img.classList.remove("hidden", "zoom"); const tk = ps; (settings.photoCoach === false ? Promise.resolve(null) : fotoQualidade(ps.file)).then(q => { if (ps !== tk) return; const old = $("prQual"); if (old) old.remove(); if (q && q.nivel === "atencao") say(t("q_" + q.avisos[0]), { queue: true }); const chip = fotoQualidadeChip(q, () => { closeProofModal(); const c = $("proofCam"); if (c) c.click(); }); if (chip) { chip.id = "prQual"; img.after(chip); } }); } else { img.classList.add("hidden"); img.removeAttribute("src"); }
  $("prOcr").classList.add("hidden"); $("prOcrMsg").textContent = ""; if ($("prRawBox")) $("prRawBox").classList.add("hidden"); $("prPayee").textContent = ""; $("prAmt").value = ""; $("prE2e").value = "";
  $("prDone").classList.add("hidden"); $("prConfirm").parentElement.classList.remove("hidden");
  renderProofResult();
  $("proofModal").classList.remove("hidden"); $("prClose").focus();
}

/* Qualidade da foto: reduz para ~480px, mede nitidez/luz (C.imgQualidade) e devolve o veredito. Nunca bloqueia — só avisa. */
async function fotoQualidade(file) {
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
    const w = Math.max(8, Math.round(bmp.width * k)), h = Math.max(8, Math.round(bmp.height * k));
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(bmp, 0, 0, w, h);
    const d = cx.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    if (bmp.close) bmp.close();
    return C.imgQualidade(g, w, h);
  } catch { return null; }
}
function fotoQualidadeChip(q, onRetake) {
  if (!q || q.nivel === "invalida") return null;
  const ok = q.nivel === "ok";
  const kids = [el("b", { text: ok ? "✓ " + t("q_ok") : "⚠ " + q.avisos.map(a => t("q_" + a)).join(" ") })];
  if (!ok && onRetake) kids.push(el("button", { type: "button", class: "ghost", text: t("q_tirar"), onclick: onRetake }));
  return el("div", { class: "pill " + (ok ? "ok" : "warn"), style: "display:block;margin:6px 0;white-space:normal;border-radius:12px;padding:6px 10px" }, ...kids);
}
function currentMatch() { return ps && ps.matches.find(m => m.chargeId === $("prCharge").value) || null; }
/* Valor do comprovante diferente do da cobrança: texto claro com os dois valores e a diferença (ou "" se bate / não há valor lido). */
function proofDiverge(m) {
  const c = m && charges.find(x => x.id === m.chargeId), a = ps && ps.rec && ps.rec.amount; if (!c || !(a > 0)) return "";
  const dc = Math.round(a * 100) - Math.round(c.amount * 100); if (!dc) return "";
  return t("pr_diverge", { rec: fmtMoney(a), ch: fmtMoney(c.amount), d: fmtMoney(Math.abs(dc) / 100), s: t(dc > 0 ? "pr_div_more" : "pr_div_less") });
}
/* O vendedor não lê o detalhe: valor diferente vira aviso na cara — modal, toast e voz (uma vez por cobrança+valor, para não repetir a cada releitura). */
function proofDivergeAlert(m, dv) {
  const key = m.chargeId + "|" + (ps.rec && ps.rec.amount); if (ps.divKey === key) return; ps.divKey = key;
  if (settings.divAlert === false) return;   // o vendedor desligou o aviso grande (a faixa vermelha na tela continua)
  toast(dv, 6000); say(dv.replace(/^⚠\s*/, ""), { queue: true });
  uiConfirm(dv + "\n\n" + t("pr_div_hint"), { danger: true, ok: t("pr_div_ok"), cancel: t("pr_div_other") }).then(ok => { if (!ok && ps) { const sel = $("prCharge"); if (sel) { sel.value = ""; sel.dispatchEvent(new Event("change")); sel.focus(); } } });
}
function renderProofResult() {
  const m = currentMatch(), box = $("prResult"); box.replaceChildren();
  $("prConfirm").disabled = !m; $("prAttach").disabled = !m;
  if (!m) { box.append(el("p", { class: "hint", text: t("pr_choose") })); return; }
  box.append(el("p", null, pill(lvKind(m.level), lvText(m.level))));
  const dv = proofDiverge(m); if (dv) proofDivergeAlert(m, dv);
  if (dv) box.append(el("p", { class: "pill bad", style: "display:block;white-space:normal;border-radius:12px;padding:8px 10px;font-weight:700", role: "alert", text: dv }));
  if (m.level === "evidencia") box.append(el("p", { class: "hint", text: t("pr_w_evidence") }));
  m.warns.forEach(w => box.append(el("p", { class: "hint", text: "• " + t("pr_w_" + w) })));
  if (m.level === "conferido") box.append(el("p", { class: "hint", text: t(m.notes.includes("code") ? "pr_ok_code" : m.notes.includes("quick") ? "pr_ok_quick" + (m.notes.includes("quick_nodate") ? "_nd" : "") : "pr_ok_note") }));
  box.append(el("p", { class: "hint", text: t("pr_never") }));
  const other = settings.payeeStrict === true && ps && ps.payee && ps.payee.identity === "outro";
  if (ps && ps.payee && ps.payee.identity === "outro") box.append(el("p", { class: "hint", text: "• " + t("pr_w_payee_other") }));
  const blocked = other || m.warns.includes("dup_e2e") || m.warns.includes("dup_photo") || m.warns.includes("failed") || m.warns.includes("refund") || m.warns.includes("scheduled");
  $("prConfirm").disabled = blocked;
}
async function proofSave(markPaid) {
  const m = currentMatch(), c = m && charges.find(x => x.id === m.chargeId); if (!c || !ps) return;
  const dv = markPaid && proofDiverge(m);
  if (dv) { if (!(await uiConfirm(dv + "\n\n" + t("pr_confirm_div")))) return; }
  else if (markPaid && m.level === "atencao" && !(await uiConfirm(t("pr_confirm_att")))) return;
  const id = newId(), now = new Date().toISOString();
  await proofFiles.put(id, ps.file);
  proofs.unshift({ id, chargeId: c.id, ts: now, name: ps.file.name.slice(0, 80), type: ps.file.type || "", size: ps.file.size, hash: ps.hash, e2e: (ps.rec && ps.rec.e2e) || "", amount: (ps.rec && ps.rec.amount) || c.amount, level: m.level, warns: m.warns, client: c.client || "", desc: c.desc || "", stored: proofFiles.persistent });
  if (ps.ocrUsed) proofs[0].ocr = ps.edited ? "editado" : "lido";
  saveProofs();
  c.proofIds = (c.proofIds || []).concat(id).slice(-10); c.proofLevel = m.level; c.dirty = true;
  if (markPaid) { c.received = true; c.receivedAt = now; }
  saveCharges(); renderCharges(); renderProofs(); if (typeof renderClosing === "function") renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  ps.done = c;
  if (typeof auditLog === "function") { auditLog("proof", c, m.level + (ps.hash ? " " + ps.hash.slice(0, 8) : "")); if (markPaid) afterReceived(c, "comprovante " + m.level); else if (c.received && typeof cloudReceipt === "function") cloudReceipt(c); }
  if (markPaid) {
    say(t("voce_say_paid", { v: fmtMoney(c.amount) }));
    $("prConfirm").parentElement.classList.add("hidden"); $("prDone").classList.remove("hidden");
    $("prDoneMsg").textContent = t("pr_done_msg", { v: fmtMoney(c.amount), who: c.client || c.desc || "" });
    $("prReceipt").classList.toggle("hidden", typeof makeReceipt !== "function");
    $("prThanks").classList.toggle("hidden", !c.payload);
  } else { toast(t("pr_attached")); closeProofModal(); }
}
function closeProofModal() { $("proofModal").classList.add("hidden"); if (ps && ps.imgUrl) URL.revokeObjectURL(ps.imgUrl); ps = null; if (typeof ocrIdle === "function") ocrIdle(); }

/* ---- Meus comprovantes ---- */
function renderProofs() {
  const box = $("proofList"); if (!box) return;
  const q = C.normTxt($("proofSearch").value), list = proofs.filter(p => !q || C.normTxt([p.client, p.desc, p.name, p.e2e, fmtMoney(p.amount)].join(" ")).includes(q));
  $("proofSummary").textContent = proofs.length ? t("pr_box_n", { n: proofs.length }) : t("pr_box");
  box.replaceChildren();
  if (!list.length) { box.append(el("p", { class: "hint", text: t("pr_empty") })); return; }
  list.slice(0, 50).forEach(p => {
    box.append(el("div", { class: "sv-row" },
      el("span", null, el("b", { text: (p.client ? p.client + " · " : "") + (p.desc || p.name) }), " ", el("span", { text: fmtMoney(p.amount) }), " ", pill(lvKind(p.level), lvText(p.level)), " ", el("span", { class: "hint", text: fmtDateTime(p.ts) })),
      el("span", { class: "row" },
        el("button", { class: "small", type: "button", text: t("pr_open"), onclick: () => proofOpen(p) }),
        el("button", { class: "small", type: "button", text: t("pr_share"), onclick: () => proofShare(p) }),
        el("button", { class: "small", type: "button", text: "🗑", "aria-label": t("ch_del"), onclick: () => proofDelete(p) }))));
  });
}
async function proofOpen(p) {
  const f = await proofFiles.get(p.id); if (!f) { toast(t("pr_nofile")); return; }
  const u = URL.createObjectURL(f); openUrl(u); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
async function proofShare(p) {
  const f = await proofFiles.get(p.id); if (!f) { toast(t("pr_nofile")); return; }
  const file = new File([f], p.name || "comprovante", { type: f.type });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: t("pr_title") }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
  const u = URL.createObjectURL(f), a = el("a", { href: u, download: p.name || "comprovante" }); a.click(); setTimeout(() => URL.revokeObjectURL(u), 30000);
}
async function proofDelete(p) {
  if (!(await uiConfirm(t("pr_del_confirm"), { danger: true }))) return;
  await proofFiles.del(p.id); proofs = proofs.filter(x => x !== p); saveProofs();
  if (typeof auditLog === "function") auditLog("proof_del", { id: p.chargeId }, p.level);
  const c = charges.find(x => x.id === p.chargeId); if (c) { c.proofIds = (c.proofIds || []).filter(i => i !== p.id); if (!c.proofIds.length) delete c.proofLevel; c.dirty = true; saveCharges(); renderCharges(); }
  renderProofs();
}

PeppeGuard.step("proof#1", () => {
  const on = (id, fn) => { const e = $(id); if (e) e.onclick = fn; };
  on("proofBtn", () => proofPick(null, false)); on("proofCamBtn", () => proofPick(null, true));
  [["proofFile"], ["proofCam"]].forEach(([id]) => { $(id).onchange = () => { const f = $(id).files && $(id).files[0]; $(id).value = ""; proofStart(f); }; });
  $("prCharge").onchange = renderProofResult;
  $("prAmt").oninput = () => { const m = C.moneyMask($("prAmt").value); if (m !== $("prAmt").value) $("prAmt").value = m; proofEdited(); };
  $("prE2e").oninput = proofEdited;
  $("prImg").onclick = () => $("prImg").classList.toggle("zoom");
  $("prConfirm").onclick = () => proofSave(true); $("prAttach").onclick = () => proofSave(false);
  $("prCancel").onclick = closeProofModal; $("prClose").onclick = closeProofModal; $("prDoneClose").onclick = closeProofModal;
  $("prThanks").onclick = () => { const c = ps && ps.done; if (c && typeof sendWa === "function") sendWa(c, "thanks"); };
  $("prReceipt").onclick = () => { const c = ps && ps.done; if (c && typeof makeReceipt === "function") makeReceipt(c); };
  $("proofModal").addEventListener("click", e => { if (e.target === $("proofModal")) closeProofModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("proofModal").classList.contains("hidden")) closeProofModal(); });
  $("proofSearch").oninput = renderProofs;
  renderProofs();
});
