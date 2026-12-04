/* Leitor QR - Peppe · js/pc.js
 * "Enviar leituras ao PC": cada código lido (barras ou QR) vai ao servidor da festa e aparece na página do PC (estacao.html),
 * onde se dá apelido, cadastra produto, copia. Só chega aos aparelhos do MESMO usuário; nada passa por terceiros; fica só na memória do servidor.
 * Depende de: base.js (el, $, toast, jget, jset), sync.js (sync, syncApi). Script clássico.
 */
PeppeGuard.mod("pc");
const pcState = { on: !!jget("peppe-pc-send", false), last: "" };
async function pcSend(text, fmt) {
  if (!pcState.on || !text || !sync.user) return;   // vale para qualquer login (administrador não tem setor, então sync.active é falso)
  const r = await syncApi("POST", "/api/scan", { code: String(text).slice(0, 300), fmt: String(fmt || "") });
  if (r.s === 200) toast(r.j.delivered ? "📤 Enviado ao PC" : "📤 PC não conectado (abra a página do PC)");
  else if (r.s === 0) toast("📤 Sem conexão com o servidor");
}
function pcRender() {
  const c = $("setPcSend"); if (c) c.checked = pcState.on;
  const b = $("pcSendBtn"); if (b) { b.textContent = "📤 Enviar ao PC: " + (pcState.on ? "sim" : "não"); b.setAttribute("aria-pressed", pcState.on ? "true" : "false"); b.classList.toggle("on", pcState.on); }
  const o = $("pcOpen"); if (o) o.classList.toggle("hidden", !/^https?:/.test(location.protocol));
  const web = /^https?:/.test(location.protocol), a = $("pcAddr"); if (a) a.textContent = web ? location.origin + "/estacao.html" : "http://localhost:3344/estacao.html";
  const w = $("pcFileWarn"); if (w) w.classList.toggle("hidden", web);
}
function pcSet(v) { pcState.on = !!v; jset("peppe-pc-send", pcState.on); pcRender(); if (pcState.on && !sync.user) toast("Entre no servidor da festa para enviar ao PC."); }
PeppeGuard.step("pc#1", () => {
  if ($("setPcSend")) $("setPcSend").onchange = e => { pcSet(e.target.checked); };
  if ($("pcSendBtn")) $("pcSendBtn").onclick = () => pcSet(!pcState.on);
  if ($("setPcOpen")) $("setPcOpen").onclick = () => { if (!/^https?:/.test(location.protocol)) { toast("Abra o app pelo servidor da festa (http://localhost:3344) para usar a página do PC."); return; } if (!root_open(location.origin + "/estacao.html")) toast("O navegador bloqueou a nova aba."); };
  if ($("setPcCopy")) $("setPcCopy").onclick = async () => { const u = $("pcAddr").textContent; try { await navigator.clipboard.writeText(u); toast("Endereço copiado: " + u); } catch { toast("Copie à mão: " + u); } };
  pcRender();
});

function root_open(u) { return !!window.open(u, "_blank", "noopener"); }
