"use strict";
/* Leitor QR - Peppe · js/awake.js
 * Mantém a TELA LIGADA enquanto a aba/app está aberto (Screen Wake Lock). Assim o celular não apaga, a aba não é suspensa
 * e a conexão em tempo real (avisos de Pix pago, caixa da rodada) continua viva.
 * Só funciona em https:// ou localhost (GitHub Pages, túnel https, ABRIR-LOCAL). Em http://192.168… o navegador não permite.
 * Também reabre sozinho quando o aparelho volta para o app. Script independente: usado por index.html, caixa.html e estacao.html. */
(function () {
  const W = window.PeppeAwake = { lock: null, wanted: false, supported: !!(navigator.wakeLock && navigator.wakeLock.request) && window.isSecureContext !== false };
  const enabledByUser = () => { try { const s = JSON.parse(localStorage.getItem("peppe-settings") || "{}"); return s.keepAwake !== false; } catch { return true; } };
  async function acquire() {
    if (!W.wanted || !W.supported || W.lock || document.visibilityState !== "visible") return;
    try { W.lock = await navigator.wakeLock.request("screen"); W.lock.addEventListener("release", () => { W.lock = null; }); } catch { W.lock = null; /* bateria baixa / economia: tenta de novo depois */ }
  }
  W.set = on => { W.wanted = !!on; if (on) acquire(); else if (W.lock) { try { W.lock.release(); } catch { /* já liberado */ } W.lock = null; } };
  W.sync = () => W.set(enabledByUser());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") acquire(); });
  W.sync();
  // alguns navegadores só liberam no primeiro toque
  addEventListener("pointerdown", () => { if (W.wanted && !W.lock) acquire(); }, { passive: true });
})();
