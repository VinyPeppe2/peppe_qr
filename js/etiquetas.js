/* Leitor QR - Peppe · js/etiquetas.js  (v7.11.0)
 * Etiquetas A4 com QR + nome do produto (para colar em prateleira, caixa, garrafa…) e leitura delas pelo Leitor:
 * ao ler a etiqueta, o Leitor mostra o produto, o saldo e deixa «Dar baixa de 1» (uma conferência no estoque da Loja).
 * O QR leva só o CÓDIGO do produto (o mesmo da busca/bipador da Loja); produtos sem código ganham um interno «ET-0001».
 * Depende de: base.js, core.js, loja.js, generate.js */
"use strict";
PeppeGuard.mod("etiquetas");

const LB_LAYOUTS = { big: { cols: 2, rows: 7, qr: 30, fs: 13 }, mid: { cols: 3, rows: 8, qr: 24, fs: 11 }, small: { cols: 4, rows: 12, qr: 15, fs: 8 } };
let lbHtmlDoc = "";

function lbEnsureCode(p) {   // dá um código interno único a quem ainda não tem (não mexe em código existente, ex.: EAN)
  if (p.code) return p.code;
  let n = 1, c; const used = new Set(store.products.map(x => x.code));
  do { c = "ET-" + String(n++).padStart(4, "0"); } while (used.has(c));
  p.code = c; return c;
}
function lbQr(text) {   // QR como imagem (data URL); vazio se o navegador não conseguir desenhar
  try { const h = document.createElement("div"); makeQr(text, h, 220, "M", "#000000", "#ffffff"); const cv = h.querySelector("canvas"); return cv ? cv.toDataURL("image/png") : ((h.querySelector("img") || {}).src || ""); } catch { return ""; }
}
const lbEsc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function lbBuild(items, layoutKey, showPrice, qrOf) {   // items: [{name, code, price}] (já com as cópias); devolve o HTML A4 para imprimir
  const L = LB_LAYOUTS[layoutKey] || LB_LAYOUT_DEFAULT, per = L.cols * L.rows, pages = [];
  for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per));
  const cell = it => '<div class="lb"><img class="q" src="' + lbEsc(qrOf(it.code)) + '" alt=""><div class="t"><b>' + lbEsc(it.name) + "</b>" + (showPrice && it.price > 0 ? "<span>" + lbEsc(fmtMoney(it.price)) + "</span>" : "") + "<small>" + lbEsc(it.code) + "</small></div></div>";
  const css = "@page{size:A4;margin:8mm}*{box-sizing:border-box}body{margin:0;font:" + L.fs + "px/1.15 system-ui,Segoe UI,Arial,sans-serif;color:#000}.pg{display:grid;grid-template-columns:repeat(" + L.cols + ",1fr);grid-auto-rows:calc((297mm - 16mm - 1px) / " + L.rows + ");page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}" +
    ".lb{display:flex;align-items:center;gap:2.5mm;padding:2mm 3mm;border:.2mm dashed #999;overflow:hidden}.lb .q{width:" + L.qr + "mm;height:" + L.qr + "mm;flex:none}.lb .t{display:flex;flex-direction:column;min-width:0}.lb b{font-size:1.15em;word-break:break-word;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.lb span{font-weight:700}.lb small{font-family:ui-monospace,Consolas,monospace;opacity:.75}";
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas</title><style>' + css + "</style></head><body>" + pages.map(pg => '<div class="pg">' + pg.map(cell).join("") + "</div>").join("") + "</body></html>";
}
const LB_LAYOUT_DEFAULT = LB_LAYOUTS.mid;

function lbRender() {
  const box = $("lbList"); box.replaceChildren(...store.products.map(p => el("label", { class: "check lb-row" }, el("input", { type: "checkbox", "data-pid": p.id, checked: "checked" }), el("span", { text: p.name + (p.code ? " · " + p.code : " · " + t("lb_newcode")) }))));
  lbCount();
}
function lbPicked() { return [...$("lbList").querySelectorAll("input[data-pid]:checked")].map(i => store.products.find(p => p.id === i.dataset.pid)).filter(Boolean); }
function lbCount() { const n = lbPicked().length * Math.max(1, Math.min(24, Number($("lbCopies").value) || 1)), L = LB_LAYOUTS[$("lbLayout").value] || LB_LAYOUT_DEFAULT; $("lbInfo").textContent = t("lb_info", { n: String(n), p: String(Math.max(1, Math.ceil(n / (L.cols * L.rows)))) }); }
function lbOpen() { if (!store.products.length) { toast(t("lb_none")); return; } lbRender(); $("lbPrev").classList.add("hidden"); $("lbPrint").disabled = true; $("lbDl").disabled = true; $("lbModal").classList.remove("hidden"); $("lbGo").focus(); }
function lbClose() { $("lbModal").classList.add("hidden"); $("lbFrame").srcdoc = ""; lbHtmlDoc = ""; }
function lbGo() {
  const ps = lbPicked(); if (!ps.length) { toast(t("lb_pick")); return; }
  const copies = Math.max(1, Math.min(24, Number($("lbCopies").value) || 1)); let fresh = 0;
  ps.forEach(p => { if (!p.code) { lbEnsureCode(p); fresh++; } });
  if (fresh) { saveStore(); ps.forEach(p => { if (typeof emit === "function") emit("product_set", { product: p }); }); }   // o código novo vai junto na sincronização
  const items = ps.flatMap(p => Array.from({ length: copies }, () => ({ name: p.name, code: p.code, price: p.price })));
  const cache = {}; lbHtmlDoc = lbBuild(items, $("lbLayout").value, $("lbPrice").checked, c => cache[c] || (cache[c] = lbQr(c)));
  $("lbFrame").srcdoc = lbHtmlDoc; $("lbPrev").classList.remove("hidden"); $("lbPrint").disabled = false; $("lbDl").disabled = false;
  if (fresh) { toast(t("lb_codes_made", { n: String(fresh) }), 6000); lbRender(); }
}
function lbPrint() { const fr = $("lbFrame"); try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { toast(t("lb_print_fail")); } }
function lbDownload() { downloadBlob(new Blob([lbHtmlDoc], { type: "text/html;charset=utf-8" }), "etiquetas-peppe.html"); }

/* ---- Leitor: ao ler uma etiqueta (ou o EAN de um produto cadastrado) mostra o produto, o saldo e «Dar baixa de 1» ---- */
function lbFind(text) {
  const raw = String(text || "").trim(); if (!raw || typeof store === "undefined") return null;
  const key = raw.toLowerCase(); return store.products.find(p => p.code && p.code.toLowerCase() === key) || null;
}
function lbScanCard(text) {
  const box = $("storeHit"); if (!box) return; box.replaceChildren();
  const p = lbFind(text); if (!p) return;
  const bal = () => C.storeBalances(store)[p.id];
  const line = el("p", { class: "hint" }), draw = () => { line.textContent = t("lb_stock", { n: String(bal()) }) + (p.min > 0 && bal() <= p.min ? " · ⚠ " + t("lb_low") : ""); };
  const move = d => { if (d < 0 && bal() <= 0) { toast(t("lb_zero", { n: p.name }), 5000); return; } const rc = C.storeCount(store, p.id, bal() + d, new Date()); if (rc === null) { toast(t("lj_qty_bad")); return; } saveStore(); if (rc.move && typeof emit === "function") emit("stock_count", { move: rc.move }); if (typeof auditLog === "function") { /* só a Loja audita vendas; aqui o movimento já fica no extrato do estoque */ } draw(); toast(d < 0 ? t("lb_took", { n: p.name }) : t("lb_undone", { n: p.name }), 4000); if (typeof lojaRender === "function") lojaRender(); };
  box.append(el("div", { class: "info-box product" }, el("div", null, el("h3", { text: "📦 " + p.name }), line,
    el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "➖ " + t("lb_take"), onclick: () => move(-1) }), el("button", { type: "button", class: "small", text: "↩ " + t("lb_undo"), onclick: () => move(1) })))));
  draw(); try { say(t("lb_say", { n: p.name, s: String(bal()) }), { queue: true }); } catch { /* ok */ }
}

PeppeGuard.step("etiquetas#1", () => {
  const b = $("lbOpenBtn"); if (!b) return;
  b.onclick = lbOpen; $("lbClose").onclick = lbClose; $("lbGo").onclick = lbGo; $("lbPrint").onclick = lbPrint; $("lbDl").onclick = lbDownload;
  ["lbCopies", "lbLayout"].forEach(id => $(id).addEventListener("input", lbCount)); $("lbList").addEventListener("change", lbCount);
  $("lbAll").onclick = () => { $("lbList").querySelectorAll("input[data-pid]").forEach(i => { i.checked = true; }); lbCount(); }; $("lbNone").onclick = () => { $("lbList").querySelectorAll("input[data-pid]").forEach(i => { i.checked = false; }); lbCount(); };
});
