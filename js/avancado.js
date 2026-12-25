/* Leitor QR - Peppe · js/avancado.js  (v7.12.0)
 * «Modo avançado»: janela com atalhos para recursos extras (cada um com a sua janela e o seu liga/desliga).
 *  1) 📁 Backup em pasta — grava sozinho o backup numa pasta que você escolhe (Edge/Chrome no PC), a cada N min, guarda os K últimos,
 *     e confere cada arquivo gravado (lê de volta e valida) antes de apagar os antigos. O navegador NÃO mostra o caminho completo da pasta:
 *     o app guarda a «permissão» da pasta (no próprio navegador) e mostra o nome dela.
 *  2) 💵 Gaveta e sangria — abertura (troco inicial), sangria (retirada), reforço e contagem; esperado × contado do dia. Liga/desliga.
 * Depende de: base.js, core.js (backupBuild/backupParse), main.js (bkExport p/ baixar manualmente)
 */
"use strict";
PeppeGuard.mod("avancado");

const BF_RE = /^peppe-backup-\d{8}-\d{6}(-\d{3})?\.json$/;
const bf = { dir: null, perm: "", busy: false, lastSig: "", err: "", tm: 0 };
const bfCfg = () => Object.assign({ on: false, everyMin: 10, keep: 10, last: "", name: "" }, settings.bkFolder || {});
const bfSave = o => { settings.bkFolder = Object.assign(bfCfg(), o); saveSettings(); };
const bfSupported = () => typeof window.showDirectoryPicker === "function";

/* guarda a «alça» da pasta no IndexedDB (alças são objetos do navegador, não texto) */
const bfIdb = () => new Promise((ok, no) => { if (!window.indexedDB) return no(new Error("sem idb")); const rq = indexedDB.open("peppe-bkfolder", 1); rq.onupgradeneeded = () => rq.result.createObjectStore("h"); rq.onsuccess = () => ok(rq.result); rq.onerror = () => no(rq.error); });
const bfIdbRun = async (mode, fn) => { const db = await bfIdb(); return new Promise((ok, no) => { const tx = db.transaction("h", mode), rq = fn(tx.objectStore("h")); tx.oncomplete = () => { db.close(); ok(rq && rq.result); }; tx.onerror = () => { db.close(); no(tx.error); }; }); };
const bfStoreHandle = h => bfIdbRun("readwrite", s => s.put(h, "dir")), bfLoadHandle = () => bfIdbRun("readonly", s => s.get("dir")), bfDropHandle = () => bfIdbRun("readwrite", s => s.delete("dir"));

async function bfPerm(ask) {   // "granted" | "prompt" | "denied" | ""
  if (!bf.dir) return ""; try { const o = { mode: "readwrite" }; let p = await bf.dir.queryPermission(o); if (p !== "granted" && ask) p = await bf.dir.requestPermission(o); bf.perm = p; return p; } catch { bf.perm = "denied"; return "denied"; }
}
const bfStamp = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0") + String(d.getSeconds()).padStart(2, "0");
function bfSnapshot() {
  const entries = {}; try { Object.keys(localStorage).forEach(k => { entries[k] = localStorage.getItem(k); }); } catch { /* ok */ }
  const b = C.backupBuild(entries, APP_VERSION); return Object.keys(b.data).length ? b : null;
}
async function bfList(dir) {
  const out = []; for await (const [name, h] of dir.entries()) if (h.kind === "file" && BF_RE.test(name)) out.push(name); return out.sort();
}
/* grava um backup (força = mesmo sem mudança), confere lendo de volta e só então apaga os mais antigos além do limite */
async function bfRun(force, dirOverride) {
  const dir = dirOverride || bf.dir; if (!dir || bf.busy) return { ok: false, why: "busy" }; bf.busy = true;
  try {
    const b = bfSnapshot(); if (!b) return { ok: false, why: "empty" };
    const sig = JSON.stringify(Object.fromEntries(Object.entries(b.data).filter(([k]) => k !== "peppe-settings")));   // o próprio backup mexe nos ajustes (data do último): não conta como mudança
    if (!force && sig === bf.lastSig) return { ok: true, skipped: true };   // nada mudou: não gasta uma das 10 vagas
    const text = JSON.stringify(b), name = "peppe-backup-" + bfStamp(new Date()) + "-" + String(Date.now() % 1000).padStart(3, "0") + ".json";
    const fh = await dir.getFileHandle(name, { create: true }), w = await fh.createWritable(); await w.write(text); await w.close();
    const back = await (await fh.getFile()).text(), chk = C.backupParse(back);
    if (back.length !== text.length || !chk.ok) { try { await dir.removeEntry(name); } catch { /* ok */ } return { ok: false, why: "verify" }; }   // cópia ruim: apaga SÓ ela, mantém as boas
    bf.lastSig = sig; const keep = Math.max(2, Math.min(60, Number(bfCfg().keep) || 10)), all = await bfList(dir);
    for (const old of all.slice(0, Math.max(0, all.length - keep))) { try { await dir.removeEntry(old); } catch { /* ok */ } }
    bfSave({ last: new Date().toISOString() }); settings.lastBackup = new Date().toISOString(); saveSettings(); if (typeof bkRemindCheck === "function") bkRemindCheck();
    return { ok: true, name, kept: Math.min(all.length, keep) };
  } catch (e) { return { ok: false, why: "write", err: String(e && e.message || e).slice(0, 120) }; }
  finally { bf.busy = false; }
}
async function bfTick() {
  const c = bfCfg(); if (!c.on || !bf.dir) return;
  if ((await bfPerm(false)) !== "granted") { bf.err = "perm"; bfRender(); return; }
  const last = Date.parse(c.last || ""); if (Number.isFinite(last) && Date.now() - last < Math.max(1, c.everyMin) * 60000) return;
  const r = await bfRun(false); bf.err = r.ok ? "" : r.why; if (!r.ok && r.why !== "busy" && r.why !== "empty") { toast(t("bf_fail"), 8000); } bfRender();
}
async function bfChoose() {
  if (!bfSupported()) { toast(t("bf_nosupport")); return; }
  try { const h = await window.showDirectoryPicker({ id: "peppe-backup", mode: "readwrite", startIn: "documents" }); bf.dir = h; await bfStoreHandle(h).catch(() => { toast(t("bf_noidb")); }); bfSave({ on: true, name: h.name }); await bfPerm(true);
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* ok */ }
    bf.lastSig = ""; const r = await bfRun(true); toast(r.ok ? t("bf_first_ok", { n: h.name }) : t("bf_fail"), 6000); bf.err = r.ok ? "" : r.why; bfRender(); }
  catch (e) { if (!e || e.name !== "AbortError") toast(t("bf_fail")); }
}
async function bfForget() { if (!(await uiConfirm(t("bf_forget_q"), { ok: t("bf_forget_ok"), cancel: t("cancel") }))) return; bf.dir = null; bf.perm = ""; try { await bfDropHandle(); } catch { /* ok */ } bfSave({ on: false, name: "", last: "" }); bfRender(); }
async function bfNow() { if (!bf.dir) return; if ((await bfPerm(true)) !== "granted") { toast(t("bf_need_perm")); bfRender(); return; } const r = await bfRun(true); bf.err = r.ok ? "" : r.why; toast(r.ok ? t("bf_now_ok", { n: r.name || "" }) : r.why === "empty" ? t("bk_empty") : t("bf_fail"), 6000); bfRender(); }
async function bfRender() {
  const c = bfCfg(), st = $("bfStatus"); if (!st) return;
  $("bfUnsupported").classList.toggle("hidden", bfSupported()); $("bfPick").disabled = !bfSupported();
  const hasDir = !!bf.dir && c.on; $("bfNow").disabled = !hasDir; $("bfForget").disabled = !c.name; $("bfEvery").value = String(c.everyMin); $("bfKeep").value = String(c.keep); $("bfOn").checked = !!c.on; $("bfOn").disabled = !c.name;
  const parts = [];
  if (!c.name) parts.push(t("bf_none"));
  else { parts.push("📁 " + t("bf_folder", { n: c.name })); parts.push(c.last ? t("bf_last", { a: new Date(c.last).toLocaleString(LANGTAG[lang]) }) : t("bf_never")); if (c.on && bf.perm && bf.perm !== "granted") parts.push("⚠ " + t("bf_need_perm")); if (bf.err && bf.err !== "perm") parts.push("⚠ " + t("bf_fail")); }
  st.textContent = parts.join(" · "); st.className = (bf.err || (c.on && bf.perm && bf.perm !== "granted")) ? "warn" : "hint";
  $("bfReauth").classList.toggle("hidden", !(c.on && bf.dir && bf.perm && bf.perm !== "granted"));
  const box = $("bfFiles"); box.replaceChildren();
  if (bf.dir && bf.perm === "granted") { try { const names = (await bfList(bf.dir)).reverse().slice(0, 12); names.forEach(n => box.append(el("div", { class: "hint", text: "• " + n }))); if (!names.length) box.append(el("div", { class: "hint", text: t("bf_nofiles") })); } catch { /* ok */ } }
}
async function bfInit() {
  const c = bfCfg(); if (!c.name || !bfSupported()) { bfRender(); return; }
  try { bf.dir = await bfLoadHandle() || null; } catch { bf.dir = null; }
  if (bf.dir) await bfPerm(false); bfRender(); bfTick();
}
const advOpen = () => { if ($("advTab") && typeof tbOn === "function") $("advTab").checked = tbOn(); $("advModal").classList.remove("hidden"); }, advClose = () => $("advModal").classList.add("hidden");
function bfOpen() { $("bfModal").classList.remove("hidden"); bfPerm(false).then(bfRender); }

PeppeGuard.step("avancado#1", () => {
  const b = $("advOpen"); if (!b) return;
  b.onclick = advOpen; $("advClose").onclick = advClose; $("advBackup").onclick = () => { advClose(); bfOpen(); };
  $("bfClose").onclick = () => $("bfModal").classList.add("hidden");
  $("bfPick").onclick = bfChoose; $("bfNow").onclick = bfNow; $("bfForget").onclick = bfForget; $("bfReauth").onclick = async () => { await bfPerm(true); if (bf.perm === "granted") { bf.err = ""; bfTick(); } bfRender(); };
  $("bfDownload").onclick = () => $("bkExport").click();
  $("bfEvery").onchange = e => { bfSave({ everyMin: Number(e.target.value) || 10 }); }; $("bfKeep").onchange = e => { bfSave({ keep: Number(e.target.value) || 10 }); };
  $("bfOn").onchange = e => { bfSave({ on: e.target.checked }); bfRender(); if (e.target.checked) bfTick(); };
  bf.tm = setInterval(bfTick, 60000); document.addEventListener("visibilitychange", () => { if (!document.hidden) bfTick(); });
  setTimeout(bfInit, 1200);
});

/* ====== 💵 Gaveta e sangria ====== */
let drawerMoves = C.drawerClean(jget("peppe-drawer", []));
const saveDrawer = () => jset("peppe-drawer", drawerMoves), dwOn = () => !!(settings.drawer && settings.drawer.on);
let dwDay = "";
const dwToday = () => C.drawerKey(new Date().toISOString());
function dwCash(key) {   // dinheiro das vendas do dia (cobranças + Loja), já sem o troco devolvido
  const noon = new Date(key + "T12:00:00"), a = new Date(key + "T00:00:00"), b = new Date(a.getTime() + 86400000);
  let v = (C.closingSummary(charges, noon, "day").byMethod.dinheiro) || 0;
  try { v += C.storeSummary(store, a, new Date(b.getTime() - 1), typeof ljReceived === "function" ? ljReceived() : []).byMethod.dinheiro || 0; } catch { /* sem Loja */ }
  return v;
}
function dwRender() {
  const on = dwOn(); $("dwOn").checked = on; $("dwBody").classList.toggle("hidden", !on); $("dwOffNote").classList.toggle("hidden", on);
  if (!on) return;
  if (!dwDay) dwDay = dwToday(); $("dwDate").value = dwDay;
  const d = C.drawerDay(drawerMoves, dwCash(dwDay), dwDay), M = fmtMoney, lab = { open: t("dw_open"), out: t("dw_out"), in: t("dw_in"), count: t("dw_count") };
  const row = (k, v, cls) => el("div", { class: "dw-row" + (cls ? " " + cls : "") }, el("span", { text: k }), el("b", { text: v }));
  $("dwSum").replaceChildren(row(t("dw_open"), M(d.open)), row(t("dw_sales"), "+ " + M(d.sales)), row(t("dw_in"), "+ " + M(d.in)), row(t("dw_out"), "− " + M(d.out)), row(t("dw_expected"), M(d.expected), "tot"),
    row(t("dw_counted"), d.counted === null ? "—" : M(d.counted)), row(t("dw_diff"), d.diff === null ? t("dw_nocount") : (d.diff > 0 ? "+ " : d.diff < 0 ? "− " : "") + M(Math.abs(d.diff)), d.diff === null ? "" : d.diff === 0 ? "ok" : "bad"));
  $("dwList").replaceChildren(...(d.moves.length ? d.moves.map(m => el("div", { class: "dw-mv" }, el("span", { text: new Date(m.ts).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }) + " · " + lab[m.type] + (m.note ? " — " + m.note : "") }), el("b", { text: M(m.amount) }),
    el("button", { type: "button", class: "small", "aria-label": t("dw_del"), text: "✕", onclick: () => dwDel(m) }))) : [el("p", { class: "hint", text: t("dw_empty") })]));
}
function dwAdd(type) {
  const raw = $("dwAmount").value || "", digits = raw.replace(/\D/g, ""), v = digits === "" ? NaN : Number(C.moneyParse(raw) || 0);   // moneyParse devolve texto ("" para zero)
  if (!Number.isFinite(v) || (type !== "count" && v <= 0)) { toast(t("dw_need_amount")); return; }
  const day = dwDay || dwToday(), now = new Date(), ts = day === dwToday() ? now : new Date(day + "T12:00:00");
  const m = { id: "d" + now.getTime().toString(36) + Math.random().toString(36).slice(2, 5), ts: ts.toISOString(), type, amount: v, note: $("dwNote").value };
  drawerMoves = C.drawerClean(drawerMoves.concat(m)); saveDrawer();
  if (typeof auditLog === "function") auditLog("drawer_" + type, null, (fmtMoney(v) + (m.note ? " " + m.note : "")).slice(0, 200));
  $("dwAmount").value = ""; $("dwNote").value = ""; dwRender(); toast(t("dw_saved"), 2500);
}
async function dwDel(m) {
  if (!(await uiConfirm(t("dw_del_q"), { ok: t("dw_del"), cancel: t("cancel") }))) return;
  drawerMoves = drawerMoves.filter(x => x.id !== m.id); saveDrawer(); if (typeof auditLog === "function") auditLog("drawer_del", null, (m.type + " " + fmtMoney(m.amount)).slice(0, 200)); dwRender();
}
function dwText() {
  const d = C.drawerDay(drawerMoves, dwCash(dwDay || dwToday()), dwDay || dwToday()), M = fmtMoney;
  return [t("dw_title") + " " + d.key, t("dw_open") + ": " + M(d.open), t("dw_sales") + ": " + M(d.sales), t("dw_in") + ": " + M(d.in), t("dw_out") + ": " + M(d.out), t("dw_expected") + ": " + M(d.expected), t("dw_counted") + ": " + (d.counted === null ? "—" : M(d.counted)), t("dw_diff") + ": " + (d.diff === null ? "—" : M(d.diff))]
    .concat(d.moves.map(m => "• " + new Date(m.ts).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }) + " " + m.type + " " + M(m.amount) + (m.note ? " — " + m.note : ""))).join("\n");
}
function dwCsv() {
  const key = dwDay || dwToday(), d = C.drawerDay(drawerMoves, dwCash(key), key), q = x => '"' + String(x == null ? "" : x).replace(/"/g, '""') + '"';
  const rows = [["data", "hora", "tipo", "valor", "observacao"]].concat(d.moves.map(m => [key, new Date(m.ts).toTimeString().slice(0, 5), { open: "abertura", out: "sangria", in: "reforco", count: "contagem" }[m.type], m.amount.toFixed(2).replace(".", ","), m.note]))
    .concat([[key, "", "RESUMO esperado", d.expected.toFixed(2).replace(".", ","), "abertura " + d.open + " + vendas " + d.sales + " + reforcos " + d.in + " - sangrias " + d.out], [key, "", "RESUMO contado", d.counted === null ? "" : d.counted.toFixed(2).replace(".", ","), ""], [key, "", "RESUMO diferenca", d.diff === null ? "" : d.diff.toFixed(2).replace(".", ","), ""]]);
  downloadBlob(new Blob(["\ufeff" + rows.map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }), "gaveta-" + key + ".csv");
}
PeppeGuard.step("avancado#2", () => {
  if (!$("dwModal")) return;
  $("advDrawer").disabled = false; $("advDrawer").onclick = () => { $("advModal").classList.add("hidden"); dwDay = dwToday(); dwRender(); $("dwModal").classList.remove("hidden"); };
  $("dwClose").onclick = () => $("dwModal").classList.add("hidden");
  $("dwOn").onchange = e => { settings.drawer = { on: e.target.checked }; saveSettings(); dwRender(); };
  $("dwDate").onchange = e => { dwDay = e.target.value || dwToday(); dwRender(); };
  $("dwAmount").addEventListener("input", e => { e.target.value = C.moneyMask(e.target.value); });
  [["dwBtnOpen", "open"], ["dwBtnOut", "out"], ["dwBtnIn", "in"], ["dwBtnCount", "count"]].forEach(([id, ty]) => { $(id).onclick = () => dwAdd(ty); });
  $("dwCopy").onclick = async () => { try { await navigator.clipboard.writeText(dwText()); toast(t("dw_copied")); } catch { toast(t("dw_copy_fail")); } };
  $("dwCsv").onclick = dwCsv;
});

/* ====== 🔗 Juntar fechamentos ======
 * Cada aparelho/barraca exporta o fechamento do dia (arquivo .json); o principal importa vários e vê um a um + tudo somado.
 * Importar NÃO mexe nas suas vendas: os pacotes ficam numa lista à parte (peppe-merge). Mesmo aparelho + mesmo dia = o mais novo substitui. */
let mgPacks = (() => { const l = jget("peppe-merge", []); return (Array.isArray(l) ? l : []).map(p => { const r = C.closingPackParse(JSON.stringify(p)); return r.ok ? r.pack : null; }).filter(Boolean); })();
const saveMerge = () => { let list = mgPacks; while (list.length > 1 && JSON.stringify(list).length > 3500000) list = list.slice(1); mgPacks = list; jset("peppe-merge", mgPacks); };
let mgDay = "", mgView = "";   // mgView = "" (lista) ou "device" (detalhe de uma barraca)
const mgDevice = () => { if (!settings.deviceId) { settings.deviceId = "a" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); saveSettings(); } return settings.deviceId; };
function mgOwn(key) {   // pacote deste aparelho para o dia (mesma regra de soma do pacote exportado)
  const noon = new Date(key + "T12:00:00"), a = new Date(key + "T00:00:00"), b = new Date(a.getTime() + 86400000), cs = C.closingSummary(charges, noon, "day");
  const by = { pix: cs.byMethod.pix || 0, dinheiro: cs.byMethod.dinheiro || 0, cartao: cs.byMethod.cartao || 0 }, items = new Map(), sales = [];
  charges.forEach(c => {
    if (C.drawerKey(c.ts) !== key || !(Number(c.amount) > 0)) return; const st = c.cancelled ? "cancelado" : c.received ? "recebido" : "pendente", ms = [...new Set((c.parts || []).map(p => p.method))].join("+");
    sales.push({ ts: c.ts, code: c.code || "", amount: c.amount, method: ms, state: st, client: c.client || "" });
    if (!c.cancelled) (c.rodada || []).forEach(r => { const x = items.get(r.label) || { label: r.label, qty: 0, total: 0 }; x.qty += Number(r.qty) || 0; x.total += (Number(r.qty) || 0) * (Number(r.price) || 0); items.set(r.label, x); });
  });
  let extra = 0;
  try { const st = C.storeSummary(store, a, new Date(b.getTime() - 1), typeof ljReceived === "function" ? ljReceived() : []); by.dinheiro += st.byMethod.dinheiro; by.cartao += st.byMethod.cartao; extra = st.byMethod.dinheiro + st.byMethod.cartao;   // o Pix da Loja já está nas cobranças
    st.byProduct.forEach(p => { const x = items.get(p.name) || { label: p.name, qty: 0, total: 0 }; x.qty += p.qty; x.total += p.total; items.set(p.name, x); }); } catch { /* sem Loja */ }
  const cnt = o => ({ n: o.n, total: o.total });
  return C.closingPack({ created: { n: cs.created.n, total: cs.created.total + extra }, received: { n: cs.received.n, total: cs.received.total + extra }, pending: cnt(cs.pending), byMethod: by, items: [...items.values()], sales, drawer: C.drawerDay(drawerMoves, dwCash(key), key) },
    { device: mgDevice(), label: settings.mergeLabel || "", day: key, id: "f" + Date.now().toString(36) });
}
function mgFileName(p) { return "fechamento-" + (p.label || "barraca").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + p.day + ".json"; }
function mgExport(share) {
  if (!(settings.mergeLabel || "").trim()) { toast(t("mg_need_label")); $("mgLabel").focus(); return; }
  const p = mgOwn(mgDay || dwToday()), file = new File([JSON.stringify(p)], mgFileName(p), { type: "application/json" });
  if (share && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: t("mg_title") }).catch(() => {}); return; }
  downloadBlob(file, file.name); toast(t("mg_exported", { n: file.name }), 5000);
}
let mgReport = [];   // resultado arquivo a arquivo da última importação (com o motivo de cada um)
async function mgImport(files) {
  let nw = 0, up = 0, old = 0, bad = 0; mgReport = [];
  const when = iso => { try { return new Date(iso).toLocaleString(LANGTAG[lang]); } catch { return iso; } };
  for (const f of files) {
    const name = String((f && f.name) || "arquivo").slice(0, 60);
    let txt = ""; try { txt = await f.text(); } catch { mgReport.push({ name, ok: false, msg: t("mg_rep_read") }); bad++; continue; }
    const r = C.closingPackParse(txt); if (!r.ok) { bad++; mgReport.push({ name, ok: false, msg: t("mg_rep_" + (["size", "json", "backup", "other"].includes(r.error) ? r.error : "format")) }); continue; }
    const prev = mgPacks.find(p => p.device === r.pack.device && p.day === r.pack.day);
    const s = C.closingStore(mgPacks, r.pack, 40); mgPacks = s.list; mgDay = r.pack.day;
    const who = r.pack.label + " · " + r.pack.day;
    if (s.status === "novo") { nw++; mgReport.push({ name, ok: true, msg: t("mg_rep_new", { w: who }) }); }
    else if (s.status === "atualizado") { up++; mgReport.push({ name, ok: true, msg: t("mg_rep_upd", { w: who, a: when(prev && prev.exportedAt), b: when(r.pack.exportedAt) }) }); }
    else { old++; mgReport.push({ name, ok: false, warn: true, msg: t("mg_rep_old", { w: who, a: when(r.pack.exportedAt), b: when(prev && prev.exportedAt) }) }); }
  }
  saveMerge(); if (typeof auditLog === "function") auditLog("merge_import", null, (nw + " novo(s), " + up + " atualizado(s), " + old + " antigo(s), " + bad + " inválido(s)").slice(0, 200));
  toast(t("mg_imported", { n: String(nw), u: String(up), o: String(old), b: String(bad) }), 8000); mgView = ""; mgRender();
}
function mgReportBox() {
  if (!mgReport.length) return null;
  return el("div", { class: "mg-box", id: "mgReport" }, el("b", { text: t("mg_rep_title") }), ...mgReport.map(r => el("p", { class: "hint", text: (r.ok ? "✅ " : r.warn ? "⏭️ " : "❌ ") + r.name + " — " + r.msg })), el("button", { type: "button", class: "small", text: t("mg_rep_close"), onclick: () => { mgReport = []; mgRender(); } }));
}
const mgM = fmtMoney;
function mgTable(rows, head) { const tb = el("table", { class: "mg-t" }, el("tr", null, ...head.map(h => el("th", { text: h })))); rows.forEach(r => tb.append(el("tr", null, ...r.map(c => el("td", { text: c }))))); return tb; }
function mgSummaryBox(p) {
  const by = p.byMethod, d = p.drawer, box = el("div", { class: "mg-box" });
  box.append(mgTable([[t("mg_created"), String(p.created.n), mgM(p.created.total)], [t("mg_received"), String(p.received.n), mgM(p.received.total)], [t("mg_pending"), String(p.pending.n), mgM(p.pending.total)]], ["", t("mg_n"), t("mg_value")]));
  box.append(mgTable([["Pix", mgM(by.pix)], [t("mg_cash"), mgM(by.dinheiro)], [t("mg_card"), mgM(by.cartao)]], [t("mg_method"), t("mg_value")]));
  if (p.items.length) box.append(mgTable(p.items.slice(0, 15).map(i => [i.label, String(i.qty), mgM(i.total)]), [t("mg_item"), t("mg_qty"), t("mg_value")]));
  const hasDr = d.open || d.out || d.in || d.counted !== null; if (hasDr) box.append(mgTable([[t("dw_open"), mgM(d.open)], [t("dw_out"), mgM(d.out)], [t("dw_expected"), mgM(d.expected)], [t("dw_counted"), d.counted === null ? "—" : mgM(d.counted)], [t("dw_diff"), d.diff === null ? "—" : mgM(d.diff)]], [t("dw_title"), t("mg_value")]));
  return box;
}
function mgRender() {
  if (!$("mgModal")) return; if (!mgDay) mgDay = dwToday(); $("mgDay").value = mgDay; $("mgLabel").value = settings.mergeLabel || "";
  const own = $("mgIncOwn").checked ? [mgOwn(mgDay)] : [], day = mgPacks.filter(p => p.day === mgDay), all = day.concat(own), days = [...new Set(mgPacks.map(p => p.day))].sort().reverse();
  $("mgDays").replaceChildren(...days.map(d => el("button", { type: "button", class: "small" + (d === mgDay ? " primary" : ""), text: d.slice(8, 10) + "/" + d.slice(5, 7), onclick: () => { mgDay = d; mgView = ""; mgRender(); } })));
  const out = $("mgOut"); out.replaceChildren(); { const rb = mgReportBox(); if (rb && !mgView) out.append(rb); }
  if (mgView) {   // detalhe de uma barraca
    const p = mgView === "own" ? mgOwn(mgDay) : mgPacks.find(x => x.device + "|" + x.day === mgView); if (!p) { mgView = ""; mgRender(); return; }
    out.append(el("button", { type: "button", class: "small", text: "← " + t("mg_back"), onclick: () => { mgView = ""; mgRender(); } }), el("h3", { text: p.label + " · " + p.day }), el("p", { class: "hint", text: t("mg_exported_at", { a: new Date(p.exportedAt).toLocaleString(LANGTAG[lang]) }) }), mgSummaryBox(p));
    if (p.sales.length) { const det = el("details", null, el("summary", { text: t("mg_sales", { n: String(p.sales.length) }) })); det.append(mgTable(p.sales.map(x => [new Date(x.ts).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }), x.code, mgM(x.amount), x.method || "—", x.state + (x.client ? " · " + x.client : "")]), [t("mg_time"), t("mg_code"), t("mg_value"), t("mg_method"), t("mg_state")])); out.append(det); }
    return;
  }
  if (!all.length) { out.append(el("p", { class: "hint", text: t("mg_none") })); return; }
  const M = C.closingMerge(all);
  out.append(el("h3", { text: t("mg_all", { n: String(M.sources) }) }), mgSummaryBox(Object.assign({}, M, { drawer: { open: M.drawer.open, out: M.drawer.out, in: M.drawer.in, expected: M.drawer.expected, counted: M.drawer.nCount ? M.drawer.counted : null, diff: M.drawer.nCount ? M.drawer.diff : null } })));
  out.append(el("h3", { text: t("mg_one_by_one") }));
  all.forEach(p => { const isOwn = own.includes(p); out.append(el("div", { class: "mg-src" }, el("div", { class: "mg-src-t" }, el("b", { text: (isOwn ? "📱 " + t("mg_this") + " — " : "") + p.label }), el("span", { class: "hint", text: " · " + mgM(p.received.total) + " " + t("mg_received").toLowerCase() + " · " + mgM(p.pending.total) + " " + t("mg_pending").toLowerCase() })),
    el("div", { class: "actions" }, el("button", { type: "button", class: "small", text: "🔍 " + t("mg_see"), onclick: () => { if (isOwn) { mgView = "own"; } else mgView = p.device + "|" + p.day; mgRender(); } }), isOwn ? null : el("button", { type: "button", class: "small", text: "✕ " + t("mg_remove"), onclick: () => mgRemove(p) })))); });
}
async function mgRemove(p) {
  if (!(await uiConfirm(t("mg_remove_q", { n: p.label }), { ok: t("mg_remove"), cancel: t("cancel") }))) return;
  mgPacks = mgPacks.filter(x => x !== p); saveMerge(); if (typeof auditLog === "function") auditLog("merge_del", null, (p.label + " " + p.day).slice(0, 200)); mgRender();
}
function mgText() {
  const own = $("mgIncOwn").checked ? [mgOwn(mgDay)] : [], all = mgPacks.filter(p => p.day === mgDay).concat(own); if (!all.length) return "";
  const M = C.closingMerge(all), r = p => p.label + ": " + t("mg_received") + " " + mgM(p.received.total) + " · " + t("mg_pending") + " " + mgM(p.pending.total) + " · Pix " + mgM(p.byMethod.pix) + " · " + t("mg_cash") + " " + mgM(p.byMethod.dinheiro) + " · " + t("mg_card") + " " + mgM(p.byMethod.cartao);
  return [t("mg_title") + " " + mgDay, t("mg_all", { n: String(M.sources) }), t("mg_received") + " " + mgM(M.received.total), t("mg_pending") + " " + mgM(M.pending.total), "Pix " + mgM(M.byMethod.pix) + " · " + t("mg_cash") + " " + mgM(M.byMethod.dinheiro) + " · " + t("mg_card") + " " + mgM(M.byMethod.cartao), ""].concat(all.map(r)).join("\n");
}
PeppeGuard.step("avancado#3", () => {
  if (!$("mgModal")) return;
  $("advMerge").disabled = false; $("advMerge").onclick = () => { $("advModal").classList.add("hidden"); mgDay = dwToday(); mgView = ""; mgRender(); $("mgModal").classList.remove("hidden"); };
  $("mgClose").onclick = () => $("mgModal").classList.add("hidden");
  $("mgLabel").onchange = e => { settings.mergeLabel = e.target.value.replace(/\s+/g, " ").trim().slice(0, 40); saveSettings(); };
  $("mgDay").onchange = e => { mgDay = e.target.value || dwToday(); mgView = ""; mgRender(); };
  $("mgExport").onclick = () => mgExport(false); $("mgShare").onclick = () => mgExport(true);
  $("mgImportBtn").onclick = () => $("mgFiles").click(); $("mgFiles").onchange = e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) mgImport(f); };
  $("mgIncOwn").onchange = () => { mgView = ""; mgRender(); };
  $("mgCopy").onclick = async () => { const x = mgText(); if (!x) { toast(t("mg_none")); return; } try { await navigator.clipboard.writeText(x); toast(t("dw_copied")); } catch { toast(t("dw_copy_fail")); } };
});
