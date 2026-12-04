/* Leitor QR - Peppe · js/estacao.js — Estação do PC (página estacao.html)
 * Recebe do celular (mesmo usuário) as leituras de barras/QR pelo servidor da festa, mostra o produto, dá apelido, cadastra e dá entrada.
 * Sem terceiros: só fala com o servidor de onde a página veio. Script clássico, depende de core.js (window.PeppeCore).
 */
(function () {
  "use strict";
  const C = window.PeppeCore, $ = id => document.getElementById(id), H = { "content-type": "application/json", "x-peppe": "1" };
  const S = { user: null, store: C.cleanStore({}), scans: [], cur: null, es: null, epoch: undefined, seq: 0, sector: 0 };
  const isAdm = () => !!(S.user && S.user.role === "admin"), canReg = () => !!(S.user && (S.user.sector_id || (isAdm() && S.sector)));
  const jfetch = async (m, u, b) => { try { const r = await fetch(u, { method: m, headers: H, credentials: "same-origin", body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch { /* */ } return { s: r.status, j: j || {} }; } catch { return { s: 0, j: {} }; } };
  const money = n => "R$ " + Number(n || 0).toFixed(2).replace(".", ",");
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const setStatus = (t, on) => { $("status").textContent = t; $("dot").classList.toggle("on", !!on); };

  async function emitEv(kind, payload) {            // um evento de cada vez; o servidor é idempotente
    const ev = { id: rid() + rid(), kind, ts: new Date().toISOString(), payload };
    const r = await jfetch("POST", "/api/events", isAdm() ? { events: [ev], sector_id: S.sector } : { events: [ev] }); return r.s === 200 && (r.j.ack || []).includes(ev.id);
  }
  async function pullAll() {
    for (let guard = 0; guard < 200; guard++) {
      const r = await jfetch("GET", "/api/events?since=" + S.seq + "&limit=500" + (isAdm() && S.sector ? "&sector=" + S.sector : "")); if (r.s === 401) return loggedOut(); if (r.s !== 200) { setStatus("Sem conexão com o servidor.", false); return; }
      const ep = Number(r.j.epoch) || 0; if (S.epoch !== undefined && ep !== S.epoch) { S.store = C.cleanStore({}); S.seq = 0; S.epoch = ep; continue; } S.epoch = ep;
      (r.j.events || []).forEach(applyEv); if (!r.j.more) break;
    }
  }
  function applyEv(e) { if (S.user && S.user.sector_id) { if (e.seq > S.seq) S.seq = e.seq; C.storeApply(S.store, e.kind, e.payload); } else if (isAdm() && S.sector && e.sector_id === S.sector) { if (e.seq > S.seq) S.seq = e.seq; C.storeApply(S.store, e.kind, e.payload); } }
  const findByCode = code => S.store.products.find(p => p.code && p.code === code) || null;

  function showCur(rec) {
    S.cur = rec; $("curEmpty").classList.add("hidden"); $("curBox").classList.remove("hidden");
    $("curCode").textContent = rec.code;
    const dig = /^\d+$/.test(rec.code), gt = dig && C.gtinValid(rec.code);
    $("curMeta").innerHTML = ""; const m = document.createElement("span"); m.textContent = new Date(rec.ts).toLocaleTimeString("pt-BR") + (rec.fmt ? " · " + rec.fmt : "") + " · "; $("curMeta").append(m);
    const b = document.createElement("span"); b.className = "badge " + (dig ? (gt ? "ok" : "warn") : ""); b.textContent = dig ? (gt ? "código de barras válido" : "número, mas o dígito verificador não confere") : "texto/QR"; $("curMeta").append(b);
    const p = findByCode(rec.code), reg = canReg();
    $("curKnown").classList.toggle("hidden", !p); $("curNew").classList.toggle("hidden", !!p || !reg);
    if (p) { const bal = C.storeBalances(S.store)[p.id]; $("curName").textContent = p.name; $("curInfo").textContent = money(p.price) + (p.group ? " · " + p.group : "") + " · saldo " + bal + (p.alias ? " · apelidos: " + p.alias : ""); $("aliasNew").value = ""; }
    else { $("nName").value = ""; $("nPrice").value = ""; $("nGroup").value = ""; $("nAlias").value = ""; $("nQty").value = "0"; $("nMsg").textContent = ""; if (reg) setTimeout(() => $("nName").focus(), 50); }
    $("admNote").classList.toggle("hidden", reg); if (!reg) $("admNote").textContent = "Você entrou como administrador: escolha o setor no alto da página para cadastrar e dar entrada.";
    if ($("autoCopy").checked) copyCode();
    renderHist();
  }
  function renderHist() {
    const box = $("hist"); box.replaceChildren(); if (!S.scans.length) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Sem leituras."; box.append(p); return; }
    S.scans.forEach(r => { const d = document.createElement("div"); d.className = "it" + (S.cur && S.cur.id === r.id ? " on" : ""); const p = findByCode(r.code);
      const t = document.createElement("span"); t.className = "hint"; t.textContent = new Date(r.ts).toLocaleTimeString("pt-BR"); const c = document.createElement("code"); c.textContent = r.code; const n = document.createElement("span"); n.textContent = p ? p.name : "novo"; n.className = p ? "ok" : "warn";
      d.append(t, c, n); d.onclick = () => showCur(r); box.append(d); });
  }
  function beep() { if (!$("beep").checked) return; try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.stop(); a.close(); }, 120); } catch { /* */ } }
  async function copyCode() { if (!S.cur) return; try { await navigator.clipboard.writeText(S.cur.code); $("copy").textContent = "Copiado ✓"; } catch { const t = document.createElement("textarea"); t.value = S.cur.code; document.body.append(t); t.select(); try { document.execCommand("copy"); $("copy").textContent = "Copiado ✓"; } catch { /* */ } t.remove(); } setTimeout(() => { $("copy").textContent = "Copiar código"; }, 1500); }

  function onScan(rec) { if (S.scans.some(x => x.id === rec.id)) return; S.scans.unshift(rec); S.scans.length = Math.min(S.scans.length, 50); beep(); showCur(rec); }
  function connect() {
    if (S.es) { try { S.es.close(); } catch { /* */ } }
    const es = S.es = new EventSource("/api/stream?station=1");
    es.addEventListener("hello", () => { setStatus("Conectado — aguardando leituras do celular.", true); pullAll().then(renderHist); });
    es.addEventListener("paired", () => pairDone());
    es.addEventListener("scan", e => { try { onScan(JSON.parse(e.data)); } catch { /* */ } });
    es.addEventListener("ev", e => { try { applyEv(JSON.parse(e.data)); if (S.cur) showCur(S.cur); } catch { /* */ } });
    es.onerror = () => { setStatus("Sem conexão — tentando de novo…", false); if (es.readyState === 2) setTimeout(checkSession, 3000); };
  }
  async function checkSession() { const r = await jfetch("GET", "/api/me"); if (r.s === 401) loggedOut(); else if (r.s === 200) connect(); else setTimeout(checkSession, 4000); }
  function loggedOut() { if (S.es) { try { S.es.close(); } catch { /* */ } } S.user = null; $("app").classList.add("hidden"); $("login").classList.remove("hidden"); $("loginMsg").textContent = ""; }
  /* ---------- Conectar celular por QR ---------- */
  const P = { timer: null, exp: 0, code: "", port: "", ips: [] };
  function pairUrl() { const ip = $("pairIp").value; return ip ? "http://" + ip + ":" + P.port + "/?parear=" + encodeURIComponent(P.code) : ""; }
  function pairDraw() {
    const url = pairUrl(); if (!url) return; const box = $("pairQr"); box.textContent = "";
    try { new QRCode(box, { text: url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M }); } catch { box.textContent = "Não consegui desenhar o QR."; }
    $("pairUrl").textContent = url.replace(/\?parear=.*/, "");
  }
  function pairStop() { if (P.timer) clearInterval(P.timer); P.timer = null; }
  function pairTick() {
    const left = Math.max(0, Math.round((P.exp - Date.now()) / 1000));
    $("pairLeft").textContent = left ? "Vale por mais " + left + " s" : "QR vencido. Gere outro.";
    if (!left) { pairStop(); $("pairQr").style.opacity = ".25"; }
  }
  function pairDone() { pairStop(); $("pairBox").classList.add("hidden"); $("pairOk").classList.remove("hidden"); setTimeout(() => $("pairOk").classList.add("hidden"), 8000); try { if ($("beep").checked) beep(); } catch { /* */ } }
  async function pairGo() {
    $("pairMsg").textContent = ""; $("pairOk").classList.add("hidden"); const r = await jfetch("POST", "/api/pair", {});
    if (r.s !== 200) { $("pairMsg").textContent = r.s === 401 ? "Sessão vencida. Entre de novo." : "Não consegui gerar o QR."; return; }
    P.code = r.j.code; P.port = r.j.port; P.exp = Date.now() + r.j.expiresIn * 1000;
    const keep = $("pairIp").value, ips = r.j.ips.slice(); if (!/^(localhost|127\.|\[)/.test(location.hostname) && !ips.includes(location.hostname)) ips.unshift(location.hostname);
    $("pairIp").textContent = ""; ips.forEach(ip => { const o = document.createElement("option"); o.value = ip; o.textContent = ip; $("pairIp").appendChild(o); }); let pref = ""; try { pref = JSON.parse(localStorage.getItem("peppe-net-ip") || "\"\""); } catch { /* sem preferência */ } if (keep && ips.includes(keep)) $("pairIp").value = keep; else if (pref && ips.includes(pref)) $("pairIp").value = pref;
    if (!ips.length) { $("pairMsg").textContent = "Não achei o endereço do PC na rede. O PC está no Wi-Fi ou cabo?"; return; }
    $("pairBox").classList.remove("hidden"); $("pairQr").style.opacity = "1"; pairDraw(); pairStop(); pairTick(); P.timer = setInterval(pairTick, 1000);
  }
  $("pairGo").onclick = pairGo; $("pairIp").onchange = () => { if (P.code && P.exp > Date.now()) pairDraw(); };

  async function enter(user) {
    S.user = user; S.store = C.cleanStore({}); S.seq = 0; S.epoch = undefined; $("login").classList.add("hidden"); $("app").classList.remove("hidden");
    $("who").textContent = user.name + (user.sector_name ? " · " + user.sector_name : user.role === "admin" ? " · administrador" : "");
    if (isAdm()) { S.sector = 0; const rs = await jfetch("GET", "/api/sectors"), sel = $("secSel"); sel.replaceChildren(sel.firstElementChild); (rs.j.sectors || []).filter(x => x.active).forEach(x => { const o = document.createElement("option"); o.value = x.id; o.textContent = x.name; sel.appendChild(o); }); $("secCard").classList.remove("hidden"); let pref = 0; try { pref = Number(localStorage.getItem("peppe-est-setor")) || 0; } catch { /* */ } if (pref && [...sel.options].some(o => Number(o.value) === pref)) { sel.value = String(pref); S.sector = pref; } } else $("secCard").classList.add("hidden");
    const sc = await jfetch("GET", "/api/scans"); S.scans = (sc.j.scans || []).slice(); renderHist(); connect();
  }
  async function login() {
    $("loginMsg").textContent = ""; const r = await jfetch("POST", "/api/login", { username: $("user").value.trim(), password: $("pass").value });
    if (r.s === 200 && r.j.user) { $("pass").value = ""; if (r.j.user.must_change) { $("loginMsg").textContent = "Troque a senha primeiro no celular (ou no app)."; await jfetch("POST", "/api/logout", {}); return; } enter(r.j.user); }
    else $("loginMsg").textContent = r.s === 0 ? "Não consegui falar com o servidor." : (r.j.error || "Não foi possível entrar.");
  }

  $("secSel").onchange = async () => { S.sector = Number($("secSel").value) || 0; try { localStorage.setItem("peppe-est-setor", String(S.sector)); } catch { /* */ } S.store = C.cleanStore({}); S.seq = 0; S.epoch = undefined; if (S.sector) await pullAll(); if (S.cur) showCur(S.cur); else renderHist(); };
  $("secNew").onclick = async () => {
    const nome = (window.prompt("Nome do novo setor (ex.: Bingo, Cozinha, Bazar):") || "").replace(/\s+/g, " ").trim(); if (!nome) return;
    const r = await jfetch("POST", "/api/sectors", { name: nome }); if ((r.s !== 200 && r.s !== 201) || !r.j.id) { $("secMsg").textContent = r.j.error || "Não consegui criar o setor."; return; }
    $("secMsg").textContent = "Setor “" + nome + "” criado."; const o = document.createElement("option"); o.value = r.j.id; o.textContent = nome; $("secSel").appendChild(o); $("secSel").value = String(r.j.id); $("secSel").onchange();
  };
  $("go").onclick = login; $("pass").onkeydown = e => { if (e.key === "Enter") login(); }; $("user").onkeydown = e => { if (e.key === "Enter") $("pass").focus(); };
  $("out").onclick = async () => { await jfetch("POST", "/api/logout", {}); loggedOut(); };
  $("copy").onclick = copyCode;
  $("aliasSave").onclick = async () => {
    const p = S.cur && findByCode(S.cur.code), a = $("aliasNew").value.replace(/\s+/g, " ").trim(); if (!p || !a) return;
    const np = C.cleanStore({ products: [Object.assign({}, p, { alias: ((p.alias ? p.alias + " " : "") + a).slice(0, 60) })] }).products[0];
    if (await emitEv("product_set", { product: np })) { C.storeApply(S.store, "product_set", { product: np }); showCur(S.cur); } else $("curInfo").textContent = "Não consegui salvar (sem conexão?).";
  };
  $("qtySave").onclick = async () => {
    const p = S.cur && findByCode(S.cur.code); if (!p) return; const mv = C.storeStockIn(S.store, p.id, $("qtyIn").value, new Date()); if (!mv) { $("curInfo").textContent = "Quantidade inválida."; return; }
    if (!(await emitEv("stock_in", { move: mv }))) $("curInfo").textContent = "Entrada feita só aqui; sem conexão para enviar. Repita quando voltar."; showCur(S.cur);
  };
  $("nPrice").oninput = e => { e.target.value = C.moneyMask(e.target.value); };
  $("nSave").onclick = async () => {
    const name = $("nName").value.replace(/\s+/g, " ").trim(); if (!name || !S.cur) { $("nMsg").textContent = "Dê um nome ao produto."; return; }
    const p = C.cleanStore({ products: [{ id: rid(), name, price: C.moneyParse($("nPrice").value) || 0, group: $("nGroup").value.replace(/\s+/g, " ").trim(), alias: $("nAlias").value.replace(/\s+/g, " ").trim(), code: S.cur.code }] }).products[0];
    if (!p) { $("nMsg").textContent = "Dados inválidos."; return; }
    if (!(await emitEv("product_set", { product: p }))) { $("nMsg").textContent = "Não consegui salvar (sem conexão?)."; return; }
    C.storeApply(S.store, "product_set", { product: p }); const q = Math.floor(Number($("nQty").value) || 0);
    if (q > 0) { const mv = C.storeStockIn(S.store, p.id, q, new Date()); if (mv) await emitEv("stock_in", { move: mv }); }
    showCur(S.cur);
  };
  jfetch("GET", "/api/me").then(r => { if (r.s === 200 && r.j.user) enter(r.j.user); });
})();
