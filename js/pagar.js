/* Leitor QR - Peppe · js/pagar.js
 * Página «Pagar com Pix» (pagar.html): abre pelo link da cobrança, mostra para quem vai o dinheiro e dá um botão grande para copiar o código.
 * O código vem depois do «#» do endereço (não é enviado a nenhum servidor) e é conferido (formato Pix + CRC) antes de aparecer.
 */
"use strict";
(function () {
  const C = window.PeppeCore, $ = id => document.getElementById(id);
  const payload = C ? C.payLinkParse(location.hash) : "", p = payload && C.parsePix(payload);
  if (!p || !p.crcOk) { $("bad").hidden = false; return; }
  $("ok").hidden = false;
  $("who").textContent = p.name + (p.city ? " · " + p.city : "");
  const v = Number(p.amount);
  $("amt").textContent = v > 0 ? "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "Valor a combinar";
  if (p.txid && p.txid !== "***") $("ref").textContent = "Ref.: " + p.txid;
  $("code").value = payload;
  try { new QRCode($("qr"), { text: payload, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M }); } catch (e) { $("qr").parentNode.hidden = true; }
  const say = s => { $("msg").textContent = s; };
  $("copy").onclick = async () => {
    try { await navigator.clipboard.writeText(payload); say("✓ Código copiado! Agora abra o app do seu banco e cole em Pix Copia e Cola."); return; } catch (e) { /* tenta o método antigo */ }
    try { const ta = $("code"); ta.focus(); ta.select(); ta.setSelectionRange(0, payload.length); if (document.execCommand("copy")) { say("✓ Código copiado! Agora abra o app do seu banco e cole em Pix Copia e Cola."); return; } } catch (e) { /* segue */ }
    say("Não consegui copiar sozinho. Toque e segure no código abaixo e escolha «Copiar».");
    $("code").focus(); $("code").select();
  };
})();
