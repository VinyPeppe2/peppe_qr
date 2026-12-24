/* Leitor QR - Peppe · js/boot.js
 * Roda antes de tudo (no <head>): no «modo simples» (só Você) marca a página para abrir direto na aba Você, sem a piscada da leitura de QR.
 * A marca sai quando o main.js termina de trocar de aba (ou em 25 s, por segurança: em internet/aparelho lento o carregamento demora).
 */
(function () {
  /* Tela de abertura (splash no index.html): idioma escolhido e saída de segurança (20 s) se o app não terminar de montar. */
  try { var l = localStorage.getItem("peppe-lang"); if (l !== "en" && l !== "es" && l !== "pt") l = (navigator.language || "pt").slice(0, 2); document.documentElement.setAttribute("data-sl", l === "en" || l === "es" ? l : "pt"); } catch (e) { /* abre em português */ }
  setTimeout(function () { document.documentElement.classList.add("app-ready"); setTimeout(function () { var s = document.getElementById("splash"); if (s && s.parentNode) s.parentNode.removeChild(s); }, 600); }, 20000);
})();
(function () {
  try {
    var s = JSON.parse(localStorage.getItem("peppe-settings") || "{}");
    if (s && s.soloVoce === true) { var h = document.documentElement; h.classList.add("boot-solo"); setTimeout(function () { h.classList.remove("boot-solo"); }, 25000); }
  } catch (e) { /* sem armazenamento: abre normal */ }
})();
