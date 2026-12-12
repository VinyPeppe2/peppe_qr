/* Leitor QR - Peppe · js/rascunho.js
 * Rascunho automático da venda em andamento (aba Você › Somar vários).
 * Se o app fechar no meio (internet, travamento, falta de energia), na próxima abertura aparece um aviso:
 * «Continuar» devolve a conta como estava; «Descartar» apaga sem contabilizar nada. Rascunho NÃO é venda.
 * Fica só no aparelho (chave peppe-draft, fora do backup) e vence em 12 h.
 * Depende de: base.js, voce.js, voceclientes.js
 */
"use strict";
PeppeGuard.mod("rascunho");

const DRAFT_KEY = "peppe-draft", DRAFT_MAX_H = 12;
let voceDraftReady = false, voceDraftPending = null;   // só grava depois de decidir o rascunho que sobrou (senão apagaria o antigo)

function voceDraftClean(d) {   // dados lidos do disco são tratados como não confiáveis
  if (!d || typeof d !== "object" || !Number.isFinite(d.ts) || Date.now() - d.ts > DRAFT_MAX_H * 3600e3 || d.ts > Date.now() + 3600e3) return null;
  const cart = (Array.isArray(d.cart) ? d.cart : []).slice(0, 40).map(i => i && typeof i === "object" ? ({
    key: String(i.key || "").slice(0, 40), label: String(i.label || "").slice(0, 60), price: Number.isFinite(Number(i.price)) ? Math.round(Number(i.price) * 100) / 100 : 0,
    qty: Math.max(1, Math.min(99, parseInt(i.qty, 10) || 1)), adj: i.adj === true || undefined, pct: i.adj === true && Number.isFinite(Number(i.pct)) ? Number(i.pct) : (i.adj === true ? null : undefined), base: i.adj === true && typeof i.base === "string" ? i.base.slice(0, 20) : undefined
  }) : null).filter(i => i && i.key && i.label);
  if (!cart.some(i => !i.adj)) return null;
  const man = (Array.isArray(d.man) ? d.man : []).slice(0, 40).map(m => m && m.rule ? ({ of: String(m.of || "").slice(0, 40), rule: { pct: Math.max(0, Math.min(100, Number(m.rule.pct) || 0)), off: Math.max(0, Math.min(9999, Number(m.rule.off) || 0)) } }) : null).filter(m => m && m.of && cart.some(i => i.key === m.of) && (m.rule.pct > 0 || m.rule.off > 0));
  return { ts: d.ts, total: Number.isFinite(Number(d.total)) && Number(d.total) > 0 ? Math.round(Number(d.total) * 100) / 100 : null, man, cart, notes: (Array.isArray(d.notes) ? d.notes : []).slice(0, 8).map(x => String(x).slice(0, 120)), notesWa: d.notesWa === true, wa: String(d.wa || "").replace(/\D/g, "").slice(0, 15), name: String(d.name || "").slice(0, 40) };
}
function voceDraftRead() { try { return voceDraftClean(JSON.parse(localStorage.getItem(DRAFT_KEY) || "null")); } catch { return null; } }
function voceDraftSave() {
  if (!voceDraftReady || voceDraftPending) return;
  try {
    if (!voceCart.length || voceEditing) { localStorage.removeItem(DRAFT_KEY); return; }
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ts: Date.now(), total: voceCartSum(), cart: voceCart.filter(i => !i.promo), man: voceCart.filter(i => i.promo && i.man).map(i => ({ of: i.of, rule: i.rule })), notes: voceNotes, notesWa: voceNotesWa, wa: voceWaDigits, name: voceWaName }));
  } catch { /* sem espaço/bloqueado: a venda segue normal, só sem rascunho */ }
}
function voceDraftTotal(d) {
  if (d.total) return d.total;   // gravado já com promoções/descontos
  const sub = d.cart.reduce((a, i) => a + (i.adj ? 0 : Math.round(i.price * 100) * i.qty), 0);
  return d.cart.reduce((a, i) => a + (i.adj ? (i.pct != null ? Math.round(sub * i.pct / 100) : Math.round(i.price * 100)) : Math.round(i.price * 100) * i.qty), 0) / 100;
}
function voceDraftShow() {
  const box = $("voceDraftBox"), d = voceDraftPending; if (!box) return;
  if (!d) { box.classList.add("hidden"); box.replaceChildren(); return; }
  const n = d.cart.filter(i => !i.adj).reduce((a, i) => a + i.qty, 0), h = new Date(d.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  box.classList.remove("hidden");
  box.replaceChildren(el("span", { class: "grow", text: "🕘 " + t("dr_title", { h, n: String(n), v: fmtMoney(voceDraftTotal(d)) }) }),
    el("button", { type: "button", class: "small primary", id: "voceDraftGo", text: t("dr_cont"), onclick: voceDraftResume }),
    el("button", { type: "button", class: "small", id: "voceDraftDrop", text: t("dr_drop"), onclick: voceDraftDiscard }));
}
function voceDraftResume() {
  const d = voceDraftPending; if (!d) return;
  voceDraftPending = null; voceDraftReady = true;
  voceMode = "cart"; jset("peppe-voce-modo", "cart"); voceCart = d.cart.concat((d.man || []).map(m => ({ key: "promo:" + m.of, label: "", price: 0, qty: 1, promo: true, man: true, of: m.of, rule: m.rule }))); voceUndo = []; voceNotes = d.notes; voceNotesWa = d.notesWa; voceEditing = "";
  if (d.wa && typeof voceWaPick === "function") voceWaPick(d.wa, d.name);
  if (typeof auditLog === "function") auditLog("draft_resume", { id: "" }, d.cart.length + " linhas");
  voceDraftShow(); renderVoce(); toast(t("dr_resumed"));
}
async function voceDraftDiscard() {
  const d = voceDraftPending; if (!d) return;
  if (!(await uiConfirm(t("dr_drop_ask", { v: fmtMoney(voceDraftTotal(d)) }), { ok: t("dr_drop"), danger: true }))) return;
  voceDraftPending = null; voceDraftReady = true; try { localStorage.removeItem(DRAFT_KEY); } catch {}
  if (typeof auditLog === "function") auditLog("draft_drop", { id: "" }, fmtMoney(voceDraftTotal(d)));
  voceDraftShow(); renderVoce();
}
PeppeGuard.step("rascunho#1", () => {
  const _render = renderVoce;
  renderVoce = function () { const r = _render.apply(this, arguments); voceDraftSave(); return r; };   // toda mudança na conta passa por renderVoce
  const d = voceDraftRead();
  if (!d) { try { localStorage.removeItem(DRAFT_KEY); } catch {} voceDraftReady = true; return; }
  if (voceCart.length) { voceDraftReady = true; return; }
  voceDraftPending = d; voceDraftShow();
  if (settings.soloVoce !== true) toast(t("dr_toast"), 7000);   // fora do modo simples o aviso fica na aba Você
});
