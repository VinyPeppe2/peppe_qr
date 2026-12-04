/* Leitor QR - Peppe · js/cloud.js
 * Conta na nuvem (opcional): login, sincronização das cobranças, link rastreado e sino de avisos.
 * Depende de: base.js, pix.js (charges, saveCharges, renderCharges)
 * Script clássico: compartilha o escopo global com os demais módulos (carregados em ordem pelo index.html).
 * Sem conta, nada sai do aparelho; se este módulo faltar, o app funciona normalmente (só sem nuvem).
 */
"use strict";
PeppeGuard.mod("cloud");

/* Endereço padrão da sua API (Cloudflare Worker). Pode deixar vazio e digitar em Ajustes > Conta. */
const CLOUD_API_DEFAULT = "";

let cloud = jget("peppe-cloud", {});
PeppeGuard.step("cloud#0", () => {
  if (!cloud || typeof cloud !== "object" || Array.isArray(cloud)) cloud = {};
  cloud = { api: String(cloud.api || CLOUD_API_DEFAULT || ""), token: String(cloud.token || ""), email: String(cloud.email || ""), hook: String(cloud.hook || ""), lastEvent: Number(cloud.lastEvent) || 0, pendingDel: Array.isArray(cloud.pendingDel) ? cloud.pendingDel.slice(0, 200) : [] };
});
const saveCloud = () => jset("peppe-cloud", cloud);
const cloudOn = () => !!(cloud && cloud.api && cloud.token);
const cleanApi = u => { try { const x = new URL(String(u).trim()); return (x.protocol === "https:" || x.hostname === "localhost" || x.hostname === "127.0.0.1") ? x.origin : ""; } catch { return ""; } };

class CloudError extends Error { constructor(code) { super(code); this.code = code; } }
async function cloudFetch(path, opts) {
  opts = opts || {};
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  let r;
  try {
    r = await fetch(cloud.api + path, {
      method: opts.method || "GET", signal: ctl.signal,
      headers: Object.assign({}, cloud.token && !opts.anon ? { Authorization: "Bearer " + cloud.token } : {}, opts.body ? { "Content-Type": "application/json" } : {}),
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
  } catch { throw new CloudError("network"); } finally { clearTimeout(timer); }
  let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
  if (r.status === 401 && !opts.anon) { cloud.token = ""; saveCloud(); renderAccount(); throw new CloudError("unauthorized"); }
  if (!r.ok) throw new CloudError((j && j.error) || "other");
  return j || {};
}
const cloudErrText = e => t("acc_err_" + ((e && e.code) || "other")) !== "acc_err_" + ((e && e.code) || "other") ? t("acc_err_" + e.code) : t("acc_err_other");

/* ---------- conta ---------- */
function renderAccount() {
  const on = cloudOn();
  $("accForm").classList.toggle("hidden", on);
  $("accIn").classList.toggle("hidden", !on);
  $("accStatus").textContent = on ? t("acc_on", { email: cloud.email }) : t("acc_off");
  $("accHook").textContent = on ? cloud.hook || "…" : "";
  $("bellBtn").classList.toggle("hidden", !on);
  if (!on) { $("accApi").value = cloud.api || ""; $("bellCount").classList.add("hidden"); }
  $("accPrivacy").href = cloud.api ? cloud.api + "/privacidade" : "#";
  saveSwConfig();
  if (on) refreshPushStatus();
}
/* Guarda endereço/token para o service worker conseguir buscar o aviso quando chega um push (app fechado). */
async function saveSwConfig() {
  if (typeof DEMO !== "undefined" && DEMO) return;      // demonstração nunca mexe na configuração real de notificações
  try {
    if (!("caches" in window)) return;
    const cache = await caches.open("peppe-auth");
    if (!cloudOn()) { await cache.delete("/__cfg"); return; }
    let old = {}; try { const r = await cache.match("/__cfg"); if (r) old = await r.json(); } catch { /* sem config anterior */ }
    await cache.put("/__cfg", new Response(JSON.stringify({ api: cloud.api, token: cloud.token, lang, seen: Math.max(old.seen || 0, cloud.lastEvent || 0) })));
  } catch { /* o push só mostra o aviso genérico */ }
}
function showRecovery(code) {
  if (!code) return;
  $("accRecCode").textContent = code; $("accRecovery").classList.remove("hidden");
  $("accRecovery").scrollIntoView({ block: "center" });
}
async function finishLogin(r, recovery) {
  cloud.token = r.token; cloud.email = r.email; cloud.lastEvent = 0; cloud.pendingDel = [];
  saveCloud();
  try { const me = await cloudFetch("/api/me"); cloud.hook = me.webhook || ""; saveCloud(); } catch { /* o endereço do webhook aparece depois */ }
  renderAccount(); startCloudPoll(); toast(t("acc_hello"));
  if (recovery) showRecovery(recovery);
  await cloudSyncAll(true);
}
async function accountAuth(mode) {
  const api = cleanApi($("accApi").value), email = $("accEmail").value.trim(), password = $("accPass").value;
  if (!api || !email || !password) { toast(t("acc_fill")); return; }
  cloud.api = api;
  try {
    const r = await cloudFetch("/api/" + mode, { method: "POST", body: { email, password }, anon: true });
    $("accPass").value = "";
    await finishLogin(r, r.recovery);
  } catch (e) { toast(cloudErrText(e)); }
}
async function accountRecover() {
  const api = cleanApi($("accApi").value), email = $("accEmail").value.trim(), recovery = $("accRecIn").value.trim(), password = $("accNewPass").value;
  if (!api || !email || !recovery || !password) { toast(t("acc_fill")); return; }
  cloud.api = api;
  try {
    const r = await cloudFetch("/api/recover", { method: "POST", body: { email, recovery, password }, anon: true });
    $("accRecIn").value = ""; $("accNewPass").value = ""; $("accRecoverBox").classList.add("hidden");
    await finishLogin(r, r.recovery); toast(t("acc_recovered"), 5000);
  } catch (e) { toast(cloudErrText(e)); }
}
/* ---- pareamento por QR (como o WhatsApp Web) ---- */
let pairTimer = null;
function stopPair() { clearInterval(pairTimer); pairTimer = null; }
async function pairStart() {
  const api = cleanApi($("accApi").value);
  if (!api) { toast(t("acc_fill")); return; }
  cloud.api = api; stopPair();
  try {
    const r = await cloudFetch("/api/pair/start", { method: "POST", anon: true });
    $("accPairBox").classList.remove("hidden"); $("accPairCode").textContent = r.code; $("accPairStatus").textContent = t("acc_pair_wait");
    try { makeQr("PEPPE-PAIR1|" + api + "|" + r.code, $("accPairQr"), 180, "M", "#000000", "#ffffff"); } catch { $("accPairQr").replaceChildren(); }
    const until = Date.now() + (r.expiresIn || 180) * 1000;
    pairTimer = setInterval(async () => {
      try {
        const p = await cloudFetch("/api/pair/poll", { method: "POST", body: { code: r.code, secret: r.secret }, anon: true });
        if (p.status === "ok") { stopPair(); $("accPairBox").classList.add("hidden"); await finishLogin(p); toast(t("acc_pair_done")); }
        else if (p.status === "expired" || Date.now() > until) { stopPair(); $("accPairStatus").textContent = t("acc_pair_expired"); }
      } catch (e) { if (Date.now() > until || (e && e.code === "pair_invalid")) { stopPair(); $("accPairStatus").textContent = t("acc_pair_expired"); } }
    }, 2000);
  } catch (e) { toast(cloudErrText(e)); }
}
async function cloudPairApprove(code) {
  if (!cloudOn()) { toast(t("acc_pair_need_login")); return false; }
  try { await cloudFetch("/api/pair/approve", { method: "POST", body: { code } }); toast(t("acc_pair_approved"), 4000); return true; }
  catch (e) { toast(e && e.code === "pair_invalid" ? t("acc_pair_invalid") : cloudErrText(e)); return false; }
}
// chamado pelo leitor: se o QR lido é um pareamento, trata aqui e devolve true
function cloudPairHandle(text) {
  const m = /^PEPPE-PAIR1\|[^|]+\|([A-Z0-9]{10})$/.exec(String(text || "").trim());
  if (!m) return false;
  cloudPairApprove(m[1]);
  return true;
}
async function accountLogout() {
  try { await cloudFetch("/api/logout", { method: "POST" }); } catch { /* sai mesmo assim */ }
  try { await pushDisable(true); } catch { /* segue */ }
  cloud.token = ""; cloud.hook = ""; cloud.pendingDel = []; saveCloud(); stopCloudPoll(); renderAccount(); toast(t("acc_bye"));
}

/* ---------- sincronização das cobranças ---------- */
const serverFields = c => { const o = Object.assign({}, c); delete o.link; delete o.opens; delete o.firstOpenAt; delete o.bankPaid; delete o.dirty; delete o.proofIds; delete o.proofLevel; delete o.stmtId; delete o.stmtAt; delete o.receiptCode; delete o.receiptUrl; delete o.receiptAt; delete o.receiptPending;
  // Modo mínimo (padrão): nome e celular do cliente e a chave Pix ficam só neste aparelho
  if (!settings.cloudFull) { delete o.phone; delete o.client; delete o.key; }
  const biz = settings.biz || {}; if (biz.name) o.biz = String(biz.name).slice(0, 60); if (biz.phone) o.bizPhone = String(biz.phone).slice(0, 20);
  return o; };
async function cloudPush(c) {
  if (!cloudOn()) return null;
  try {
    const r = await cloudFetch("/api/charges/" + encodeURIComponent(c.id), { method: "PUT", body: serverFields(c) });
    c.link = r.link; c.opens = r.opens; c.firstOpenAt = r.firstOpenAt; c.bankPaid = !!r.paid; c.dirty = false;
    if (r.paid && !c.received) { c.received = true; c.receivedAt = r.charge.receivedAt || new Date().toISOString(); }
    saveCharges();
    return r;
  } catch (e) { c.dirty = true; saveCharges(); if (!e || e.code !== "network") PeppeGuard.log("cloud:push", e); return null; }   // fica na fila: tenta de novo no próximo ciclo
}
async function cloudEnsureLink(c) { if (cloudOn() && !c.link) await cloudPush(c); }
function cloudDelete(c) {
  if (!cloudOn()) return;
  cloudFetch("/api/charges/" + encodeURIComponent(c.id), { method: "DELETE" }).catch(() => { if (!cloud.pendingDel.includes(c.id)) { cloud.pendingDel.push(c.id); saveCloud(); } });
}
// Fila: reenvia o que ficou pendente (sem internet, API fora do ar) a cada ciclo
// Recibo assinado pelo servidor (só com conta). Sem conexão, fica pendente e é refeito no próximo ciclo.
let receiptWarned = false;
async function cloudReceipt(c) {
  if (!cloudOn() || !c || !c.received) return null;
  const pr = typeof proofs !== "undefined" ? proofs.find(p => p.chargeId === c.id) : null, biz = settings.biz || {}, cnpj = String(biz.doc || "").replace(/\D/g, "").length === 14 ? biz.doc : "";
  const body = { chargeId: c.id, amount: c.amount, desc: c.desc || "", biz: biz.name || "", bizDoc: cnpj, level: c.stmtId ? "extrato" : pr ? pr.level : "manual", confirmedAt: c.receivedAt || new Date().toISOString(), e2e: (pr && pr.e2e) || "", proofHash: (pr && pr.hash) || "", auditHead: typeof auditStore !== "undefined" ? C.auditHead(auditStore) : "" };
  try {
    const r = await cloudFetch("/api/receipts", { method: "POST", body });
    c.receiptCode = r.code; c.receiptUrl = r.url; c.receiptAt = r.issuedAt; c.receiptPending = false; saveCharges();
    if (!r.existing && typeof auditLog === "function") auditLog("sealed", c, r.code);
    if (typeof renderCharges === "function") renderCharges();
    return r;
  } catch (e) {
    if (e.code === "network") { c.receiptPending = true; saveCharges(); return null; }
    if (e.code === "receipts_not_configured") { c.receiptPending = false; if (!receiptWarned) { receiptWarned = true; toast(t("rc_not_configured")); } return null; }
    PeppeGuard.log("cloud:receipt", e); return null;
  }
}
async function cloudFlush() {
  if (!cloudOn()) return;
  if (!Array.isArray(cloud.pendingDel)) cloud.pendingDel = [];
  for (const id of cloud.pendingDel.slice(0, 20)) {
    try { await cloudFetch("/api/charges/" + encodeURIComponent(id), { method: "DELETE" }); cloud.pendingDel = cloud.pendingDel.filter(x => x !== id); saveCloud(); } catch (e) { if (e.code === "network") break; }
  }
  const local = new Set(charges.map(c => c.id));
  cloud.pendingDel = cloud.pendingDel.filter(id => !local.has(id));
  for (const c of charges.filter(x => x.dirty || !x.link).slice(0, 30)) { const r = await cloudPush(c); if (!r && !cloudOn()) break; }
  for (const c of charges.filter(x => x.received && x.receiptPending).slice(0, 5)) await cloudReceipt(c);
}

let cloudBusy = false;
async function cloudSyncAll(pushMissing) {
  if (!cloudOn() || cloudBusy) return;
  cloudBusy = true;
  try {
    await cloudFlush();
    const r = await cloudFetch("/api/charges"), byId = new Map(charges.map(c => [c.id, c]));
    let changed = false, paidNow = 0;
    (r.charges || []).forEach(v => {
      const loc = byId.get(v.charge.id);
      if (loc && loc.dirty) return;                  // o que está pendente neste aparelho vale mais até ser enviado
      if (cloud.pendingDel.includes(v.charge.id)) return;
      if (loc) {
        if (loc.link !== v.link || loc.opens !== v.opens || loc.bankPaid !== v.paid) { loc.link = v.link; loc.opens = v.opens; loc.firstOpenAt = v.firstOpenAt; loc.bankPaid = v.paid; changed = true; }
        if (v.paid && !loc.received) { loc.received = true; loc.receivedAt = v.charge.receivedAt || new Date().toISOString(); changed = true; paidNow++; }
      } else if (charges.length < C.CHARGE_CAP) {   // cobrança criada em outro aparelho (ex.: o celular): aparece aqui
        charges.push(Object.assign({}, v.charge, { link: v.link, opens: v.opens, firstOpenAt: v.firstOpenAt, bankPaid: v.paid })); changed = true;
      }
    });
    if (changed) { charges.sort((a, b) => String(b.ts).localeCompare(String(a.ts))); saveCharges(); renderCharges(); if (typeof renderClosing === "function") renderClosing(); }
    if (pushMissing) toast(t("acc_synced", { n: (r.charges || []).length }));
    await bellRefresh(false);
  } catch (e) { if (pushMissing) toast(cloudErrText(e)); else if (!e || e.code !== "network") PeppeGuard.log("cloud:sync", e); }
  finally { cloudBusy = false; }
}

/* ---------- sino de avisos ---------- */
let bellEvents = [], pollTimer = null, bellReturn = null;
function bellText(e) {
  const loc = typeof charges !== "undefined" ? charges.find(c => c.id === e.chargeId) : null;      // nomes vêm do aparelho (modo mínimo)
  const who = (loc && loc.client) || e.client || e.desc || t("ch_noname"), amount = fmtMoney(e.amount || 0), m = e.meta || {};
  if (e.type === "open") return t("bell_open", { who, amount });
  if (e.type === "paid") return t("bell_paid", { who, amount });
  if (e.type === "claimed") return t("bell_claimed", { who, amount });
  if (e.type === "paid_mismatch") return t("bell_mismatch", { who, got: fmtMoney(Number(m.got) || 0), expected: fmtMoney(Number(m.expected) || 0) });
  return who;
}
function renderBell(unread) {
  const b = $("bellCount");
  b.textContent = unread > 99 ? "99+" : String(unread); b.classList.toggle("hidden", !unread);
  const list = $("bellList"); list.replaceChildren();
  if (!bellEvents.length) { list.append(el("li", { text: t("bell_empty") })); return; }
  bellEvents.forEach(e => list.append(el("li", { class: e.read ? "" : "unread" }, bellText(e), el("time", { text: new Date(e.at).toLocaleString(LANGTAG[lang]) }))));
}
async function bellRefresh(notify) {
  if (!cloudOn()) return;
  try {
    const r = await cloudFetch("/api/events?limit=50");
    const fresh = r.events.filter(e => !e.read && e.id > (cloud.lastEvent || 0));
    bellEvents = r.events; renderBell(r.unread);
    if (r.events.length) { const top = Math.max(...r.events.map(e => e.id)); if (notify !== false && fresh.length && cloud.lastEvent) toast(fresh.length === 1 ? bellText(fresh[0]) : t("bell_new", { n: fresh.length }), 5000); cloud.lastEvent = top; saveCloud(); saveSwConfig(); }
    if (fresh.some(e => e.type === "paid" || e.type === "open")) cloudSyncChargesOnly();
  } catch (e) { if (e.code !== "network") PeppeGuard.log("cloud:bell", e); }
}
async function cloudSyncChargesOnly() { if (!cloudBusy) await cloudSyncAll(false); }
function openBell() {
  bellReturn = document.activeElement; renderBell(Number($("bellCount").textContent) || 0);
  $("bellModal").classList.remove("hidden"); $("bellClose").focus(); bellRefresh(false);
}
function closeBell() { $("bellModal").classList.add("hidden"); try { if (bellReturn && bellReturn.focus) bellReturn.focus(); } catch { /* sem foco */ } }
/* ---------- tempo real (WebSocket) com polling só como plano B ---------- */
// Conectado: o servidor avisa na hora e o app NÃO fica perguntando. Se a conexão falhar 3 vezes seguidas, cai para
// o polling de 1 min (plano B) e tenta o tempo real de novo a cada 5 min. Sem internet, espera a volta do sinal.
let rtBackoff = [1000, 2000, 4000], rtPlanBEvery = 300000, rtPingEvery = 25000;
const RT_MAX_FAILS = 3;
const rt = { ws: null, mode: "off", fails: 0, retry: null, ping: null, pong: null, planB: null, syncT: null };
function rtSet(mode) { rt.mode = mode; const e = $("accRt"); if (e) e.textContent = t("acc_rt_" + mode); }
function rtUrl() { return cloud.api.replace(/^http/, "ws") + "/api/ws"; }
function rtClear() { clearTimeout(rt.retry); clearInterval(rt.ping); clearTimeout(rt.pong); clearTimeout(rt.planB); rt.retry = rt.ping = rt.pong = rt.planB = null; }
function rtStop() {
  rtClear(); clearInterval(pollTimer); pollTimer = null; rt.fails = 0;
  const ws = rt.ws; rt.ws = null; if (ws) { try { ws.close(); } catch { /* já fechado */ } }
  rtSet("off");
}
function rtStart() {
  rtStop();
  if (!cloudOn()) return;
  if (typeof WebSocket === "undefined") { rtPlanB(); return; }
  rtConnect();
}
function rtEnsure() { if (cloudOn() && rt.mode !== "ws" && rt.mode !== "connecting") rtStart(); }
function rtConnect() {
  if (!cloudOn()) return;
  if (navigator.onLine === false) { rtSet("offline"); return; }
  rtSet("connecting");
  let ws, opened = false;
  try { ws = new WebSocket(rtUrl(), ["peppe.v1", cloud.token]); } catch { rtFail(); return; }
  rt.ws = ws;
  ws.onopen = () => {
    opened = true; rt.fails = 0; clearInterval(pollTimer); pollTimer = null; clearTimeout(rt.planB); rtSet("ws");
    rt.ping = setInterval(() => { try { ws.send("ping"); } catch { return; } clearTimeout(rt.pong); rt.pong = setTimeout(() => { try { ws.close(); } catch { /* já fechado */ } }, 8000); }, rtPingEvery);
    bellRefresh(false); cloudSyncAll(false);                   // põe em dia o que aconteceu enquanto estava desconectado
  };
  ws.onmessage = e => {
    if (e.data === "pong") { clearTimeout(rt.pong); return; }
    if (e.data === "event") bellRefresh(true);
    else if (e.data === "sync") { clearTimeout(rt.syncT); rt.syncT = setTimeout(() => { if (!cloudBusy) cloudSyncAll(false); }, 1500); }
  };
  ws.onerror = () => { /* o detalhe vem no onclose */ };
  ws.onclose = () => {
    if (rt.ws !== ws) return;
    rt.ws = null; clearInterval(rt.ping); clearTimeout(rt.pong);
    if (!cloudOn()) { rtSet("off"); return; }
    if (navigator.onLine === false) { rtSet("offline"); return; }
    if (opened) rt.fails = 0;                                   // a conexão tinha funcionado: recomeça a contar
    rtFail();
  };
}
function rtFail() {
  rt.fails++;
  if (rt.fails >= RT_MAX_FAILS) { rtPlanB(); return; }
  rtSet("connecting"); clearTimeout(rt.retry); rt.retry = setTimeout(rtConnect, rtBackoff[Math.min(rt.fails - 1, rtBackoff.length - 1)]);
}
function rtPlanB() {
  rtSet("poll"); rt.fails = RT_MAX_FAILS - 1;                    // na próxima tentativa, uma falha só já volta ao plano B
  if (!cloudOn()) return;
  clearInterval(pollTimer); pollTimer = setInterval(() => { if (!document.hidden) bellRefresh(true); }, 60000);
  clearTimeout(rt.planB); rt.planB = setTimeout(() => { if (cloudOn() && rt.mode === "poll") rtConnect(); }, rtPlanBEvery);
}
const startCloudPoll = rtStart, stopCloudPoll = rtStop;

/* ---------- notificações push ---------- */
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const urlB64ToBytes = s => { const p = "=".repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, ch => ch.charCodeAt(0)); };
async function refreshPushStatus() {
  const on = $("accPushOn"), off = $("accPushOff"), st = $("accPushStatus");
  if (!pushSupported()) { st.textContent = t("acc_push_unsupported"); on.classList.add("hidden"); off.classList.add("hidden"); return; }
  let sub = null;
  try { const reg = await navigator.serviceWorker.getRegistration(); sub = reg ? await reg.pushManager.getSubscription() : null; } catch { /* sem registro */ }
  st.textContent = Notification.permission === "denied" ? t("acc_push_denied") : t(sub ? "acc_push_active" : "acc_push_inactive");
  on.classList.toggle("hidden", !!sub); off.classList.toggle("hidden", !sub);
}
async function pushEnable() {
  if (!pushSupported()) { toast(t("acc_push_unsupported")); return; }
  try {
    const k = await cloudFetch("/api/push/key", { anon: true });
    if (!k.publicKey) { toast(t("acc_push_nokey")); return; }
    if ((await Notification.requestPermission()) !== "granted") { toast(t("acc_push_denied")); refreshPushStatus(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(k.publicKey) });
    await cloudFetch("/api/push/subscribe", { method: "POST", body: sub.toJSON() });
    await saveSwConfig(); toast(t("acc_push_ok"));
  } catch (e) { toast(e && e.code ? cloudErrText(e) : t("acc_push_unsupported")); PeppeGuard.log("cloud:push-enable", e); }
  refreshPushStatus();
}
async function pushDisable(silent) {
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
    if (sub) { try { await cloudFetch("/api/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }); } catch { /* remove no aparelho mesmo assim */ } await sub.unsubscribe(); }
    if (!silent) toast(t("acc_push_removed"));
  } catch (e) { PeppeGuard.log("cloud:push-disable", e); }
  if (!silent) refreshPushStatus();
}
/* ---------- seus dados na nuvem ---------- */
async function cloudExport() {
  try {
    const j = await cloudFetch("/api/export");
    downloadBlob(new Blob([JSON.stringify(j, null, 2)], { type: "application/json" }), "nuvem-leitor-qr-peppe-" + stamp() + ".json"); toast(t("acc_exported"));
  } catch (e) { toast(cloudErrText(e)); }
}
async function cloudDeleteAccount() {
  const pw = await uiPrompt(t("acc_delete_ask"), "", { password: true });
  if (!pw) return;
  try {
    await cloudFetch("/api/account", { method: "DELETE", body: { password: pw } });
    try { await pushDisable(true); } catch { /* segue */ }
    cloud.token = ""; cloud.hook = ""; cloud.pendingDel = []; saveCloud(); stopCloudPoll(); charges.forEach(c => { delete c.link; delete c.dirty; delete c.opens; delete c.bankPaid; }); saveCharges(); renderAccount(); renderCharges(); toast(t("acc_deleted"));
  } catch (e) { toast(cloudErrText(e)); }
}

PeppeGuard.step("cloud#1", () => {
  $("accFull").checked = !!settings.cloudFull;
  $("accFull").onchange = () => { settings.cloudFull = $("accFull").checked; saveSettings(); charges.forEach(c => { c.dirty = true; }); saveCharges(); cloudFlush(); };
  $("accForgot").onclick = () => $("accRecoverBox").classList.toggle("hidden");
  $("accRecoverGo").onclick = accountRecover;
  $("accPairStart").onclick = pairStart;
  $("accRecCopy").onclick = () => copyText($("accRecCode").textContent, t("acc_rec_copied"));
  $("accRecDone").onclick = () => { $("accRecovery").classList.add("hidden"); $("accRecCode").textContent = ""; };
  $("accPairScan").onclick = () => { go("read"); toast(t("acc_pair_scan_hint"), 5000); };
  $("accPairOk").onclick = async () => { const code = $("accPairInput").value.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (await cloudPairApprove(code)) $("accPairInput").value = ""; };
  $("accPushOn").onclick = pushEnable;
  $("accPushOff").onclick = () => pushDisable(false);
  $("accExport").onclick = cloudExport;
  $("accDelete").onclick = cloudDeleteAccount;
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.type === "peppe-refresh") { bellRefresh(true); cloudSyncChargesOnly(); } });
  $("accLogin").onclick = () => accountAuth("login");
  $("accRegister").onclick = () => accountAuth("register");
  $("accLogout").onclick = accountLogout;
  $("accSync").onclick = () => cloudSyncAll(true);
  $("accHookCopy").onclick = () => copyText(cloud.hook || "", t("acc_hook_copied"));
  $("bellBtn").onclick = openBell;
  $("bellClose").onclick = closeBell;
  $("bellRefresh").onclick = () => bellRefresh(false);
  $("bellRead").onclick = async () => {
    const top = bellEvents.length ? Math.max(...bellEvents.map(e => e.id)) : 0;
    try { await cloudFetch("/api/events/read", { method: "POST", body: { upTo: top } }); } catch { /* tenta de novo depois */ }
    await bellRefresh(false);
  };
  $("bellModal").addEventListener("click", e => { if (e.target === $("bellModal")) closeBell(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("bellModal").classList.contains("hidden")) closeBell(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && cloudOn()) { cloudSyncAll(false); rtEnsure(); } });
  window.addEventListener("online", () => rtEnsure());
  window.addEventListener("offline", () => { if (cloudOn()) rtSet("offline"); });
  renderAccount();
  if (cloudOn()) { startCloudPoll(); cloudSyncAll(false); }
});
