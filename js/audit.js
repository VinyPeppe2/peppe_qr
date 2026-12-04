/* Leitor QR - Peppe · js/audit.js
 * Histórico de auditoria: registros encadeados por hash (cada um guarda o hash do anterior), guardados neste aparelho.
 * Se alguém editar ou apagar um registro do meio, "Conferir integridade" mostra onde quebrou.
 * Limite honesto: quem controla o aparelho pode refazer a cadeia inteira; o selo do servidor (recibo assinado) ancora o estado.
 * Depende de: base.js, core.js. Script clássico: compartilha o escopo global com os demais módulos.
 */
"use strict";
PeppeGuard.mod("audit");

let auditStore = jget("peppe-audit", { base: "", list: [] });
if (!auditStore || !Array.isArray(auditStore.list)) auditStore = { base: "", list: [] };
const saveAudit = () => jset("peppe-audit", auditStore);
function auditLog(type, c, d) {
  try { C.auditAppend(auditStore, type, c ? c.id : "", d || ""); saveAudit(); if (typeof renderAudit === "function") renderAudit(); } catch (e) { PeppeGuard.log("audit", e); }
}
// Recebimento confirmado (qualquer caminho): registra e pede o recibo assinado ao servidor, se houver conta
function afterReceived(c, why) {
  auditLog("received", c, (why || "") + " " + fmtMoney(c.amount));
  if (typeof cloudReceipt === "function") cloudReceipt(c);
}
function renderAudit() {
  const box = $("auditList"); if (!box) return;
  $("auditSummary").textContent = auditStore.list.length ? t("au_title_n", { n: auditStore.list.length }) : t("au_title");
  box.replaceChildren();
  const last = auditStore.list.slice(-40).reverse();
  if (!last.length) { box.append(el("p", { class: "hint", text: t("au_empty") })); return; }
  last.forEach(e => {
    const c = typeof charges !== "undefined" ? charges.find(x => x.id === e.id) : null;
    box.append(el("div", { class: "sv-row" }, el("span", null, el("b", { text: "#" + e.n + " " + t("au_" + e.type) }), " ", el("span", { class: "hint", text: fmtDateTime(e.ts) + (c ? " · " + (c.client || c.desc || "") : "") + (e.d ? " · " + e.d : "") }))));
  });
}
PeppeGuard.step("audit#1", () => {
  $("auditVerify").onclick = () => {
    const r = C.auditVerify(auditStore);
    $("auditResult").textContent = r.ok ? t("au_ok", { n: r.count }) : t("au_broken", { n: r.brokenAt });
    $("auditResult").className = "hint " + (r.ok ? "ok" : "bad");
  };
  $("auditExport").onclick = () => downloadBlob(new Blob([JSON.stringify({ app: "Leitor QR - Peppe", exportedAt: new Date().toISOString(), head: C.auditHead(auditStore), audit: auditStore }, null, 1)], { type: "application/json" }), "auditoria-leitor-qr-peppe-" + stamp() + ".json");
  renderAudit();
});

const auditVerifyNow = () => C.auditVerify(auditStore);
