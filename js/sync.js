/* Leitor QR - Peppe · js/sync.js
 * Modo conectado: quando o app é aberto pelo servidor da festa (server/), pede login, guarda cada venda/estoque numa FILA no aparelho,
 * envia quando há internet (reenviar é seguro: os eventos têm código único) e recebe o que acontece no setor em tempo real (SSE).
 * Sem servidor (arquivo local ou hospedagem estática), nada disso liga e o app funciona como sempre.
 * Depende de: base.js, core.js, loja.js (store, saveStore, lojaUseStore, lojaRender). Script clássico: escopo global compartilhado.
 */
"use strict";
PeppeGuard.mod("sync");

const SYNC_MEM = "peppe-sync-last";
const sync = { epoch: undefined, server: false, user: null, sectorName: "", online: false, active: false, lastSeq: 0, flushing: false, es: null, gate: "", timers: [] };
const syncOutKey = () => "peppe-outbox:" + (sync.user ? sync.user.id : 0), syncStateKey = () => "peppe-sync:" + (sync.user ? sync.user.sector_id : 0);
const syncOut = () => { const o = jget(syncOutKey(), []); return Array.isArray(o) ? o : []; };
const syncSaveOut = list => jset(syncOutKey(), list.slice(-5000));
const syncRid = () => "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function syncApi(method, path, body) {
  try {
    const r = await fetch(path, { method, credentials: "same-origin", headers: Object.assign({ "x-peppe": "1" }, body === undefined ? {} : { "content-type": "application/json" }), body: body === undefined ? undefined : JSON.stringify(body) });
    let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
    return { s: r.status, j };
  } catch { return { s: 0, j: null }; }
}

/* ---------- Faixa de situação ---------- */
function syncBar() {
  const bar = $("syncBar"); if (!bar) return;
  if (!sync.server || !sync.user) { bar.classList.add("hidden"); return; }
  const n = sync.active ? syncOut().length : 0;
  bar.classList.remove("hidden"); bar.classList.toggle("off", !sync.online);
  const nc = sync.active && typeof store !== "undefined" ? (store.conflitos || []).length : 0, cb = $("conflBtn"); if (cb) { cb.classList.toggle("hidden", !nc); cb.textContent = "⚠ " + nc + (nc === 1 ? " conflito" : " conflitos"); }
  if (typeof ctAvisoPrazos === "function") ctAvisoPrazos();
  if (typeof conflPanel === "function" && $("conflPanel") && !$("conflPanel").classList.contains("hidden")) conflPanel();
  $("syncStatus").textContent = (sync.online ? "● " + t("sy_online") : "○ " + t("sy_offline")) + " · " + sync.user.name + (sync.sectorName ? " · " + sync.sectorName : sync.user.role === "admin" ? " · " + t("sy_admin") : "") + (n ? " · " + t("sy_pending", { n }) : "");
}
function syncSetOnline(v) { if (sync.online !== v) { sync.online = v; syncBar(); } }

/* ---------- Tela de entrada (bloqueia o app até entrar) ---------- */
function syncShowGate(mode, msg) {
  sync.gate = mode; const g = $("syncGate"); g.classList.remove("hidden");
  $("syGateTitle").textContent = t({ login: "sy_login", setup: "sy_setup", change: "sy_change" }[mode]);
  $("syGateHint").textContent = t({ login: "sy_login_hint", setup: "sy_setup_hint", change: "sy_change_hint" }[mode]);
  $("syGateUserRow").classList.toggle("hidden", mode === "change"); $("syGatePass2Row").classList.toggle("hidden", mode === "login");
  $("syGatePassLabel").textContent = t(mode === "change" ? "sy_new_pass" : "sy_pass");
  $("syGateGo").textContent = t({ login: "sy_enter", setup: "sy_create", change: "sy_save" }[mode]);
  $("syGateMsg").textContent = msg || ""; $("syGatePass").value = ""; $("syGatePass2").value = ""; syncGateLive();
  setTimeout(() => { try { $(mode === "change" ? "syGatePass" : "syGateUser").focus(); } catch { /* sem foco */ } }, 50);
}
// Conferência ao vivo enquanto digita (criar administrador / trocar senha): o que falta, em linguagem simples.
function syncGateLive() {
  const box = $("syGateLive"); if (!box) return; box.replaceChildren(); if (sync.gate === "login") return;
  const row = (ok, text) => box.append(el("div", { class: ok ? "ok-line" : "bad-line", text: (ok ? "✔ " : "✖ ") + text }));
  const raw = $("syGateUser").value.trim(), slug = C.userSlug(raw), p = $("syGatePass").value, p2 = $("syGatePass2").value;
  if (sync.gate === "setup") {
    if (raw && !slug) row(false, t("sy_live_user_bad"));
    else if (raw) box.append(el("div", { class: "hint", text: t("sy_live_user", { u: slug }) }));
  }
  if (p || p2) {
    row(p.length >= 8, t("sy_live_len", { n: p.length }));
    if (sync.gate === "setup" && slug) row(p.toLowerCase() !== slug && p.toLowerCase() !== raw.toLowerCase(), t("sy_live_notuser"));
    row(!!p && p === p2, t("sy_live_match"));
  }
}
const syncHideGate = () => { sync.gate = ""; $("syncGate").classList.add("hidden"); };
async function syncGateSubmit() {
  const uRaw = $("syGateUser").value.trim(), u = C.userSlug(uRaw) || uRaw, p = $("syGatePass").value, p2 = $("syGatePass2").value, msg = $("syGateMsg"); msg.textContent = "";
  if (sync.gate !== "login" && p !== p2) { msg.textContent = t("sy_mismatch"); return; }
  $("syGateGo").disabled = true;
  try {
    if (sync.gate === "setup") { const r = await syncApi("POST", "/api/setup", { username: u, password: p, name: uRaw.slice(0, 40) }); if (r.s !== 201) { msg.textContent = (r.j && r.j.error) || t("sy_fail"); return; } sync.gate = "login"; }
    if (sync.gate === "change") { const r = await syncApi("POST", "/api/password", { old: sync.tmpPass || "", new: p }); if (r.s !== 200) { msg.textContent = (r.j && r.j.error) || t("sy_fail"); return; } sync.tmpPass = ""; sync.user.must_change = false; syncEnter(); return; }
    const r = await syncApi("POST", "/api/login", { username: u, password: p });
    if (r.s === 0) { msg.textContent = t("sy_no_conn"); return; }
    if (r.s !== 200) { msg.textContent = (r.j && r.j.error) || t("sy_fail"); return; }
    sync.user = r.j.user; if (sync.user.must_change) { sync.tmpPass = p; syncShowGate("change"); return; }
    syncEnter();
  } finally { $("syGateGo").disabled = false; }
}

/* ---------- Entrada: escolhe o armazém do setor, recebe o que já houve e liga o tempo real ---------- */
async function syncEnter() {
  syncHideGate(); jset(SYNC_MEM, { user: sync.user });
  sync.active = sync.user.role === "user" && !!sync.user.sector_id; sync.online = true;
  if (sync.active) {
    const sr = await syncApi("GET", "/api/sectors"); sync.sectorName = sr.s === 200 && sr.j.sectors[0] ? sr.j.sectors[0].name : "";
    lojaUseStore("peppe-store-s" + sync.user.sector_id); const st = jget(syncStateKey(), {}); sync.lastSeq = Number(st.lastSeq) || 0; sync.epoch = st.epoch === undefined ? undefined : Number(st.epoch) || 0;
  } else sync.sectorName = "";
  syncBar(); syncStart(); if (sync.user.role === "admin" && typeof admEnter === "function") admEnter();
}
function syncStart() {
  syncStop(); if (!sync.active) return;
  syncFlush().then(syncPull);
  sync.timers.push(setInterval(() => { syncFlush().then(() => { if (!sync.es || sync.es.readyState !== 1) return syncPull(); }); }, 10000));
  if (typeof EventSource === "function") {
    const es = new EventSource("/api/stream"); sync.es = es;
    es.addEventListener("hello", () => { syncSetOnline(true); syncPull(); });
    es.addEventListener("ev", e => { try { syncApplyEvents([JSON.parse(e.data)]); } catch (err) { PeppeGuard.log("sync:ev", err); } });
    es.onerror = () => { syncSetOnline(false); syncCheckSession(); };
  } else sync.timers.push(setInterval(syncPull, 5000));
}
function syncStop() { sync.timers.forEach(clearInterval); sync.timers = []; if (sync.es) { try { sync.es.close(); } catch { /* */ } sync.es = null; } }
function syncApplyEvents(list) {
  let ch = false;
  for (const e of list) { if (C.storeApply(store, e.kind, e.payload)) ch = true; if (e.seq > sync.lastSeq) sync.lastSeq = e.seq; }
  if (ch) { saveStore(); lojaRender(); syncBar(); } jset(syncStateKey(), { lastSeq: sync.lastSeq, epoch: sync.epoch });
}
function syncResetLocal(ep) {
  sync.epoch = ep; sync.lastSeq = 0;
  try { localStorage.removeItem("peppe-store-s" + sync.user.sector_id); } catch { /* */ }
  jset(syncStateKey(), { lastSeq: 0, epoch: ep }); lojaUseStore("peppe-store-s" + sync.user.sector_id); toast(t("sy_reset"));
}
async function syncPull() {
  if (!sync.active) return;
  for (let i = 0; i < 40; i++) {
    const r = await syncApi("GET", "/api/events?since=" + sync.lastSeq + "&limit=500");
    if (r.s === 401) { syncSessionLost(); return; } if (r.s !== 200) { syncSetOnline(false); return; }
    syncSetOnline(true);
    const ep = Number(r.j.epoch) || 0;
    if (sync.epoch === undefined) sync.epoch = ep;
    else if (ep !== sync.epoch) { syncResetLocal(ep); continue; }      // o administrador restaurou um backup: refaz este aparelho a partir do servidor
    syncApplyEvents(r.j.events); if (!r.j.more) break;
  }
}
async function syncCheckSession() { const r = await syncApi("GET", "/api/me"); if (r.s === 401) syncSessionLost(); else if (r.s === 200) syncSetOnline(true); }
function syncSessionLost() { syncSetOnline(false); syncStop(); if (typeof admStop === "function") admStop(); if (!sync.gate) syncShowGate("login", t("sy_expired")); }

/* ---------- Fila de envio (offline primeiro) ---------- */
/* Identidade do aparelho para o guarda-chuva de conflitos (dois aparelhos no mesmo registro). Fica neste aparelho. */
function syncDev() { let d = ""; try { d = localStorage.getItem("peppe-dev") || ""; if (!d) { d = "d" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem("peppe-dev", d); } } catch { d = d || "d-sem-storage"; } return d; }
function syncEmit(kind, payload) {
  if (!sync.active) return;
  const body = JSON.parse(JSON.stringify(payload)); if (C.SOBRESCREVE.includes(kind)) { body._base = sync.lastSeq || 0; body._dev = syncDev(); }   // «eu já tinha visto até o evento N»: o servidor compara
  const out = syncOut(); out.push({ id: syncRid(), kind, ts: new Date().toISOString(), payload: body }); syncSaveOut(out); syncBar();
  setTimeout(syncFlush, 50);
}
async function syncFlush() {
  if (!sync.active || sync.flushing) return;
  let out = syncOut(); if (!out.length) { syncBar(); return; }
  sync.flushing = true;
  try {
    while (out.length) {
      const r = await syncApi("POST", "/api/events", { events: out.slice(0, 50) });
      if (r.s === 0) { syncSetOnline(false); return; }
      if (r.s === 401) { syncSessionLost(); return; }
      if (r.s !== 200) { syncSetOnline(false); return; }
      const done = new Set([...(r.j.ack || []), ...(r.j.rejected || [])]); (r.j.rejected || []).forEach(id => PeppeGuard.log("sync:rejeitado", new Error(id)));
      out = syncOut().filter(e => !done.has(e.id)); syncSaveOut(out); syncSetOnline(true);
    }
  } finally { sync.flushing = false; syncBar(); }
}
// Pix marcado como pago (em qualquer tela do app) vira evento para o setor e para o painel
function syncScanPaid() {
  if (typeof store === "undefined" || typeof charges === "undefined") return;
  const mine = new Set(store.sales.filter(s => s.chargeId && !s.void).map(s => s.chargeId));
  for (const c of charges) if (c.rodada && c.received && !c.rodadaPaga) { c.rodadaPaga = true; syncEmit("rodada_paga", { chargeId: c.id, total: c.amount }); jset("peppe-charges", charges); }
  for (const c of charges) if (c.received && mine.has(c.id) && !store.paid.includes(c.id)) { C.storeApply(store, "charge_paid", { chargeId: c.id }); saveStore(); syncEmit("charge_paid", { chargeId: c.id }); }
}

async function syncLogout() {
  const n = sync.active ? syncOut().length : 0; if (n && !(await uiConfirm(t("sy_logout_pending", { n })))) return;
  syncStop(); if (typeof admStop === "function") admStop(); await syncApi("POST", "/api/logout", {}); sync.online = false; sync.user = null; sync.active = false; syncBar(); syncShowGate("login");
}

/* ---------- Partida ---------- */
async function syncBoot() {
  if (location.protocol === "file:") return;
  try {                                                   // entrou pelo QR do PC: troca o código (uso único) por uma sessão e liga o envio ao PC
    const q = new URLSearchParams(location.search), pc = q.get("parear");
    if (pc) {
      history.replaceState(null, "", location.pathname + location.hash);
      const r = await syncApi("POST", "/api/pair/use", { code: pc });
      if (r.s === 200) { jset("peppe-pc-send", true); if (typeof pcRender === "function") { pcState.on = true; pcRender(); } toast("📱 Conectado ao PC!"); }
      else toast(r.s === 410 || r.s === 429 ? (r.j && r.j.error) || "QR vencido. Gere outro no PC." : "Não consegui conectar ao PC.");
    }
  } catch { /* segue o fluxo normal */ }
  if (window.PEPPE_LITE) return;   // versão simples (GitHub Pages): não há servidor, então nem pergunta
  const h = await syncApi("GET", "/api/health"), mem = jget(SYNC_MEM, null);
  if (h.s === 200 && h.j && h.j.ok) {
    sync.server = true; const me = await syncApi("GET", "/api/me");
    if (me.s === 200) { sync.user = me.j.user; if (sync.user.must_change) { syncShowGate("change"); return; } return syncEnter(); }
    const st = await syncApi("GET", "/api/setup-status"); syncShowGate(st.j && st.j.needed ? "setup" : "login"); return;
  }
  if (h.s === 0 && mem && mem.user) {                       // aberto sem internet: segue com o que o aparelho lembra e envia depois
    sync.server = true; sync.user = mem.user; sync.active = sync.user.role === "user" && !!sync.user.sector_id; sync.online = false;
    if (sync.active) { lojaUseStore("peppe-store-s" + sync.user.sector_id); { const st2 = jget(syncStateKey(), {}) || {}; sync.lastSeq = Number(st2.lastSeq) || 0; sync.epoch = st2.epoch === undefined ? undefined : Number(st2.epoch) || 0; } }
    syncBar(); sync.timers.push(setInterval(async () => { const r = await syncApi("GET", "/api/me"); if (r.s === 200) { syncEnter(); } else if (r.s === 401) syncSessionLost(); }, 10000)); return;
  }
}

PeppeGuard.step("sync#1", () => {
  ["syGateUser", "syGatePass", "syGatePass2"].forEach(id => $(id).addEventListener("input", syncGateLive));
  $("syGateGo").onclick = syncGateSubmit; $("syncLogout").onclick = syncLogout;
  ["syGateUser", "syGatePass", "syGatePass2"].forEach(id => $(id).addEventListener("keydown", e => { if (e.key === "Enter") syncGateSubmit(); }));
  window.addEventListener("online", () => { if (sync.server) { syncFlush().then(syncPull); } });
  syncBoot();
});

/* Aviso de conflito (duas pessoas mexeram no mesmo registro). As DUAS pessoas envolvidas votam; se concordarem, resolve; senão o administrador decide no painel. */
function conflPanel() {
  const box = $("conflPanel"); if (!box) return; const l = (typeof store !== "undefined" && store.conflitos) || [], me = sync.user ? sync.user.name : (typeof DEMO !== "undefined" && DEMO ? "Bia" : "");
  if (!l.length) { box.classList.add("hidden"); box.replaceChildren(); return; }
  box.replaceChildren(el("b", { text: "⚠ Duas pessoas mudaram o mesmo registro" }), el("p", { class: "hint", text: "Por enquanto vale o que chegou primeiro ao servidor. Se os dois envolvidos concordarem, resolve na hora; se não, o administrador escolhe." }),
    ...l.map(c => { const x = C.conflitoTexto(c), partes = C.conflitoPartes(c), souParte = partes.includes(me), meu = (c.votos || {})[me];
      const status = partes.map(n => n + ": " + ((c.votos || {})[n] ? ((c.votos || {})[n] === "vigor" ? "manter o que vale" : "usar o proposto") : "ainda não votou")).join(" · ");
      return el("div", { class: "loja-row", style: "flex-wrap:wrap" }, el("span", { class: "grow" }, el("b", { text: x.titulo }), el("br"), el("span", { text: "Valendo (" + (c.vigor.por || "?") + "): " + x.vigor }), el("br"), el("span", { text: "Proposto (" + (c.proposta.por || "?") + "): " + x.proposta }), partes.length ? el("br") : "", partes.length ? el("span", { class: "hint", text: status }) : ""),
        souParte && !meu ? el("button", { class: "small primary", type: "button", text: "Manter o que vale", onclick: () => conflVota(c, "vigor") }) : "", souParte && !meu ? el("button", { class: "small", type: "button", text: "Usar o proposto", onclick: () => conflVota(c, "proposta") }) : "",
        souParte && meu ? el("span", { class: "hint", text: "Seu voto foi enviado. Aguardando a outra pessoa ou o administrador." }) : !souParte ? el("span", { class: "hint", text: "Só os envolvidos ou o administrador decidem." }) : ""); }));
  box.classList.remove("hidden");
}
function conflVota(c, escolha) {
  const p = { conflito: c.id, escolha }; C.storeApply(store, "conflito_voto", Object.assign({ _por: sync.user ? sync.user.name : "Bia" }, p)); saveStore(); syncEmit("conflito_voto", p); lojaRender(); syncBar(); conflPanel();
}
PeppeGuard.step("sync#conflitos", () => { const b = $("conflBtn"); if (b) b.onclick = () => { const bx = $("conflPanel"); if (!bx) return; if (!bx.classList.contains("hidden")) { bx.classList.add("hidden"); return; } conflPanel(); if (!bx.classList.contains("hidden") && bx.scrollIntoView) bx.scrollIntoView({ block: "nearest" }); }; });


/* ---------- Rede do PC: qual endereço o celular deve usar (o PC pode ter Wi-Fi, VirtualBox, VPN…). Vale só neste aparelho. ---------- */
const NET_KEY = "peppe-net-ip";
const netPref = () => { try { return String(jget(NET_KEY, "") || ""); } catch { return ""; } };
const netSet = ip => { try { jset(NET_KEY, ip || ""); } catch { /* sem armazenamento */ } };
const netOrdena = ips => { const p = netPref(); return p && ips.includes(p) ? [p].concat(ips.filter(x => x !== p)) : ips; };
function netBase(port) {      // endereço do servidor para abrir no navegador deste PC ou copiar para o celular
  const pr = location.protocol === "file:" ? "3344" : (location.port || port || "3344"), host = netPref() || (location.protocol === "file:" || !location.hostname ? "localhost" : location.hostname);
  return "http://" + host + ":" + pr;
}
async function netCarrega() { if (location.protocol === "file:" || !sync.user) return null; try { const r = await syncApi("GET", "/api/net"); return r.s === 200 ? r.j : null; } catch { return null; } }
async function netCopia() { const b = netBase() + "/"; try { await navigator.clipboard.writeText(b); toast("Endereço copiado: " + b); } catch { toast(b); } }
function netAbre(caminho) { window.open(netBase() + caminho, "_blank", "noopener"); }
async function netSeletor(box) {
  box.replaceChildren(el("p", { class: "hint", text: "Procurando as redes do PC…" }));
  const r = await netCarrega(); box.replaceChildren();
  if (!r) { box.append(el("p", { class: "hint", text: location.protocol === "file:" ? "Abra o app pelo servidor (http://localhost:3344) e entre com seu usuário para escolher a rede." : "Entre com seu usuário para listar as redes do PC." })); return; }
  const atual = netPref();
  box.append(el("p", { class: "hint", text: "O celular precisa estar no mesmo Wi-Fi. Escolha a rede certa se o PC tiver adaptadores virtuais (VirtualBox, VPN…)." }));
  const auto = el("label", { class: "check" }, el("input", { type: "radio", name: "netIp", value: "", checked: !atual ? "" : null }), el("span", { text: "Automático (a mais provável)" })); box.append(auto);
  r.nets.forEach(n => box.append(el("label", { class: "check" }, el("input", { type: "radio", name: "netIp", value: n.ip, checked: atual === n.ip ? "" : null }), el("span", { text: n.nome + " · " + n.ip + (n.sugerida ? " (recomendada)" : n.virtual ? " (virtual)" : n.publica ? " (internet)" : n.linkLocal ? " (sem rede)" : "") }))));
  box.querySelectorAll("input[name=netIp]").forEach(i => i.onchange = () => { netSet(i.value); toast(i.value ? "Rede escolhida: " + i.value : "Rede automática."); document.querySelectorAll(".net-atual").forEach(e => e.textContent = netPref() || "automático"); });
}
PeppeGuard.step("sync#rede", () => {
  const a = $("setNetApp"); if (!a) return;
  a.onclick = () => netAbre("/"); $("setNetEst").onclick = () => netAbre("/estacao.html"); $("setNetCopy").onclick = netCopia;
  const d = $("setNetBox") && $("setNetBox").parentNode; if (d) d.addEventListener("toggle", () => { if (d.open) netSeletor($("setNetBox")); });
  document.querySelectorAll(".net-atual").forEach(x => x.textContent = netPref() || "automático");
});
