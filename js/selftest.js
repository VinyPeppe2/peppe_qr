/* Leitor QR - Peppe · js/selftest.js
 * Autoteste do aparelho (Ajustes): confere, no próprio celular, o que a festa precisa e diz com honestidade o que está bom, o que merece atenção e o que falhou.
 * Mede internet, servidor da festa, relógio (as vendas levam a hora do aparelho), armazenamento, voz, câmera/HTTPS e a velocidade do leitor de comprovante.
 * Nada sai do aparelho além de um GET /api/health ao servidor da própria festa. Textos só em português (o navegador traduz).
 * Depende de: base.js (el, $, toast, synth, pickVoice, jget), core.js, sync.js (sync, syncOut), ocr.js (ocrEnsure, ocrScanImage, ocrSimd). Script clássico.
 */
"use strict";
PeppeGuard.mod("selftest");

const stState = { rows: [], busy: false };
const ST_ICON = { ok: "✔", warn: "⚠", bad: "✘", info: "•" }, ST_TAG = { ok: "OK", warn: "AVISO", bad: "ERRO", info: "INFO" };
const stMs = ms => ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(1).replace(".", ",") + " s";

async function stFetchHealth() {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 4000), t0 = Date.now();
  try { const r = await fetch("/api/health", { signal: ctl.signal, cache: "no-store", credentials: "same-origin" }); const t1 = Date.now(); if (!r.ok) return { ok: false }; const j = await r.json(); return { ok: !!j.ok, time: j.time, rtt: t1 - t0, t0, t1 }; }
  catch { return { ok: false }; } finally { clearTimeout(tm); }
}
async function stRun() {
  const R = [], add = (level, label, text) => R.push({ level, label, text });
  add("info", "App", "versão " + APP_VERSION + " · " + ((window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone ? "instalado na tela inicial" : "aberto no navegador (instalar na tela inicial é mais seguro para os dados)"));
  add(navigator.onLine === false ? "warn" : "ok", "Internet", navigator.onLine === false ? "o aparelho diz que está sem conexão" : "conectado");
  const h = await stFetchHealth();
  if (h.ok) {
    add(h.rtt > 1500 ? "warn" : "ok", "Servidor da festa", "responde em " + stMs(h.rtt) + (h.rtt > 1500 ? " (lento: a venda funciona, mas o painel atrasa)" : ""));
    const skew = (h.t0 + h.t1) / 2 - Date.parse(h.time), a = Math.abs(skew);
    add(a > 300000 ? "bad" : a > 60000 ? "warn" : "ok", "Relógio", "diferença de " + stMs(a) + " para o servidor" + (a > 60000 ? ": acerte data e hora automáticas no celular, senão as vendas aparecem na hora errada no painel" : ""));
  } else add("info", "Servidor da festa", "não alcançado (normal no modo avulso ou sem internet)");
  if (typeof sync !== "undefined" && sync.user) add(syncOut().length ? "warn" : "ok", "Conta", "entrou como " + (sync.user.name || sync.user.username) + (sync.sectorName ? " · setor " + sync.sectorName : "") + " · " + syncOut().length + " pendente(s) para enviar");
  try { if ("serviceWorker" in navigator) { const reg = await navigator.serviceWorker.getRegistration(); add(reg && reg.active ? "ok" : "warn", "Uso sem internet", reg && reg.active ? "pronto (o app abre sem conexão)" : "ainda não preparado: abra o app uma vez com internet e recarregue"); } else add("bad", "Uso sem internet", "este navegador não guarda o app para uso offline"); } catch { add("warn", "Uso sem internet", "não consegui verificar"); }
  try { localStorage.setItem("peppe-st", "1"); const ok = localStorage.getItem("peppe-st") === "1"; localStorage.removeItem("peppe-st"); add(ok ? "ok" : "bad", "Gravar dados", ok ? "o aparelho guarda vendas e fila" : "NÃO grava dados (aba anônima ou bloqueio): vendas se perdem"); } catch { add("bad", "Gravar dados", "NÃO grava dados (aba anônima ou bloqueio): vendas se perdem"); }
  try {
    if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(), free = (e.quota || 0) - (e.usage || 0); add(free < 50e6 ? "warn" : "ok", "Espaço", free ? Math.round(free / 1e6) + " MB livres para o app" : "não informado"); }
    if (navigator.storage && navigator.storage.persisted) { const p = await navigator.storage.persisted(); add(p ? "ok" : "info", "Proteção dos dados", p ? "protegidos contra limpeza automática" : "o navegador pode limpar dados se faltar espaço no celular; instalar o app ajuda"); }
  } catch { /* sem a API */ }
  add(window.isSecureContext ? "ok" : "bad", "Conexão segura (HTTPS)", window.isSecureContext ? "sim (câmera e app instalado funcionam)" : "NÃO: sem https a câmera e a instalação do app não funcionam; abra pelo endereço do túnel");
  add(navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? "ok" : "warn", "Câmera", navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? "disponível (a permissão é pedida ao usar)" : "indisponível neste navegador" );
  add("info", "Leitor de código de barras nativo", "BarcodeDetector" in window ? "disponível" : "não existe aqui (o app usa o leitor próprio)");
  if (synth) { const v = pickVoice(); add(v ? "ok" : "warn", "Voz", v ? v.name + (/thalita/i.test(v.name) ? " (a preferida)" : "") : "nenhuma voz em português instalada; a florzinha não consegue falar"); } else add("warn", "Voz", "este navegador não tem leitura em voz alta");
  let simd = false; try { simd = typeof ocrSimd === "function" && ocrSimd(); } catch { /* */ }
  add("info", "Aparelho", (navigator.hardwareConcurrency || "?") + " núcleos" + (navigator.deviceMemory ? " · " + navigator.deviceMemory + " GB de memória (aprox.)" : "") + " · tela " + screen.width + "×" + screen.height + " · leitor de comprovante " + (simd ? "rápido (SIMD)" : "modo compatível (mais lento)"));
  return R;
}
// Desenha um comprovante de teste e mede quanto o leitor demora e se acerta o valor
async function stOcr() {
  const cv = document.createElement("canvas"); cv.width = 1000; cv.height = 420; const g = cv.getContext && cv.getContext("2d");
  if (!g) return [{ level: "bad", label: "Leitor de comprovante", text: "este navegador não consegue desenhar a imagem de teste" }];
  g.fillStyle = "#fff"; g.fillRect(0, 0, 1000, 420); g.fillStyle = "#111"; g.font = "bold 54px Arial, sans-serif"; g.fillText("Comprovante de Pix", 60, 90); g.font = "46px Arial, sans-serif";
  g.fillText("Valor: R$ 123,45", 60, 190); g.fillText("Data: 14/06/2026 14:17", 60, 270); g.fillText("Para: IGREJA TESTE", 60, 350);
  const blob = await new Promise(r => cv.toBlob(r, "image/png")); if (!blob) return [{ level: "bad", label: "Leitor de comprovante", text: "não consegui gerar a imagem de teste" }];
  const file = new File([blob], "teste.png", { type: "image/png" }), out = []; let t0 = Date.now();
  try { await ocrEnsure(); } catch (e) { return [{ level: "bad", label: "Leitor de comprovante", text: "não carregou o motor de leitura (" + (e && e.message || "erro") + "); sem ele só dá para digitar o valor" }]; }
  const tLoad = Date.now() - t0; t0 = Date.now(); let res = null;
  try { res = await ocrScanImage(file); } catch (e) { return [{ level: "bad", label: "Leitor de comprovante", text: "falhou ao ler (" + (e && e.message || "erro") + ")" }]; }
  const tRead = Date.now() - t0, got = res && res.merged && res.merged.amount;
  out.push({ level: tLoad > 8000 ? "warn" : "ok", label: "Leitor: carregar", text: stMs(tLoad) + " (só na primeira vez)" });
  out.push({ level: tRead > 20000 ? "warn" : "ok", label: "Leitor: ler uma foto", text: stMs(tRead) + (tRead > 20000 ? " (lento: use boa luz e foto reta)" : "") });
  out.push({ level: got === 123.45 ? "ok" : "bad", label: "Leitor: acerto", text: got === 123.45 ? "leu R$ 123,45 certo na imagem de teste" : got ? "leu R$ " + got + " (ERRADO, o certo era 123,45): me mande este relatório" : "não leu o valor da imagem de teste (limpa): me mande este relatório" });
  return out;
}
function stRender() {
  const box = $("stOut"); box.replaceChildren(); if (!stState.rows.length) { box.append(el("p", { class: "hint", text: "Toque em Rodar autoteste." })); return; }
  stState.rows.forEach(r => box.append(el("div", { class: "loja-row st-" + r.level }, el("span", { text: ST_ICON[r.level] + " " }), el("span", { class: "grow" }, el("b", { text: r.label }), el("br"), el("span", { class: "hint", text: r.text })))));
  const n = k => stState.rows.filter(r => r.level === k).length; box.append(el("p", { class: "hint", text: n("bad") ? n("bad") + " erro(s) e " + n("warn") + " aviso(s): resolva os erros antes da festa." : n("warn") ? n("warn") + " aviso(s): leia e decida; nada impede de usar." : "Tudo certo neste aparelho." }));
}
function stReport() {
  return ["Autoteste · Leitor QR - Peppe v" + APP_VERSION + " · " + new Date().toLocaleString(LANGTAG[lang]), navigator.userAgent.slice(0, 140), ""].concat(stState.rows.map(r => "[" + ST_TAG[r.level] + "] " + r.label + ": " + r.text)).join("\n");
}
async function stBusy(fn, btn) {
  if (stState.busy) return; stState.busy = true; const old = btn.textContent; btn.disabled = true; btn.textContent = "Testando…";
  try { await fn(); } catch (e) { PeppeGuard.log("selftest", e); toast("O autoteste falhou: " + (e && e.message || "erro")); } finally { stState.busy = false; btn.disabled = false; btn.textContent = old; stRender(); }
}
PeppeGuard.step("selftest#1", () => {
  $("stRun").onclick = () => stBusy(async () => { stState.rows = await stRun(); }, $("stRun"));
  $("stOcr").onclick = () => stBusy(async () => { const x = await stOcr(); stState.rows = stState.rows.filter(r => !/^Leitor: /.test(r.label)).concat(x); }, $("stOcr"));
  $("stCopy").onclick = () => { if (!stState.rows.length) { toast("Rode o autoteste primeiro."); return; } copyText(stReport(), "Relatório copiado."); };
  stRender();
});
