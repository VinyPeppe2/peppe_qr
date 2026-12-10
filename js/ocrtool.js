/* Leitor OCR (ferramenta geral): arrastar, colar, anexar ou tirar foto de uma imagem/PDF → texto na tela, com a foto marcada onde o leitor ficou em dúvida.
 * Mesmo trilho do comprovante: 1º que arquivo é (bytes), PDF com texto lê direto (sem OCR), foto/escaneado vai pelo OCR local (nada é enviado).
 * Linhas montadas pela POSIÇÃO das palavras (C.ocrLayout: colunas, preço de volta na linha do nome); só vira «dúvida» o que parece errado (C.ocrSuspects: sequência
 * de itens, quantidades como 5006→500G, número com letra) ou leitura muito incerta. Sugestões vêm também do que a pessoa já corrigiu/confirmou (aprendizado local).
 * Configurações (⋮): voz de orientação, aprender com as correções, rigor das dúvidas, esquecer o aprendido. */
const OT_CONF = 75, OT_LOW = 50, OT_MAX = 15 * 1024 * 1024, OT_SET = "peppe-ocr-set", OT_LEARN = "peppe-ocr-learn";
let ot = null;   // sessão: { file, name, url, img, text, rawText, words:[{t,c,n,occ,doubt,sug,why,state,final}], fixes:[], logged, stop, busy, isPdfText }
let otSet = Object.assign({ voz: false, aprender: true, rigor: "normal", filtro: "pend", foco: true }, jget(OT_SET, {}));
let otLearn = (() => { const l = jget(OT_LEARN, null); return l && typeof l === "object" ? { vocab: l.vocab || {}, fixes: l.fixes || {} } : { vocab: {}, fixes: {} }; })();
const otSaveSet = () => { try { jset(OT_SET, otSet); } catch { /* ok */ } };
function otSaveLearn() {
  const cap = (o, n, key) => { const k = Object.keys(o); if (k.length <= n) return; k.sort((a, b) => key(o[a]) - key(o[b])).slice(0, k.length - n).forEach(x => delete o[x]); };
  cap(otLearn.vocab, 3000, v => v); cap(otLearn.fixes, 500, v => v.n || 0); try { jset(OT_LEARN, otLearn); } catch { /* ok */ }
}
function otLearnFrom(wd, how, val) {
  if (!otSet.aprender) return;
  const wordsOf = s => (String(s).match(/\p{L}{3,}/gu) || []).map(x => x.toLowerCase());
  if (how === "confirmou") wordsOf(wd.t).forEach(w => { otLearn.vocab[w] = (otLearn.vocab[w] || 0) + 1; });
  else { const f = otLearn.fixes[wd.t] || { final: val, n: 0 }; f.final = val; f.n++; otLearn.fixes[wd.t] = f; wordsOf(val).forEach(w => { otLearn.vocab[w] = (otLearn.vocab[w] || 0) + 1; }); }
  otSaveLearn(); otLearnInfo();
}
function otLearnInfo() { const el = $("otLearnInfo"); if (el) el.textContent = t("ot_learn_info", { w: Object.keys(otLearn.vocab).length, f: Object.keys(otLearn.fixes).length }); }
// Voz de orientação (própria do Leitor: liga/desliga aqui, independente da voz do resto do app)
function otSay(text, opts) {
  if (!otSet.voz || !text || !synth) return; try {
    if (!(opts && opts.queue)) synth.cancel(); else if (synth.pending) return;
    const u = new SpeechSynthesisUtterance(text); u.lang = LANGTAG[lang]; const v = typeof pickVoice === "function" ? pickVoice() : null; if (v) { u.voice = v; u.lang = v.lang; } u.rate = Number(settings.rate) || 0.92; synth.speak(u);
  } catch { /* ok */ }
}

function otOpen() { $("otModal").classList.remove("hidden"); if (!ot) otReset(); otCfgSync(); $("otDrop").focus(); }
function otClose() { otCamStop(); otCfgShow(false); otLog(); if (ot && ot.url) { try { URL.revokeObjectURL(ot.url); } catch { /* ok */ } } if (ot) ot.stop = true; ot = null; if (synth) { try { synth.cancel(); } catch { /* ok */ } } $("otModal").classList.add("hidden"); }
function otReset() { $("otWork").classList.add("hidden"); $("otDrop").classList.remove("hidden"); $("otBusy").classList.add("hidden"); $("otText").value = ""; $("otList").replaceChildren(); $("otBoxes").replaceChildren(); $("otMsg").textContent = ""; $("otListTitle").textContent = ""; $("otAcceptAll").classList.add("hidden"); $("otConfirmRest").classList.add("hidden"); }
// Resumo na auditoria (uma vez por arquivo): quantas dúvidas, confirmadas, sugestões aceitas e digitadas, com data e hora
function otLog() {
  if (!ot || ot.logged || !ot.words || !ot.words.length) return; const dbt = ot.words.filter(w => w.doubt).length; if (!dbt && !ot.fixes.length) return;
  ot.logged = true; const c = k => ot.fixes.filter(f => f.by === k).length;
  if (typeof auditLog === "function") auditLog("ocr_tool", null, t("ot_audit", { f: String(ot.name).slice(0, 40), d: dbt, o: c("confirmou"), s: c("sugestao"), c: c("digitou"), r: c("removeu"), at: new Date().toLocaleString(LANGTAG[lang]) }));
}
async function otLoad(file) {
  if (!file) return; if (file.size > OT_MAX) { toast(t("ot_big")); return; }
  let kind = ""; try { kind = C.sniffKind(new Uint8Array(await file.slice(0, 16).arrayBuffer())); } catch { /* usa o tipo informado */ }
  const isPdf = kind ? kind === "pdf" : (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)), isImg = kind ? /^(png|jpeg|webp|gif|heic)$/.test(kind) : /^image\//i.test(file.type);
  if (!isPdf && !isImg) { toast(t("ot_type")); return; }
  otCamStop(); otLog(); if (ot && ot.url) { try { URL.revokeObjectURL(ot.url); } catch { /* ok */ } }
  const sess = ot = { file, name: file.name || "imagem", isPdf, words: [], fixes: [], logged: false, stop: false, busy: true, text: "", pages: 0 }; otReset();
  $("otDrop").classList.add("hidden"); $("otWork").classList.remove("hidden"); otBusy(sess, true, t("ot_reading")); otSay(t("ot_v_reading"));
  try {
    let img = isImg ? file : null;
    if (isPdf) {
      const txt = await readPdfText(file); if (ot !== sess) return; sess.pages = readPdfText.pages || 1;
      $("otPagesRow").classList.toggle("hidden", !(sess.pages > 1)); if (sess.pages > 1) $("otPages").value = "1-" + Math.min(3, sess.pages);
      if (txt.replace(/\s/g, "").length >= 20) { sess.isPdfText = true; sess.text = txt; otShow(sess); return; }
      img = await pdfFirstPageImage(file); if (ot !== sess) return; if (!img) { sess.text = ""; otShow(sess); $("otMsg").textContent = t("ot_pdf_none"); return; }
      sess.scanned = true;
    }
    sess.url = URL.createObjectURL(img); sess.img = img;
    const q = typeof fotoQualidade === "function" ? await fotoQualidade(img).catch(() => null) : null; if (ot !== sess) return;
    if (typeof ocrScanImage !== "function") throw new Error("no-ocr");
    const r = await ocrScanImage(img, { passes: [{ pre: "desk", psm: "3" }], isCancelled: () => sess.stop || ot !== sess }); if (ot !== sess) return;
    if (r.fromFile) { $("otMsg").textContent = t("ot_fromfile"); otBusy(sess, false); return; }
    const p = (r.passes || [])[0]; if (!p) { $("otMsg").textContent = t("ot_fail"); otSay(t("ot_fail")); otBusy(sess, false); return; }
    sess.pw = p.words || []; sess.rawText = String(p.text || ""); sess.quality = q && q.avisos && q.avisos.length ? q.avisos : [];
    // linhas pela posição (colunas, preço junto do nome); se não der para usar, cai no texto cru do leitor
    try { const lay = C.ocrLayout(sess.pw); if (lay.order.length >= Math.max(1, sess.pw.length * 0.6)) { sess.layout = lay; sess.rawText = lay.text; sess.pw = lay.order; } } catch (e) { PeppeGuard.log("ocrtool:layout", e); }
    otShow(sess);
  } catch (e) { PeppeGuard.log("ocrtool", e); if (ot === sess) { $("otMsg").textContent = t("ot_fail"); otBusy(sess, false); } }
}
function otBusy(sess, on, msg) { if (ot !== sess) return; sess.busy = on; $("otBusy").classList.toggle("hidden", !on); if (msg) $("otBusyTxt").textContent = msg; }
// Palavras do leitor → texto final, na ordem (enésima ocorrência de cada palavra); dúvida = regra/sugestão ou leitura muito incerta (rigor «tudo» usa < 75%)
function otMapWords(sess) {
  const txt = sess.rawText || "", words = [], seen = new Map(); let cur = 0;
  const sus = sess.layout ? C.ocrSuspects(sess.layout, otSet.aprender ? otLearn : null) : new Map(), strict = otSet.rigor === "tudo";
  (sess.pw || []).forEach(w => { const s = String(w.t || "").trim(); if (!s || !w.n) return; const i = txt.indexOf(s, cur); if (i < 0) return; cur = i + s.length; const k = (seen.get(s) || 0); seen.set(s, k + 1);
    const sg = sus.get(w), alnum = /[\p{L}\p{N}]/u.test(s), doubt = strict ? ((w.c < OT_CONF && alnum && !/^R\$$/.test(s)) || !!sg) : (!!sg || (!sess.layout && w.c < OT_LOW && alnum));
    words.push({ src: w, t: s, c: w.c, n: w.n, occ: k, doubt, sug: sg ? sg.suggest : "", why: sg ? sg.why : (doubt ? "low" : ""), state: "" }); });
  return words;
}
function otShow(sess) {
  if (ot !== sess) return; otBusy(sess, false);
  $("otText").value = sess.isPdfText ? sess.text : String(sess.rawText || sess.text || "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
  if (!sess.isPdfText) { sess.rawText = $("otText").value; sess.words = otMapWords(sess); } else sess.words = [];
  $("otPhoto").classList.toggle("hidden", !sess.url); if (sess.url) $("otImg").src = sess.url;
  const w = sess.words, d = w.filter(x => x.doubt), avg = w.length ? Math.round(w.reduce((a, x) => a + (x.c || 0), 0) / w.length) : 0;
  const msg = sess.isPdfText ? t("ot_pdf_text", { n: sess.pages }) : !w.length ? t("ot_none") : t("ot_summary", { n: w.length, d: d.length, a: avg }) + (sess.scanned ? " " + t("ot_scanned") : "") + (sess.quality && sess.quality.length ? " ⚠ " + sess.quality.map(a => t("q_" + a)).join(" · ") : "");
  $("otMsg").textContent = msg; if (!sess.isPdfText) otSay(!w.length ? t("ot_none") : d.length ? t("ot_v_done_d", { n: w.length, d: d.length }) : t("ot_v_done_ok", { n: w.length }));
  otRender(sess);
}
async function otCrop(sess, wd, cv) {
  try {
    if (!sess.bmp) sess.bmp = createImageBitmap(sess.img); const bm = await sess.bmp, W = bm.width, H = bm.height, b = wd.n, px = Math.max(0.03, (b[2] - b[0]) * 0.8), py = Math.max(0.006, (b[3] - b[1]) * 0.6);
    const x0 = Math.max(0, b[0] - px) * W, y0 = Math.max(0, b[1] - py) * H, x1 = Math.min(1, b[2] + px) * W, y1 = Math.min(1, b[3] + py) * H, k = Math.min(4, 300 / Math.max(1, x1 - x0));
    cv.width = Math.max(1, Math.round((x1 - x0) * k)); cv.height = Math.max(1, Math.round((y1 - y0) * k)); const cx = cv.getContext("2d"); cx.drawImage(bm, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
    // moldura laranja na palavra em dúvida: o resto do trecho é contexto (antes e depois)
    cx.lineWidth = 3; cx.strokeStyle = "#ff9f1c"; cx.strokeRect((b[0] * W - x0) * k - 2, (b[1] * H - y0) * k - 2, (b[2] - b[0]) * W * k + 4, (b[3] - b[1]) * H * k + 4);
  } catch { cv.remove(); }
}
// Trecho antes e depois da palavra, na mesma linha do texto (até 3 palavras de cada lado)
function otCtx(sess, wd) {
  const lines = sess.layout && sess.layout.lines; if (!lines || !wd.src) return null; const l = lines.find(x => x.words && x.words.includes(wd.src)); if (!l) return null; const k = l.words.indexOf(wd.src);
  return { b: l.words.slice(Math.max(0, k - 3), k).map(w => w.t).join(" "), a: l.words.slice(k + 1, k + 4).map(w => w.t).join(" "), mb: k > 3, ma: k + 4 < l.words.length };
}
// O que mudou entre o lido e a sugestão (prefixo/sufixo em comum ficam normais, o miolo vai destacado)
function otDiff(a, b) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++; return { pre: a.slice(0, i), am: a.slice(i, a.length - j), bm: b.slice(i, b.length - j), suf: a.slice(a.length - j) }; }
// Rola só a coluna da foto (fixa na tela) até centralizar a caixa, sem mexer na lista de dúvidas
function otPhotoScroll(bx) { try { const c = $("otPhoto"), r = bx.getBoundingClientRect(), cr = c.getBoundingClientRect(); c.scrollTop += (r.top - cr.top) - c.clientHeight / 2 + r.height / 2; } catch { /* ok */ } }
// Onde está a palavra agora no texto (enésima ocorrência entre as palavras que têm a mesma forma atual)
function otLocate(sess, wd) {
  const cur = x => x.changed ? x.final : x.t, needle = cur(wd), v = $("otText").value, pos = sess.words.indexOf(wd); if (!needle || pos < 0) return null;
  const want = sess.words.slice(0, pos).filter(x => cur(x) === needle).length; let from = 0, k = -1;
  for (;;) { const i = v.indexOf(needle, from); if (i < 0) return null; k++; if (k === want) return { idx: i, len: needle.length }; from = i + needle.length; }
}
function otSeeText(sess, wd) {
  const loc = otLocate(sess, wd), ta = $("otText"); if (!loc) { toast(t("ot_notfound")); return; }
  ta.focus(); ta.setSelectionRange(loc.idx, loc.idx + loc.len);
  try { const line = ta.value.slice(0, loc.idx).split("\n").length - 1, lh = parseFloat(getComputedStyle(ta).lineHeight) || (ta.scrollHeight / Math.max(1, ta.value.split("\n").length)); ta.scrollTop = Math.max(0, line * lh - ta.clientHeight / 2); if (ta.scrollIntoView) ta.scrollIntoView({ block: "nearest" }); } catch { /* ok */ }
}
function otRender(sess, focusNext) {
  if (ot !== sess) return; const list = $("otList"), boxes = $("otBoxes"); list.replaceChildren(); boxes.replaceChildren(); boxes.classList.remove("focus");
  const d = sess.words.filter(w => w.doubt), open = d.filter(w => !w.state), sugs = open.filter(w => w.sug), flt = otSet.filtro || "pend", shown = d.filter(w => flt === "todas" ? true : flt === "ok" ? !!w.state : !w.state);
  $("otFilter").value = flt; $("otFilterRow").classList.toggle("hidden", !d.length);
  $("otListTitle").textContent = d.length ? t("ot_list_title", { n: open.length, t: d.length }) : ""; $("otListHint").classList.toggle("hidden", !d.length);
  $("otAcceptAll").classList.toggle("hidden", sugs.length < 2); $("otAcceptAll").textContent = t("ot_accept_all", { n: sugs.length });
  const rest = open.filter(w => !w.sug); $("otConfirmRest").classList.toggle("hidden", rest.length < 3); $("otConfirmRest").textContent = t("ot_conf_rest", { n: rest.length });
  if (d.length && !shown.length) list.append(el("p", { class: "hint", text: flt === "pend" ? t("ot_all_done", { n: d.length }) : t("ot_none_filter") }));
  shown.forEach(wd => {
    const bx = el("div", { class: "pr-ck-box" + (wd.state ? " ok" : ""), title: wd.t }), pad = 0.003; bx.style.left = (Math.max(0, wd.n[0] - pad) * 100) + "%"; bx.style.top = (Math.max(0, wd.n[1] - pad) * 100) + "%"; bx.style.width = ((wd.n[2] - wd.n[0] + pad * 2) * 100) + "%"; bx.style.height = ((wd.n[3] - wd.n[1] + pad * 2) * 100) + "%"; boxes.append(bx);
    const inp = el("input", { type: "text", value: wd.final || wd.sug || wd.t, autocomplete: "off", spellcheck: "false", "aria-label": t("ot_word") }), btn = el("button", { type: "button", class: wd.state ? "" : "primary" });
    const refresh = () => { const v = inp.value.trim(); btn.textContent = v === wd.t ? t("pr_ck_btn_ok") : (wd.sug && v === wd.sug) ? t("ot_use_sug") : t("pr_ck_btn_use"); }; inp.oninput = refresh; refresh();
    const go = () => otFix(sess, wd, inp.value.trim());
    btn.onclick = go; inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(); } };
    const cv = sess.img ? el("canvas", { "aria-hidden": "true" }) : null, why = wd.sug ? el("div", { class: "hint", text: t("ot_sug_line", { s: wd.sug, w: t("ot_why_" + wd.why) }) }) : wd.why && wd.why !== "low" ? el("div", { class: "hint", text: t("ot_why_" + wd.why) }) : null;
    const cx = otCtx(sess, wd), ctxEl = cx ? el("div", { class: "ot-ctx" }, el("span", { text: (cx.mb ? "… " : "") + (cx.b ? cx.b + " " : "") }), el("mark", { text: wd.t }), el("span", { text: (cx.a ? " " + cx.a : "") + (cx.ma ? " …" : "") })) : null;
    const df = wd.sug && wd.sug !== wd.t ? otDiff(wd.t, wd.sug) : null, diffEl = df && (df.am || df.bm) ? el("div", { class: "ot-ctx" }, el("span", { text: t("ot_diff_read") + " " + df.pre }), el("mark", { text: df.am || "∅" }), el("span", { text: df.suf + "  →  " + t("ot_diff_sug") + " " + df.pre }), el("mark", { text: df.bm || "∅" }), el("span", { text: df.suf })) : null;
    const rmv = el("button", { type: "button", class: "small", text: t("ot_not_text") }); rmv.onclick = () => otRemove(sess, wd);
    const seeT = el("button", { type: "button", class: "small", text: t("ot_see_text") }), seeP = sess.img ? el("button", { type: "button", class: "small", text: t("ot_see_photo") }) : null;
    // destaque: a dúvida ativa ganha cor própria, mão apontando e (modo foco) o resto da foto escurece; passar o mouse só reforça o contorno
    if (wd.n[0] < 0.1) bx.classList.add("edge");
    const act = scroll => { boxes.querySelectorAll(".on").forEach(x => x.classList.remove("on")); bx.classList.add("on"); boxes.classList.toggle("focus", !!otSet.foco); if (scroll) otPhotoScroll(bx); }, flash = () => act(true);
    seeT.onclick = () => { act(true); otSeeText(sess, wd); };
    if (seeP) seeP.onclick = () => act(true);
    const row = el("div", { class: "pr-ck-row" + (wd.state ? "" : " doubt") }, el("div", { class: "pr-ck-head" }, el("span", { class: "hint", text: t("ot_conf", { c: wd.c }) + " · «" + wd.t + "»" }), el("span", { class: wd.state ? "ok" : "bad", text: wd.state === "digitou" ? t("pr_ck_typed") : wd.state === "sugestao" ? t("ot_sug_done") : wd.state === "removeu" ? t("ot_removed") : wd.state ? t("pr_ck_done") : t("pr_ck_look") })), why, ctxEl, diffEl, cv, el("div", { class: "pr-ck-act" }, inp, btn), el("div", { class: "pr-ck-act" }, seeT, seeP, wd.state ? null : rmv));
    row.addEventListener("focusin", flash); row.onmouseenter = () => bx.classList.add("hov"); row.onmouseleave = () => bx.classList.remove("hov");
    bx.onclick = () => { act(false); try { row.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ok */ } inp.focus(); row.classList.add("flash"); setTimeout(() => row.classList.remove("flash"), 1200); };
    list.append(row); if (cv) otCrop(sess, wd, cv);
  });
  if (focusNext) { const n = list.querySelector(".doubt input"); if (n) { try { n.focus({ preventScroll: true }); n.scrollIntoView && n.scrollIntoView({ block: "nearest" }); } catch { /* ok */ } } }
}
// Troca a N-ésima ocorrência da palavra lida pelo que a pessoa confirmou/digitou, direto no texto. Retorna true se aplicou.
function otApply(sess, wd, val, how) {
  const ta = $("otText"), v = ta.value; if (how !== "confirmou") {
    // as ocorrências anteriores da mesma palavra que já foram trocadas deixaram de existir no texto: desconta
    const want = wd.occ - sess.words.filter(x => x !== wd && x.t === wd.t && x.occ < wd.occ && x.changed).length; let from = 0, idx = -1, k = -1;
    for (;;) { const i = v.indexOf(wd.t, from); if (i < 0) break; k++; if (k === want) { idx = i; break; } from = i + wd.t.length; }
    if (idx < 0) return false; ta.value = v.slice(0, idx) + val + v.slice(idx + wd.t.length); wd.final = val; wd.changed = true; }
  wd.state = how; sess.fixes.push({ read: wd.t, final: val, by: how, at: new Date().toISOString() }); if (how !== "removeu") otLearnFrom(wd, how, val); return true;
}
function otFix(sess, wd, val) {
  if (ot !== sess || !val) return; const how = val === wd.t ? "confirmou" : (wd.sug && val === wd.sug) ? "sugestao" : "digitou";
  if (!otApply(sess, wd, val, how)) { toast(t("ot_notfound")); return; } otRender(sess, true);
}
function otRemove(sess, wd) {
  if (ot !== sess) return; if (!otApply(sess, wd, "", "removeu")) { toast(t("ot_notfound")); return; } $("otText").value = $("otText").value.replace(/[ \t]+$/gm, ""); otRender(sess, true);
}
async function otAcceptAll() {
  const sess = ot; if (!sess) return; const todo = sess.words.filter(w => w.doubt && !w.state && w.sug); if (!todo.length) return;
  if (!(await uiConfirm(t("ot_accept_ask", { n: todo.length }), { ok: t("ot_accept_ok"), cancel: t("ot_cancel") }))) return; if (ot !== sess) return;
  let n = 0; todo.forEach(w => { if (otApply(sess, w, w.sug, "sugestao")) n++; }); toast(t("ot_accept_done", { n })); otRender(sess);
}
async function otConfirmRest() {
  const sess = ot; if (!sess) return; const todo = sess.words.filter(w => w.doubt && !w.state && !w.sug); if (!todo.length) return;
  if (!(await uiConfirm(t("ot_conf_rest_ask", { n: todo.length }), { ok: t("ot_conf_rest_ok"), cancel: t("ot_cancel") }))) return; if (ot !== sess) return;
  todo.forEach(w => otApply(sess, w, w.t, "confirmou")); toast(t("ot_conf_rest_done", { n: todo.length })); otRender(sess);
}
const otBase = () => String((ot && ot.name) || "leitor-ocr").replace(/\.[^.]+$/, "").replace(/[^\w\-]+/g, "_").slice(0, 40) || "leitor-ocr";
// CSV: lista numerada com preço vira item;descrição;preço (valores como 26,90); senão separa por tabulação / 2+ espaços
function otCsv(txt) {
  const q = c => '"' + String(c).trim().replace(/"/g, '""') + '"', rows = txt.split(/\r?\n/).filter(l => l.trim()), re = /^(\d{1,3})[.)]?\s+(.+?)\s+(?:[—–-]\s*)?R\$\s?(\d[\d.]*,\d{2})\s*$/;
  const hits = rows.map(l => re.exec(l.trim())), n = hits.filter(Boolean).length;
  if (n >= 3 && n >= rows.length * 0.5) return ["item", "descricao", "preco"].map(q).join(";") + "\r\n" + rows.map((l, i) => hits[i] ? [hits[i][1], hits[i][2], hits[i][3]].map(q).join(";") : [ "", l.trim(), ""].map(q).join(";")).join("\r\n");
  return rows.map(l => l.split(/\t|\s{2,}/).map(q).join(";")).join("\r\n");
}
const otEsc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function otHtmlDoc(text, title) {
  return '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + otEsc(title) + '</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:24px auto;max-width:900px;padding:0 16px;color:#17202e}h1{font-size:20px}pre{white-space:pre-wrap;word-break:break-word;font:14px/1.45 ui-monospace,Consolas,monospace;background:#f4f6fa;padding:12px;border-radius:8px}small{color:#5a6578}@media print{pre{background:none}}</style></head><body><h1>' + otEsc(title) + '</h1><small>' + otEsc(t("ot_html_meta", { at: new Date().toLocaleString(LANGTAG[lang]) })) + '</small><pre>' + otEsc(text) + '</pre></body></html>';
}
async function otPdf(text, title) {
  const J = await getJsPdf(), doc = new J({ unit: "pt", format: "a4" }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
  doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.text(String(title).slice(0, 80), M, M); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(90); doc.text(t("ot_html_meta", { at: new Date().toLocaleString(LANGTAG[lang]) }), M, M + 14);
  doc.setFont("courier", "normal"); doc.setFontSize(9); doc.setTextColor(0); let y = M + 36; const lines = doc.splitTextToSize(text || " ", W - M * 2);
  lines.forEach(l => { if (y > H - M) { doc.addPage(); y = M; } doc.text(l, M, y); y += 11.5; });
  return doc.output("blob");
}
/* ---------- Configurações (⋮) ---------- */
function otCfgShow(on) { $("otCfg").classList.toggle("hidden", !on); $("otCfgBtn").setAttribute("aria-expanded", on ? "true" : "false"); }
function otCfgSync() { $("otCfgFoco").checked = !!otSet.foco; $("otCfgVoz").checked = !!otSet.voz; $("otCfgAprender").checked = !!otSet.aprender; $("otCfgRigor").value = otSet.rigor; otLearnInfo(); }
/* ---------- Câmera com orientação ---------- */
let otCam = null;   // { stream, timer, lastMsg, lastSay, okRuns }
function otCamMsgFor(av) { return !av.length ? "ok" : av.includes("escura") ? "escura" : av.includes("estourada") ? "estourada" : av.includes("borrada") ? "borrada" : "sem_contraste"; }
async function otCamStart() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $("otFileCam").click(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    otCam = { stream, timer: 0, lastMsg: "", lastSay: 0 }; const v = $("otVideo"); v.srcObject = stream; try { await v.play(); } catch { /* ok */ }
    $("otDrop").classList.add("hidden"); $("otCamBox").classList.remove("hidden"); $("otCamMsg").textContent = t("ot_cam_hold"); otSay(t("ot_v_cam_open"));
    otCam.timer = setInterval(otCamTick, 700);
  } catch (e) { if (!e || !/NotAllowed|NotFound|Permission|Security/i.test(e.name || "")) PeppeGuard.log("ocrtool:cam", e); toast(t("ot_cam_denied"), 6000); otSay(t("ot_cam_denied")); $("otFileCam").click(); }
}
function otCamTick() {
  if (!otCam) return; const v = $("otVideo"); if (!v.videoWidth) return;
  try {
    const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)), w = Math.max(8, Math.round(v.videoWidth * k)), h = Math.max(8, Math.round(v.videoHeight * k)), cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(v, 0, 0, w, h); const d = cx.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    const key = otCamMsgFor(C.imgQualidade(g, w, h).avisos), msg = t("ot_cam_" + key); $("otCamMsg").textContent = msg; $("otCamMsg").className = key === "ok" ? "ok" : "bad";
    const now = Date.now(); if (key !== otCam.lastMsg && now - otCam.lastSay > 3500) { otCam.lastMsg = key; otCam.lastSay = now; otSay(msg, { queue: true }); }
  } catch { /* ok */ }
}
function otCamStop() { if (!otCam) { $("otCamBox") && $("otCamBox").classList.add("hidden"); return; } clearInterval(otCam.timer); try { otCam.stream.getTracks().forEach(x => x.stop()); } catch { /* ok */ } otCam = null; try { $("otVideo").srcObject = null; } catch { /* ok */ } $("otCamBox").classList.add("hidden"); if (!ot) $("otDrop").classList.remove("hidden"); }
function otCamShot() {
  const v = $("otVideo"); if (!otCam || !v.videoWidth) return; const cv = document.createElement("canvas"); cv.width = v.videoWidth; cv.height = v.videoHeight; const cx = cv.getContext("2d"); if (!cx) { toast(t("ot_fail")); return; } cx.drawImage(v, 0, 0);
  cv.toBlob(b => { if (!b) { toast(t("ot_fail")); return; } otSay(t("ot_v_shot")); otCamStop(); otLoad(new File([b], "foto-" + Date.now() + ".jpg", { type: "image/jpeg" })); }, "image/jpeg", 0.92);
}
function otFiles(files) { const f = [...(files || [])].find(x => /^image\/|pdf$/i.test(x.type) || /\.(png|jpe?g|webp|gif|heic|pdf)$/i.test(x.name || "")); if (f) otLoad(f); else if (files && files.length) toast(t("ot_type")); }
PeppeGuard.step("ocrtool#1", () => {
  $("otClose").onclick = otClose; $("otClose2").onclick = otClose; $("otModal").addEventListener("click", e => { if (e.target === $("otModal")) otClose(); else if (!e.target.closest("#otCfg, #otCfgBtn")) otCfgShow(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("otModal").classList.contains("hidden")) { if (!$("otCfg").classList.contains("hidden")) otCfgShow(false); else otClose(); } });
  const pick = $("otFile"), drop = $("otDrop");
  $("otPick").onclick = () => pick.click(); pick.onchange = () => { otFiles(pick.files); pick.value = ""; };
  $("otFileCam").onchange = () => { otFiles($("otFileCam").files); $("otFileCam").value = ""; };
  $("otCam").onclick = otCamStart; $("otCamShot").onclick = otCamShot; $("otCamCancel").onclick = otCamStop;
  drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick.click(); } });
  ["dragenter", "dragover"].forEach(ev => $("otModal").addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => $("otModal").addEventListener(ev, e => { if (ev === "dragleave" && e.target !== $("otModal")) return; e.preventDefault(); drop.classList.remove("over"); }));
  $("otModal").addEventListener("drop", e => { otFiles(e.dataTransfer && e.dataTransfer.files); });
  document.addEventListener("paste", e => { if ($("otModal").classList.contains("hidden")) return; const fs = (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length) ? e.clipboardData.files : [...((e.clipboardData && e.clipboardData.items) || [])].filter(i => i.kind === "file").map(i => i.getAsFile()).filter(Boolean); if (fs && fs.length) { e.preventDefault(); otFiles(fs); } });
  $("otPaste").onclick = async () => { try { const items = await navigator.clipboard.read(); for (const it of items) { const ty = it.types.find(x => /^image\//.test(x)); if (ty) { const b = await it.getType(ty); otLoad(new File([b], "colado." + ty.split("/")[1], { type: ty })); return; } } toast(t("ot_paste_none")); } catch { toast(t("ot_paste_key"), 6000); } };
  $("otStop").onclick = () => { if (ot) { ot.stop = true; otBusy(ot, true, t("ot_stopping")); } };
  $("otAgain").onclick = () => { otLog(); if (ot && ot.url) { try { URL.revokeObjectURL(ot.url); } catch { /* ok */ } } if (ot) ot.stop = true; ot = null; otReset(); };
  $("otCopy").onclick = () => { otLog(); copyText($("otText").value, t("ot_copied")); };
  $("otTxt").onclick = () => { otLog(); downloadBlob(new Blob([$("otText").value], { type: "text/plain;charset=utf-8" }), otBase() + ".txt"); };
  $("otCsv").onclick = () => { otLog(); downloadBlob(new Blob(["﻿" + otCsv($("otText").value)], { type: "text/csv;charset=utf-8" }), otBase() + ".csv"); };
  $("otHtml").onclick = () => { otLog(); downloadBlob(new Blob([otHtmlDoc($("otText").value, (ot && ot.name) || t("ot_title"))], { type: "text/html;charset=utf-8" }), otBase() + ".html"); };
  $("otPdf").onclick = async () => { otLog(); try { downloadBlob(await otPdf($("otText").value, (ot && ot.name) || t("ot_title")), otBase() + ".pdf"); } catch (e) { PeppeGuard.log("ocrtool:pdf", e); toast(t("ot_pdf_fail"), 6000); } };
  $("otFilter").onchange = () => { otSet.filtro = $("otFilter").value; otSaveSet(); if (ot) otRender(ot); };
  $("otImg").onclick = () => { $("otBoxes").classList.remove("focus"); $("otBoxes").querySelectorAll(".on").forEach(x => x.classList.remove("on")); };
  $("otAcceptAll").onclick = otAcceptAll; $("otConfirmRest").onclick = otConfirmRest;
  $("otPagesGo").onclick = async () => { const sess = ot; if (!sess || !sess.isPdf) return; const list = C.parsePageRange($("otPages").value, sess.pages); if (!list.length) { toast(t("pr_pages_bad", { n: sess.pages })); return; } try { sess.text = await readPdfText(sess.file, list); if (ot !== sess) return; sess.isPdfText = true; otShow(sess); } catch (e) { PeppeGuard.log("ocrtool:pages", e); } };
  // ⋮ configurações
  $("otCfgBtn").onclick = e => { e.stopPropagation(); otCfgSync(); otCfgShow($("otCfg").classList.contains("hidden")); };
  $("otCfgVoz").onchange = () => { otSet.voz = $("otCfgVoz").checked; otSaveSet(); if (otSet.voz) otSay(t("ot_v_on")); else if (synth) { try { synth.cancel(); } catch { /* ok */ } } };
  $("otCfgFoco").onchange = () => { otSet.foco = $("otCfgFoco").checked; otSaveSet(); $("otBoxes").classList.toggle("focus", otSet.foco && !!$("otBoxes").querySelector(".on")); };
  $("otCfgAprender").onchange = () => { otSet.aprender = $("otCfgAprender").checked; otSaveSet(); };
  $("otCfgRigor").onchange = () => { otSet.rigor = $("otCfgRigor").value; otSaveSet(); if (ot && ot.words && ot.words.length && !ot.isPdfText) { ot.fixes = []; ot.logged = false; otShow(ot); } };
  $("otCfgForget").onclick = async () => { if (!(await uiConfirm(t("ot_forget_ask"), { ok: t("ot_forget_ok"), cancel: t("ot_cancel") }))) return; otLearn = { vocab: {}, fixes: {} }; otSaveLearn(); otLearnInfo(); toast(t("ot_forget_done")); };
});
