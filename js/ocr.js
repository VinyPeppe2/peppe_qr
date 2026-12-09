/* Leitor QR - Peppe · js/ocr.js
 * Leitura de foto de comprovante, 100% no aparelho (Tesseract.js em vendor/, carregado só quando precisa; nada é enviado).
 * Várias passadas com realces diferentes, cada uma com tempo limite; o resultado de cada passada é juntado por C.ocrMerge
 * (campo em que as passadas discordam fica VAZIO para confirmação humana). Nunca dá baixa sozinho.
 * Os realces de imagem vêm de tests/ocr/bench.html (medidos em fotos reais). Script clássico, sem dependência de outros módulos além de base.js/core.js.
 */
"use strict";
PeppeGuard.mod("ocr");

let worker = null;
const OCR_PASSES = [{ pre: "desk", psm: "3", idpass: true }, { pre: "deskupadapt", psm: "11" }, { pre: "desknorm", psm: "11" }];
// Passadas extras, só quando as 3 primeiras não deram o valor ou discordaram dele (foto difícil): desempate por mais votos, sem atrasar quem já leu bem
const OCR_EXTRA = [{ pre: "deskupnorm", psm: "11" }, { pre: "deskupnorm", psm: "6" }];
const OCR_TIMEOUT = 45000;
const ocrSimd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; } };
const ocrFromFile = () => location.protocol === "file:";   // o navegador não deixa criar o motor (Web Worker) numa página aberta direto do arquivo
async function ocrEnsure() {
  if (worker) return worker;
  if (ocrFromFile()) throw new Error("página aberta direto do arquivo (file://): abra por ABRIR-LOCAL.bat ou pelo endereço do GitHub Pages");
  if (!window.Tesseract) await loadScriptOnce("vendor/tesseract/tesseract.min.js");
  const core = ocrSimd() ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js";
  worker = await Tesseract.createWorker("por", 1, { workerPath: "vendor/tesseract/worker.min.js", corePath: "vendor/tesseract/" + core, langPath: "vendor/tesseract/lang-best", gzip: true, cacheMethod: "none", workerBlobURL: false });
  return worker;
}
let ocrIdleT = 0;
// Libera a memória do motor depois de um tempo sem uso (celular fraco / PC cheio)
function ocrIdle(ms) { clearTimeout(ocrIdleT); ocrIdleT = setTimeout(ocrKill, ms || 120000); }
async function ocrKill() { const w = worker; worker = null; if (w) { try { await w.terminate(); } catch { /* já caiu */ } } }
const ocrDecode = async file => { const u = URL.createObjectURL(file); try { const im = new Image(); im.src = u; await im.decode(); return im; } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); } };

// Pré-processamentos candidatos
function prep(im, mode) {
  const minW = /up/.test(mode) ? 1400 : 0, k = minW && im.width < minW ? minW / im.width : 1;
  const c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, c.width, c.height);
  const d = /desk/.test(mode) ? deskew(c) : c, out = enhance(d, mode);
  out.geom = { W: c.width, H: c.height, nw: out.width, nh: out.height, rad: d.angle ? -d.angle * Math.PI / 180 : 0 };   // para levar a posição das palavras de volta à foto original (destaque lado a lado)
  return out;
}
// Endireita foto inclinada: testa ângulos de -8° a +8° e fica com o que deixa as linhas de texto mais "afiadas" no perfil horizontal
function skewAngle(c) {
  const k = Math.min(1, 520 / c.width), w = Math.round(c.width * k), h = Math.round(c.height * k), t = document.createElement("canvas"); t.width = w; t.height = h;
  const x = t.getContext("2d", { willReadFrequently: true }); x.drawImage(c, 0, 0, w, h); const p = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114;
  const r = 6, dev = new Float32Array(w * h); // desvio em relação à média local (caixa 13x13 via soma por linhas e colunas)
  const rowS = new Float32Array(w * h); for (let y = 0; y < h; y++) { let acc = 0; for (let xx = -r; xx <= r; xx++) acc += g[y * w + Math.min(w - 1, Math.max(0, xx))]; for (let xx = 0; xx < w; xx++) { rowS[y * w + xx] = acc / (2 * r + 1); acc += g[y * w + Math.min(w - 1, xx + r + 1)] - g[y * w + Math.max(0, xx - r)]; } }
  for (let xx = 0; xx < w; xx++) { let acc = 0; for (let yy = -r; yy <= r; yy++) acc += rowS[Math.min(h - 1, Math.max(0, yy)) * w + xx]; for (let y = 0; y < h; y++) { dev[y * w + xx] = Math.abs(g[y * w + xx] - acc / (2 * r + 1)); acc += rowS[Math.min(h - 1, y + r + 1) * w + xx] - rowS[Math.max(0, y - r) * w + xx]; } }
  const sorted = Float32Array.from(dev).sort(), th = Math.max(8, sorted[Math.floor(sorted.length * 0.92)]), pts = []; for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) if (dev[y * w + xx] >= th) pts.push(xx, y);
  let best = 0, bs = -1; const diag = Math.ceil(Math.hypot(w, h));
  for (let a = -8; a <= 8.001; a += 0.5) { const rad = a * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad), bins = new Float32Array(diag * 2 + 2); for (let i = 0; i < pts.length; i += 2) bins[Math.round(pts[i + 1] * cs - pts[i] * sn + diag)]++; let sc = 0; for (let i = 0; i < bins.length; i++) sc += bins[i] * bins[i]; if (sc > bs) { bs = sc; best = a; } }
  return best;
}
function deskew(c) {
  const a = skewAngle(c); if (Math.abs(a) < 0.75) return c;
  const rad = -a * Math.PI / 180, W = c.width, H = c.height, nw = Math.round(Math.abs(W * Math.cos(rad)) + Math.abs(H * Math.sin(rad))), nh = Math.round(Math.abs(W * Math.sin(rad)) + Math.abs(H * Math.cos(rad)));
  const o = document.createElement("canvas"); o.width = nw; o.height = nh; const x = o.getContext("2d", { willReadFrequently: true }); const e = c.getContext("2d").getImageData(1, 1, 1, 1).data; x.fillStyle = `rgb(${e[0]},${e[1]},${e[2]})`; x.fillRect(0, 0, nw, nh);
  x.translate(nw / 2, nh / 2); x.rotate(rad); x.drawImage(c, -W / 2, -H / 2); o.angle = a; return o;
}
function cropScale(src, b, minW) {
  const m = 10, x0 = Math.max(0, b[0] - m), y0 = Math.max(0, b[1] - m), x1 = Math.min(src.width, b[2] + m), y1 = Math.min(src.height, b[3] + m), w = x1 - x0, h = y1 - y0, k = Math.min(4, Math.max(1, minW / w));
  const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(src, x0, y0, w, h, 0, 0, c.width, c.height); return c;
}
// Limiar local (resiste a brilho/sombra desigual de foto): pixel vira texto se for mais escuro que a média da vizinhança
function adaptive(c, bias) {
  const w = c.width, h = c.height, x = c.getContext("2d", { willReadFrequently: true }), d = x.getImageData(0, 0, w, h), p = d.data, I = new Float64Array((w + 1) * (h + 1)), g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114;
  for (let y = 0; y < h; y++) { let row = 0; for (let xx = 0; xx < w; xx++) { row += g[y * w + xx]; I[(y + 1) * (w + 1) + xx + 1] = I[y * (w + 1) + xx + 1] + row; } }
  const r = Math.max(10, Math.round(w / 45)); let dark = 0; for (let i = 0; i < w * h; i += 7) dark += g[i]; const inv = dark / (w * h / 7) < 110;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const x0 = Math.max(0, xx - r), x1 = Math.min(w, xx + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1), m = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)), t = inv ? g[y * w + xx] > m + bias : g[y * w + xx] < m - bias, v = t ? 0 : 255; const i = (y * w + xx) * 4; p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255; }
  x.putImageData(d, 0, 0); return c;
}
function enhance(c, mode) {
  const x = c.getContext("2d", { willReadFrequently: true });
  if (/adapt/.test(mode)) return adaptive(c, 6);
  if (/norm|bin/.test(mode)) {
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data, n = c.width * c.height, g = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) g[i] = (p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114) | 0;
    const h = new Uint32Array(256); for (let i = 0; i < n; i++) h[g[i]]++;
    // fundo escuro (tela em modo noturno) → inverte para texto escuro em fundo claro
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i]; const mean = sum / n, inv = mean < 110;
    // estica o contraste entre os percentis 2% e 98%
    let lo = 0, hi = 255, acc = 0; for (let i = 0; i < 256; i++) { acc += h[i]; if (acc > n * 0.02) { lo = i; break; } } acc = 0; for (let i = 255; i >= 0; i--) { acc += h[i]; if (acc > n * 0.02) { hi = i; break; } }
    const span = Math.max(1, hi - lo); let v = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) { let t = ((g[i] - lo) * 255) / span; v[i] = inv ? 255 - t : t; }
    if (/bin/.test(mode)) { // Otsu
      const hh = new Uint32Array(256); for (let i = 0; i < n; i++) hh[v[i]]++; let s2 = 0; for (let i = 0; i < 256; i++) s2 += i * hh[i]; let wB = 0, sB = 0, best = 0, th = 128;
      for (let t = 0; t < 256; t++) { wB += hh[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hh[t]; const mB = sB / wB, mF = (s2 - sB) / wF, bv = wB * wF * (mB - mF) * (mB - mF); if (bv > best) { best = bv; th = t; } }
      for (let i = 0; i < n; i++) v[i] = v[i] > th ? 255 : 0;
    }
    for (let i = 0; i < n; i++) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = v[i]; p[i * 4 + 3] = 255; } x.putImageData(d, 0, 0);
  }
  return c;
}
// Segunda leitura só do trecho do ID (recorte ampliado, só letras e números, 3 realces diferentes) para votar caractere a caractere
async function idRegion(words, src) {
  const isHead = t => /^E[0-9OIlSBZsGTqg|!]{6,}/.test(t); let s = words.findIndex(w => isHead(w.t)); if (s < 0) return [];
  let b = words[s].b.slice(), len = 0, last = words[s];
  for (let i = s; i < words.length && len < 36; i++) { const w = words[i]; if (i > s && w.b[1] - last.b[3] > (last.b[3] - last.b[1]) * 2.5) break; if (!/^[A-Za-z0-9|!]+$/.test(w.t)) break; len += w.t.length; b = [Math.min(b[0], w.b[0]), Math.min(b[1], w.b[1]), Math.max(b[2], w.b[2]), Math.max(b[3], w.b[3])]; last = w; }
  const out = [];
  for (const mode of ["none", "norm", "bin"]) {
    const c = enhance(cropScale(src, b, 1100), mode);
    await worker.setParameters({ tessedit_pageseg_mode: "6", tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789" });
    const r = await worker.recognize(c, {}, { text: true }); out.push(r.data.text.replace(/\s+/g, ""));
  }
  await worker.setParameters({ tessedit_char_whitelist: "" });
  return out;
}

// Releitura só do trecho do valor (ou da data/hora): recorte ampliado + só dígitos/pontuação → texto bem mais firme que a leitura da página toda
async function ocrFieldRead(im, box, kind) {
  const W = im.width, H = im.height, b = [box[0] * W, box[1] * H, box[2] * W, box[3] * H], out = [];
  await worker.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: kind === "at" ? "0123456789:/ -" : "0123456789.,R$ " });
  try { for (const mode of ["none", "norm", "adapt"]) { const r = await worker.recognize(enhance(cropScale(im, b, 700), mode), {}, { text: true }); out.push(r.data.text.replace(/\s+/g, " ").trim()); } }
  finally { await worker.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: "3" }); }
  return out;
}
async function ocrRunPass(im, { pre = "none", psm = "3", idpass = false } = {}) {
  const t0 = performance.now(), c = prep(im, pre);
  await worker.setParameters({ tessedit_pageseg_mode: String(psm), preserve_interword_spaces: "1" });
  const r = await worker.recognize(c, {}, { text: true, blocks: true });
  const words = []; for (const b of r.data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) { const b = [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1]; words.push({ t: w.text, c: Math.round(w.confidence), b, n: C.ocrUnrotate(b, c.geom) }); }
  let idreads = [];
  if (idpass) idreads = await idRegion(words, c);
  return { text: r.data.text, words, idreads, ms: Math.round(performance.now() - t0), w: c.width, h: c.height };
}

// Uma passada com tempo limite: se travar (acontece com foto muito ruidosa), derruba o worker e segue com o que já tem.
async function ocrTimed(im, p) {
  await ocrEnsure(); let timer;
  try { return await Promise.race([ocrRunPass(im, p), new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), OCR_TIMEOUT); })]); }
  catch (e) { await ocrKill(); throw e; } finally { clearTimeout(timer); }
}
/* Lê a foto em até 3 passadas. onPass(juncao, i, total) é chamado a cada passada (a tela vai se preenchendo).
 * runPass é injetável (testes). Pára cedo quando duas passadas já concordam em valor e dia e o ID está confiável. */
async function ocrScanImage(file, { onPass, runPass, passes, isCancelled, extras, runField } = {}) {
  if (!runPass && ocrFromFile()) return { merged: null, passes: [], failed: 0, texts: [], fromFile: true };
  const list = passes || OCR_PASSES, im = runPass ? null : await ocrDecode(file), got = []; let merged = null, failed = 0;
  for (let i = 0; i < list.length; i++) {
    if (isCancelled && isCancelled()) break;
    try { const r = runPass ? await runPass(file, list[i], i) : await ocrTimed(im, list[i]); got.push({ text: r.text || "", reads: r.idreads || [], words: r.words || [] }); }
    catch (e) { failed++; PeppeGuard.log("ocr:pass" + i, e); continue; }
    merged = C.ocrMerge(got); if (onPass) onPass(merged, i + 1, list.length, got.map(x => x.text), got);
    if (got.length >= 2 && merged.amount > 0 && merged.ocr.amountVotes >= 2 && merged.ocr.atVotes >= 2 && !merged.ocr.conflicts.length && (merged.e2e ? merged.ocr.conf === "alta" : i >= 1)) break;
  }
  const ex = extras || (passes ? [] : OCR_EXTRA), hard = m => !m || !(m.amount > 0) || (m.ocr && m.ocr.conflicts.includes("amount"));
  if (ex.length && got.length && hard(merged)) for (let k = 0; k < ex.length; k++) {
    if (isCancelled && isCancelled()) break;
    try { const r = runPass ? await runPass(file, ex[k], list.length + k) : await ocrTimed(im, ex[k]); got.push({ text: r.text || "", reads: r.idreads || [], words: r.words || [] }); }
    catch (e) { failed++; PeppeGuard.log("ocr:extra" + k, e); continue; }
    merged = C.ocrMerge(got); if (onPass) onPass(merged, list.length + k + 1, list.length + ex.length, got.map(x => x.text));
    if (!hard(merged) && merged.ocr.amountVotes >= 2) break;
  }
  // Valor ainda duvidoso: relê só o trecho do valor (recorte ampliado, só dígitos) e conta como mais um voto
  const dbt = m => !m || !(m.amount > 0) || (m.ocr && (m.ocr.conflicts.includes("amount") || m.ocr.amountVotes < 2));
  if (got.length && dbt(merged) && !(isCancelled && isCancelled())) {
    const loc = C.ocrLocate(got, merged).find(f => f.key === "amount");
    if (loc && loc.box && (runField || im)) {
      try {
        const reads = runField ? await runField(file, loc.box, "amount") : await ocrFieldRead(im, loc.box, "amount"), txt = (reads || []).map(C.moneyFromRead).filter(Boolean);
        txt.forEach(v => got.push({ text: "Valor " + v, reads: [], words: [], field: true }));
        if (txt.length) { merged = C.ocrMerge(got); merged.ocr.fieldReads = txt.length; if (onPass) onPass(merged, list.length + ex.length, list.length + ex.length, got.map(x => x.text), got); }
      } catch (e) { PeppeGuard.log("ocr:field", e); }
    }
  }
  // Dia lido mas horário descartado (as passadas não concordaram): relê só o trecho da data/hora e aceita o horário se 2+ leituras do recorte forem iguais
  if (got.length && merged && merged.at && merged.ocr && merged.ocr.timeDropped && !(isCancelled && isCancelled())) {
    const loc = C.ocrLocate(got, merged).find(f => f.key === "at");
    if (loc && loc.box && (runField || im)) {
      try {
        const reads = runField ? await runField(file, loc.box, "at") : await ocrFieldRead(im, loc.box, "at"), cnt = new Map();
        (reads || []).map(C.timeFromRead).filter(Boolean).forEach(v => cnt.set(v, (cnt.get(v) || 0) + 1));
        const srt = [...cnt.entries()].sort((a, b) => b[1] - a[1]), top = srt[0];
        if (top && top[1] >= 2 && (!srt[1] || top[1] > srt[1][1])) { const d = new Date(merged.at), [h, mi] = top[0].split(":").map(Number); d.setHours(h, mi, 0, 0); merged.at = d.toISOString(); merged.ocr.timeDropped = false; merged.ocr.conflicts = merged.ocr.conflicts.filter(x => x !== "time"); merged.ocr.fieldTime = top[1]; if (onPass) onPass(merged, list.length + ex.length, list.length + ex.length, got.map(x => x.text), got); }
      } catch (e) { PeppeGuard.log("ocr:fieldtime", e); }
    }
  }
  return { merged, passes: got, failed, texts: got.map(x => x.text) };
}
