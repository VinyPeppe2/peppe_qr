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
async function pdfjsReady() { if (!window.pdfjsLib) await loadScriptOnce("vendor/pdf.min.js"); pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js"; }
// PDF escaneado (sem texto): desenha a 1ª página como imagem para o leitor de texto da foto ler no aparelho
async function pdfFirstPageImage(file) {
  await pdfjsReady(); const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, pg = await doc.getPage(1); if (typeof pg.getViewport !== "function") return null; const vp = pg.getViewport({ scale: 2 });
  const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
  return new Promise(ok => cv.toBlob(b => ok(b), "image/png"));
}
async function readPdfText(file, range) {
  await pdfjsReady();
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let text = "";
  readPdfText.pages = doc.numPages; const pgs = range && range.length ? range : Array.from({ length: Math.min(doc.numPages, 3) }, (_, k) => k + 1);
  for (const i of pgs) {
    const pg = await doc.getPage(i), tc = await pg.getTextContent(); let lastY = null, line = [];
    const flush = () => { if (line.length) text += line.join(" ") + "\n"; line = []; };
    for (const it of tc.items) { const y = it.transform ? it.transform[5] : null, h = Math.max(it.height || 0, 6); if (lastY !== null && y !== null && Math.abs(lastY - y) > h * 0.5) flush(); if (it.str && it.str.trim()) line.push(it.str); if (y !== null) lastY = y; if (it.hasEOL) flush(); }   // linhas pela posição vertical (ideia do PDF Merger Pro): «Para» + nome na linha de baixo continua funcionando em PDF
    flush(); text += "\n";
  }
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
  // 1º que arquivo é (primeiros bytes — o WhatsApp e alguns bancos trocam extensão/tipo); depois, que documento é (comprovante segue a trilha de baixa; boleto/nota ficam só como evidência)
  let kind = ""; try { kind = C.sniffKind(new Uint8Array(await file.slice(0, 16).arrayBuffer())); } catch { /* usa o tipo informado */ }
  const isPdf = kind ? kind === "pdf" : (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)), isImg = kind ? /^(png|jpeg|webp|gif|heic)$/.test(kind) : /^image\//i.test(file.type);
  if (!isPdf && !isImg) { toast(t("pr_bad_type")); return; }
  toast(t("pr_reading"));
  const hash = await sha256Hex(file);
  let rec = null, ocrFile = null, pdfText = "";
  if (isPdf) {
    try { pdfText = await readPdfText(file); rec = C.parseReceipt(pdfText); } catch (e) { PeppeGuard.log("proof:pdf", e); rec = null; }
    if (pdfText.replace(/\s/g, "").length < 20) { try { ocrFile = await pdfFirstPageImage(file); } catch (e) { PeppeGuard.log("proof:pdfimg", e); } }   // sem texto = escaneado: lê como foto
  }
  const pdfPages = isPdf ? (readPdfText.pages || 1) : 0;
  if (rec && !rec.amount && !rec.e2e) rec = null;            // PDF sem texto aproveitável: fica como evidência
  ps = { file, hash, rec, isPdf, pre: proofPre, ocrTexts: [], ocrUsed: false, edited: false, ocrFile, docType: pdfText ? C.docType(pdfText).type : "", pdfPages, pdfChars: pdfText.replace(/\s/g, "").length };
  proofPre = "";
  openProofModal();
  $("prPagesRow").classList.toggle("hidden", !(pdfPages > 1)); if (pdfPages > 1) { $("prPages").value = "1-" + Math.min(3, pdfPages); $("prPages").title = t("pr_pages_of", { n: pdfPages }); }
  if ((isImg || ocrFile) && typeof ocrScanImage === "function") proofOcr(ps);
  else if (ps.docType && ps.docType !== "comprovante") proofDocNote(ps);
}
// Leitura da foto no aparelho, em segundo plano: a tela se preenche a cada passada. O que o app lê NUNCA dá baixa sozinho.
function proofExpect() {
  const k = typeof pixProfile !== "undefined" && pixProfile ? pixProfile.key : "", kind = k ? C.pixKeyKind(k) : "";
  return { name: typeof pixProfile !== "undefined" && pixProfile ? pixProfile.name : "", doc: kind === "cnpj" || kind === "cpf" ? k : "", aliases: C.parseAliases(settings.payeeAliases) };
}
// PDF com texto de verdade, mas que não é comprovante de Pix (sem valor nem ID): não dá baixa com ele. Se a pessoa digitar o valor, segue como qualquer outro (por conta dela).
const proofNotPix = sess => !!(sess && sess.isPdf && (sess.pdfChars || 0) >= 40 && !sess.rec && !sess.ocrUsed && sess.docType !== "comprovante");
function proofDocNote(sess) { const k = sess.docType; if (k && k !== "comprovante") { const el0 = $("prOcrMsg"); $("prOcr").classList.remove("hidden"); el0.textContent = (el0.textContent ? el0.textContent + " " : "") + t("pr_doc_" + k); } }
function proofApplyOcr(sess, m) {
  if (ps !== sess) return;
  sess.docType = C.docType((sess.ocrTexts || []).join("\n")).type;
  if (sess.docType === "boleto" || sess.docType === "nota") { sess.ocrUsed = true; proofRefreshRead(); return; }   // não é comprovante de Pix: não preenche valor/ID com números do boleto/nota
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
/* Feedback de leitura: barra, segundos e «Parar leitura»; enquanto lê, «Confirmar recebimento» fica travado (evita toque repetido e confirmação com campos ainda vazios). */
let busyT = 0;
function proofBusy(sess, on, i, n) {
  const box = $("prBusy"); if (!box) return;
  if (!on) { clearInterval(busyT); busyT = 0; sess.busy = false; box.classList.add("hidden"); return; }
  if (!sess.busy) { sess.busy = true; sess.t0 = Date.now(); box.classList.remove("hidden"); $("prBar").parentElement.classList.add("run"); $("prStop").onclick = () => { sess.stop = true; $("prBusyTxt").textContent = t("pr_stopping"); }; clearInterval(busyT); busyT = setInterval(() => proofBusy(sess, true, sess.bi, sess.bn), 1000); }
  if (i !== undefined) { sess.bi = i; sess.bn = n; }
  const sec = Math.round((Date.now() - sess.t0) / 1000), done = Math.max(0, (sess.bi || 1) - 1), tot = sess.bn || 3;
  $("prBar").style.width = Math.min(95, Math.round(done / tot * 100 + 6)) + "%"; box.setAttribute("aria-valuenow", String(Math.round(done / tot * 100)));
  if (!sess.stop) $("prBusyTxt").textContent = t("pr_busy_t", { i: Math.min(sess.bi || 1, tot), n: tot, s: sec });
  $("prBusyHint").textContent = t(sec > 25 ? "pr_busy_slow" : "pr_busy_hint");
  if (ps === sess) $("prConfirm").disabled = true;
}
async function proofOcr(sess) {
  $("prOcr").classList.remove("hidden"); $("prOcrMsg").textContent = ""; sess.stop = false; proofBusy(sess, true, 1, 3);
  try {
    const r = await ocrScanImage(sess.ocrFile || sess.file, { isCancelled: () => ps !== sess || sess.stop, onPass: (m, i, n, texts, got) => { if (ps !== sess) return; sess.ocrTexts = texts; if (got) sess.ocrPasses = got; proofRaw(texts); proofBusy(sess, true, Math.min(i + 1, n), n); proofApplyOcr(sess, m); } });
    if (ps !== sess) return;
    sess.ocrTexts = r.texts; sess.ocrPasses = r.passes; proofRaw(r.texts); if (r.merged) proofApplyOcr(sess, r.merged);
    if (r.fromFile) { $("prOcrMsg").textContent = t("pr_ocr_file"); return; }
    if (!r.merged && r.failed > 0 && !(r.texts && r.texts.length)) { $("prOcrMsg").textContent = t("pr_ocr_engine"); return; }   // o motor não carregou: a foto não é o problema, não pedir outra
    const m = r.merged, low = !m || !(m.amount > 0) || (m.ocr && m.ocr.conflicts.length);
    $("prOcrMsg").textContent = !m ? t("pr_ocr_fail") : low ? t("pr_ocr_low") : t("pr_ocr_done"); proofDocNote(sess);
    const unsure = !m || !(m.amount > 0) || !(m.at) || (m.ocr && m.ocr.conflicts.length > 0);   // valor e data lidos sem conflito = não pede outra foto (faltar só o ID não é motivo)
    if (unsure && settings.photoCoach !== false) { $("prOcrMsg").textContent += " " + t("pr_ocr_tilt"); say(t("pr_ocr_tilt"), { queue: true }); }
  } catch (e) { PeppeGuard.log("proof:ocr", e); if (ps === sess) $("prOcrMsg").textContent = t("pr_ocr_engine"); }
  finally {
    proofBusy(sess, false); if (ps === sess) { renderProofResult(); proofCheckBuild(sess); }
    // Sem data/hora no comprovante (alguns bancos não trazem): aviso na hora, porque Pix agendado pode ser cancelado depois
    if (ps === sess && settings.proofExpert !== false && sess.ocrMerged && !sess.ocrMerged.at && !sess.nodateWarned && sess.docType !== "boleto" && sess.docType !== "nota" && !sess.stop) { sess.nodateWarned = true; toast(t("pr_ck_nodate_toast"), 9000); }
  }
}
function proofRefreshRead() {
  if (!ps) return;
  const keep = $("prCharge").value; ps.matches = proofCandidates();
  const sel = $("prCharge"); sel.replaceChildren(el("option", { value: "", text: t("pr_pick") }));
  ps.matches.forEach(m => { const c = charges.find(x => x.id === m.chargeId); if (c) sel.append(el("option", { value: c.id, text: chargeLabel(c) })); });
  sel.value = keep && ps.matches.some(m => m.chargeId === keep) ? keep : (ps.pre && ps.matches.some(m => m.chargeId === ps.pre) ? ps.pre : (ps.matches[0] && ps.matches[0].level === "conferido" ? ps.matches[0].chargeId : ""));
  const pc = ps.payee, mm = ps.ocrMerged, notes = [];
  const rd = mm && mm.payee, ex = proofExpect(), canCmp = !!(ex.doc || ex.name || ex.aliases.length);
  notes.push(pc && pc.alias ? t("pr_py_alias", { a: pc.alias }) : pc && pc.identity === "incerta" && rd ? t(canCmp ? "pr_py_read_no" : "pr_py_read_cfg", { n: rd }) : pc ? t(pc.identity === "cnpj" ? "pr_py_cnpj" : pc.identity === "outro" ? "pr_py_other" : pc.identity === "so_nome" ? "pr_py_name" : "pr_py_unk") : "");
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
  $("prRead").replaceChildren(...(r ? rows.map(([k, v]) => el("div", { class: "pr-row" }, el("span", { class: "hint", text: k }), el("b", { text: v }))) : [el("p", { class: "hint", text: ps.isPdf ? t(proofNotPix(ps) ? "pr_pdf_nopix" : "pr_pdf_unread") : t("pr_photo_hint") })]));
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
  const due = C.payRest(c) || c.amount, dc = Math.round(a * 100) - Math.round(due * 100); if (!dc) return "";
  return t("pr_diverge", { rec: fmtMoney(a), ch: fmtMoney(due), d: fmtMoney(Math.abs(dc) / 100), s: t(dc > 0 ? "pr_div_more" : "pr_div_less") });
}
/* O vendedor não lê o detalhe: valor diferente vira aviso na cara — modal, toast e voz (uma vez por cobrança+valor, para não repetir a cada releitura). */
function proofDivergeAlert(m, dv) {
  if (ps && ps.busy) return;   // ainda lendo: o valor pode mudar na próxima passada; o aviso vem quando terminar
  const key = m.chargeId + "|" + (ps.rec && ps.rec.amount); if (ps.divKey === key) return; ps.divKey = key;
  if (settings.divAlert === false) return;   // o vendedor desligou o aviso grande (a faixa vermelha na tela continua)
  toast(dv, 6000); say(dv.replace(/^⚠\s*/, ""), { queue: true });
  uiConfirm(dv + "\n\n" + t("pr_div_hint"), { danger: true, ok: t("pr_div_ok"), cancel: t("pr_div_other") }).then(ok => { if (!ok && ps) { const sel = $("prCharge"); if (sel) { sel.value = ""; sel.dispatchEvent(new Event("change")); sel.focus(); } } });
}
function renderProofResult() {
  const m = currentMatch(), box = $("prResult"); box.replaceChildren();
  $("prConfirm").disabled = !m || proofNotPix(ps); $("prAttach").disabled = !m;
  if (!m) { box.append(el("p", { class: "hint", text: t("pr_choose") })); return; }
  if (proofNotPix(ps)) box.append(el("p", { class: "pill bad", style: "display:block;white-space:normal;border-radius:12px;padding:8px 10px;font-weight:700", role: "alert", text: "⛔ " + t("pr_nopix_block") }));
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
  $("prConfirm").disabled = blocked || !!(ps && ps.busy) || proofNotPix(ps);
}
/* ---- Conferência lado a lado: foto com o trecho marcado + o que o app leu; a pessoa confirma ou digita, e isso fica registrado (data, hora, o que o app leu, o que a pessoa fez) ---- */
const CK_REQ = ["amount", "at"];   // sem conferir valor e data/hora em dúvida, o app pergunta antes de dar baixa
const ckName = k => t("pr_ck_" + k);
function proofCheckBuild(sess) {
  const wrap = $("prCheck"); if (!wrap) return;
  if (ps !== sess || !sess.ocrPasses || !sess.ocrMerged || sess.docType === "boleto" || sess.docType === "nota") { wrap.classList.add("hidden"); return; }
  const mc = currentMatch(), cc = mc && charges.find(x => x.id === mc.chargeId) || charges.find(x => x.id === ($("prCharge") && $("prCharge").value));
  sess.fields = C.ocrLocate(sess.ocrPasses, sess.ocrMerged, cc ? { charge: C.payRest(cc) || cc.amount } : null).filter(f => f.key !== "payee" || f.box); sess.checks = sess.checks || {};
  // Leitor especialista (padrão): só valor e data/hora pedem conferência; ID e recebedor viram «opcionais» (sem dúvida em vermelho, dentro de «Outros dados lidos»)
  if (settings.proofExpert !== false) sess.fields = sess.fields.map(f => f.key === "e2e" || f.key === "payee" ? Object.assign({}, f, { secondary: true, doubt: false }) : f);
  if (!sess.fields.some(f => f.box || f.doubt)) { wrap.classList.add("hidden"); return; }
  if (!sess.ckUrl) sess.ckUrl = URL.createObjectURL(sess.ocrFile || sess.file);
  $("prCkImg").src = sess.ckUrl; wrap.classList.remove("hidden"); const plain = $("prImg"); if (plain && sess.fields.some(f => f.box)) plain.classList.add("hidden");
  proofCheckRender(sess);
}
async function proofCheckCrop(sess, f, cv) {
  try {
    if (!sess.bmp) sess.bmp = createImageBitmap(sess.ocrFile || sess.file);
    const bm = await sess.bmp, W = bm.width, H = bm.height, px = Math.max(0.015, (f.box[2] - f.box[0]) * 0.12), py = Math.max(0.01, (f.box[3] - f.box[1]) * 0.6);
    const x0 = Math.max(0, f.box[0] - px) * W, y0 = Math.max(0, f.box[1] - py) * H, x1 = Math.min(1, f.box[2] + px) * W, y1 = Math.min(1, f.box[3] + py) * H, k = Math.min(3, 360 / Math.max(1, x1 - x0));
    cv.width = Math.max(1, Math.round((x1 - x0) * k)); cv.height = Math.max(1, Math.round((y1 - y0) * k)); cv.getContext("2d").drawImage(bm, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
  } catch { cv.remove(); }   // sem recorte (navegador sem suporte): a foto com a moldura vermelha já mostra onde está
}
function proofCheckRender(sess) {
  if (ps !== sess) return; const list = $("prCkList"), boxes = $("prCkBoxes"), sum = $("prCkSum"); list.replaceChildren(); boxes.replaceChildren(); sum.replaceChildren();
  const more = [], acts = [];
  sess.fields.forEach(f => {
    const chk = sess.checks[f.key], sec = !!f.secondary, doubt = f.doubt && !chk, status = chk && f.suggested && chk.by !== "digitou" ? t("pr_ck_sug_done") : chk ? (chk.by === "digitou" ? t("pr_ck_typed") : t("pr_ck_done")) : sec ? t("pr_ck_opt") : f.doubt ? t("pr_ck_look") : t("pr_ck_sure");
    let bx = null; if (f.box) { bx = el("div", { class: "pr-ck-box" + (doubt ? "" : " ok") }); const pad = 0.004; bx.style.left = (Math.max(0, f.box[0] - pad) * 100) + "%"; bx.style.top = (Math.max(0, f.box[1] - pad) * 100) + "%"; bx.style.width = ((f.box[2] - f.box[0] + pad * 2) * 100) + "%"; bx.style.height = ((f.box[3] - f.box[1] + pad * 2) * 100) + "%"; boxes.append(bx); }
    const inp = el("input", { type: "text", value: chk ? chk.final : f.prop, autocomplete: "off", spellcheck: "false", "aria-label": ckName(f.key), inputmode: f.key === "amount" ? "decimal" : "text" });
    const btn = el("button", { type: "button", class: doubt ? "primary" : "", text: t("pr_ck_btn_ok") });
    const norm = v => String(v).replace(/\s+/g, " ").trim().toLowerCase(), refresh = () => { btn.textContent = norm(inp.value) === norm(f.prop) ? t("pr_ck_btn_ok") : t("pr_ck_btn_use"); };
    inp.oninput = () => { if (f.key === "at") { const v = C.maskDateTime(inp.value); if (v !== inp.value) inp.value = v; } refresh(); }; if (f.key === "at") { inp.inputMode = "numeric"; inp.placeholder = "dd/mm/aaaa hh:mm"; } refresh();
    const go = () => proofCheckSet(sess, f, inp.value);
    btn.onclick = go; inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(); } };
    const cv = f.box ? el("canvas", { "aria-hidden": "true" }) : null;
    const row = el("div", { class: "pr-ck-row" + (doubt ? " doubt" : "") },
      el("div", { class: "pr-ck-head" }, el("span", { text: ckName(f.key) }), el("span", { class: doubt ? "bad" : "ok", text: status })),
      cv, el("div", { class: "pr-ck-read" }, el("span", { class: "hint", text: t("pr_ck_read") + " " }), el("b", { text: f.read || t("pr_ck_none") })),
      f.key === "at" && f.why === "missing" && !chk ? el("p", { class: "pill warn", style: "display:block;white-space:normal;border-radius:12px;padding:6px 10px", role: "note", text: "⚠ " + t("pr_ck_nodate_row") }) : null,
      f.suggested ? el("p", { class: "pill warn", style: "display:block;white-space:normal;border-radius:12px;padding:6px 10px", role: "note", text: "💡 " + t(f.suggested === "read" ? "pr_ck_sug_read" : "pr_ck_sug_charge") }) : null,
      f.bank ? el("p", { class: "hint", style: "margin:2px 0", text: t("pr_ck_bank_" + f.bank.state, { b: f.bank.name || "", i: f.bank.ispb }) }) : null,
      el("div", { class: "pr-ck-act" }, inp, btn));
    // 👉 aponta na foto o trecho da linha em foco (mouse, toque ou teclado)
    const act = () => { boxes.querySelectorAll(".on").forEach(x => x.classList.remove("on")); if (bx) { bx.classList.add("on"); bx.classList.toggle("edge", f.box[0] < 0.1); } };
    row.onmouseenter = act; row.addEventListener("focusin", act); row.addEventListener("click", act);
    acts.push({ act, doubt: doubt && !sec, sec }); if (sec) more.push(row); else list.append(row);
    if (cv) proofCheckCrop(sess, f, cv);
    // resumo de 3 segundos (só o essencial: valor e data/hora)
    if (!sec) { const val = chk ? chk.final : f.prop, okc = chk || !f.doubt; sum.append(el("span", { class: "pr-ck-chip " + (okc ? "ok" : "bad"), text: (okc ? "✔ " : "⚠ ") + ckName(f.key) + ": " + (val || t("pr_ck_none")) })); }
  });
  if (more.length) list.append(el("details", { class: "pr-ck-more" }, el("summary", { text: t("pr_ck_more", { n: more.length }) }), ...more));
  const first = acts.find(x => x.doubt) || acts.find(x => !x.sec); if (first) first.act();
}
function proofCheckSet(sess, f, raw) {
  if (ps !== sess) return; const val = String(raw || "").replace(/\s+/g, " ").trim();
  let ok = !!val;
  if (f.key === "amount") ok = C.moneyParse(val) > 0; else if (f.key === "at") ok = !!C.parseBrDateTime(val); else if (f.key === "e2e") ok = C.e2eInfo(val.replace(/\s+/g, "")).ok;
  if (!ok) { toast(t("pr_ck_bad")); return; }
  const same = val.toLowerCase() === String(f.prop).toLowerCase(), by = same ? (f.suggested ? "sugestao" : "confirmou") : "digitou", at = new Date().toISOString();
  sess.checks[f.key] = { key: f.key, read: f.read || "", proposed: f.prop, final: val, by, at, conf: f.conf || 0, why: f.why || "" };
  if (!same || f.suggested) {
    if (f.key === "amount") { $("prAmt").value = C.moneyMask(String(Math.round(C.moneyParse(val) * 100))); proofEdited(); }
    else if (f.key === "e2e") { $("prE2e").value = val.replace(/\s+/g, ""); proofEdited(); }
    else if (f.key === "at") { const iso = C.parseBrDateTime(val); if (!sess.rec) sess.rec = C.parseReceipt(""); sess.rec.at = iso; sess.edited = true; if (sess.ocrMerged) { sess.ocrMerged.at = iso; if (sess.ocrMerged.ocr) { sess.ocrMerged.ocr.timeDropped = false; sess.ocrMerged.ocr.conflicts = (sess.ocrMerged.ocr.conflicts || []).filter(x => x !== "at" && x !== "time"); } } proofRefreshRead(); }
    else if (f.key === "payee") { if (!sess.rec) sess.rec = C.parseReceipt(""); sess.rec.payee = val; if (sess.ocrMerged) sess.ocrMerged.payee = val; proofRefreshRead(); }
  }
  proofCheckRender(sess); renderProofResult();
}
// Campos em dúvida que a pessoa ainda não conferiu (só valor e data/hora travam a pergunta)
const proofCheckPending = () => (ps && ps.fields ? ps.fields.filter(f => f.doubt && CK_REQ.includes(f.key) && !(ps.checks || {})[f.key]) : []);
function proofCheckAudit(c, sess, skipped) {
  if (typeof auditLog !== "function") return; const when = new Date().toLocaleString(LANGTAG[lang]);
  Object.values(sess.checks || {}).forEach(k => { const f = (sess.fields || []).find(x => x.key === k.key); if (!(f && f.doubt) && k.by === "confirmou") return; auditLog("proof_check", c, t("pr_ck_audit", { f: ckName(k.key), r: String(k.read || "—").slice(0, 34), how: t(k.by === "digitou" ? "pr_ck_how_typed" : k.by === "sugestao" ? "pr_ck_how_sug" : "pr_ck_how_ok"), v: String(k.final).slice(0, 34), at: new Date(k.at).toLocaleString(LANGTAG[lang]) })); });
  if (skipped && skipped.length) auditLog("proof_check", c, t("pr_ck_audit_skip", { f: skipped.map(f => ckName(f.key)).join(", "), at: when }));
}
async function proofSave(markPaid) {
  if (markPaid && ps && ps.busy) { toast(t("pr_wait")); return; }
  if (markPaid && proofNotPix(ps)) { toast(t("pr_nopix_block"), 6000); return; }
  const m = currentMatch(), c = m && charges.find(x => x.id === m.chargeId); if (!c || !ps) return;
  let skipped = [];
  if (markPaid) { const pend = proofCheckPending(); if (pend.length) { if (await uiConfirm(t("pr_ck_pend", { f: pend.map(f => ckName(f.key)).join(", ") }), { ok: t("pr_ck_do"), cancel: t("pr_ck_skip") })) { const w = $("prCheck"); if (w && w.scrollIntoView) w.scrollIntoView({ block: "center", behavior: "smooth" }); return; } skipped = pend; } }
  const dv = markPaid && proofDiverge(m), rest0 = C.payRest(c) || c.amount, recA = ps.rec && ps.rec.amount > 0 ? ps.rec.amount : 0;
  let asPart = false;
  if (markPaid && recA > 0 && Math.round(recA * 100) < Math.round(rest0 * 100)) {   // Pix menor que o que falta: em vez de travar, registra como parte e o restante entra por dinheiro, cartão ou outro Pix
    if (!(await uiConfirm(t("pr_part_q", { rec: fmtMoney(recA), ch: fmtMoney(rest0), rest: fmtMoney(rest0 - recA) }), { ok: t("pr_part_ok"), cancel: t("pr_part_no") }))) return;
    asPart = true;
  } else if (markPaid && recA > 0 && Math.round(recA * 100) > Math.round(rest0 * 100)) {   // Pix maior: recebe a cobrança e o que passou vira «a devolver ao cliente» (uma pergunta só)
    const who = (ps.rec && ps.rec.payer) || "";
    if (!(await uiConfirm(t("pr_over_q", { rec: fmtMoney(recA), ch: fmtMoney(rest0), ex: fmtMoney(recA - rest0), who: who || t("pr_excess_who") }), { ok: t("pr_over_ok"), cancel: t("pr_part_no") }))) return;
  } else if (dv) { if (!(await uiConfirm(dv + "\n\n" + t("pr_confirm_div")))) return; }
  else if (markPaid && m.level === "atencao" && !(await uiConfirm(t("pr_confirm_att")))) return;
  const id = newId(), now = new Date().toISOString();
  await proofFiles.put(id, ps.file);
  proofs.unshift({ id, chargeId: c.id, ts: now, name: ps.file.name.slice(0, 80), type: ps.file.type || "", size: ps.file.size, hash: ps.hash, e2e: (ps.rec && ps.rec.e2e) || "", amount: (ps.rec && ps.rec.amount) || c.amount, level: m.level, warns: m.warns, client: c.client || "", desc: c.desc || "", stored: proofFiles.persistent });
  if (ps.ocrUsed) proofs[0].ocr = ps.edited ? "editado" : "lido";
  if (ps.checks && Object.keys(ps.checks).length) proofs[0].checks = Object.values(ps.checks).map(k => ({ k: k.key, read: String(k.read).slice(0, 60), v: String(k.final).slice(0, 60), by: k.by, at: k.at }));
  if (skipped.length) proofs[0].skipped = skipped.map(f => f.key);
  saveProofs();
  c.proofIds = (c.proofIds || []).concat(id).slice(-10); c.proofLevel = m.level; c.dirty = true;
  if (markPaid) { if (recA > 0 || c.parts) { C.payAdd(c, { amount: recA > 0 ? recA : rest0, method: "pix", proof: id, at: now }); if (asPart && typeof auditLog === "function") auditLog("pay_part", c, "pix " + fmtMoney(recA) + " · " + t("ch_paid_rest", { p: fmtMoney(C.payPaid(c)), r: fmtMoney(C.payRest(c)) })); } else { c.received = true; c.receivedAt = now; } }
  // Pix maior que a cobrança: o excesso é dinheiro do cliente. Registra para não se perder e lembra de devolver ao PAGADOR (pelo «Devolver Pix» do banco, que volta para a conta de origem).
  const ex = markPaid && ps.rec && ps.rec.amount > 0 ? Math.round(ps.rec.amount * 100) - Math.round(rest0 * 100) : 0;
  if (ex > 0) { const who = (ps.rec && ps.rec.payer) || "", prev = c.excess && c.excess.status === "devolver" ? Number(c.excess.amount) || 0 : 0; c.excess = { at: now, amount: Math.round((prev + ex / 100) * 100) / 100, payer: who || (c.excess && c.excess.payer) || "", status: "devolver" }; if (typeof auditLog === "function") auditLog("excess", c, fmtMoney(ex / 100) + (who ? " · " + who : "") + " · a devolver"); toast(t("pr_excess_note"), 7000); }
  saveCharges(); renderCharges(); renderProofs(); if (typeof renderClosing === "function") renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  ps.done = c; proofCheckAudit(c, ps, skipped);
  if (typeof auditLog === "function") { auditLog("proof", c, m.level + (ps.hash ? " " + ps.hash.slice(0, 8) : "")); if (markPaid) afterReceived(c, "comprovante " + m.level); else if (c.received && typeof cloudReceipt === "function") cloudReceipt(c); }
  if (markPaid) {
    say(t("voce_say_paid", { v: fmtMoney(c.amount) }));
    $("prConfirm").parentElement.classList.add("hidden"); $("prDone").classList.remove("hidden");
    $("prDoneMsg").textContent = t("pr_done_msg", { v: fmtMoney(c.amount), who: c.client || c.desc || "" });
    $("prReceipt").classList.toggle("hidden", typeof makeReceipt !== "function");
    $("prThanks").classList.toggle("hidden", !c.payload);
  } else { toast(t("pr_attached")); closeProofModal(); }
}
function closeProofModal() { $("proofModal").classList.add("hidden"); if (ps && ps.imgUrl) URL.revokeObjectURL(ps.imgUrl); if (ps && ps.ckUrl) URL.revokeObjectURL(ps.ckUrl); { const w = $("prCheck"); if (w) w.classList.add("hidden"); } ps = null; if (typeof ocrIdle === "function") ocrIdle(); }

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
  $("prCharge").onchange = () => { renderProofResult(); if (ps && ps.ocrPasses && !(ps.checks && ps.checks.amount)) proofCheckBuild(ps); };
  $("prAmt").oninput = () => { const m = C.moneyMask($("prAmt").value); if (m !== $("prAmt").value) $("prAmt").value = m; proofEdited(); };
  $("prE2e").oninput = proofEdited;
  $("prImg").onclick = () => $("prImg").classList.toggle("zoom");
  $("prPagesGo").onclick = async () => {   // ler só as páginas escolhidas (ex.: «2» ou «1-3, 5»): útil quando o comprovante é uma página no meio do PDF
    if (!ps || !ps.isPdf) return; const sess = ps, list = C.parsePageRange($("prPages").value, sess.pdfPages); if (!list.length) { toast(t("pr_pages_bad", { n: sess.pdfPages })); return; }
    try { const txt = await readPdfText(sess.file, list); if (ps !== sess) return; const rec = C.parseReceipt(txt); sess.docType = C.docType(txt).type; if (!sess.edited) { sess.rec = rec.amount || rec.e2e ? rec : null; $("prAmt").value = rec.amount > 0 ? C.moneyMask(String(Math.round(rec.amount * 100))) : ""; $("prE2e").value = rec.e2e || ""; } proofRefreshRead(); toast(t("pr_pages_done", { p: list.join(", ") })); } catch (e) { PeppeGuard.log("proof:pages", e); }
  };
  const expRows = () => proofs.filter(p => { const q = C.normTxt($("proofSearch").value); return !q || C.normTxt([p.client, p.desc, p.name, p.e2e, fmtMoney(p.amount)].join(" ")).includes(q); });
  const stamp = () => C.drawerKey(new Date());
  const expo = (fn, body, mime) => { if (!proofs.length) { toast(t("pr_empty")); return; } downloadBlob(new Blob([body], { type: mime }), "comprovantes-" + stamp() + "." + fn); };
  $("proofExpHtml").onclick = () => expo("html", C.proofsToHtml(expRows(), { title: "Comprovantes — " + (typeof pixProfile !== "undefined" && pixProfile && pixProfile.name ? pixProfile.name : "Leitor QR Peppe"), sub: t("pr_exp_sub", { d: fmtDateTime(Date.now()) }), fmtDate: fmtDateTime }), "text/html;charset=utf-8");
  $("proofExpCsv").onclick = () => expo("csv", C.proofsToCsv(expRows(), fmtDateTime), "text/csv;charset=utf-8");
  $("proofExpJson").onclick = () => expo("json", JSON.stringify(C.proofRows(expRows(), fmtDateTime), null, 1), "application/json");
  $("prConfirm").onclick = () => proofSave(true); $("prAttach").onclick = () => proofSave(false);
  $("prCancel").onclick = closeProofModal; $("prClose").onclick = closeProofModal; $("prDoneClose").onclick = closeProofModal;
  $("prThanks").onclick = () => { const c = ps && ps.done; if (c && typeof sendWa === "function") sendWa(c, "thanks"); };
  $("prReceipt").onclick = () => { const c = ps && ps.done; if (c && typeof makeReceipt === "function") makeReceipt(c); };
  $("proofModal").addEventListener("click", e => { if (e.target === $("proofModal")) closeProofModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("proofModal").classList.contains("hidden")) closeProofModal(); });
  $("proofSearch").oninput = renderProofs;
  renderProofs();
});


/* ===== v7.7.0 · leitura do comprovante em segundo plano + alertas (agendado, valor, data, ID repetido) ===================
 * Nada aqui dá baixa nem muda valor: só lê e AVISA. A leitura roda uma por vez (fila) e fica gravada em p.read. */
let prQueue = Promise.resolve();
async function proofReadQuick(file) {   // devolve {amount, e2e, at, scheduled, failed, refund, docType} ou null
  let kind = ""; try { kind = C.sniffKind(new Uint8Array(await file.slice(0, 16).arrayBuffer())); } catch { /* usa o tipo informado */ }
  const isPdf = kind ? kind === "pdf" : (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)); let rec = null, ocrFile = null, txt = "";
  if (isPdf) {
    try { txt = await readPdfText(file); rec = C.parseReceipt(txt); } catch { /* idem */ }
    if (txt.replace(/\s/g, "").length < 20) { try { ocrFile = await pdfFirstPageImage(file); } catch { /* idem */ } }
  }
  if ((!isPdf || ocrFile) && typeof ocrScanImage === "function") {
    try { const r = await ocrScanImage(ocrFile || file, { isCancelled: () => false }); if (r && r.merged) { rec = Object.assign(C.parseReceipt(""), r.merged); const docT = C.docType((r.texts || []).join("\n")).type; rec.docType = docT; if (docT === "boleto" || docT === "nota") rec = Object.assign(C.parseReceipt(""), { docType: docT }); } }
    catch { /* falha de OCR = «não consegui ler» (aviso na tela), não é erro do app */ }
  }
  if (!rec) return null;
  return { amount: rec.amount || 0, e2e: rec.e2e || "", at: rec.at || "", scheduled: !!rec.scheduled, failed: !!rec.failed, refund: !!rec.refund, docType: rec.docType || (txt ? C.docType(txt).type : "") };
}
let prPend = 0, prPillT = 0;
function prPill(doneMsg) {   // aviso fixo enquanto os comprovantes anexados são lidos em segundo plano (antes ficava em silêncio até o resultado)
  let b = $("prBgPill"); if (!b) { b = el("div", { id: "prBgPill", class: "pr-pill hidden", role: "status", "aria-live": "polite" }); document.body.append(b); }
  clearTimeout(prPillT);
  if (prPend > 0) { b.textContent = "🔎 " + t("pr_bg_reading", { n: String(prPend) }); b.classList.remove("hidden"); }
  else if (doneMsg) { b.textContent = "✔ " + t("pr_bg_done"); b.classList.remove("hidden"); prPillT = setTimeout(() => b.classList.add("hidden"), 4000); }
  else b.classList.add("hidden");
}
function proofReadBg(id) {
  if (settings.proofAutoRead === false) return Promise.resolve();
  prPend++; prPill();
  prQueue = prQueue.then(async () => {
    const p = proofs.find(x => x.id === id); if (!p || p.read) { prPend = Math.max(0, prPend - 1); prPill(prPend === 0); return; }
    const prDec = true;
    try {
      const f = await proofFiles.get(id); if (!f) return;
      const rd = await proofReadQuick(f);
      p.read = Object.assign(rd || { amount: 0, e2e: "", at: "", scheduled: false, failed: false, refund: false }, { at_: new Date().toISOString() });
      if (p.read.e2e && !p.e2e) p.e2e = p.read.e2e;
      saveProofs();
      const c = charges.find(x => x.id === p.chargeId), fl = c ? proofFlagList(c, p) : [];
      if (typeof auditLog === "function" && c) auditLog("proof_read", c, (fl.length ? fl.map(x => x.code).join(",") : "ok") + (p.read.amount ? " " + fmtMoney(p.read.amount) : "") + " · " + String(p.name || "").slice(0, 60));
      const loud = fl;   // inclui «não consegui ler» e «não parece comprovante»: antes ficavam quietos e passavam despercebidos
      if (loud.length) { const msg = "⚠ " + t("pf_toast", { w: loud.map(proofFlagText).join(" · ") }) + " " + t("pf_toast_tail"); toast(msg, 14000); say(msg.replace(/^⚠\s*/, ""), { queue: true }); }
      else if (!fl.length) toast(t("pf_ok", { v: p.read.amount ? fmtMoney(p.read.amount) : "" }), 4000);
      if (typeof renderBx === "function") renderBx(); if (typeof splitRefresh === "function") splitRefresh(); if (typeof ltRender === "function" && !$("loteModal").classList.contains("hidden")) ltRender();
    } catch (e) { PeppeGuard.log("proof:readbg", e); }
    finally { if (prDec) { prPend = Math.max(0, prPend - 1); prPill(prPend === 0); } }
  });
  return prQueue;
}
function proofFlagList(c, p) {   // alertas desse comprovante frente à venda (ou à parte) a que ele pertence
  if (!p || !p.read || p.warnAck) return [];   // «Já revisei»: o aviso sai da tela; o rastro fica na auditoria
  const sh = Number.isInteger(p.share) && c.split ? c.split.shares[p.share] : null;
  return C.proofFlags(p.read, { expected: sh ? sh.amount : (c.split ? 0 : (C.payRest(c) || c.amount)), saleTs: c.ts, dupE2e: !!(p.read.e2e && proofs.some(q => q.id !== p.id && q.e2e && String(q.e2e).toUpperCase() === String(p.read.e2e).toUpperCase())) });
}
function proofAck(c, p) {   // «Já revisei»: some o aviso, fica registrado quem/quando na auditoria (o arquivo e a venda não mudam)
  const codes = proofFlagList(c, p).map(f => f.code).join(","); p.warnAck = new Date().toISOString(); saveProofs();
  if (typeof auditLog === "function") auditLog("proof_ack", c, (codes || "-") + " · " + String(p.name || "").slice(0, 60));
  if (typeof renderBx === "function") renderBx(); if (typeof splitRefresh === "function") splitRefresh();
}
function proofFlagText(f) {
  return t("pf_" + f.code, { a: f.code === "amount_diff" ? fmtMoney(f.a) : f.a ? new Date(f.a).toLocaleDateString(LANGTAG[lang]) : "", b: f.b ? fmtMoney(f.b) : "" });
}
function rowProofs(r) {   // comprovantes de uma linha da Conferência (da parte, se for conta dividida)
  const c = charges.find(x => x.id === r.id); if (!c) return [];
  const l = proofs.filter(p => p.chargeId === c.id), mine = r.share !== undefined ? l.filter(p => p.share === r.share) : l;
  return mine.length ? mine : (r.share !== undefined && !l.some(p => Number.isInteger(p.share)) ? l : []);
}
function rowPf(r) {   // textos dos alertas dos comprovantes da linha (vazio = sem alerta ou ainda não lido)
  const c = charges.find(x => x.id === r.id); if (!c) return [];
  return rowProofs(r).flatMap(p => proofFlagList(c, p)).filter((f, i, a) => a.findIndex(g => g.code === f.code && g.a === f.a) === i).map(proofFlagText);
}

function proofEye(r) {   // 👁 abre a imagem/PDF do comprovante da linha (o vendedor pode ter mandado o errado)
  const c = charges.find(x => x.id === r.id), ps = c ? rowProofs(r) : []; if (!ps.length) return null;
  const all = saleProofs(c);
  return el("button", { type: "button", class: "small pf-eye", text: "👁 " + t("pf_eye") + (ps.length > 1 ? " (" + ps.length + ")" : ""), onclick: () => svPhotoOpen(c, Math.max(0, all.indexOf(ps[0]))) });
}
