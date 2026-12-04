// Servidor estático mínimo (sem dependências) para abrir o app no PC: http://localhost:5173
// Necessário porque o navegador bloqueia a leitura de comprovante (Web Worker) e o app instalável quando a página é aberta direto do arquivo (file://).
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), { exec } = require("child_process");
const root = __dirname, port = Number(process.env.PORT) || 5173;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".wasm": "application/wasm", ".gz": "application/gzip", ".txt": "text/plain; charset=utf-8", ".traineddata": "application/octet-stream" };
const srv = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(req.url.split("?")[0]); } catch { res.writeHead(400); return res.end(); }
  const f = path.normalize(path.join(root, p.endsWith("/") ? p + "index.html" : p));
  if (!(f === root || f.startsWith(root + path.sep)) || /(^|[\\/])\.env$/.test(f)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end("Não encontrado"); } res.writeHead(200, { "content-type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache" }); res.end(d); });
});
srv.on("error", e => { console.log(e.code === "EADDRINUSE" ? "A porta " + port + " já está em uso (o app já pode estar aberto em http://localhost:" + port + ")." : String(e)); process.exit(1); });
srv.listen(port, "127.0.0.1", () => { const u = "http://localhost:" + port + "/"; console.log("Leitor QR - Peppe aberto em " + u + "\nDeixe esta janela aberta enquanto usa. Feche-a para parar."); if (!process.env.NO_OPEN) exec(process.platform === "win32" ? 'start "" "' + u + '"' : process.platform === "darwin" ? 'open "' + u + '"' : 'xdg-open "' + u + '"'); });
