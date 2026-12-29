/* Leitor QR - Peppe · service worker (tudo local: funciona offline desde a primeira abertura)
 * - Tudo do app: cache primeiro (abre na hora, mesmo com internet ruim). Cada versão nova baixa os arquivos em segundo plano (revalidando na rede)
 *   e a página mostra «Atualizar». Bibliotecas (vendor/) ficam num cache próprio que não é refeito a cada versão.
 */
const CACHE = "leitor-qr-peppe-v7-20-12", LIBS_CACHE = "peppe-libs-1";
const FILES = [
  "./", "./index.html", "./style.css", "./core.js", "./report.js", "./i18n.js",
  "./js/boot.js", "./js/voceclientes.js", "./js/rascunho.js", "./js/recebimento.js", "./js/dividir.js", "./js/lote.js", "./js/etiquetas.js", "./js/avancado.js", "./js/cadprod.js", "./js/modocaixa.js", "./js/contafinal.js", "./js/promocoes.js", "./js/estoque.js", "./js/brindes.js", "./js/lembrete.js", "./js/chavepix.js", "./js/guard.js", "./js/awake.js", "./js/base.js", "./js/result.js", "./js/camera.js", "./js/library.js", "./js/generate.js", "./js/preview.js", "./js/pix.js", "./pagar.html", "./js/pagar.js", "./js/clients.js", "./js/demo.js", "./js/recurring.js", "./js/voce.js", "./js/vendas.js", "./js/loja.js", "./js/sync.js", "./js/dialog.js", "./js/admin.js", "./js/flor.js", "./js/cerebro-flor.js", "./js/cerebro.js", "./js/conversa-motor.js", "./js/conversa.js", "./js/contas-motor.js", "./js/contas.js", "./js/dre.js", "./js/selftest.js", "./js/pc.js", "./js/nfe.js", "./js/ocr.js", "./js/proof.js", "./js/audit.js", "./js/statement.js", "./js/cloud.js", "./js/settings.js", "./js/batch.js", "./js/pdf.js", "./js/caixa.js", "./js/ocrtool.js", "./js/diag.js", "./js/main.js",
  "./manifest.webmanifest", "./icon.svg",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png", "./icons/favicon-32.png", "./icons/favicon-48.png"
];
const LIBS = [
  "./vendor/html5-qrcode.min.js", "./vendor/qrcode.min.js", "./vendor/JsBarcode.all.min.js", "./vendor/jspdf.umd.min.js", "./vendor/pdf.min.js", "./vendor/pdf.worker.min.js"
];

self.addEventListener("install", e => e.waitUntil(
  Promise.all([caches.open(CACHE), caches.open(LIBS_CACHE)])
    .then(async ([c, l]) => {
      // arquivos do app: sempre revalidados na rede (cache HTTP do GitHub Pages segura 10 min e gravaria versão velha); um ausente não impede a instalação
      await Promise.all(FILES.map(u => fetch(u, { cache: "no-cache" }).then(r => { if (r && r.ok) return c.put(u, r); }).catch(() => {})));
      // bibliotecas pesadas ficam num cache que NÃO muda a cada versão: só baixa uma vez
      await Promise.all(LIBS.map(u => l.match(u).then(h => h || l.add(u)).catch(() => {})));
    })
    .then(() => self.skipWaiting())
));

self.addEventListener("activate", e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== LIBS_CACHE && k !== "peppe-auth").map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

const put = (req, res) => { if (res && res.ok) { const copy = res.clone(), vend = /\/vendor\//.test(new URL(req.url).pathname); caches.open(vend ? LIBS_CACHE : CACHE).then(c => c.put(req, copy)); } return res; };

/* Cache primeiro: o app abre na hora mesmo com internet ruim. A versão nova é baixada em segundo plano (este arquivo muda a cada versão),
 * assume sozinha e a página mostra a barra «Atualizar». Assim nunca se mistura arquivo novo com antigo na mesma abertura. */
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) return;
  if (u.pathname.startsWith("/api/")) return;      // API e tempo real: sempre direto na rede, nunca do cache
  const doc = req.mode === "navigate" || /\.(html|js|css|webmanifest)$|\/$/.test(u.pathname);
  e.respondWith(
    caches.match(req, { ignoreSearch: doc }).then(hit => hit || fetch(req, doc ? { cache: "no-cache" } : undefined).then(res => put(req, res)))
      .catch(() => doc ? caches.match("./index.html") : Response.error())
  );
});

/* ---------- Notificações push (sem conteúdo): o Worker cutuca, aqui buscamos o aviso e mostramos ---------- */
const PUSH_TXT = {
  pt: { title: "Leitor QR - Peppe", generic: "Você tem um novo aviso.", many: "{n} avisos novos.", open: "{who} abriu o link ({amount}).", paid: "Pagamento de {amount} confirmado ({who}).", claimed: "{who} diz que pagou {amount}. Confira no extrato.", paid_mismatch: "Chegou valor diferente do esperado ({who}).", none: "Cliente" },
  en: { title: "Leitor QR - Peppe", generic: "You have a new alert.", many: "{n} new alerts.", open: "{who} opened the link ({amount}).", paid: "Payment of {amount} confirmed ({who}).", claimed: "{who} says they paid {amount}. Check your statement.", paid_mismatch: "A different amount arrived ({who}).", none: "Customer" },
  es: { title: "Leitor QR - Peppe", generic: "Tienes un nuevo aviso.", many: "{n} avisos nuevos.", open: "{who} abrió el enlace ({amount}).", paid: "Pago de {amount} confirmado ({who}).", claimed: "{who} dice que pagó {amount}. Revisa el extracto.", paid_mismatch: "Llegó un valor distinto ({who}).", none: "Cliente" }
};
const pushMoney = n => "R$ " + Number(n || 0).toFixed(2).replace(".", ",");
const pushText = (ev, S) => (S[ev.type] || S.generic).replace("{who}", ev.client || ev.desc || S.none).replace("{amount}", pushMoney(ev.amount));

async function handlePush() {
  const cache = await caches.open("peppe-auth");
  let cfg = null; try { const r = await cache.match("/__cfg"); if (r) cfg = await r.json(); } catch { /* sem config */ }
  const S = PUSH_TXT[(cfg && cfg.lang) || "pt"] || PUSH_TXT.pt;
  let body = S.generic, tag = "peppe";
  if (cfg && cfg.api && cfg.token) {
    try {
      const res = await fetch(cfg.api + "/api/events?limit=10", { headers: { Authorization: "Bearer " + cfg.token } });
      if (res.ok) {
        const j = await res.json(), fresh = (j.events || []).filter(e => !e.read && e.id > (cfg.seen || 0));
        if (fresh.length) {
          body = fresh.length > 1 ? S.many.replace("{n}", fresh.length) : pushText(fresh[0], S);
          cfg.seen = Math.max(...fresh.map(e => e.id)); tag = "peppe-" + cfg.seen;
          await cache.put("/__cfg", new Response(JSON.stringify(cfg)));
        }
      }
    } catch { /* sem rede: mostra o aviso genérico */ }
  }
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (wins.some(w => w.visibilityState === "visible")) { wins.forEach(w => w.postMessage({ type: "peppe-refresh" })); return; }   // app aberto: o sino já atualiza
  await self.registration.showNotification(S.title, { body, tag, icon: "./icons/icon-192.png", badge: "./icons/icon-192.png", data: { url: "./" } });
}
self.addEventListener("push", e => e.waitUntil(handlePush()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const w = list.find(x => "focus" in x);
    return w ? w.focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || "./");
  }));
});
