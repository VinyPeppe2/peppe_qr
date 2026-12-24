/* Leitor QR - Peppe · js/admin.js
 * Painel do administrador: quando o usuário que entrou é administrador, mostra TUDO o que acontece em todos os setores, ao vivo (SSE).
 * Só lê e soma (C.adminOverview): não altera vendas nem estoque de ninguém.
 * Depende de: base.js, core.js, loja.js (ljBars), sync.js (sync, syncApi). Script clássico: escopo global compartilhado.
 */
"use strict";
PeppeGuard.mod("admin");

const adm = { events: [], sectors: [], users: [], lastSeq: 0, live: false, es: null, timers: [], draw: 0, open: false, on: false };
const admTime = ts => ts ? new Date(ts).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }) : "—";
const admAgo = ts => { if (!ts) return t("ad_never"); const m = Math.floor((Date.now() - Date.parse(ts)) / 60000); return m < 1 ? t("ad_now") : m < 60 ? t("ad_min", { n: m }) : admTime(ts); };

async function admEnter() {
  admStop(); adm.on = true; adm.events = []; adm.lastSeq = 0; $("admOpen").classList.remove("hidden");
  admShow(false); await admLoadAll(); admStream(); tmLoad(); bkLoad();
  adm.timers.push(setInterval(() => { if (adm.on && !adm.live) admPull(); admRender(); }, 20000));
}
function admStop() { adm.on = false; adm.timers.forEach(clearInterval); adm.timers = []; if (adm.es) { try { adm.es.close(); } catch { /* */ } adm.es = null; } adm.live = false; admShow(false); $("admOpen").classList.add("hidden"); $("teamBox").classList.add("hidden"); }
function admShow(v) { adm.open = v; $("admPanel").classList.toggle("hidden", !v); if (v) admRender(); }
async function admLoadAll() {
  const [s, u] = await Promise.all([syncApi("GET", "/api/sectors"), syncApi("GET", "/api/users")]);
  if (s.s === 401 || u.s === 401) { syncSessionLost(); return; }
  if (s.s === 200) adm.sectors = s.j.sectors; if (u.s === 200) adm.users = u.j.users;
  await admPull(); admRender();
}
async function admPull() {
  for (let i = 0; i < 60; i++) {
    const r = await syncApi("GET", "/api/events?since=" + adm.lastSeq + "&limit=500");
    if (r.s === 401) { syncSessionLost(); return; } if (r.s !== 200) { admLive(false); return; }
    admAdd(r.j.events); if (!r.j.more) break;
  }
  admLive(true);
}
function admAdd(list) { let ch = false; for (const e of list) if (e.seq > adm.lastSeq) { adm.events.push(e); adm.lastSeq = e.seq; ch = true; } if (ch) admSoon(); }
function admLive(v) { adm.live = v; const n = $("admLive"); if (n) n.textContent = (v ? "● " : "○ ") + t(v ? "ad_live" : "ad_not_live"); }
function admStream() {
  if (typeof EventSource !== "function") return;
  const es = new EventSource("/api/stream"); adm.es = es;
  es.addEventListener("hello", () => { admLive(true); admPull(); });
  es.addEventListener("ev", e => { try { admAdd([JSON.parse(e.data)]); } catch (err) { PeppeGuard.log("admin:ev", err); } });
  es.onerror = () => { admLive(false); syncCheckSession(); };
}
function admSoon() { clearTimeout(adm.draw); adm.draw = setTimeout(admRender, 300); }

function admText(f) {
  const who = f.user + " · " + f.sector, v = fmtMoney(f.total || 0), m = f.method ? t("lj_m_" + (f.method === "cartao" ? "card" : f.method === "dinheiro" ? "cash" : "pix")) : "";
  return ({ sale: t("ad_f_sale", { v, m, d: f.desc || "" }), sale_void: t("ad_f_void", { v }), stock_in: t("ad_f_in", { q: f.qty, n: f.name }), stock_count: t("ad_f_count", { q: f.qty, n: f.name }), product_set: t("ad_f_prod", { n: f.name }), product_del: t("ad_f_pdel"), charge_paid: t("ad_f_paid"), rodada: t("ad_f_rodada", { v, d: f.desc || "" }), rodada_paga: t("ad_f_rodapaga", { v }), nfe_import: t("ad_f_nfe") }[f.kind] || f.kind) + " — " + who;
}
function admAlertText(a) {
  if (/^(conta_|receber_|caixa_)/.test(a.type)) return C.contasAlertaTexto(a) + " — " + a.sector;
  return ({
    void: t("ad_a_void", { v: fmtMoney(a.total), u: a.user, s: a.sector, h: admTime(a.ts), d: a.desc }), count_short: t("ad_a_count", { q: a.qty, n: a.name, u: a.user, s: a.sector }),
    pix_pending: t("ad_a_pix", { v: fmtMoney(a.total), m: a.minutes, u: a.user, s: a.sector }), stock_neg: t("ad_a_neg", { n: a.name, b: a.balance, s: a.sector }), stock_low: t("ad_a_low", { n: a.name, b: a.balance, s: a.sector }),
  })[a.type] || a.type;
}
function admOverview() { return C.adminOverview(adm.events, adm.sectors.filter(s => s.active !== 0), adm.users, new Date(), $("admPeriod").value); }
async function admResolve(sectorId, c, escolha) {
  const nome = C.conflitoTexto(c).titulo;
  if (!(await uiConfirm((escolha === "proposta" ? "Passar a valer o que " + (c.proposta.por || "a outra pessoa") + " mudou" : "Manter o que já valia") + " em " + nome + "?\n\nOs dois aparelhos vão seguir essa escolha.", { ok: "Confirmar", cancel: "Voltar" }))) return;
  const r = await syncApi("POST", "/api/events", { sector_id: sectorId, events: [{ id: syncRid(), kind: "conflito_resolve", ts: new Date().toISOString(), payload: { conflito: c.id, escolha, rec: c.rec, kind: c.proposta.kind, aplicado: c.proposta.payload, _dev: "adm" } }] });
  if (r.s !== 200 || (r.j.rejected || []).length) { toast("Não consegui gravar a escolha. Tente de novo."); return; } toast("Escolha gravada."); admPull();
}
function admConfRender() {
  const stores = C.adminStores(adm.events), lista = []; Object.keys(stores).forEach(sid => (stores[sid].conflitos || []).forEach(c => lista.push({ sid: Number(sid), c })));
  $("admConfBox").classList.toggle("hidden", !lista.length);
  $("admConf").replaceChildren(...lista.map(({ sid, c }) => { const x = C.conflitoTexto(c), sec = (adm.sectors.find(s => s.id === sid) || {}).name || "setor " + sid; return el("div", { class: "loja-row", style: "flex-wrap:wrap" },
    el("span", { class: "grow" }, el("b", { text: x.titulo + " · " + sec }), el("br"), el("span", { text: "Valendo (" + (c.vigor.por || "?") + "): " + x.vigor }), el("br"), el("span", { text: "Proposto (" + (c.proposta.por || "?") + "): " + x.proposta }), Object.keys(c.votos || {}).length ? el("br") : "", Object.keys(c.votos || {}).length ? el("span", { class: "hint", text: "Votos: " + Object.entries(c.votos).map(([n, v]) => n + " → " + (v === "vigor" ? "manter" : "proposto")).join(" · ") }) : ""),
    el("button", { class: "small primary", type: "button", text: "Manter o que vale", onclick: () => admResolve(sid, c, "vigor") }), el("button", { class: "small", type: "button", text: "Usar o proposto", onclick: () => admResolve(sid, c, "proposta") })); }));
}
function admRender() {
  if (!adm.on || !adm.open) return; admConfRender();
  if (adm.cf && !$("admCf").contains(document.activeElement)) admCfRender();
  const o = admOverview(), T = o.totals;
  const tiles = [[fmtMoney(T.revenue), t("lj_c_revenue")], [fmtMoney(T.pending), t("lj_c_pending")], [String(T.n), t("lj_c_sales")], [String(T.items), t("lj_c_items")], [String(T.voided), t("lj_c_void")], [String(o.alerts.length), t("ad_c_alerts")]];
  $("admCards").replaceChildren(...tiles.map(([b, l]) => el("div", { class: "stat" }, el("b", { text: b }), el("span", { text: l }))));
  $("admSectors").replaceChildren(...(o.sectors.length ? o.sectors : [{ none: 1 }]).map(s => s.none ? el("p", { class: "hint", text: t("ad_no_sectors") }) :
    el("div", { class: "loja-row" }, el("span", { class: "grow", text: s.name + " · " + t("ad_last") + " " + admAgo(s.last) }), el("span", { class: "hint", text: s.sum.n + " " + t("lj_c_sales") + (s.sum.pendingPix ? " · " + t("ad_pix_wait", { n: s.sum.pendingPix }) : "") }), el("b", { text: fmtMoney(s.sum.revenue) }))));
  ljBars($("admChartSec"), o.sectors.map(s => ({ label: s.name, v: s.sum.revenue, text: fmtMoney(s.sum.revenue) })), i => "m" + (i % 3));
  const meth = [["pix", t("lj_m_pix")], ["dinheiro", t("lj_m_cash")], ["cartao", t("lj_m_card")]];
  ljBars($("admChartMethod"), meth.map(([k, label]) => ({ label, v: T.byMethod[k], text: fmtMoney(T.byMethod[k]) })), i => "m" + i);
  ljBars($("admTop"), o.topProducts.map(x => ({ label: x.name, v: x.qty, text: x.qty + " · " + fmtMoney(x.total) })));
  $("admAlerts").replaceChildren(...(o.alerts.length ? o.alerts.slice(0, 30).map(a => el("p", { class: ["void", "stock_neg", "count_short", "conta_atrasada", "receber_atrasada", "caixa_falta"].includes(a.type) ? "loja-neg" : "loja-low", text: admAlertText(a) })) : [el("p", { class: "hint", text: t("ad_no_alerts") })]));
  const ca = o.alerts.filter(a => /^(conta_|receber_|caixa_)/.test(a.type));
  if (ca.length) $("admAlerts").prepend(el("button", { id: "admCopyVenc", class: "small", type: "button", text: "📋 Copiar lembrete dos vencimentos", onclick: async () => { const txt = "Vencimentos e caixa (" + new Date().toLocaleDateString("pt-BR") + "):\n" + ca.map(a => "• " + admAlertText(a)).join("\n"); try { await navigator.clipboard.writeText(txt); toast("Lembrete copiado. Cole no WhatsApp."); } catch { toast("Não consegui copiar neste aparelho."); } } }));
  $("admFeed").replaceChildren(...(o.feed.length ? o.feed.slice(0, 25).map(f => el("div", { class: "loja-row" }, el("span", { class: "hint", text: admTime(f.ts) }), el("span", { class: "grow", text: admText(f) }))) : [el("p", { class: "hint", text: t("ad_no_feed") })]));
  try { admDreRender(); } catch (e) { PeppeGuard.log("adm:dre", e); }
  $("admUsers").replaceChildren(...o.users.filter(u => u.role === "user").map(u => el("div", { class: "loja-row" }, el("span", { class: "grow", text: u.name + (u.sector ? " · " + u.sector : "") + (u.active ? "" : " · " + t("ad_off")) }), el("span", { class: "hint", text: t("ad_last") + " " + admAgo(u.last) }))));
}
function admCsv() {
  const o = admOverview(), rows = [t("ad_csv_head").split(";")].concat(o.sales.map(x => [x.sector, x.user, x.ts, x.desc, x.method, x.total, x.status]));
  downloadBlob(new Blob(["﻿" + C.toCsv(rows)], { type: "text/csv;charset=utf-8" }), "painel-festa-" + stamp() + ".csv");
}
PeppeGuard.step("admin#1", () => {
  $("bkNow").onclick = bkNow; $("bkRefresh").onclick = bkLoad;
  $("admMenuBtn").onclick = e => { e.stopPropagation(); const m = $("admMenu"), on = m.classList.toggle("hidden") === false; $("admMenuBtn").setAttribute("aria-expanded", String(on)); document.querySelectorAll(".net-atual").forEach(x => x.textContent = netPref() || "automático"); };
  $("admMNet").onclick = () => { const b = $("admMNetBox"); const abre = b.classList.toggle("hidden") === false; if (abre) netSeletor(b); };
  $("admMNota").onclick = () => { if (typeof nfceAtalho === "function") nfceAtalho(); }; $("admMApp").onclick = () => netAbre("/"); $("admMEst").onclick = () => netAbre("/estacao.html"); $("admMCopy").onclick = netCopia;
  document.addEventListener("click", e => { const m = $("admMenu"); if (m && !m.classList.contains("hidden") && !m.contains(e.target) && e.target !== $("admMenuBtn")) { m.classList.add("hidden"); $("admMenuBtn").setAttribute("aria-expanded", "false"); } });
  $("admOpen").onclick = () => admShow(true); $("admClose").onclick = () => admShow(false); $("admPeriod").onchange = admRender; $("admCsv").onclick = admCsv;
  document.addEventListener("keydown", e => { if (e.key === "Escape" && adm.open && $("dlgModal").classList.contains("hidden")) admShow(false); });
});

/* ---------- Backups do servidor (baixar, criar, restaurar) ---------- */
const bkDate = iso => { try { return new Date(iso).toLocaleString(LANGTAG[lang], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };
const bkSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
async function bkLoad() {
  const r = await syncApi("GET", "/api/backups"); if (r.s !== 200) { $("bkStatus").textContent = t("bk_err"); return; }
  const list = r.j.backups || [], last = list[0], age = last ? Math.floor((Date.now() - Date.parse(last.at)) / 60000) : Infinity;
  const ck = r.j.check || {}, stale = age > Math.max(45, (r.j.everyMin || 10) * 4);
  $("bkStatus").className = stale || ck.ok === false ? "warn" : "hint";
  $("bkStatus").textContent = (last ? t("bk_last", { a: admAgo(last.at), n: list.length }) + (stale ? " · " + t("bk_old") : "") : t("bk_none")) + (ck.ok === false ? " · " + t("bk_chk_bad", { e: ck.error || "" }) : " · " + t("bk_chk_ok", { m: String(r.j.everyMin || 10), k: String(r.j.keep || 10) }));
  $("bkList").replaceChildren(...list.map(b => el("div", { class: "loja-row" }, el("span", { class: "grow", text: bkDate(b.at) + " · " + bkSize(b.size) }),
    el("button", { class: "small", type: "button", text: "⬇ " + t("bk_dl"), onclick: () => bkDownload(b.name) }),
    el("button", { class: "small danger", type: "button", text: "↩ " + t("bk_restore"), onclick: () => bkRestore(b) }))));
}
async function bkNow() { const r = await syncApi("POST", "/api/backups", {}); toast(t(r.s === 201 ? "bk_made" : "bk_err")); bkLoad(); }
async function bkDownload(name) {
  try {
    const r = await fetch("/api/backups/" + encodeURIComponent(name), { credentials: "same-origin", headers: { "x-peppe": "1" } });
    if (!r.ok) throw new Error(String(r.status)); downloadBlob(await r.blob(), name); toast(t("bk_dl_ok"));
  } catch { toast(t("bk_err")); }
}
async function bkRestore(b) {
  if (!(await uiConfirm(t("bk_confirm", { d: bkDate(b.at) }), { danger: true, ok: t("bk_restore") }))) return;
  const w = await uiPrompt(t("bk_type"), "", { danger: true }); if ((w || "").trim().toUpperCase() !== "RESTAURAR") { toast(t("bk_cancel")); return; }
  const r = await syncApi("POST", "/api/backups/" + encodeURIComponent(b.name) + "/restore", { confirm: b.name });
  if (r.s !== 200) { toast((r.j && r.j.error) || t("bk_err")); return; }
  toast(t("bk_done"));
  if (typeof syncSessionLost === "function") syncSessionLost();               // as sessões foram encerradas: entra de novo
}

/* ---------- Configurações: setores e usuários (só administrador conectado) ---------- */
async function tmLoad() {
  const box = $("teamBox"); box.classList.toggle("hidden", !adm.on); if (!adm.on) return;
  const [s, u] = await Promise.all([syncApi("GET", "/api/sectors"), syncApi("GET", "/api/users")]);
  if (s.s === 200) adm.sectors = s.j.sectors; if (u.s === 200) adm.users = u.j.users; tmRender();
}
async function tmDo(method, path, body, okKey) {
  const r = await syncApi(method, path, body);
  if (r.s === 401) { syncSessionLost(); return false; }
  if (r.s === 0) { toast(t("tm_offline")); return false; }
  if (r.s >= 400) { toast((r.j && r.j.error) || t("tm_error")); return false; }
  if (okKey) toast(t(okKey)); await tmLoad(); admRender(); return true;
}
function tmRender() {
  const secs = adm.sectors, opt = () => secs.filter(x => x.active !== 0).map(x => el("option", { value: String(x.id), text: x.name }));
  $("tmSectors").replaceChildren(...(secs.length ? secs : [null]).map(s => !s ? el("p", { class: "hint", text: t("ad_no_sectors") }) : el("div", { class: "loja-row" },
    el("span", { class: "grow", text: s.name + (s.active === 0 ? " · " + t("ad_off") : "") }),
    el("button", { class: "small", type: "button", text: "✏️", "aria-label": t("tm_rename"), onclick: async () => { const n = ((await uiPrompt(t("tm_rename"), s.name)) || "").trim(); if (n && n !== s.name) tmDo("PUT", "/api/sectors/" + s.id, { name: n }, "tm_saved"); } }),
    el("button", { class: "small", type: "button", text: s.active === 0 ? t("tm_on") : t("tm_off"), onclick: async () => { if (s.active !== 0 && !(await uiConfirm(t("tm_off_ask", { n: s.name }), { danger: true, ok: t("tm_off") }))) return; tmDo("PUT", "/api/sectors/" + s.id, { active: s.active === 0 }, "tm_saved"); } }))));
  const cur = $("tmUSec").value; $("tmUSec").replaceChildren(...opt()); if (cur) $("tmUSec").value = cur;
  $("tmUSec").disabled = $("tmUAdmin").checked;
  $("tmUsers").replaceChildren(...adm.users.map(u => {
    const sel = el("select", { "aria-label": t("tm_sector"), onchange: () => tmDo("PUT", "/api/users/" + u.id, { sector_id: Number(sel.value) }, "tm_saved") }, ...secs.filter(x => x.active !== 0 || x.id === u.sector_id).map(x => el("option", { value: String(x.id), text: x.name })));
    if (u.role === "user" && u.sector_id) sel.value = String(u.sector_id); if (u.role === "admin") sel.classList.add("hidden");
    return el("div", { class: "loja-row" },
      el("span", { class: "grow", text: u.name + " (" + u.username + ")" + (u.role === "admin" ? " · " + t("sy_admin") : "") + (u.active ? "" : " · " + t("ad_off")) + (u.must_change ? " · " + t("tm_must") : "") }), sel,
      el("button", { class: "small", type: "button", text: "🔑", "aria-label": t("tm_pass"), onclick: async () => { const p = ((await uiPrompt(t("tm_pass_ask", { n: u.username }), "", { password: true })) || "").trim(); if (p) tmDo("PUT", "/api/users/" + u.id, { password: p }, "tm_pass_ok"); } }),
      el("button", { class: "small", type: "button", text: u.active ? t("tm_off") : t("tm_on"), onclick: async () => { if (u.active && !(await uiConfirm(t("tm_off_ask", { n: u.name }), { danger: true, ok: t("tm_off") }))) return; tmDo("PUT", "/api/users/" + u.id, { active: !u.active }, "tm_saved"); } }));
  }));
}
PeppeGuard.step("admin#2", () => {
  $("tmSecAdd").onclick = async () => { const n = $("tmSecName").value.trim(); if (!n) return; if (await tmDo("POST", "/api/sectors", { name: n }, "tm_saved")) $("tmSecName").value = ""; };
  $("tmUAdmin").onchange = tmRender;
  $("tmUAdd").onclick = async () => {
    const adminRole = $("tmUAdmin").checked, b = { username: $("tmUName").value.trim(), name: $("tmUFull").value.trim(), password: $("tmUPass").value, role: adminRole ? "admin" : "user", sector_id: adminRole ? null : Number($("tmUSec").value) || null };
    if (await tmDo("POST", "/api/users", b, "tm_u_ok")) ["tmUName", "tmUFull", "tmUPass"].forEach(id => { $(id).value = ""; });
  };
  document.querySelector('[data-page="settings"]').addEventListener("click", () => { if (adm.on) tmLoad(); });
});

/* ---------- Conferência por setor: maquininha (terminal) → setor ---------- */
adm.cf = { machine: null, mName: "", stmt: null, sName: "", map: jget("peppe-termmap", {}), cash: {} };
function admCfRange() { const n = new Date(), day = $("admPeriod").value !== "all"; return day ? [new Date(n.getFullYear(), n.getMonth(), n.getDate()), new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999)] : [null, null]; }
function admCfRender() {
  const cf = adm.cf, secs = adm.sectors.filter(s => s.active !== 0); $("admCfFiles").textContent = t("cf_files", { m: cf.mName || t("cf_none"), s: cf.sName || t("cf_none") });
  const terms = cf.machine ? Object.keys(cf.machine.summary.byTerminal) : [];
  const keep = $("admMap").contains(document.activeElement) ? document.activeElement.id : "";
  $("admMap").replaceChildren(...terms.map((tk, i) => { const sel = el("select", { id: "admMapSel" + i, "aria-label": tk, onchange: () => { if (sel.value) cf.map[tk] = Number(sel.value); else delete cf.map[tk]; jset("peppe-termmap", cf.map); admCfRender(); } }, el("option", { value: "", text: t("ad_no_sector") }), ...secs.map(s => el("option", { value: String(s.id), text: s.name }))); sel.value = cf.map[tk] ? String(cf.map[tk]) : "";
    return el("div", { class: "loja-row" }, el("span", { class: "grow", text: tk }), el("b", { text: fmtMoney(cf.machine.summary.byTerminal[tk]) }), sel); }));
  if (keep && $(keep)) $(keep).focus();
  const [from, to] = admCfRange(), box = $("admCf"); box.replaceChildren();
  if (!cf.machine && !cf.stmt) { box.append(el("p", { class: "hint", text: t("ad_conf_none") })); return; }
  const r = C.reconcileBySector({ events: adm.events, sectors: secs, machine: cf.machine, stmt: cf.stmt, termMap: cf.map, from, to, cash: cf.cash });
  const names = { cartao: t("cf_card"), dinheiro: t("cf_cashl") }, pl = l => pill(l.status === "ok" ? "ok" : l.status === "sem_dado" ? "warn" : "bad", l.status === "ok" ? t("cf_ok") : l.status === "sem_dado" ? t("cf_nodata") : t(l.status === "sobra" ? "cf_over" : "cf_under", { v: fmtMoney(Math.abs(l.diff)) }));
  r.sectors.forEach((x, i) => {
    box.append(el("h4", { text: x.name + (x.terminals.length ? " · " + x.terminals.join(", ") : " · " + t("ad_no_term")) }));
    x.lines.forEach(l => box.append(el("div", { class: "loja-row" }, el("span", { class: "grow" }, el("b", { text: names[l.key] }), el("br"), el("span", { class: "hint", text: t("cf_exp") + " " + fmtMoney(l.expected) + (l.actual === null ? "" : " · " + t("cf_act") + " " + fmtMoney(l.actual)) })), pl(l))));
    const inp = el("input", { type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "R$ 0,00", "aria-label": t("cf_cash") + " " + x.name, value: cf.cashText ? cf.cashText[x.id] || "" : "", oninput: () => { const m = C.moneyMask(inp.value); if (m !== inp.value) inp.value = m; cf.cashText = cf.cashText || {}; cf.cashText[x.id] = inp.value; cf.cash[x.id] = inp.value.trim() ? C.moneyParse(inp.value) : null; clearTimeout(cf.tm); cf.tm = setTimeout(() => { admCfRender(); const n = $("admCashIn" + x.id); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 500); } });
    inp.id = "admCashIn" + x.id; box.append(el("div", { class: "loja-row" }, el("span", { class: "grow hint", text: t("cf_cash") }), inp));
    if (x.rec.alerts.some(a => a.code === "pix_pending")) box.append(el("p", { class: "hint loja-low", text: "• " + t("cf_a_pix_pending", { n: x.rec.sales.pendingPix, v: fmtMoney(x.rec.sales.pending) }) }));
  });
  if (r.unmappedTotal) box.append(el("h4", { text: t("ad_unmapped", { v: fmtMoney(r.unmappedTotal) }) }), ...Object.entries(r.unmapped).map(([k, v]) => el("div", { class: "loja-row" }, el("span", { class: "grow", text: k }), el("b", { text: fmtMoney(v) }))));
  box.append(el("h4", { text: t("ad_pix_all") }), el("div", { class: "loja-row" }, el("span", { class: "grow hint", text: t("cf_exp") + " " + fmtMoney(r.global.expected) + (r.global.actual === null ? "" : " · " + t("cf_act") + " " + fmtMoney(r.global.actual)) }), pl(r.global)));
  box.append(el("p", { class: "hint", text: r.ok ? t("cf_all_ok") : t("cf_diff_hint") }));
}
async function admCfLoad(kind, file) {
  if (!file) return; if (file.size > 5 * 1024 * 1024) { toast(t("st_too_big")); return; }
  let text = ""; try { text = await stmtRead(file); } catch (e) { PeppeGuard.log("admin:cf", e); }
  if (kind === "machine") { const m = C.parseMachineReport(text); if (!m) { toast(t("cf_bad_machine")); return; } adm.cf.machine = m; adm.cf.mName = file.name.slice(0, 40);
    const sug = C.suggestTermMap(Object.keys(m.summary.byTerminal), adm.sectors.filter(s => s.active !== 0)); Object.keys(sug).forEach(k => { if (!adm.cf.map[k]) adm.cf.map[k] = sug[k]; }); jset("peppe-termmap", adm.cf.map); }
  else { const p = C.parseStatement(text); if (!p.entries.length) { toast(t("cf_bad_stmt")); return; } adm.cf.stmt = p.entries; adm.cf.sName = file.name.slice(0, 40); }
  admCfRender();
}
PeppeGuard.step("admin#3", () => {
  $("admMachineBtn").onclick = () => $("admMachineFile").click(); $("admStmtBtn").onclick = () => $("admStmtFile").click();
  [["admMachineFile", "machine"], ["admStmtFile", "stmt"]].forEach(([id, k]) => { $(id).onchange = () => { const f = $(id).files && $(id).files[0]; $(id).value = ""; admCfLoad(k, f); }; });
  $("admPeriod").addEventListener("change", admCfRender);
});


/* ---------- Resultado por setor (gerencial): o mesmo cálculo da aba Resultado, setor a setor, a partir dos eventos que o painel já tem ---------- */
const admDre = { mes: "" };
function admDreRender() {
  const box = $("admDre"); if (!box || typeof dreMeses !== "function") return; const meses = dreMeses(); if (!meses.includes(admDre.mes)) admDre.mes = meses[0];
  const stores = C.adminStores(adm.events), secs = adm.sectors.filter(s => s.active !== 0), [ini, fim] = dreFaixa(admDre.mes), pct = typeof drePctImposto === "function" ? drePctImposto() : 0;
  const sel = el("select", { id: "admDreMes", "aria-label": "Mês" }, ...meses.map(m => el("option", { value: m, text: dreRotuloMes(m) }))); sel.value = admDre.mes; sel.onchange = () => { admDre.mes = sel.value; admDreRender(); };
  const linhas = [], tot = { vendas: 0, lucroBruto: 0, despesas: 0, resultado: 0 }, ralos = [];
  secs.forEach(sc => {
    const st = stores[sc.id] || C.cleanStore(null), r = C.dreGerencial(st, { ini, fim, impostoPct: pct }), K = r.competencia, ra = C.dreRalo(st, { mes: admDre.mes });
    tot.vendas += K.vendas; tot.lucroBruto += K.lucroBruto; tot.despesas += K.despesas; tot.resultado += K.resultado;
    const alertas = ra.filter(x => x.sev === "alerta").length; ra.slice(0, 3).forEach(x => ralos.push({ setor: sc.name, sev: x.sev, texto: x.texto }));
    const mg = K.vendas > 0 ? Math.round(K.lucroBruto / K.vendas * 1000) / 10 : null;
    linhas.push(el("tr", null, el("td", { text: sc.name + (alertas ? " ⚠️" + alertas : "") }), el("td", { class: "num", text: fmtMoney(K.vendas) }), el("td", { class: "num" + (K.lucroBruto < 0 ? " loja-neg" : ""), text: fmtMoney(K.lucroBruto) + (mg === null ? "" : " · " + String(mg).replace(".", ",") + "%") }), el("td", { class: "num", text: fmtMoney(K.despesas) }), el("td", { class: "num" + (K.resultado < 0 ? " loja-neg" : ""), text: fmtMoney(K.resultado) })));
  });
  box.replaceChildren(el("div", { class: "field" }, el("label", { for: "admDreMes", text: "Mês" }), sel));
  if (!secs.length) { box.append(el("p", { class: "hint", text: "Nenhum setor ainda." })); return; }
  linhas.push(el("tr", { class: "dre-forte" }, el("td", { text: "Total" }), el("td", { class: "num", text: fmtMoney(tot.vendas) }), el("td", { class: "num", text: fmtMoney(tot.lucroBruto) }), el("td", { class: "num", text: fmtMoney(tot.despesas) }), el("td", { class: "num" + (tot.resultado < 0 ? " loja-neg" : ""), text: fmtMoney(tot.resultado) })));
  box.append(el("div", { class: "dre-wrap" }, el("table", { id: "admDreTab", class: "dre-tab" }, el("thead", null, el("tr", null, ...["Setor", "Vendas", "Lucro bruto", "Despesas", "Resultado"].map((h, i) => el("th", { text: h, style: i ? "" : "text-align:left" })))), el("tbody", null, ...linhas))));
  if (ralos.length) box.append(el("div", { id: "admDreRalo", class: "card-sub" }, el("b", { text: "🕳️ Onde olhar primeiro" }), ...ralos.slice(0, 8).map(x => el("p", { class: x.sev === "alerta" ? "loja-low" : "hint", text: (x.sev === "alerta" ? "⚠️ " : "💡 ") + x.setor + ": " + x.texto }))));
  box.append(el("p", { class: "hint", id: "admDreAviso", text: "Competência, do jeito gerencial" + (pct ? ", com imposto estimado de " + String(pct).replace(".", ",") + "% só na aba Resultado de cada setor" : "") + ". As contas a pagar e a receber também são de cada setor. Para decidir no dia a dia; a carga tributária real deve ser confirmada com o contador." }));
}
