/* Leitor QR - Peppe · js/boot.js
 * Roda antes de tudo (no <head>): no «modo simples» (só Você) marca a página para abrir direto na aba Você, sem a piscada da leitura de QR.
 * A marca sai quando o main.js termina de trocar de aba (ou em 4 s, por segurança).
 */
(function () {
  try {
    var s = JSON.parse(localStorage.getItem("peppe-settings") || "{}");
    if (s && s.soloVoce === true) { var h = document.documentElement; h.classList.add("boot-solo"); setTimeout(function () { h.classList.remove("boot-solo"); }, 4000); }
  } catch (e) { /* sem armazenamento: abre normal */ }
})();
