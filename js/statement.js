/* Leitor QR - Peppe · js/statement.js
 * Conferir extrato: importa o extrato do banco (CSV ou OFX), acha as ENTRADAS que batem com as cobranças e, se você confirmar,
 * dá baixa com o selo "confirmado no extrato". O arquivo NÃO é guardado nem enviado: ficam só os códigos (hash) das entradas já usadas,
 * para a mesma entrada não baixar duas cobranças.
 * Limite honesto: o extrato é um arquivo que você baixa do banco; o app confere valores e datas, não fala com o banco.
 * Depende de: base.js, core.js, pix.js (charges, renderCharges), audit.js (opcional). Script clássico: escopo global compartilhado.
 */
"use strict";
PeppeGuard.mod("statement");

let stmtUsed = jget("peppe-stmt", []);
if (!Array.isArray(stmtUsed)) stmtUsed = [];
const saveStmt = () => jset("peppe-stmt", stmtUsed.slice(-3000));
let stmtRows = [], stmtCt = [];

async function stmtRead(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); }    // extratos antigos vêm em Latin-1
}
async function stmtStart(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { toast(t("st_too_big")); return; }
  let text = ""; try { text = await stmtRead(file); } catch (e) { PeppeGuard.log("statement:read", e); }
  stmtFromText(text, file.name);
}
/* v7.7.0 · extrato só na MEMÓRIA desta sessão (some ao recarregar; o arquivo nunca é guardado). Serve apenas para DICA na conferência. */
let stmtMem = [];
function stmtHints(r) {   // entradas do extrato com o mesmo valor, no dia da venda ou no seguinte, ainda não usadas
  if (!stmtMem.length || !r || !(r.amount > 0)) return [];
  const cents = Math.round(r.amount * 100), d0 = new Date(r.ts), key = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"), d1 = new Date(d0.getTime() + 86400000);
  const days = [key(d0), key(d1)];
  return stmtMem.filter(e => e.amount > 0 && Math.round(e.amount * 100) === cents && days.includes(e.day) && !stmtUsed.includes(e.id)).slice(0, 2)
    .map(e => t("st_mem_hint", { v: fmtMoney(e.amount), d: e.day.slice(8, 10) + "/" + e.day.slice(5, 7), h: e.time || "" }).replace(/\s+\)/, ")"));
}
function stmtFromText(text, name) {
  const p = C.parseStatement(text);
  if (!p.entries.length) { toast(t("st_none_read")); return; }
  stmtMem = p.entries.slice(0, 2000);
  stmtRows = C.matchStatement(p.entries, charges, stmtUsed).slice(0, 300);
  try { stmtCt = (typeof store !== "undefined" && store.contas && store.contas.length) ? C.matchContas(p.entries, store.contas, stmtUsed, CT().hojeISO(), store.fornecedores).filter(r => r.status !== "used").slice(0, 300) : []; } catch (e) { PeppeGuard.log("statement:contas", e); stmtCt = []; }
  stmtOpen(name || "", p);
}
const stmtCharge = id => charges.find(c => c.id === id);
function stmtOpen(name, p) {
  const total = p.entries.filter(e => e.amount > 0).length, by = s => stmtRows.filter(r => r.status === s).length;
  $("stmtSummary").textContent = t("st_summary", { f: name, n: total, m: by("match") + by("ambiguous"), u: by("used"), x: by("none") });
  const list = $("stmtList"); list.replaceChildren();
  const rows = stmtRows.filter(r => r.status === "match" || r.status === "ambiguous");
  if (!rows.length && !stmtCt.some(r => r.status !== "none")) list.append(el("p", { class: "hint", text: t("st_no_match") }));
  stmtContasRender();
  rows.forEach((r, i) => {
    const e = r.entry, sel = el("select", { "aria-label": t("pr_charge") }), cb = el("input", { type: "checkbox" });
    sel.append(el("option", { value: "", text: t("pr_pick") }));
    r.candidates.forEach(cd => { const c = stmtCharge(cd.chargeId); if (c) sel.append(el("option", { value: c.id, text: (c.client ? c.client + " · " : "") + (c.desc || t("ch_noname")) + " · " + fmtMoney(c.amount) + (cd.warns.length ? " ⚠️" : "") })); });
    if (r.status === "match") { sel.value = r.candidates[0].chargeId; cb.checked = true; }
    r.sel = sel; r.cb = cb;
    const warn = r.candidates.length && r.status === "ambiguous" ? r.candidates[0].warns.map(w => t("st_w_" + w)).join(" ") : "";
    list.append(el("div", { class: "sv-row" }, el("label", { class: "check" }, cb, el("span", null, el("b", { text: fmtMoney(e.amount) }), " ", e.day.split("-").reverse().join("/") + (e.time ? " " + e.time : ""), " · ", e.desc || "—")), sel,
      warn ? el("span", { class: "hint", text: "⚠️ " + warn }) : null, r.status === "ambiguous" ? el("span", { class: "hint", text: t("st_ambiguous") }) : null));
  });
  const none = stmtRows.filter(r => r.status === "none");
  $("stmtNone").replaceChildren(...(none.length ? [el("p", { class: "hint", text: t("st_none_title", { n: none.length }) }), ...none.slice(0, 15).map(r => el("div", { class: "hint", text: fmtMoney(r.entry.amount) + " · " + r.entry.day.split("-").reverse().join("/") + " · " + (r.entry.desc || "—") }))] : []));
  $("stmtModal").classList.remove("hidden"); $("stmtClose").focus();
}
/* Contas: saídas do extrato × contas a pagar (e entradas × contas a receber avulsas). Marca como paga na data do extrato; NÃO mexe no saldo (veja o aviso). */
function stmtContasRender() {
  const box = $("stmtContas"); if (!box) return; box.replaceChildren();
  const rows = stmtCt.filter(r => r.status === "match" || r.status === "ambiguous"), sem = stmtCt.filter(r => r.status === "none" && r.entry.amount < 0);
  if (!rows.length && !sem.length) return;
  box.append(el("h4", { text: "💰 Contas encontradas no extrato" }));
  rows.forEach(r => {
    const e = r.entry, sel = el("select", { "aria-label": "Conta" }), cb = el("input", { type: "checkbox" });
    sel.append(el("option", { value: "", text: "Escolher conta…" }));
    r.candidates.forEach(cd => sel.append(el("option", { value: cd.contaId + "|" + cd.venc, text: (cd.tipo === "pagar" ? "Pagar: " : "Receber: ") + cd.desc + " · venc. " + cd.venc.split("-").reverse().join("/") + " · " + fmtMoney(cd.valor) })));
    if (r.status === "match") { sel.value = r.candidates[0].contaId + "|" + r.candidates[0].venc; cb.checked = true; }
    r.sel = sel; r.cb = cb;
    box.append(el("div", { class: "sv-row" }, el("label", { class: "check" }, cb, el("span", null, el("b", { text: (e.amount < 0 ? "−" : "+") + fmtMoney(Math.abs(e.amount)) }), " ", e.day.split("-").reverse().join("/") + " · " + (e.desc || "—"))), sel, r.status === "ambiguous" ? el("span", { class: "hint", text: "Mais de uma conta com esse valor: confira qual é." }) : null));
  });
  if (sem.length) box.append(el("p", { class: "hint", id: "stmtSemConta", text: sem.length + " saída(s) do extrato sem conta correspondente (ex.: " + fmtMoney(Math.abs(sem[0].entry.amount)) + " · " + (sem[0].entry.desc || "—") + "). Se for despesa, lance em Contas para entrar no fluxo e no DRE." }));
}
function stmtContasApply() {
  const done = new Set(); let n = 0;
  for (const r of stmtCt) {
    if (!r.cb || !r.cb.checked || !r.sel || !r.sel.value || done.has(r.sel.value) || stmtUsed.includes(r.entry.id)) continue;
    const [id, venc] = r.sel.value.split("|"); if (!ctLoad().some(i => i.id === id)) continue;
    done.add(r.sel.value); ctDo("conta_pago", { id, venc, pago: r.entry.day }); stmtUsed.push(r.entry.id); n++;
    if (typeof auditLog === "function") { try { auditLog("statement", { id, amount: Math.abs(r.entry.amount), client: "conta" }, r.entry.day + " " + fmtMoney(Math.abs(r.entry.amount)) + " " + r.entry.id.slice(0, 8)); } catch { /* auditoria opcional */ } }
  }
  return n;
}
function stmtApply() {
  const used = new Set(), now = new Date().toISOString(); let n = 0;
  for (const r of stmtRows) {
    if (!r.cb || !r.cb.checked || !r.sel.value || used.has(r.sel.value)) continue;
    const c = stmtCharge(r.sel.value); if (!c || c.stmtId) continue;
    used.add(c.id);
    const wasReceived = c.received;
    c.stmtId = r.entry.id; c.stmtAt = now; c.dirty = true; C.bankConfirm(c, null, "extrato");
    if (!c.received) { c.received = true; c.receivedAt = r.entry.day + "T" + (r.entry.time || "12:00") + ":00"; try { c.receivedAt = new Date(c.receivedAt).toISOString(); } catch { c.receivedAt = now; } }
    stmtUsed.push(r.entry.id); n++;
    if (typeof auditLog === "function") auditLog("statement", c, r.entry.day + " " + fmtMoney(r.entry.amount) + " " + r.entry.id.slice(0, 8));
    if (!wasReceived && typeof afterReceived === "function") afterReceived(c, "extrato"); else if (typeof cloudReceipt === "function") cloudReceipt(c);
  }
  const nc = stmtContasApply();
  saveStmt(); saveCharges(); renderCharges(); if (typeof renderClosing === "function") renderClosing(); if (nc && typeof renderContas === "function") renderContas();
  toast((n ? t("st_done", { n }) : nc ? "" : t("st_nothing")) + (nc ? (n ? " " : "") + nc + " conta(s) marcada(s) como paga(s) pelo extrato. Atualize o saldo em Contas." : ""));
  $("stmtModal").classList.add("hidden"); stmtRows = []; stmtCt = [];
}
const STMT_SAMPLE = () => {
  const d = new Date(), f = x => String(x.getDate()).padStart(2, "0") + "/" + String(x.getMonth() + 1).padStart(2, "0") + "/" + x.getFullYear();
  return "Extrato de exemplo (demonstração)\nData;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n" + f(d) + ";PIX RECEBIDO ANA SOUZA;0012345;78,60;;1.328,60\n" + f(d) + ";TARIFA;;;-12,50;1.316,10\n" + f(d) + ";PAG BOLETO INTERNET FIBRA;0012401;;-99,00;1.217,10\n" + f(d) + ";PIX ENVIADO GAS E CIA;0012402;;-130,00;1.087,10\n" + f(d) + ";TRANSF PIX RECEBIDA BRUNO LIMA;0012399;120,00;;1.436,10\n" + f(d) + ";PIX RECEBIDO FULANO;0012400;999,99;;2.436,09\n";
};
PeppeGuard.step("statement#1", () => {
  $("stmtBtn").onclick = () => $("stmtFile").click(); if ($("stmtBtn2")) $("stmtBtn2").onclick = () => $("stmtFile").click();
  $("stmtFile").onchange = () => { const f = $("stmtFile").files && $("stmtFile").files[0]; $("stmtFile").value = ""; stmtStart(f); };
  $("stmtConfirm").onclick = stmtApply;
  $("stmtClose").onclick = () => { $("stmtModal").classList.add("hidden"); stmtRows = []; stmtCt = []; };
  $("stmtModal").addEventListener("click", e => { if (e.target === $("stmtModal")) $("stmtClose").click(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("stmtModal").classList.contains("hidden")) $("stmtClose").click(); });
  const demo = typeof DEMO !== "undefined" && DEMO;
  $("stmtSampleBtn").classList.toggle("hidden", !demo);
  $("stmtSampleBtn").onclick = () => stmtFromText(STMT_SAMPLE(), "extrato-exemplo.csv");
});
