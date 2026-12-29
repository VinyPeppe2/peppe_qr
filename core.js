/*
 * Leitor QR - Peppe · core.js
 * Lógica pura (sem DOM): Pix, boleto, GTIN/EAN/ISBN, Wi-Fi, vCard, análise de links.
 * Funciona no navegador (window.PeppeCore) e no Node (tests/core.test.js).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PeppeCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- Formatos de leitura ---------- */
  const F1D = ["CODABAR", "CODE_39", "CODE_93", "CODE_128", "EAN_8", "EAN_13", "ITF", "RSS_14", "RSS_EXPANDED", "UPC_A", "UPC_E"];
  const F2D = ["QR_CODE", "AZTEC", "DATA_MATRIX", "PDF_417"];

  const FORMAT_LABELS = {
    QR_CODE: "QR Code", EAN_13: "EAN-13", EAN_8: "EAN-8", UPC_A: "UPC-A", UPC_E: "UPC-E",
    CODE_128: "Code 128", CODE_39: "Code 39", CODE_93: "Code 93", ITF: "ITF (2 de 5)",
    CODABAR: "Codabar", DATA_MATRIX: "Data Matrix", PDF_417: "PDF417", AZTEC: "Aztec",
    RSS_14: "GS1 DataBar", RSS_EXPANDED: "GS1 DataBar Exp."
  };
  function formatLabel(fmt) {
    if (!fmt) return "";
    const k = String(fmt).toUpperCase();
    return FORMAT_LABELS[k] || String(fmt).replace(/_/g, " ");
  }

  /* ---------- Utilidades ---------- */
  const stripAccents = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "");

  function crc16(s) {
    let crc = 0xFFFF;
    const bytes = new TextEncoder().encode(s);
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i] << 8;
      for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, "0");
  }

  /* ---------- Pix ---------- */
  function tlv(id, v) {
    v = String(v);
    const length = new TextEncoder().encode(v).length;
    if (length > 99) throw new Error("Campo Pix muito longo: " + id);
    return id + String(length).padStart(2, "0") + v;
  }

  function parseTLV(s) {
    const o = {};
    let i = 0;
    s = String(s || "");
    while (i + 4 <= s.length) {
      const id = s.slice(i, i + 2);
      const n = parseInt(s.slice(i + 2, i + 4), 10);
      if (!Number.isFinite(n) || n < 0 || i + 4 + n > s.length) break;
      o[id] = s.slice(i + 4, i + 4 + n);
      i += 4 + n;
    }
    return o;
  }

  function sanitizePixText(s, max) {
    return stripAccents(s).replace(/[^0-9A-Za-z .\-]/g, "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, max);
  }

  function normalizePixKey(raw) {
    let k = String(raw || "").trim();
    if (!k) return "";
    if (k.includes("@")) return k.toLowerCase();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase();
    if (k.startsWith("+")) return "+" + k.replace(/\D/g, "");
    if (/^[\d.\-\/\s()]+$/.test(k)) {
      const d = k.replace(/\D/g, "");
      if (/[()]/.test(k) || (d.length === 10)) return "+55" + d.replace(/^55(?=\d{10,11}$)/, "");
      return d;
    }
    return k;
  }

  function pixKeyKind(key) {
    const k = String(key || "").trim();
    if (!k) return "";
    if (k.includes("@")) return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(k) ? "email" : "unknown";
    if (/^\+\d{10,15}$/.test(k)) return "phone";
    if (/^\d{14}$/.test(k)) return "cnpj";
    if (/^\d{11}$/.test(k)) return "cpf_phone";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return "evp";
    return "unknown";
  }

  function buildPix(key, name, city, amount, txid, info) {
    let merchant = tlv("00", "br.gov.bcb.pix") + tlv("01", key);
    const msg = sanitizePixText(info || "", Math.max(0, 99 - merchant.length - 4));   // «mensagem» do Pix estático (26.02): vários bancos a mostram ao pagador e no comprovante
    if (msg) merchant += tlv("02", msg);
    let body = tlv("00", "01") + tlv("01", "11") + tlv("26", merchant) + tlv("52", "0000") + tlv("53", "986");
    if (amount) body += tlv("54", Number(amount).toFixed(2));
    body += tlv("58", "BR") + tlv("59", sanitizePixText(name, 25)) + tlv("60", sanitizePixText(city, 15)) + tlv("62", tlv("05", txid || "***"));
    const p = body + "6304";
    return p + crc16(p);
  }

  function checkPixCrc(s) {
    s = String(s).trim();
    return s.length > 8 && s.slice(-8, -4) === "6304" && crc16(s.slice(0, -4)) === s.slice(-4).toUpperCase();
  }

  function parsePix(s) {
    s = String(s || "").trim();
    if (!/^000201/.test(s)) return null;
    const root = parseTLV(s);
    const m = parseTLV(root["26"] || "");
    if (!String(m["00"] || "").toLowerCase().includes("br.gov.bcb.pix")) return null;
    const add = parseTLV(root["62"] || "");
    return {
      key: m["01"] || "",
      url: m["25"] || "",
      dynamic: !!m["25"] && !m["01"],
      name: root["59"] || "",
      city: root["60"] || "",
      amount: root["54"] || "",
      txid: add["05"] || "",
      crcOk: checkPixCrc(s)
    };
  }

  /* ---------- Links ---------- */
  const SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rebrand.ly", "shorturl.at", "tiny.cc", "rb.gy", "t.ly", "qrco.de", "l.ead.me"];

  // Domínios oficiais conferidos em pesquisa. Marcas citadas em um endereço que NÃO termine
  // em um destes domínios geram alerta de possível imitação (nível "atenção": existem
  // sites legítimos de grupos, como cartões e seguros, que não estão nesta lista).
  const BRANDS = [
    { key: "nubank", name: "Nubank", domains: ["nubank.com.br"] },
    { key: "itau", name: "Itaú", domains: ["itau.com.br"] },
    { key: "bradesco", name: "Bradesco", domains: ["bradesco.com.br", "banco.bradesco", "bradesco"] },
    { key: "santander", name: "Santander", domains: ["santander.com.br"] },
    { key: "bancodobrasil", name: "Banco do Brasil", domains: ["bb.com.br"] },
    { key: "c6bank", name: "C6 Bank", domains: ["c6bank.com.br"] },
    { key: "bancointer", name: "Inter", domains: ["inter.co", "bancointer.com.br"] },
    { key: "mercadopago", name: "Mercado Pago", domains: ["mercadopago.com.br", "mercadopago.com"] },
    { key: "pagbank", name: "PagBank", domains: ["pagbank.com.br"] },
    { key: "picpay", name: "PicPay", domains: ["picpay.com"] },
    { key: "caixa.gov", name: "Caixa", domains: ["caixa.gov.br"] }
  ];
  const isOfficial = (host, doms) => doms.some(d => host === d || host.endsWith("." + d));

  function brandCheck(host) {
    host = String(host).toLowerCase().replace(/^www\./, "");
    for (const b of BRANDS) {
      if (host.includes(b.key) && !isOfficial(host, b.domains)) return b.name;
    }
    return null;
  }

  function analyzeUrl(s) {
    let u;
    try { u = new URL(String(s).trim()); } catch { return null; }
    if (!["http:", "https:"].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    const flags = [];
    if (u.protocol === "http:") flags.push("http");
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) flags.push("ip");
    if (host.startsWith("xn--") || host.includes(".xn--")) flags.push("idn");
    if (SHORTENERS.includes(host.replace(/^www\./, ""))) flags.push("short");
    if (u.username || u.password) flags.push("creds");
    if (host.split(".").length > 5) flags.push("subdomains");
    const brand = brandCheck(host);
    if (brand) flags.push("brand");
    return { host, protocol: u.protocol, flags, brand, url: u.href };
  }

  /* ---------- Wi-Fi e vCard ---------- */
  function splitKeep(str, sep) {
    const parts = [];
    let cur = "";
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === "\\" && i + 1 < str.length) { cur += c + str[i + 1]; i++; }
      else if (c === sep) { parts.push(cur); cur = ""; }
      else cur += c;
    }
    parts.push(cur);
    return parts;
  }
  const unesc = v => String(v).replace(/\\([\\;,:"])/g, "$1");

  function parseWifi(s) {
    if (!/^WIFI:/i.test(s)) return null;
    const out = {};
    splitKeep(String(s).slice(5), ";").forEach(part => {
      const i = part.indexOf(":");
      if (i > 0) out[part.slice(0, i).toUpperCase()] = unesc(part.slice(i + 1));
    });
    if (!("S" in out)) return null;
    return { ssid: out.S || "", password: out.P || "", auth: out.T || "", hidden: /^true$/i.test(out.H || "") };
  }

  function parseVcard(s) {
    const text = String(s).replace(/\r?\n[ \t]/g, "");
    const r = { name: "", org: "", phones: [], emails: [], url: "" };
    text.split(/\r?\n/).forEach(line => {
      const i = line.indexOf(":");
      if (i < 0) return;
      const prop = line.slice(0, i).split(";")[0].toUpperCase();
      const val = line.slice(i + 1).trim();
      if (prop === "FN") r.name = val;
      else if (prop === "N" && !r.name) r.name = val.split(";").filter(Boolean).reverse().join(" ");
      else if (prop === "ORG") r.org = val.replace(/;/g, " ").trim();
      else if (prop === "TEL") r.phones.push(val);
      else if (prop === "EMAIL") r.emails.push(val);
      else if (prop === "URL" && !r.url) r.url = val;
    });
    return r;
  }

  /* ---------- GTIN / EAN / UPC / ISBN ---------- */
  function gtinCheck(s) {
    s = String(s);
    if (!/^\d+$/.test(s) || ![8, 12, 13, 14].includes(s.length)) return null;
    const d = s.split("").map(Number);
    const chk = d.pop();
    let sum = 0;
    for (let i = d.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += d[i] * w;
    return (10 - (sum % 10)) % 10 === chk;
  }
  const gtinKind = s => ({ 8: "EAN-8", 12: "UPC-A", 13: "EAN-13", 14: "GTIN-14" }[String(s).length] || "");

  /* ---------- Boleto, convênio e NF-e (Brasil) ---------- */
  const BANKS = {
    "001": "Banco do Brasil", "033": "Santander", "104": "Caixa", "237": "Bradesco", "341": "Itaú",
    "260": "Nubank", "077": "Inter", "336": "C6 Bank", "212": "Original", "422": "Safra",
    "756": "Sicoob", "748": "Sicredi", "380": "PicPay", "290": "PagBank", "208": "BTG Pactual",
    "623": "Pan", "655": "Votorantim", "070": "BRB", "085": "Ailos", "004": "Banco do Nordeste",
    "003": "Banco da Amazônia", "041": "Banrisul", "197": "Stone", "403": "Cora", "301": "BPP"
  };

  function mod11Boleto(num43) {
    let sum = 0, w = 2;
    for (let i = num43.length - 1; i >= 0; i--) { sum += Number(num43[i]) * w; w = w === 9 ? 2 : w + 1; }
    const dv = 11 - (sum % 11);
    return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
  }
  function mod10(str) {
    let sum = 0, w = 2;
    for (let i = str.length - 1; i >= 0; i--) {
      let p = Number(str[i]) * w;
      if (p > 9) p = Math.floor(p / 10) + (p % 10);
      sum += p;
      w = w === 2 ? 1 : 2;
    }
    return (10 - (sum % 10)) % 10;
  }
  const linhaToBarcode = l => l.slice(0, 4) + l[32] + l.slice(33, 47) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31);

  function barcodeToLinha(bar) {
    bar = String(bar);
    if (!/^\d{44}$/.test(bar)) return "";
    const c1 = bar.slice(0, 4) + bar.slice(19, 24), c2 = bar.slice(24, 34), c3 = bar.slice(34, 44);
    return c1 + mod10(c1) + c2 + mod10(c2) + c3 + mod10(c3) + bar[4] + bar.slice(5, 19);
  }

  // Fator de vencimento: base 07/10/1997; reinicia em 1000 a partir de 22/02/2025.
  function dueDate(factor, now) {
    if (!factor) return null;
    const DAY = 86400000;
    const base = Date.UTC(1997, 9, 7);
    const a = base + factor * DAY;
    const b = a + 9000 * DAY;
    const ref = (now instanceof Date ? now : new Date()).getTime();
    const pick = Math.abs(a - ref) <= Math.abs(b - ref) ? a : b;
    return new Date(pick).toISOString().slice(0, 10);
  }

  function nfeValid(d) {
    if (!/^\d{44}$/.test(d)) return false;
    const uf = Number(d.slice(0, 2));
    const ufs = [11, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 35, 41, 42, 43, 50, 51, 52, 53];
    if (!ufs.includes(uf)) return false;
    if (!["55", "65", "57", "58", "59", "63", "67"].includes(d.slice(20, 22))) return false;
    let sum = 0, w = 2;
    for (let i = 42; i >= 0; i--) { sum += Number(d[i]) * w; w = w === 9 ? 2 : w + 1; }
    const r = sum % 11;
    return (r < 2 ? 0 : 11 - r) === Number(d[43]);
  }

  function boletoFrom(bar, source, extraOk, now) {
    const dvOk = mod11Boleto(bar.slice(0, 4) + bar.slice(5)) === Number(bar[4]) && extraOk !== false;
    const factor = Number(bar.slice(5, 9));
    const cents = Number(bar.slice(9, 19));
    return {
      kind: "boleto",
      data: {
        source, dvOk, bank: bar.slice(0, 3), bankName: BANKS[bar.slice(0, 3)] || "",
        factor, due: dueDate(factor, now), amount: cents / 100, barcode: bar
      }
    };
  }

  function parseBoleto(digits, fmt, now) {
    const f = String(fmt || "").toUpperCase();
    const d = String(digits);
    if (!/^\d+$/.test(d)) return null;
    if ((d.length === 44 || d.length === 48) && d[0] === "8") return { kind: "utility", data: { length: d.length } };
    if (d.length === 47 && d[0] !== "8") {
      const fieldsOk = mod10(d.slice(0, 9)) === Number(d[9]) && mod10(d.slice(10, 20)) === Number(d[20]) && mod10(d.slice(21, 31)) === Number(d[31]);
      return boletoFrom(linhaToBarcode(d), "line", fieldsOk, now);
    }
    if (d.length === 44 && d[0] !== "8") {
      const bol = boletoFrom(d, "barcode", true, now);
      const nfe = nfeValid(d);
      if (/ITF/.test(f)) return bol;
      if (/CODE_128/.test(f)) return nfe ? { kind: "nfe", data: { dvOk: true } } : null;
      if (nfe && !bol.data.dvOk) return { kind: "nfe", data: { dvOk: true } };
      if (bol.data.dvOk) return bol;
    }
    return null;
  }

  /* ---------- Classificação geral ---------- */
  function classify(s, fmt, now) {
    const t = String(s == null ? "" : s).trim();
    const f = String(fmt || "").toUpperCase();
    if (!t) return { kind: "text", data: {} };

    const pix = parsePix(t);
    if (pix) return { kind: "pix", data: pix };

    const url = /^https?:\/\//i.test(t) ? analyzeUrl(t) : null;
    if (url) return { kind: "url", data: url };

    if (/^WIFI:/i.test(t)) { const w = parseWifi(t); if (w) return { kind: "wifi", data: w }; }
    if (/^BEGIN:VCARD/i.test(t)) return { kind: "vcard", data: parseVcard(t) };
    if (/^BEGIN:(VEVENT|VCALENDAR)/i.test(t)) return { kind: "event", data: {} };
    if (/^mailto:/i.test(t)) return { kind: "email", data: { address: t.slice(7).split("?")[0] } };
    if (/^tel:/i.test(t)) return { kind: "phone", data: { number: t.slice(4) } };
    if (/^smsto?:/i.test(t)) return { kind: "sms", data: {} };
    if (/^geo:/i.test(t)) return { kind: "geo", data: {} };
    if (/^file:/i.test(t)) return { kind: "file", data: {} };
    if (/^(javascript|vbscript|data):/i.test(t)) return { kind: "script", data: {} };
    if (/^otpauth(-migration)?:/i.test(t)) return { kind: "otp", data: {} };
    if (/^(bitcoin|ethereum|litecoin|lightning|monero|solana):/i.test(t)) return { kind: "crypto", data: {} };
    if (/^[a-z][a-z0-9+.\-]{1,30}:\/\//i.test(t)) return { kind: "applink", data: { scheme: t.split(":")[0].toLowerCase() } };

    const digits = t.replace(/[\s.\-]/g, "");
    if (/^\d+$/.test(digits) && digits.length >= 44) {
      const b = parseBoleto(digits, f, now);
      if (b) return b;
    }

    if (/^\d+$/.test(t)) {
      const g = gtinCheck(t);
      if (g !== null && (g === true || /EAN|UPC/.test(f))) {
        const isbn = t.length === 13 && /^97[89]/.test(t) && g === true;
        return {
          kind: isbn ? "isbn" : "gtin",
          data: { type: gtinKind(t), valid: g, brazil: t.length === 13 && /^(789|790)/.test(t) }
        };
      }
      return { kind: "numeric", data: {} };
    }
    return { kind: "text", data: {} };
  }

  /* ---------- Veredito de confiança ---------- */
  const RANK = { info: 0, ok: 1, warn: 2, bad: 3 };
  function assess(info, now) {
    let level = "info";
    const reasons = [];
    const add = (lv, key, params) => { reasons.push({ key, params: params || {}, level: lv }); if (RANK[lv] > RANK[level]) level = lv; };
    const today = drawerKey(now instanceof Date ? now : new Date());
    const d = info.data || {};
    switch (info.kind) {
      case "pix":
        if (!d.crcOk) add("bad", "r_pix_crc_bad");
        else {
          if (!d.name) add("warn", "r_pix_noname");
          if (!d.dynamic && !d.key) add("warn", "r_pix_nokey");
          if (level !== "warn") add("ok", "r_pix_ok");
        }
        break;
      case "boleto":
        if (!d.dvOk) add("bad", "r_boleto_dv_bad");
        else {
          if (d.due && d.due < today) add("warn", "r_boleto_expired", { d: d.due });
          if (level !== "warn") add("ok", "r_boleto_ok");
        }
        break;
      case "url":
        d.flags.forEach(f => add("warn", "flag_" + (f === "subdomains" ? "sub" : f), { brand: d.brand || "" }));
        if (!d.flags.length) add("ok", "r_url_ok");
        break;
      case "gtin": case "isbn":
        if (d.valid === false) add("warn", "r_gtin_bad");
        break;
      case "file": add("warn", "r_file"); break;
      case "script": add("bad", "r_script"); break;
      case "applink": add("warn", "r_applink", { scheme: d.scheme }); break;
      case "otp": add("warn", "r_otp"); break;
      case "crypto": add("warn", "r_crypto"); break;
      default: break;
    }
    return { level, reasons };
  }

  // Sites oficiais para o "Copiar e abrir meu banco" (nunca recebem dados do app).
  const BANK_SITES = [
    { id: "nubank", name: "Nubank", url: "https://nubank.com.br", pkg: "com.nu.production" },
    { id: "itau", name: "Itaú", url: "https://www.itau.com.br" },
    { id: "bradesco", name: "Bradesco", url: "https://banco.bradesco", pkg: "com.bradesco" },
    { id: "bb", name: "Banco do Brasil", url: "https://www.bb.com.br", pkg: "br.com.bb.android" },
    { id: "caixa", name: "Caixa", url: "https://www.caixa.gov.br", pkg: "br.com.gabba.Caixa" },
    { id: "santander", name: "Santander", url: "https://www.santander.com.br", pkg: "com.santander.app" },
    { id: "inter", name: "Inter", url: "https://inter.co" },
    { id: "c6", name: "C6 Bank", url: "https://www.c6bank.com.br" },
    { id: "mercadopago", name: "Mercado Pago", url: "https://www.mercadopago.com.br" },
    { id: "pagbank", name: "PagBank", url: "https://pagbank.com.br" }
  ];

  /* ---------- Lote (leitura em sequência) ---------- */
  const BATCH_CAP = 500;

  // Chave de deduplicação: o mesmo boleto lido em barras (44) e em linha digitável (47)
  // e o mesmo produto em UPC-A/EAN-13 viram UM item.
  function batchKey(value, fmt) {
    const v = String(value == null ? "" : value).trim();
    const info = classify(v, fmt);
    if (info.kind === "boleto") return "boleto:" + info.data.barcode;
    if (info.kind === "gtin" || info.kind === "isbn") return "gtin:" + v.padStart(14, "0");
    return "raw:" + v;
  }
  function newBatch(name) { return { name: name || "", items: {}, seq: 0 }; }
  const PAY_KINDS = ["boleto", "pix", "utility"];
  function batchAdd(batch, value, fmt, now) {
    const key = batchKey(value, fmt);
    const ts = (now instanceof Date ? now : new Date()).toISOString();
    const it = batch.items[key];
    if (it) {
      it.last = ts;
      // Boleto/Pix/conta repetido NÃO soma (evita pagar em duplicidade): só registra a releitura. Produto continua somando.
      const k0 = classify(it.value, it.format).kind;
      if (PAY_KINDS.includes(k0)) { it.reads = (it.reads || 1) + 1; return { status: "dup", key, item: it, pay: true }; }
      // Link, texto, Wi-Fi etc. não são "unidades": reler o mesmo código só conta como releitura (não vira quantidade 10).
      if (!isProduct({ info: { kind: k0 }, item: it })) { it.reads = (it.reads || 1) + 1; return { status: "dup", key, item: it, reread: true }; }
      it.count++; it.reads = (it.reads || 1) + 1;
      return { status: "dup", key, item: it };
    }
    if (Object.keys(batch.items).length >= BATCH_CAP) return { status: "full", key };
    batch.seq = (batch.seq || 0) + 1;
    const item = { value: String(value).trim(), format: fmt || "", count: 1, seq: batch.seq, first: ts, last: ts };
    batch.items[key] = item;
    return { status: "new", key, item };
  }
  function batchRows(batch, now) {
    return Object.keys(batch.items).map(key => {
      const item = batch.items[key], info = classify(item.value, item.format, now);
      return { key, item, info, a: assess(info, now) };
    }).sort((x, y) => x.item.seq - y.item.seq);
  }
  const isProduct = row => row.info.kind === "gtin" || row.info.kind === "isbn" ||
    (F1D.includes(String(row.item.format).toUpperCase()) && (row.info.kind === "numeric" || row.info.kind === "text"));
  const isPay = row => row.info.kind === "boleto" || row.info.kind === "pix" || row.info.kind === "utility";

  function batchSummary(batch, now) {
    const rows = batchRows(batch, now);
    const today = drawerKey(now instanceof Date ? now : new Date());
    const r = { distinct: rows.length, reads: 0, alerts: 0, bad: 0, dups: 0, payTotal: 0, payCount: 0, units: 0, nextDue: null, overdue: 0 };
    rows.forEach(row => {
      const { item, info, a } = row, d = info.data;
      r.reads += Math.max(item.count, item.reads || 1);
      if (a.level === "warn" || a.level === "bad") r.alerts++;
      if (a.level === "bad") { r.bad++; return; }          // bloqueados ficam fora dos totais
      if (isProduct(row)) r.units += item.count;
      if (info.kind === "boleto") {
        r.payTotal += d.amount; r.payCount++;
        if ((item.reads || 1) > 1) r.dups++;
        if (d.due) { if (d.due < today) r.overdue++; else if (!r.nextDue || d.due < r.nextDue) r.nextDue = d.due; }
      } else if (info.kind === "pix") {
        const amt = Number(d.amount) || 0;
        if (amt > 0) { r.payTotal += amt; r.payCount++; }
        if ((item.reads || 1) > 1) r.dups++;
      }
    });
    r.payTotal = Math.round(r.payTotal * 100) / 100;
    return r;
  }

  // CSV: células que começam com = + - @ viram texto (evita injeção de fórmulas no Excel/Planilhas).
  function csvSafe(v) { const s = String(v == null ? "" : v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; }
  function toCsv(rows, sep) {
    sep = sep || ";";
    return rows.map(r => r.map(v => '"' + (typeof v === "number" ? String(v) : csvSafe(v)).replace(/"/g, '""') + '"').join(sep)).join("\r\n");
  }
  function batchToCsv(batch, now) {
    const rows = [["lote", "ordem", "tipo", "formato", "quantidade", "conteudo", "valor", "vencimento", "veredito", "primeira_leitura", "ultima_leitura", "observacao", "feito"]];
    batchRows(batch, now).forEach((row, i) => {
      const d = row.info.data;
      const valor = row.info.kind === "boleto" ? d.amount : row.info.kind === "pix" && d.amount ? Number(d.amount) : "";
      rows.push([batch.name || "", i + 1, row.info.kind, row.item.format, row.item.count, row.item.value,
        valor === "" ? "" : String(valor).replace(".", ","), row.info.kind === "boleto" ? (d.due || "") : "", row.a.level, row.item.first, row.item.last, row.item.note || "", row.item.done ? "sim" : ""]);
    });
    return toCsv(rows);
  }

  /* ---------- Inventário (lista esperada x lote) ---------- */
  const INV_CAP = 2000;

  // Mesma chave dos dois lados: UPC-A, EAN-13 e GTIN-14 numéricos se equivalem; texto (SKU) ignora maiúsculas.
  function invKey(code) {
    const v = String(code == null ? "" : code).trim();
    return /^\d{8,14}$/.test(v) ? "gtin:" + v.padStart(14, "0") : "raw:" + v.toUpperCase();
  }
  function splitDelimited(line, sep) {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === sep) { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out.map(x => x.trim());
  }
  // Aceita "codigo;quantidade;descricao" (separador ; , ou tab), com ou sem cabeçalho.
  function parseExpected(text) {
    const lines = String(text == null ? "" : text).replace(/^\ufeff/, "").split(/\r?\n/);
    const map = new Map(), res = { items: [], errors: [], merged: 0, truncated: false };
    let firstSeen = false;
    lines.forEach((raw, idx) => {
      const line = raw.trim();
      if (!line) return;
      const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
      const f = splitDelimited(line, sep);
      if (!firstSeen) {
        firstSeen = true;
        if (/^(c[oó]digo|code|ean|gtin|sku|barcode|item|produto)$/i.test(f[0])) return;   // cabeçalho
      }
      const code = f[0];
      if (!code) { res.errors.push(idx + 1); return; }
      let qty = 1;
      if (f.length > 1 && f[1] !== "") {
        if (!/^\d{1,6}$/.test(f[1])) { res.errors.push(idx + 1); return; }
        qty = Number(f[1]);
      }
      const desc = f.slice(2).join(" ").trim().slice(0, 80);
      const k = invKey(code), cur = map.get(k);
      if (cur) { cur.qty += qty; res.merged++; if (!cur.desc && desc) cur.desc = desc; return; }
      if (map.size >= INV_CAP) { res.truncated = true; return; }
      const item = { code, qty, desc };
      map.set(k, item); res.items.push(item);
    });
    return res;
  }

  const INV_KINDS = ["gtin", "isbn", "numeric", "text"];
  const INV_ORDER = { unread: 0, short: 1, over: 2, extra: 3, ok: 4 };
  function inventoryReport(batch, expected, now) {
    const counted = new Map();
    batchRows(batch, now).forEach(r => {
      if (!INV_KINDS.includes(r.info.kind)) return;       // boletos, links etc. não entram no inventário
      const k = invKey(r.item.value), c = counted.get(k) || { count: 0, first: r.item.value };
      c.count += r.item.count; counted.set(k, c);
    });
    const rows = [], seen = new Set();
    (expected && expected.items || []).forEach((e, i) => {
      const k = invKey(e.code); seen.add(k);
      const c = (counted.get(k) || { count: 0 }).count, diff = c - e.qty;
      rows.push({ code: e.code, desc: e.desc || "", expected: e.qty, counted: c, diff, status: c === 0 ? "unread" : diff === 0 ? "ok" : diff < 0 ? "short" : "over", order: i });
    });
    let n = rows.length;
    counted.forEach((c, k) => { if (!seen.has(k)) rows.push({ code: c.first, desc: "", expected: 0, counted: c.count, diff: c.count, status: "extra", order: n++ }); });
    rows.sort((a, b) => INV_ORDER[a.status] - INV_ORDER[b.status] || a.order - b.order);
    const tot = { expectedItems: 0, expectedUnits: 0, countedUnits: 0, ok: 0, short: 0, over: 0, unread: 0, extra: 0, extraUnits: 0 };
    rows.forEach(r => {
      tot[r.status]++;
      if (r.status === "extra") tot.extraUnits += r.counted;
      else { tot.expectedItems++; tot.expectedUnits += r.expected; tot.countedUnits += Math.min(r.counted, r.expected); }
    });
    tot.divergences = tot.short + tot.over + tot.unread + tot.extra;
    return { rows, totals: tot };
  }
  // Estado de UM código durante a leitura (para a voz): {status, counted, expected}
  function inventoryLookup(expectedMap, batchCount, value) {
    const e = expectedMap.get(invKey(value));
    if (!e) return { status: "extra", counted: batchCount, expected: 0 };
    return { status: batchCount === e.qty ? "ok" : batchCount < e.qty ? "short" : "over", counted: batchCount, expected: e.qty };
  }
  function inventoryCsv(report, batchName) {
    const rows = [["lote", "codigo", "descricao", "esperado", "contado", "diferenca", "situacao"]];
    report.rows.forEach(r => rows.push([batchName || "", r.code, r.desc, r.expected, r.counted, r.diff, r.status]));
    return toCsv(rows);
  }


  /* ---------- Guia visual e alternância automática de motor de leitura ---------- */
  // Quadro do código a partir dos cantos (px do vídeo): área relativa, centro e largura.
  function guideBox(points, vw, vh) {
    if (!points || points.length < 3 || !vw || !vh) return null;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    return { cx: (minX + maxX) / 2 / vw, cy: (minY + maxY) / 2 / vh, w: (maxX - minX) / vw, h: (maxY - minY) / vh, area: ((maxX - minX) * (maxY - minY)) / (vw * vh) };
  }
  // Orientação em texto: "none" | "closer" | "hold" | "ok"
  function guideHint(box, prev) {
    if (!box) return "none";
    if (Math.max(box.w, box.h) < 0.12) return "closer";
    if (prev && Math.hypot(box.cx - prev.cx, box.cy - prev.cy) > 0.09) return "hold";
    return "ok";
  }
  // Cor do ponto: "ok" já lido no lote, "bad" fora da lista esperada, "pending" ainda não lido
  function guideLevel(inBatch, unexpected) { return unexpected ? "bad" : inBatch ? "ok" : "pending"; }
  // Contador de tentativas: cada janela de windowMs com código à vista e nenhuma leitura do motor principal é 1 falha.
  function makeFallback(windowMs, limit) {
    windowMs = windowMs || 4000; limit = limit || 3;
    let start = null, fails = 0, switched = false;
    return {
      read() { start = null; fails = 0; },
      seen(now) {
        if (switched) return false;
        if (start === null) { start = now; return false; }
        if (now - start >= windowMs) { fails++; start = now; if (fails >= limit) { switched = true; return true; } }
        return false;
      },
      lost() { start = null; },
      get fails() { return fails; }, get switched() { return switched; },
      reset() { start = null; fails = 0; switched = false; }
    };
  }


  /* ---------- Pix salvo, cobranças e WhatsApp ---------- */
  // Oculta a chave Pix para exibição: e-mail mostra 2 letras e o domínio; demais mostram só os 4 últimos caracteres.
  function maskPixKey(key) {
    const k = String(key || "").trim();
    if (!k) return "";
    if (k.includes("@")) { const [u, d] = k.split("@"); return u.slice(0, 2) + "•••@" + d; }
    return "•••" + k.slice(-4);
  }
  // Dias até uma data ISO (YYYY-MM-DD): positivo = falta, 0 = hoje, negativo = atrasado. Usa o dia local de "now".
  function daysUntil(iso, now) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return null;
    const n = now instanceof Date ? now : new Date();
    const a = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()), [y, m, d] = iso.split("-").map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - a) / 86400000);
  }
  const CHARGE_CAP = 300;
  function newCharge(o, now) {
    const n = now instanceof Date ? now : new Date();
    const amount = Number(o.amount);
    return {
      id: n.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: n.toISOString(),
      amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0,
      desc: String(o.desc || "").replace(/\s+/g, " ").trim().slice(0, 60),
      due: /^\d{4}-\d{2}-\d{2}$/.test(String(o.due || "")) ? o.due : "",
      phone: String(o.phone || "").replace(/\D/g, "").slice(0, 15),
      ref: String(o.ref || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25),
      code: /^[A-Z0-9]{2,4}-\d{4}-\d{3,4}$/.test(String(o.code || "")) ? String(o.code) : "",
      expiresAt: [6, 12, 24].includes(Number(o.validityHours)) ? new Date(n.getTime() + Number(o.validityHours) * 3600000).toISOString() : "",
      payload: String(o.payload || ""),
      obs: String(o.obs || "").slice(0, 400), obsWa: o.obsWa === true, seller: String(o.seller || "").replace(/\s+/g, " ").trim().slice(0, 30),
      received: false, receivedAt: ""
    };
  }
  // Situação: "received" | "overdue" | "today" | "scheduled" (prazo futuro) | "pending" (sem prazo). O app NÃO confirma pagamento: o usuário marca.
  function chargeState(c, now) {
    if (c.received) return { state: "received", days: null };
    if (c.expiresAt) {
      const nowMs = (now instanceof Date ? now : new Date()).getTime(), min = Math.round((new Date(c.expiresAt).getTime() - nowMs) / 60000);
      if (Number.isFinite(min)) return min < 0 ? { state: "expired", days: null, minutes: -min } : { state: "valid", days: null, minutes: min };
    }
    const d = daysUntil(c.due, now);
    if (d === null) return { state: "pending", days: null };
    return { state: d < 0 ? "overdue" : d === 0 ? "today" : "scheduled", days: d };
  }
  /* ---------- Pagamento em partes: parte em Pix, parte em dinheiro/cartão/outro Pix. c.parts = [{at, amount, method, proof?}] ---------- */
  /* Alertas do comprovante lido (só avisa; NUNCA muda valor nem dá baixa). read = {amount, e2e, at, scheduled, failed, refund}; ctx = {expected, saleTs, now, dupE2e}.
     Devolve [{code, a?, b?}] com code: unread | sched | fail | refund | amount_diff | date_off | dup_e2e. */
  function proofFlags(read, ctx) {
    ctx = ctx || {}; const out = [];
    if (!read || (!(read.amount > 0) && !read.e2e && !read.at && !read.scheduled && !read.failed)) return [{ code: "unread" }];
    const nowMs = ctx.now ? Date.parse(ctx.now) : Date.now();
    if (read.failed) out.push({ code: "fail" });
    if (read.docType && read.docType !== "comprovante") out.push({ code: "notproof" });   // lido, mas não parece comprovante bancário (boleto, nota, tela qualquer)
    if (read.refund) out.push({ code: "refund" });
    const atMs = read.at ? Date.parse(read.at) : NaN;
    if (read.scheduled || (!Number.isNaN(atMs) && atMs > nowMs + 10 * 60000)) out.push({ code: "sched" });
    if (read.amount > 0 && ctx.expected > 0 && Math.round(read.amount * 100) !== Math.round(ctx.expected * 100)) out.push({ code: "amount_diff", a: read.amount, b: ctx.expected });
    if (!Number.isNaN(atMs) && ctx.saleTs) { const dd = x => { const d = new Date(x); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }; if (dd(atMs) !== dd(Date.parse(ctx.saleTs))) out.push({ code: "date_off", a: read.at }); }
    if (ctx.dupE2e) out.push({ code: "dup_e2e" });
    if (!out.length && !(read.amount > 0)) out.push({ code: "unread" });
    return out;
  }
  /* ---------- Gaveta de dinheiro (v7.13): abertura (troco inicial), sangria (retirada), reforço (entrada) e contagem ---------- */
  const DRAWER_TYPES = ["open", "out", "in", "count"];
  function drawerClean(arr) {
    return (Array.isArray(arr) ? arr : []).filter(m => m && typeof m === "object" && DRAWER_TYPES.includes(m.type) && Number.isFinite(Date.parse(m.ts)) && Number.isFinite(Number(m.amount)) && Number(m.amount) >= 0)
      .slice(-2000).map(m => ({ id: String(m.id || "").slice(0, 40) || "d" + Date.parse(m.ts), ts: new Date(m.ts).toISOString(), type: m.type, amount: Math.round(Number(m.amount) * 100) / 100, note: String(m.note || "").replace(/\s+/g, " ").trim().slice(0, 60) }));
  }
  const drawerKey = ts => { const d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  /* Resumo de um dia (key «AAAA-MM-DD»). cashSales = dinheiro recebido nas vendas desse dia (já sem o troco devolvido).
     esperado = abertura + vendas em dinheiro + reforços − sangrias; contado = última contagem do dia; diferença = contado − esperado (null sem contagem). */
  function drawerDay(moves, cashSales, key) {
    const list = drawerClean(moves).filter(m => drawerKey(m.ts) === key).sort((a, b) => a.ts.localeCompare(b.ts) || a.id.localeCompare(b.id));
    const sum = t => round2(list.filter(m => m.type === t).reduce((a, m) => a + m.amount, 0)), counts = list.filter(m => m.type === "count");
    const open = sum("open"), cin = sum("in"), out = sum("out"), sales = round2(Number(cashSales) || 0), expected = round2(open + sales + cin - out);
    const counted = counts.length ? counts[counts.length - 1].amount : null;
    return { key, moves: list, open, sales, in: cin, out, expected, counted, diff: counted === null ? null : round2(counted - expected) };
  }
  /* ---------- Juntar fechamentos (v7.14): cada aparelho/barraca exporta o fechamento do dia; o principal importa e soma ---------- */
  const PACK_METHODS = ["pix", "dinheiro", "cartao"], PACK_MAX = 2000000, PACK_SALES_MAX = 1500;
  const pnum = x => { const n = Number(x); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
  const pstr = (x, n) => String(x == null ? "" : x).replace(/\s+/g, " ").trim().slice(0, n);
  function packCleanData(o) {
    const by = {}; PACK_METHODS.forEach(m => { by[m] = pnum(o.byMethod && o.byMethod[m]); });
    const cnt = x => ({ n: Math.max(0, Math.round(Number(x && x.n) || 0)), total: pnum(x && x.total) });
    const dr = o.drawer || {};
    return {
      created: cnt(o.created), received: cnt(o.received), pending: cnt(o.pending), byMethod: by,
      items: (Array.isArray(o.items) ? o.items : []).slice(0, 300).map(i => ({ label: pstr(i.label, 60), qty: pnum(i.qty), total: pnum(i.total) })).filter(i => i.label),
      sales: (Array.isArray(o.sales) ? o.sales : []).slice(0, PACK_SALES_MAX).map(x => ({ ts: Number.isFinite(Date.parse(x.ts)) ? new Date(x.ts).toISOString() : "", code: pstr(x.code, 30), amount: pnum(x.amount), method: pstr(x.method, 20), state: ["recebido", "pendente", "cancelado"].includes(x.state) ? x.state : "pendente", client: pstr(x.client, 40) })),
      drawer: { open: pnum(dr.open), sales: pnum(dr.sales), in: pnum(dr.in), out: pnum(dr.out), expected: pnum(dr.expected), counted: dr.counted === null || dr.counted === undefined ? null : pnum(dr.counted), diff: dr.diff === null || dr.diff === undefined ? null : pnum(dr.diff) }
    };
  }
  /* o aparelho monta o seu pacote do dia: {charges: closingSummary, items, sales, drawer: drawerDay, store?} */
  function closingPack(parts, meta) {
    meta = meta || {}; parts = parts || {};
    const by = Object.assign({ pix: 0, dinheiro: 0, cartao: 0 }, parts.byMethod || {});
    return Object.assign({ app: "leitor-qr-peppe", kind: "fechamento", v: 1, id: pstr(meta.id, 40) || "f" + Date.now().toString(36), device: pstr(meta.device, 40) || "aparelho", label: pstr(meta.label, 40) || "Barraca", day: pstr(meta.day, 10), exportedAt: (meta.now instanceof Date ? meta.now : new Date()).toISOString() }, packCleanData(Object.assign({}, parts, { byMethod: by })));
  }
  function closingPackParse(text) {
    try {
      if (typeof text !== "string" || text.length > PACK_MAX) return { ok: false, error: "size" };
      const o = JSON.parse(text);
      if (o && o.app === "leitor-qr-peppe" && o.kind !== "fechamento") return { ok: false, error: o.data && typeof o.data === "object" ? "backup" : "other" };
      if (!o || o.app !== "leitor-qr-peppe" || o.kind !== "fechamento" || o.v !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.day || "")) || !Number.isFinite(Date.parse(o.exportedAt))) return { ok: false, error: "format" };
      return { ok: true, pack: Object.assign({ app: o.app, kind: o.kind, v: 1, id: pstr(o.id, 40) || "f?", device: pstr(o.device, 40) || "?", label: pstr(o.label, 40) || "Barraca", day: o.day, exportedAt: new Date(o.exportedAt).toISOString() }, packCleanData(o)) };
    } catch { return { ok: false, error: "json" }; }
  }
  /* Guarda um pacote na lista: o mesmo aparelho+dia substitui o anterior (vale o mais novo; reimportar não duplica). Devolve {list, status: "novo"|"atualizado"|"antigo"} */
  function closingStore(list, pack, max) {
    const arr = (Array.isArray(list) ? list : []).slice(), i = arr.findIndex(p => p.device === pack.device && p.day === pack.day);
    if (i >= 0) { if (Date.parse(arr[i].exportedAt) > Date.parse(pack.exportedAt)) return { list: arr, status: "antigo" }; arr[i] = pack; return { list: arr, status: "atualizado" }; }
    arr.push(pack); return { list: arr.slice(-(max || 40)), status: "novo" };
  }
  /* Soma vários pacotes (de um mesmo dia ou não): totais, forma de pagamento, itens e gaveta */
  function closingMerge(packs) {
    const T = { sources: 0, created: { n: 0, total: 0 }, received: { n: 0, total: 0 }, pending: { n: 0, total: 0 }, byMethod: { pix: 0, dinheiro: 0, cartao: 0 }, items: [], drawer: { open: 0, sales: 0, in: 0, out: 0, expected: 0, counted: 0, diff: 0, nCount: 0 } }, it = new Map();
    (packs || []).forEach(p => {
      T.sources++; ["created", "received", "pending"].forEach(k => { T[k].n += p[k].n; T[k].total += p[k].total; }); PACK_METHODS.forEach(m => { T.byMethod[m] += p.byMethod[m]; });
      p.items.forEach(i => { const x = it.get(i.label) || { label: i.label, qty: 0, total: 0 }; x.qty += i.qty; x.total += i.total; it.set(i.label, x); });
      ["open", "sales", "in", "out", "expected"].forEach(k => { T.drawer[k] += p.drawer[k]; }); if (p.drawer.counted !== null) { T.drawer.counted += p.drawer.counted; T.drawer.diff += p.drawer.diff || 0; T.drawer.nCount++; }
    });
    ["created", "received", "pending"].forEach(k => { T[k].total = round2(T[k].total); }); PACK_METHODS.forEach(m => { T.byMethod[m] = round2(T.byMethod[m]); }); Object.keys(T.drawer).forEach(k => { if (k !== "nCount") T.drawer[k] = round2(T.drawer[k]); });
    T.items = [...it.values()].map(x => ({ label: x.label, qty: round2(x.qty), total: round2(x.total) })).sort((a, b) => b.qty - a.qty || b.total - a.total);
    return T;
  }
  /* Conferência bancária: «Marcar como pago» no balcão (Pix) deixa a venda valendo, porém «aguardando conferência bancária»; só a Conferência/extrato confirma.
     Marcas: bankWait (balcão marcou) e bankOk {at, via} (conferido). Em conta dividida a marca fica em cada parte (share). */
  function bankObj(c, i) { return i === null || i === undefined ? c : (c && c.split && c.split.shares && c.split.shares[i]) || null; }
  function bankMark(c, i) { const o = bankObj(c, i); if (!o) return false; o.bankWait = true; delete o.bankOk; if (c) c.dirty = true; return true; }
  function bankConfirm(c, i, via, at) { const o = bankObj(c, i); if (!o) return false; o.bankOk = { at: at || new Date().toISOString(), via: via || "manual" }; if (c) c.dirty = true; return true; }
  /* Observação/divergência da conferência: fica na venda (ou na parte) e vai para CSV, PDF, impressão e Painel. kind: "div" (divergência) | "nota". Texto vazio apaga. */
  function bankNote(c, i, kind, text) {
    const o = bankObj(c, i); if (!o) return false; const tx = String(text || "").replace(/\s+/g, " ").trim().slice(0, 240);
    if (!tx) delete o.bankNote; else o.bankNote = { kind: kind === "div" ? "div" : "nota", text: tx, at: new Date().toISOString() };
    if (c) c.dirty = true; return true;
  }
  function bankState(c, i) {   // "" (não se aplica) | "wait" (aguardando conferência bancária) | "ok" (conferido)
    const o = bankObj(c, i); if (!o || !c) return "";
    const done = i === null || i === undefined ? !!c.received : o.state === "paid"; if (!done) return "";
    if (o.bankOk || ((i === null || i === undefined) && (c.stmtId || c.bankPaid))) return "ok";
    return o.bankWait ? "wait" : "";
  }
  const PAY_METHODS = ["pix", "dinheiro", "cartao", "outro"];
  function payPaid(c) { return Math.round(((c && c.parts) || []).reduce((a, p) => a + (Number(p.amount) || 0), 0) * 100) / 100; }
  // quanto ainda falta receber (cobrança já marcada como recebida, mesmo sem partes, não deve nada)
  function payRest(c) { if (!c) return 0; if (c.received && !(c.parts && c.parts.length)) return 0; return Math.max(0, Math.round(((Number(c.amount) || 0) - payPaid(c)) * 100) / 100); }
  function payAdd(c, p) {
    const amt = Math.round(Math.min(Number(p && p.amount) || 0, payRest(c)) * 100) / 100; if (!(amt > 0)) return null;
    const part = { at: (p && p.at) || new Date().toISOString(), amount: amt, method: PAY_METHODS.includes(p && p.method) ? p.method : "outro" }; if (p && p.proof) part.proof = p.proof;
    (c.parts = c.parts || []).push(part); c.dirty = true;
    if (part.method === "pix" && !c.split) c.bankWait = true;   // Pix marcado no balcão: aguarda a conferência bancária
    if (c.split && c.split.shares) {   // conta dividida: o pagamento fecha uma parte (a indicada, ou a primeira aberta de mesmo valor)
      const cents = x => Math.round(x * 100), sh = c.split.shares, idx = Number.isInteger(p && p.share) ? p.share : (() => { const open = sh.filter(s => s.state !== "paid" && cents(s.amount) === cents(amt)); const s = open.find(x => x.method === part.method) || open[0]; return s ? s.i : -1; })();
      const s = sh[idx]; if (s && s.state !== "paid") { part.share = idx; s.state = "paid"; s.method = part.method; s.paidAt = part.at; if (part.method === "pix") { s.bankWait = true; delete s.bankOk; } }
    }
    if (payRest(c) <= 0.004) { c.received = true; c.receivedAt = part.at; }
    return part;
  }
  /* ---------- Conta dividida: c.split = { n, shares: [{ i, amount, method, state: "open"|"paid", payer?, paidAt? }] }.
     O que entra no caixa continua em c.parts (cada parte paga vira um item lá, com part.share = i): a divisão é só o plano de cobrança. ---------- */
  const SPLIT_MAX = 12, SPLIT_METHODS = ["pix", "dinheiro", "cartao"];
  function splitEqual(total, n) {   // R$ 100 em 3 → 33,34 · 33,33 · 33,33 (os centavos que sobram vão uma a uma para as primeiras partes)
    const cents = Math.round((Number(total) || 0) * 100), k = Math.max(2, Math.min(SPLIT_MAX, n | 0)), base = Math.floor(cents / k), extra = cents - base * k;
    return Array.from({ length: k }, (_, i) => (base + (i < extra ? 1 : 0)) / 100);
  }
  /* «Valores diferentes»: quem digita uma parte a «fixa»; o que sobra da conta é dividido entre as partes ainda livres (centavos às primeiras).
     Nenhuma parte passa de total − (fixas) − R$ 0,01 por parte livre, então a soma nunca estoura a conta. Se todas as outras já estão fixas, a seguinte é liberada para absorver a diferença.
     rows: [{amount, fixed}] · devolve { rows, max, clamped } (não altera a lista recebida). */
  function splitRebalance(total, rows, idx, value) {
    const T = Math.round((Number(total) || 0) * 100), n = rows.length, out = rows.map(r => ({ amount: Number(r.amount) || 0, fixed: !!r.fixed }));
    if (n < 2 || idx < 0 || idx >= n || T < n) return { rows: out, max: 0, clamped: false };
    if (out.every((r, i) => i === idx || r.fixed)) out[(idx + 1) % n].fixed = false;   // ninguém livre: libera a próxima
    const free = out.map((r, i) => i !== idx && !r.fixed ? i : -1).filter(i => i >= 0);
    const F = out.reduce((a, r, i) => a + (i !== idx && r.fixed ? Math.round(r.amount * 100) : 0), 0), max = T - F - free.length;
    let v = Math.round((Number(value) || 0) * 100); const clamped = v > max; v = Math.max(1, Math.min(v, max));
    out[idx].amount = v / 100; out[idx].fixed = true;
    const rest = T - F - v, base = Math.floor(rest / free.length), extra = rest - base * free.length;
    free.forEach((i, k) => { out[i].amount = (base + (k < extra ? 1 : 0)) / 100; });
    return { rows: out, max: max / 100, clamped };
  }
  function splitSet(c, shares) {   // monta (ou refaz, se nada foi pago ainda) o plano. Devolve { ok, why }
    if (!c || c.received || c.cancelled) return { ok: false, why: "closed" };
    if (payPaid(c) > 0 || (c.split && c.split.shares.some(s => s.state === "paid"))) return { ok: false, why: "paid" };
    if (!Array.isArray(shares) || shares.length < 2 || shares.length > SPLIT_MAX) return { ok: false, why: "count" };
    const list = shares.map((s, i) => ({ i, amount: Math.round((Number(s && s.amount) || 0) * 100) / 100, method: SPLIT_METHODS.includes(s && s.method) ? s.method : "pix", state: "open" }));
    if (list.some(s => !(s.amount > 0))) return { ok: false, why: "zero" };
    if (Math.round(list.reduce((a, s) => a + s.amount * 100, 0)) !== Math.round(Number(c.amount) * 100)) return { ok: false, why: "sum" };
    c.split = { n: list.length, shares: list }; c.dirty = true; return { ok: true };
  }
  function splitInfo(c) {
    const sh = c && c.split && Array.isArray(c.split.shares) ? c.split.shares : [], paid = sh.filter(s => s.state === "paid");
    return { n: sh.length, paid: paid.length, open: sh.length - paid.length, rest: Math.round(sh.filter(s => s.state !== "paid").reduce((a, s) => a + s.amount * 100, 0)) / 100, shares: sh };
  }
  function splitPay(c, i, o) {   // recebe a parte i (forma pode mudar na hora). Devolve a parte do caixa ou null
    const s = c && c.split && c.split.shares[i]; if (!s || s.state === "paid" || c.cancelled) return null;
    const part = payAdd(c, { amount: s.amount, method: o && o.method || s.method, at: o && o.at, proof: o && o.proof, share: i }); if (!part) return null;
    if (o && o.payer) splitPayer(c, i, o.payer); return part;
  }
  function splitPayer(c, i, name) { const s = c && c.split && c.split.shares[i]; if (!s) return false; s.payer = nameCase(name).slice(0, 30); if (!s.payer) delete s.payer; c.dirty = true; return true; }
  /* Ajustar o valor de uma parte ABERTA (alguém avisou que paga mais ou menos): as outras partes abertas absorvem a diferença; partes já pagas não mudam. */
  function splitAdjust(c, i, value) {
    const sh = c && c.split && c.split.shares, s = sh && sh[i]; if (!s || c.received || c.cancelled) return { ok: false, why: "closed" };
    if (s.state === "paid") return { ok: false, why: "paid" };
    const open = sh.filter(x => x.state !== "paid"); if (open.length < 2) return { ok: false, why: "one" };
    const paidC = sh.filter(x => x.state === "paid").reduce((a, x) => a + Math.round(x.amount * 100), 0), restTotal = (Math.round(c.amount * 100) - paidC) / 100;
    const k = open.indexOf(s), b = splitRebalance(restTotal, open.map(x => ({ amount: x.amount, fixed: false })), k, value);
    if (!b.max) return { ok: false, why: "sum" };
    open.forEach((x, n) => { if (Math.round(x.amount * 100) !== Math.round(b.rows[n].amount * 100)) { x.amount = b.rows[n].amount; delete x.payload; delete x.ref; } });
    c.dirty = true; return { ok: true, clamped: b.clamped, max: b.max };
  }
  /* Desfazer uma parte paga por engano: tira o pagamento do caixa e reabre a parte (a conta, se estava fechada, volta a ficar aberta). */
  function splitUndo(c, i) {
    const s = c && c.split && c.split.shares[i]; if (!s || s.state !== "paid" || c.cancelled) return false;
    const k = (c.parts || []).findIndex(p => p.share === i); if (k < 0) return false;
    c.parts.splice(k, 1); s.state = "open"; delete s.paidAt; delete s.cash; delete s.card; delete s.bankWait; delete s.bankOk;
    if (c.received) { c.received = false; delete c.receivedAt; } c.dirty = true; return true;
  }
  function splitReset(c) { if (c && c.split) { c.split.shares.forEach(s => { s.state = "open"; delete s.paidAt; delete s.bankWait; delete s.bankOk; }); c.dirty = true; } }
  // Máscara de data/hora enquanto digita: 08122026 → 08/12/2026 · 081220261755 → 08/12/2026 17:55
  function maskDateTime(str) {
    const d = String(str || "").replace(/\D/g, "").slice(0, 12); let o = d.slice(0, 2);
    if (d.length > 2) o += "/" + d.slice(2, 4); if (d.length > 4) o += "/" + d.slice(4, 8); if (d.length > 8) o += " " + d.slice(8, 10); if (d.length > 10) o += ":" + d.slice(10, 12);
    return o;
  }
  function chargesSummary(list, now) {
    const s = { pending: 0, received: 0, nPending: 0, nReceived: 0, nOverdue: 0 };
    (list || []).forEach(c => {
      if (c.received) { s.received += c.amount; s.nReceived++; return; }
      s.pending += payRest(c); s.received += payPaid(c); s.nPending++;
      const st = chargeState(c, now).state;
      if (st === "overdue" || st === "expired") s.nOverdue++;
    });
    s.pending = Math.round(s.pending * 100) / 100; s.received = Math.round(s.received * 100) / 100;
    return s;
  }
  // Número para wa.me: só dígitos; 10 ou 11 dígitos = Brasil (+55). Vazio se inválido (então o WhatsApp pede o contato).
  /* Calculadora simples e segura (sem eval): + − × ÷ ( ) e %. «100 − 5%» = 95 (percentual sobre o que vem antes); «50%» sozinho = 0,5. Devolve reais com 2 casas, ou null se a conta for inválida. */
  function calcExpr(src) {
    let s = String(src == null ? "" : src).replace(/R\$/gi, "").replace(/[\s\u00a0]/g, "").replace(/[×xX*]/g, "*").replace(/[÷/]/g, "/").replace(/[−–—]/g, "-").replace(/,/g, ".");
    if (!s || s.length > 80 || !/^[0-9.+\-*/()%]+$/.test(s)) return null;
    let i = 0, bad = false;
    const peek = () => s[i];
    function number() {
      let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const str = s.slice(i, j); if (!str || (str.match(/\./g) || []).length > 1 || str === ".") { bad = true; return 0; }
      i = j; return parseFloat(str);
    }
    function factor() {
      if (peek() === "-") { i++; const f = factor(); return { v: -f.v, pct: false, raw: -f.v }; }
      if (peek() === "+") { i++; return factor(); }
      let v, lit = false;
      if (peek() === "(") { i++; v = expr(); if (peek() !== ")") { bad = true; return { v: 0 }; } i++; } else { v = number(); lit = true; }
      if (peek() === "%") { i++; return { v: v / 100, pct: lit, raw: v }; }
      return { v, pct: false };
    }
    function term() {
      let a = factor();
      while (!bad && (peek() === "*" || peek() === "/")) {
        const op = s[i++], b = factor();
        if (op === "/" && b.v === 0) { bad = true; return { v: 0 }; }
        a = { v: op === "*" ? a.v * b.v : a.v / b.v, pct: false };
      }
      return a;
    }
    function expr() {
      let a = term().v;
      while (!bad && (peek() === "+" || peek() === "-")) {
        const op = s[i++], b = term();
        const add = b.pct ? a * b.raw / 100 : b.v;
        a = op === "+" ? a + add : a - add;
      }
      return a;
    }
    const v = expr();
    if (bad || i !== s.length || !Number.isFinite(v) || Math.abs(v) > 1e9) return null;
    return Math.round(v * 100) / 100;
  }
  /* Atalhos de desconto/acréscimo configuráveis: «À vista -5; Fiel -10; Taxa +3». Cada item: nome opcional + percentual com sinal. */
  const ADJ_DEFAULT = [{ l: "", p: -5 }, { l: "", p: -10 }, { l: "", p: 10 }];
  function parseAdjPresets(str) {
    const out = [];
    String(str == null ? "" : str).split(/[;\n]+/).forEach(part => {
      const m = part.trim().replace(/[−–—]/g, "-").match(/^(.*?)\s*([+-]?)\s*(\d+(?:[.,]\d+)?)\s*%?$/); if (!m) return;
      const v = parseFloat(m[3].replace(",", ".")); if (!(v > 0) || v > 100) return;
      const label = m[1].replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 18);
      const sign = m[2] === "+" ? 1 : m[2] === "-" ? -1 : (label ? -1 : 0); if (!sign) return;   // «5» sem sinal e sem nome é ambíguo: ignora
      out.push({ l: label, p: sign * v });
    });
    return out.slice(0, 6);
  }
  const adjPresetsText = list => (list || []).map(x => (x.l ? x.l + " " : "") + (x.p > 0 ? "+" : "-") + String(Math.abs(x.p)).replace(".", ",")).join("; ");
  /* Apelidos do recebedor (Ajustes): um por linha ou separados por «;». Até 8, 3–60 letras/números. */
  function parseAliases(str) {
    const seen = new Set(), out = [];
    String(str == null ? "" : str).split(/[\n;]+/).forEach(p => {
      const a = p.replace(/[^\p{L}\p{N} .,&'\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60), k = a.toLowerCase();
      if (a.length >= 3 && !seen.has(k)) { seen.add(k); out.push(a); }
    });
    return out.slice(0, 8);
  }
  function waPhone(raw) {
    let d = String(raw || "").replace(/\D/g, "");
    if (d.length === 10 || d.length === 11) d = "55" + d;
    return d.length >= 12 && d.length <= 15 ? d : "";
  }
  // Emojis fora do alfabeto básico (😊 🌸…) chegam como «�» no WhatsApp Web do computador quando vêm por link wa.me: com noAstral eles saem do texto (e o espaço sobrando também).
  const stripAstral = s => String(s == null ? "" : s).replace(/[\u{1F000}-\u{1FFFF}\u{E0000}-\u{E007F}]\uFE0F?/gu, "").replace(/[ \t]+(?=\n|$)/g, "").replace(/ {2,}/g, " ");
  function waLink(phone, text, opts) {
    const p = waPhone(phone);
    return "https://wa.me/" + p + "?text=" + encodeURIComponent(opts && opts.noAstral ? stripAstral(text) : text);
  }


  /* Link de pagamento de um toque: <endereço do app>/pagar.html#p=<código Pix>. O código vai depois do «#», que o navegador não envia a servidor nenhum. Só https (ou localhost para testes). */
  function payBase(raw) {
    let u; try { u = new URL(String(raw || "").trim()); } catch { return ""; }
    if (!(u.protocol === "https:" || (u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)))) return "";
    return u.origin + u.pathname.replace(/[^/]*$/, "");
  }
  function payLink(base, payload) {
    const b = payBase(base), p = String(payload || "").trim();
    return b && /^000201/.test(p) && p.length <= 600 ? b + "pagar.html#p=" + encodeURIComponent(p) : "";
  }
  function payLinkParse(hash) {
    const m = /[#&]p=([^&]+)/.exec(String(hash || "")); if (!m) return "";
    let p = ""; try { p = decodeURIComponent(m[1]); } catch { return ""; }
    return /^000201/.test(p) && p.length <= 600 ? p : "";
  }
  // Endereço "intent:" do Android para tentar abrir o app instalado do banco (só pacotes conferidos). Vazio se não houver.
  function bankAppIntent(bank) {
    return bank && /^[A-Za-z][\w.]+$/.test(bank.pkg || "") ? "intent://#Intent;package=" + bank.pkg + ";end" : "";
  }


  // Para onde mover o celular para centralizar o código (o código à esquerda na imagem => mover para a esquerda). "" = já centralizado.
  function guideDirection(box) {
    if (!box) return "";
    const dx = box.cx - 0.5, dy = box.cy - 0.5;
    if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return "";
    return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : (dy < 0 ? "up" : "down");
  }


  /* ---------- Máscaras de digitação (BR) e validações de CPF/CNPJ ---------- */
  const onlyDigits = s => String(s == null ? "" : s).replace(/\D/g, "");
  // Valor em reais digitado "da direita para a esquerda": 2590 -> "R$ 25,90"
  function moneyMask(raw) {
    let d = onlyDigits(raw).replace(/^0+/, "").slice(0, 11);
    if (!d) return "";
    d = d.padStart(3, "0");
    const int = d.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, "."), cents = d.slice(-2);
    return "R$ " + int + "," + cents;
  }
  // Texto -> "25.90" (string para o Pix) ou "". Aceita "R$ 1.234,56", "25,9" e "25.9".
  function moneyParse(text) {
    const s = String(text == null ? "" : text).replace(/[R$\s]/g, "");
    if (!s) return "";
    let n;
    if (s.includes(",")) n = Number(s.replace(/\./g, "").replace(",", "."));
    else n = Number(s);
    return Number.isFinite(n) && n > 0 ? n.toFixed(2) : "";
  }
  function cpfMask(raw) {
    const d = onlyDigits(raw).slice(0, 11);
    return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3-$4");
  }
  function cnpjMask(raw) {
    const d = onlyDigits(raw).slice(0, 14);
    return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3/$4").replace(/^(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, "$1.$2.$3/$4-$5");
  }
  function phoneMask(raw) {
    let d = onlyDigits(raw);
    if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length <= 2) return d.length ? "(" + d : "";
    if (d.length <= 6) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    if (d.length <= 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }
  const KEY_TYPES = ["auto", "cpf", "cnpj", "phone", "email", "evp"];
  function keyMask(type, raw) {
    if (type === "cpf") return cpfMask(raw);
    if (type === "cnpj") return cnpjMask(raw);
    if (type === "phone") return phoneMask(raw);
    if (type === "email") return String(raw || "").replace(/\s/g, "").toLowerCase();
    if (type === "evp") return String(raw || "").replace(/[^0-9a-fA-F-]/g, "").toLowerCase().slice(0, 36);
    return String(raw == null ? "" : raw);
  }
  function cpfValid(raw) {
    const d = onlyDigits(raw);
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
  }
  function cnpjValid(raw) {
    const d = onlyDigits(raw);
    if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
    const dv = n => { const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * w[i]; const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
  }
  // Identificador automático da cobrança (vai no txid do Pix): PEP + AAMMDD + sequência do dia (4 dígitos). 14 caracteres.
  /* ---------- Caixa da rodada (bingo/festa): vendas «rodada» + pagamentos «rodada_paga» → totais por rodada e por vendedor ---------- */
  function caixaResumo(events, o) {
    o = o || {}; const from = o.from ? Date.parse(o.from) : 0, to = o.to ? Date.parse(o.to) : Infinity, r2x = x => Math.round(x * 100) / 100;
    const vendas = new Map(), paid = new Map();
    for (const e of events || []) {
      const p = e && e.payload || {}, id = String(p.chargeId || "").slice(0, 40); if (!id) continue;
      if (e.kind === "rodada" && !vendas.has(id)) vendas.set(id, { id, ts: e.ts, sector: e.sector_id, user: e.user_id, seller: String(p.seller || "").slice(0, 30), code: String(p.code || "").slice(0, 16), total: r2x(Number(p.total) || 0), items: (Array.isArray(p.items) ? p.items : []).slice(0, 24).map(i => ({ label: String(i.label || "").slice(0, 24), qty: Math.max(1, i.qty | 0), price: Number(i.price) || 0 })), paid: false, paidAt: "" });
      else if (e.kind === "rodada_paga" && !paid.has(id)) paid.set(id, e.ts);
    }
    const sales = [], rod = {}, vend = {}, T = { pago: 0, pend: 0, nPago: 0, nPend: 0, folhasPagas: 0, folhasPend: 0 };
    for (const v of vendas.values()) {
      const t = Date.parse(v.ts); if (t < from || t > to) continue;
      if (paid.has(v.id)) { v.paid = true; v.paidAt = paid.get(v.id); }
      sales.push(v);
      const qtd = v.items.reduce((s, i) => s + i.qty, 0), key = v.seller || ("#" + v.user), V = vend[key] || (vend[key] = { seller: v.seller || "?", n: 0, pago: 0, pend: 0 });
      V.n++; if (v.paid) { V.pago += v.total; T.pago += v.total; T.nPago++; T.folhasPagas += qtd; } else { V.pend += v.total; T.pend += v.total; T.nPend++; T.folhasPend += qtd; }
      v.items.forEach(i => { const R = rod[i.label] || (rod[i.label] = { label: i.label, qtyPaga: 0, valorPago: 0, qtyPend: 0, valorPend: 0 }), val = i.qty * i.price; if (v.paid) { R.qtyPaga += i.qty; R.valorPago += val; } else { R.qtyPend += i.qty; R.valorPend += val; } });
    }
    sales.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
    const rnd = o2 => { Object.keys(o2).forEach(k => { if (typeof o2[k] === "number") o2[k] = r2x(o2[k]); }); return o2; };
    return { sales, totais: rnd(T), porRodada: Object.values(rod).map(rnd).sort((a, b) => (b.valorPago + b.valorPend) - (a.valorPago + a.valorPend)), porVendedor: Object.values(vend).map(rnd).sort((a, b) => b.pago - a.pago) };
  }

  // Código da venda (vai na mensagem do Pix e fica na cobrança): VENDEDOR-DDMM-SEQ (ex.: ANA-0212-001). Liga comprovante e cobrança mesmo com valores iguais.
  function sellerSlug(name) { const w = stripAccents(String(name || "")).toUpperCase().replace(/[^A-Z0-9 ]/g, " ").trim().split(/\s+/)[0] || ""; return w.length >= 2 ? w.slice(0, 3) : "VND"; }
  function saleCode(seller, now, seq) {
    const d = now instanceof Date ? now : new Date(), p = x => String(x).padStart(2, "0");
    return sellerSlug(seller) + "-" + p(d.getDate()) + p(d.getMonth() + 1) + "-" + String(Math.max(1, seq | 0)).padStart(3, "0");
  }
  // Forma comparável: maiúsculas, sem pontuação e com as trocas típicas de OCR (O/Q/D→0, I/L→1, S→5, B→8, Z→2) aplicadas dos dois lados.
  function canonCode(s) { return stripAccents(String(s || "")).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[OQD]/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2"); }
  function codeInText(code, texts) { const c = canonCode(code); return c.length >= 8 && [].concat(texts || []).some(x => canonCode(x).includes(c)); }
  function chargeRef(now, n) {
    const d = now instanceof Date ? now : new Date();
    const p = x => String(x).padStart(2, "0");
    return "PEP" + p(d.getFullYear() % 100) + p(d.getMonth() + 1) + p(d.getDate()) + String(Math.max(1, n | 0)).padStart(4, "0").slice(-4);
  }


  /* ---------- Recursos ligáveis (tela inicial enxuta) ---------- */
  const FEATURES = ["gen", "pix", "batch", "library", "stats", "voce"];
  const FEATURE_PAGE = { gen: "generate", pix: "pix", batch: "batch", library: "library", stats: "stats", voce: "voce" };
  const PROFILES = {
    read: [], pix: ["pix", "library", "voce"], stock: ["batch", "library"], all: FEATURES.slice()
  };
  // Quem já usa o app (tem dados) continua com tudo ligado; quem chega agora começa só com "Ler".
  function featureDefaults(hasData) { const o = {}; FEATURES.forEach(f => { o[f] = f === "voce" ? true : !!hasData; }); return o; }   // «Você» sempre existiu: continua ligada para todos até a pessoa desligar
  function featuresFromProfile(name) { const on = PROFILES[name] || []; const o = {}; FEATURES.forEach(f => { o[f] = on.includes(f); }); return o; }
  function cleanFeatures(x, fallback) {
    const o = {}; FEATURES.forEach(f => { o[f] = x && typeof x === "object" && typeof x[f] === "boolean" ? x[f] : (f === "voce" ? true : !!(fallback && fallback[f])); }); return o;
  }
  // A página só abre se for fixa (ler/configurações) ou se o recurso estiver ligado.
  function pageEnabled(page, features) {
    if (page === "read" || page === "settings") return true;
    if (page === "voce") return !features || features.voce !== false;   // ausente = ligada (quem já usava o app não perde a aba)
    const f = FEATURES.find(k => FEATURE_PAGE[k] === page);
    return !!(f && features && features[f]);
  }

  /* ---------- Backup dos dados locais ---------- */
  const BACKUP_MAX = 4 * 1024 * 1024;
  const backupKeyOk = k => /^peppe-[a-z]+$/.test(k) && k !== "peppe-cam" && k !== "peppe-cloud" && k !== "peppe-draft";   // rascunho de venda: só do aparelho, restaurar um velho confundiria
  function backupBuild(entries, version, now) {
    const data = {};
    Object.keys(entries || {}).filter(backupKeyOk).sort().forEach(k => { if (typeof entries[k] === "string") data[k] = entries[k]; });
    return { app: "leitor-qr-peppe", version: String(version || ""), exportedAt: (now instanceof Date ? now : new Date()).toISOString(), data };
  }
  function backupParse(text) {
    try {
      if (typeof text !== "string" || text.length > BACKUP_MAX) return { ok: false, error: "size" };
      const o = JSON.parse(text);
      if (!o || o.app !== "leitor-qr-peppe" || !o.data || typeof o.data !== "object" || Array.isArray(o.data)) return { ok: false, error: "format" };
      const data = {};
      Object.keys(o.data).forEach(k => {
        if (backupKeyOk(k) && typeof o.data[k] === "string") { try { JSON.parse(o.data[k]); data[k] = o.data[k]; } catch { if (k === "peppe-lang" || k === "peppe-theme") data[k] = o.data[k]; } }
      });
      const n = Object.keys(data).length;
      return n ? { ok: true, data, count: n, exportedAt: String(o.exportedAt || ""), version: String(o.version || "") } : { ok: false, error: "empty" };
    } catch { return { ok: false, error: "format" }; }
  }


  // Modelos de mensagem: troca {variavel} pelo valor; some espaços duplicados e ajusta pontuação quando a variável fica vazia.
  function fillTemplate(str, vars) {
    return String(str || "").replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : ""))
      .replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?;:])/g, "$1").replace(/ +\n/g, "\n").trim();
  }


  /* ---------- Fechamento de caixa (cobranças Pix) ---------- */
  // Intervalo [início, fim) em horário local: "day" = hoje, "week" = últimos 7 dias, "month" = mês corrente.
  function periodRange(kind, now) {
    const n = now instanceof Date ? now : new Date(), d0 = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    if (kind === "week") return [new Date(d0.getTime() - 6 * 86400000), new Date(d0.getTime() + 86400000)];
    if (kind === "month") return [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 1)];
    return [d0, new Date(d0.getTime() + 86400000)];
  }
  const round2 = x => Math.round(x * 100) / 100;
  function closingSummary(list, now, kind) {
    const [a, b] = periodRange(kind, now), within = iso => { const t = new Date(iso).getTime(); return Number.isFinite(t) && t >= a.getTime() && t < b.getTime(); };
    const s = { from: a, to: b, created: { n: 0, total: 0 }, received: { n: 0, total: 0 }, pending: { n: 0, total: 0 }, overdue: 0, byClient: [], byMethod: {}, partial: 0, excess: { n: 0, total: 0 } };
    const map = new Map();
    const row = name => { const k = name || ""; if (!map.has(k)) map.set(k, { client: k, pendingN: 0, pending: 0, receivedN: 0, received: 0 }); return map.get(k); };
    (list || []).forEach(c => {
      if (within(c.ts)) { s.created.n++; s.created.total += c.amount; }
      if (c.excess && (c.excess.status === "devolver" || c.excess.status === "decidir")) { s.excess.n++; s.excess.total += Number(c.excess.amount) || 0; }   // dinheiro do cliente em mãos: obrigação até marcar como devolvido
      const parts = c.parts || [], by = (m, v) => { s.byMethod[m] = (s.byMethod[m] || 0) + v; };
      if (c.received) {
        if (within(c.receivedAt || c.ts)) { s.received.n++; s.received.total += c.amount; const r = row(c.client); r.receivedN++; r.received += c.amount; }
        if (parts.length) parts.forEach(p => { if (within(p.at)) by(p.method, p.amount); }); else if (within(c.receivedAt || c.ts)) by("pix", c.amount);
      } else {
        parts.forEach(p => { if (within(p.at)) { s.received.total += p.amount; row(c.client).received += p.amount; by(p.method, p.amount); } });
        if (parts.length) s.partial++;
        const rest = payRest(c); s.pending.n++; s.pending.total += rest; const r = row(c.client); r.pendingN++; r.pending += rest;
        const st = chargeState(c, now).state; if (st === "overdue" || st === "expired") s.overdue++;
      }
    });
    ["created", "received", "pending"].forEach(k => { s[k].total = round2(s[k].total); }); s.excess.total = round2(s.excess.total);
    s.byClient = Array.from(map.values()).map(r => Object.assign(r, { pending: round2(r.pending), received: round2(r.received) }))
      .sort((x, y) => (y.pending - x.pending) || (y.received - x.received) || x.client.localeCompare(y.client));
    return s;
  }
  /* ---------- Conferência com o banco: cada Pix gerado, na ordem em que foi criado ---------- */
  function pixLista(list, now, kind, onlyPending) {
    const [a, b] = periodRange(kind, now), rows = [];
    (list || []).forEach(c => {
      const t0 = new Date(c.ts).getTime(); if (!Number.isFinite(t0) || t0 < a.getTime() || t0 >= b.getTime()) return;
      if (!(Number(c.amount) > 0)) return;                                   // cobrança sem valor não tem o que conferir
      if (c.cancelled) return;                                               // cancelada/substituída: não é mais esperada no banco
      const wst = bankState(c, null), state = c.received ? (wst === "wait" ? "aguardando" : "recebido") : (c.proofIds && c.proofIds.length) ? "foto" : "pendente";
      if (c.split && c.split.shares && c.split.shares.length) {   // conta dividida: cada parte em Pix é uma linha esperada no banco (as de dinheiro/cartão não passam pelo banco)
        c.split.shares.filter(s => s.method === "pix").forEach(s => {
          const sst = s.state === "paid" ? (bankState(c, s.i) === "wait" ? "aguardando" : "recebido") : (c.proofIds && c.proofIds.length) ? "foto" : "pendente"; if (onlyPending && sst === "recebido") return;
          rows.push({ bank: bankState(c, s.i), id: c.id, key: c.id + "#" + s.i, share: s.i, ts: c.ts, code: (c.code || "") + " · " + (s.i + 1) + "/" + c.split.n, ref: c.ref || "", amount: round2(Number(s.amount)), client: s.payer || c.client || "", desc: c.desc || "", itens: "", items: [], state: sst, receivedAt: s.paidAt || "" });
        });
        return;
      }
      if (onlyPending && c.received && state !== "aguardando") return;
      rows.push({ bank: bankState(c, null), id: c.id, key: c.id, ts: c.ts, code: c.code || "", ref: c.ref || "", amount: round2(Number(c.amount)), client: c.client || "", desc: c.desc || "", itens: Array.isArray(c.rodada) && c.rodada.length ? c.rodada.map(i => i.qty + "× " + i.label).join(", ") : "", items: Array.isArray(c.rodada) ? c.rodada.map(i => { const q = Math.max(1, i.qty | 0), has = i.price !== undefined && i.price !== null && Number.isFinite(Number(i.price)); return { q, label: String(i.label || ""), price: has ? round2(Number(i.price)) : null, v: has ? round2(q * Number(i.price)) : null }; }) : [], state, receivedAt: c.received ? (c.receivedAt || "") : "", fotos: (c.proofIds || []).length });
    });
    const byId = new Map((list || []).map(c => [c.id, c]));
    rows.forEach(r => { const c = byId.get(r.id), o = c ? (r.share !== undefined ? c.split.shares[r.share] : c) : null; r.note = o && o.bankNote ? o.bankNote : null; r.bankAt = o && o.bankOk ? o.bankOk.at || "" : ""; r.bankVia = o && o.bankOk ? o.bankOk.via || "" : ""; });
    rows.sort((x, y) => String(x.ts).localeCompare(String(y.ts)) || String(x.id).localeCompare(String(y.id)));
    rows.forEach((r, i) => { r.n = i + 1; });
    const sum = f => round2(rows.filter(f).reduce((s, r) => s + r.amount, 0));
    return { rows, total: sum(() => true), recebido: sum(r => r.state === "recebido" || r.state === "aguardando"), conferido: sum(r => r.state === "recebido"), aguardando: sum(r => r.state === "aguardando"), nAg: rows.filter(r => r.state === "aguardando").length, pendente: sum(r => r.state !== "recebido" && r.state !== "aguardando"), nPend: rows.filter(r => r.state !== "recebido" && r.state !== "aguardando").length, from: a, to: b };
  }

  /* ---------- Vendas: lista completa (com cancelamento/devolução) e painel ---------- */
  const saleStatus = c => c.cancelled ? "cancelada" : (c.refund && Number(c.refund.amount) > 0) ? (Number(c.refund.amount) >= Number(c.amount) ? "devolvida" : "devolvida_parcial") : c.received ? "recebida" : (c.proofIds && c.proofIds.length) ? "foto" : "pendente";
  const saleItems = c => Array.isArray(c.rodada) ? c.rodada.filter(i => i && Number(i.price) > 0) : [];
  function salesList(list, now, kind) {
    const [a, b] = periodRange(kind, now), rows = [];
    (list || []).forEach(c => {
      const t0 = new Date(c.ts).getTime(); if (!Number.isFinite(t0) || t0 < a.getTime() || t0 >= b.getTime() || !(Number(c.amount) > 0)) return;
      const its = saleItems(c);
      rows.push({ id: c.id, ts: c.ts, amount: round2(Number(c.amount)), status: saleStatus(c), code: c.code || "", desc: c.desc || "", itens: its.length ? its.map(i => i.qty + "× " + i.label).join(", ") : (c.desc || ""), obs: c.obs || "", phone: c.phone || "", refund: c.refund ? round2(Number(c.refund.amount) || 0) : 0, reason: (c.refund && c.refund.reason) || (c.cancelled && c.cancelled.reason) || "", editable: !c.received && !c.cancelled });
    });
    rows.sort((x, y) => String(y.ts).localeCompare(String(x.ts)));
    return { rows, from: a, to: b };
  }
  /* Painel: cartões, linha do tempo (acumulado vendido x recebido), itens mais vendidos e situação. Canceladas ficam de fora; devolução abate do líquido. */
  function salesDash(list, now, kind) {
    const [a, b] = periodRange(kind, now), cs = (list || []).filter(c => { const t0 = new Date(c.ts).getTime(); return Number.isFinite(t0) && t0 >= a.getTime() && t0 < b.getTime() && Number(c.amount) > 0 && !c.cancelled; });
    const sum = f => round2(cs.filter(f).reduce((s, c) => s + Number(c.amount), 0));
    const refunds = round2(cs.reduce((s, c) => s + (c.refund ? Number(c.refund.amount) || 0 : 0), 0));
    const total = sum(() => true), recebido = sum(c => c.received), n = cs.length;
    const cards = { n, total, recebido, pendente: round2(total - recebido), devolvido: refunds, liquido: round2(recebido - refunds), ticket: n ? round2(total / n) : 0, nCancel: (list || []).filter(c => c.cancelled && new Date(c.ts).getTime() >= a.getTime() && new Date(c.ts).getTime() < b.getTime()).length };
    // linha do tempo: por hora (dia) ou por dia (semana/mês); só do primeiro ao último balde com movimento
    const byHour = kind !== "week" && kind !== "month", key = c => { const d = new Date(c.ts); return byHour ? d.getHours() : Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - a.getTime()) / 86400000); };
    const size = byHour ? 24 : Math.round((b.getTime() - a.getTime()) / 86400000), V = new Array(size).fill(0), R = new Array(size).fill(0);
    cs.forEach(c => { const k = key(c); if (k >= 0 && k < size) { V[k] += Number(c.amount); if (c.received) R[k] += Number(c.amount) - (c.refund ? Number(c.refund.amount) || 0 : 0); } });
    let lo = V.findIndex(x => x > 0), hi = V.length - 1 - [...V].reverse().findIndex(x => x > 0); if (lo < 0) { lo = 0; hi = Math.min(size - 1, 5); }
    const pts = []; let cv = 0, cr = 0;
    for (let i = 0; i < size; i++) { cv += V[i]; cr += R[i]; if (i >= lo && i <= hi) pts.push({ label: byHour ? String(i).padStart(2, "0") + "h" : String(new Date(a.getTime() + i * 86400000).getDate()).padStart(2, "0") + "/" + String(new Date(a.getTime() + i * 86400000).getMonth() + 1).padStart(2, "0"), vendido: round2(cv), recebido: round2(cr), bucket: round2(V[i]) }); }
    const map = new Map();
    cs.forEach(c => { const its = saleItems(c); (its.length ? its : [{ label: c.desc || "Venda", qty: 1, price: c.amount }]).forEach(i => { const k = String(i.label).slice(0, 24), o = map.get(k) || { label: k, qty: 0, total: 0 }; o.qty += Number(i.qty) || 1; o.total += (Number(i.qty) || 1) * Number(i.price); map.set(k, o); }); });
    const items = [...map.values()].map(o => ({ label: o.label, qty: o.qty, total: round2(o.total) })).sort((x, y) => y.total - x.total || x.label.localeCompare(y.label)).slice(0, 6);
    const status = [{ k: "recebido", v: round2(recebido - refunds) }, { k: "pendente", v: cards.pendente }, { k: "devolvido", v: refunds }].filter(x => x.v > 0);
    return { cards, timeline: pts, items, status, from: a, to: b };
  }

  function chargesToCsv(list, now) {
    const rows = [["criada_em", "cliente", "descricao", "valor", "validade_ate", "prazo", "referencia", "situacao", "recebida_em"]];
    (list || []).forEach(c => rows.push([c.ts || "", c.client || "", c.desc || "", String(c.amount).replace(".", ","), c.expiresAt || "", c.due || "", c.ref || "", chargeState(c, now).state, c.received ? (c.receivedAt || "") : ""]));
    return toCsv(rows);
  }


  /* ---------- Mensalidades (cobrança recorrente) ---------- */
  const ymKey = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  // "done" = já cobrada neste mês; "due" = chegou o dia (daysLate dias de atraso); "upcoming" = ainda não chegou
  function recurringState(plan, now) {
    const n = now instanceof Date ? now : new Date(), day = Math.min(28, Math.max(1, parseInt(plan && plan.day, 10) || 1));
    if (plan && plan.last === ymKey(n)) return { state: "done" };
    if (n.getDate() >= day) return { state: "due", daysLate: n.getDate() - day };
    return { state: "upcoming", daysTo: day - n.getDate() };
  }
  function cleanRecurring(list) {
    return (Array.isArray(list) ? list : []).filter(p => p && typeof p.id === "string" && Number.isFinite(Number(p.amount)) && Number(p.amount) > 0).slice(0, 100).map(p => ({
      id: p.id.slice(0, 40), client: String(p.client || "").slice(0, 40), desc: String(p.desc || "").slice(0, 60), amount: Math.round(Number(p.amount) * 100) / 100,
      day: Math.min(28, Math.max(1, parseInt(p.day, 10) || 1)), phone: String(p.phone || "").slice(0, 20), last: /^\d{4}-\d{2}$/.test(p.last || "") ? p.last : ""
    }));
  }

  /* ---------- Comprovantes de Pix (leitura do texto e conferência com a cobrança) ---------- */
  const normTxt = s => stripAccents(String(s || "")).toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  function e2eInfo(e2e) {
    const m = /^E(\d{8})(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})[A-Za-z0-9]{11}$/.exec(String(e2e || ""));
    if (!m) return { ok: false };
    const at = new Date(Date.UTC(+m[2], +m[3] - 1, +m[4], +m[5], +m[6]));       // o ID E2E carrega data/hora em UTC
    return Number.isNaN(at.getTime()) || +m[3] < 1 || +m[3] > 12 ? { ok: false } : { ok: true, ispb: m[1], at: at.toISOString() };
  }
  function parseReceipt(raw) {
    const text = String(raw || "").replace(/\s+/g, " ").trim();
    const out = { text: text.slice(0, 4000), amount: 0, ambiguous: false, e2e: "", at: "", payee: "", payer: "", pix: /pix/i.test(text), refund: false, scheduled: false, failed: false };
    if (!text) return out;
    const e = /\bE\d{20}[A-Za-z0-9]{11}\b/.exec(text); if (e && e2eInfo(e[0]).ok) out.e2e = e[0];
    out.refund = /devolu[cç][aã]o|estorno/i.test(text);
    out.scheduled = /agendad[oa]|agendamento/i.test(text) && !/efetivad[oa]|realizad[oa]/i.test(text);
    out.failed = /n[aã]o (foi )?(efetivad|realizad|conclu)|negad[oa]|recusad[oa]|falh(ou|a)/i.test(text);
    const money = s => Number(s.replace(/\./g, "").replace(",", "."));
    const all = [...text.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map(m => money(m[1])), lab = /\bvalor(?: (?:da transfer[eê]ncia|pago|do pix|total|enviado|recebido))?\s*:?\s*R\$\s*([\d.]+,\d{2})/i.exec(text);
    if (lab) out.amount = money(lab[1]); else if (all.length) { out.amount = all[0]; out.ambiguous = new Set(all).size > 1; }
    if (!out.amount) {   // comprovante sem centavos («Você fez um Pix de R$ 20»): só vale se todos os «R$ N» sem vírgula forem o mesmo valor
      const ints = [...text.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d{1,6})(?![\d,.]\d)/g)].map(m => Number(m[1].replace(/\./g, ""))).filter(v => v > 0);
      if (ints.length) { out.amount = ints[0]; out.ambiguous = new Set(ints).size > 1; }
    }
    const d = /(\d{2})\/(\d{2})\/(\d{4})(?:\D{1,8}(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
    if (d) {
      let hh = +(d[4] || 0), mi = +(d[5] || 0); if (d[4] === undefined) { const th = /\b([01]?\d|2[0-3])\s*[hH]\s*([0-5]\d)\b/.exec(text); if (th) { hh = +th[1]; mi = +th[2]; } }   // Caixa Tem: «às 22H02» em outra linha
      const dt = new Date(+d[3], +d[2] - 1, +d[1], hh, mi); if (!Number.isNaN(dt.getTime())) out.at = dt.toISOString();
    }
    const rawN = String(raw || "").replace(/\r/g, "").replace(/[ \t]+/g, " ");   // com as quebras de linha: «Para» sozinho numa linha → o nome vem na linha de baixo
    const who = lbl => { const re = new RegExp("\\b(?:" + lbl + ")\\b[ \\t]*:?\\s*(?:Nome\\s*:?\\s*)?([A-Za-zÀ-ÿ'. ]{3,60}?)(?=[ \\t]*(?:\\r?\\n|$)|\\s+(?:CPF|CNPJ|Institui|Ag[eê]ncia|Chave|Conta|Banco|Tipo|Documento|ID|\\*|\\d))", "gi"); for (const m of rawN.matchAll(re)) { const n = m[1].trim(); if (n.length >= 3 && !/^(para|de|nome|cnpj|cpf|dados|pix)$/i.test(n)) return n; } return ""; };
    out.payee = who("(?:^|\\n)[ \\t]*Para|Para(?=[ \\t]+Nome)|Destino|Favorecido|Recebedor|Destinat[aá]rio|Quem recebeu");
    out.payer = who("(?:^|\\n)[ \\t]*De|De(?=[ \\t]+Nome)|Origem|Pagador|Quem pagou|Quem fez a transa[cç][aã]o|Remetente");
    return out;
  }
  // Compara o comprovante com as cobranças. NUNCA confirma recebimento: só diz o quanto o documento "confere".
  function matchReceipt(rec, charges, proofs, now, opts) {
    opts = opts || {};
    const n = now instanceof Date ? now : new Date(), usedE2E = (proofs || []).filter(p => p.e2e).map(p => e2eKey(p.e2e));
    const txt = normTxt(rec.text), eInfo = rec.e2e ? e2eInfo(rec.e2e) : { ok: false };
    const when = rec.at ? Date.parse(rec.at) : eInfo.ok ? Date.parse(eInfo.at) : NaN;
    const foundCodes = (charges || []).filter(x => x.code && codeInText(x.code, [rec.text].concat(opts.texts || [])));
    const list = (charges || []).map(c => {
      const warns = [], notes = [];
      let ok = true;
      // Modo rápido (valor OU CNPJ): sem ID, vale se o valor bate e a cobrança é recém-gerada (≤ 15 min) OU o CNPJ do comprovante confere; a data, se lida, tem que ser de hoje.
      const dayKey = x => { const d = new Date(x); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); };
      const amtEq = rec.amount > 0 && Math.round(rec.amount * 100) === Math.round(c.amount * 100), age = n.getTime() - Date.parse(c.ts);
      const blockers = rec.ambiguous || rec.refund || rec.scheduled || rec.failed || c.received || opts.dupHash || opts.docOther || (rec.e2e && usedE2E.includes(e2eKey(rec.e2e)));
      const dateToday = !Number.isFinite(when) || (dayKey(when) === dayKey(n) && when <= n.getTime() + 10 * 60000);
      const codeHit = !!c.code && codeInText(c.code, [rec.text].concat(opts.texts || [])), codeOther = !codeHit && foundCodes.length > 0;
      const quick = !!opts.quick && !rec.e2e && amtEq && (opts.docOk || codeHit || (age >= -60000 && age <= 15 * 60000)) && !blockers && !codeOther && dateToday;
      if (codeOther) { ok = false; warns.push("code_other"); }
      if (opts.dupHash) { ok = false; warns.push("dup_photo"); }
      if (!(rec.amount > 0)) { ok = false; warns.push("no_amount"); }
      else if (Math.round(rec.amount * 100) !== Math.round(c.amount * 100)) { ok = false; warns.push(rec.amount < c.amount ? "partial" : "over"); }
      if (rec.ambiguous) { ok = false; warns.push("ambiguous"); }
      if (!rec.e2e && !quick) { ok = false; warns.push("no_e2e"); }
      if (rec.e2e && usedE2E.includes(e2eKey(rec.e2e))) { ok = false; warns.push("dup_e2e"); }
      if (eInfo.ok && rec.at && Math.abs(Date.parse(eInfo.at) - Date.parse(rec.at)) > 36 * 3600000) { ok = false; warns.push("e2e_date"); }   // a data embutida no ID não bate com a data impressa: comprovante reaproveitado/alterado ou leitura errada
      if (rec.refund) { ok = false; warns.push("refund"); }
      if (rec.scheduled) { ok = false; warns.push("scheduled"); }
      if (rec.failed) { ok = false; warns.push("failed"); }
      if (c.received) { ok = false; warns.push("already"); }
      if (quick) { notes.push("quick"); if (codeHit) notes.push("code"); if (!Number.isFinite(when)) notes.push("quick_nodate"); }
      else if (Number.isFinite(when)) {
        const start = Date.parse(c.ts) - 10 * 60000, end = c.expiresAt ? Date.parse(c.expiresAt) + 5 * 60000 : c.due ? Date.parse(c.due + "T23:59:59") + 7 * 86400000 : Date.parse(c.ts) + 30 * 86400000;
        if (when < start) { ok = false; warns.push("before"); } else if (when > end) { ok = false; warns.push("late"); }
        if (when > n.getTime() + 10 * 60000) { ok = false; warns.push("future"); }
      } else { ok = false; warns.push("no_date"); }
      let score = ok ? 10 : 0; if (codeHit) score += 20;
      const first = normTxt(c.client).split(" ")[0];
      if (first && first.length > 2 && txt.includes(first)) { score += 2; notes.push("client"); }
      const pf = normTxt(c.name).split(" ")[0];
      if (pf && pf.length > 2 && txt.includes(pf)) { score += 1; notes.push("payee"); }
      if (rec.amount > 0 && Math.round(rec.amount * 100) === Math.round(c.amount * 100)) score += 3;
      return { chargeId: c.id, level: ok ? "conferido" : "atencao", warns, notes, score };
    });
    return list.sort((a, b) => b.score - a.score);
  }

  /* ---------- OCR de comprovante em foto/print: reparo do texto lido (puro; o motor de OCR fica em js/ocr.js) ---------- */
  // Letras que o OCR costuma confundir com dígitos. Só valem dentro de trechos que já são quase todos números.
  const OCR_DIG = { O: "0", o: "0", D: "0", Q: "0", I: "1", l: "1", i: "1", "|": "1", "!": "1", S: "5", s: "5", B: "8", Z: "2", z: "2" };
  const OCR_ALT = { O: ["0"], o: ["0"], D: ["0"], Q: ["0"], I: ["1"], l: ["1"], i: ["1"], "|": ["1"], "!": ["1"], S: ["5", "3"], s: ["5", "3"], B: ["8"], Z: ["2"], z: ["2"], G: ["6"], T: ["7"], q: ["9"], g: ["9"] };
  function ocrFixNumbers(raw) {
    let t = String(raw || "").replace(/[ \t]+/g, " ");
    t = t.replace(/\bR\s?[$S5]\s?(?=[\dOoIlSB][\dOoIlSB.\s]*[,.][\dOoIlSB]{2}\b)/g, "R$ ");                 // "RS 150,00", "R$150,00"
    return t.split(/(\s+)/).map(tok => {
      if (!/^[0-9OoDQIli|!SsBZz\/:.,\-]+$/.test(tok)) return tok;
      const digits = (tok.match(/[0-9]/g) || []).length;
      return digits >= 2 && digits / tok.length >= 0.6 ? tok.replace(/[OoDQIli|!SsBZz]/g, ch => OCR_DIG[ch]) : tok;
    }).join("");
  }
  const e2eFieldsOk = s => { const m = /^E\d{8}(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(s); return !!m && +m[1] >= 2020 && +m[1] <= 2099 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 && +m[4] < 24 && +m[5] < 60; };
  // Procura o ID E2E mesmo quebrado em duas linhas e com letras no lugar de dígitos. Devolve o melhor, ou "".
  // hint (opcional): Date da hora visível no comprovante; o ID carrega a mesma hora em UTC, então ajuda a escolher entre leituras possíveis.
  function ocrFindE2E(raw, hint, exactEnd) {
    const s = String(raw || "").replace(/\s+/g, ""); let best = null;
    for (let i = 0; i + 32 <= s.length; i++) {
      if (s[i] !== "E" || (exactEnd && s.length - i !== 32)) continue;   // exactEnd: leitura de recorte, o ID tem de terminar exatamente 32 caracteres depois do E
      const w = s.slice(i, i + 32); let opts = [[""]], subs = [0], bad = false, combos = [{ str: "E", subs: 0 }];
      for (let j = 1; j <= 20 && !bad; j++) {
        const c = w[j], alts = /\d/.test(c) ? [c] : OCR_ALT[c];
        if (!alts) { bad = true; break; }
        const next = []; for (const x of combos) for (const a of alts) { next.push({ str: x.str + a, subs: x.subs + (/\d/.test(c) ? 0 : 1) }); }
        combos = next.length > 96 ? next.slice(0, 96) : next;
      }
      if (bad) continue;
      for (const x of combos) {
        const full = x.str + w.slice(21); if (!e2eFieldsOk(full) || !e2eInfo(full).ok) continue;
        let fit = 0; if (hint instanceof Date && !Number.isNaN(hint.getTime())) fit = Math.abs(Date.parse(e2eInfo(full).at) - (hint.getTime() + 3 * 3600000)) <= 6 * 60000 ? 1 : 0;
        const cand = { e2e: full, subs: x.subs, fit }; if (!best || cand.fit > best.fit || (cand.fit === best.fit && cand.subs < best.subs)) best = cand;
      }
    }
    return best;
  }
  // Chave de comparação tolerante: junta O/0/D/Q, I/l/1, S/5, B/8, Z/2 e ignora maiúscula/minúscula. Serve só para achar repetidos e casar com extrato, nunca para exibir.
  const e2eKey = e => String(e || "").toUpperCase().replace(/[ODQ]/g, "0").replace(/[IL|!]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
  const OCR_CONFUSABLE = /[0OoIl1|!]/;
  // Votação caractere a caractere entre leituras do mesmo ID. Leituras de recorte só entram se o ID tiver exatamente 32 caracteres.
  function ocrVoteE2E(reads, hint) {
    const cands = (reads || []).map(r => ocrFindE2E(r, hint, true)).filter(Boolean).map(c => c.e2e); if (!cands.length) return null;
    let e2e = "", minAgree = cands.length;
    for (let i = 0; i < 32; i++) { const cnt = {}; cands.forEach(c => { cnt[c[i]] = (cnt[c[i]] || 0) + 1; }); const top = Object.entries(cnt).sort((a, b) => b[1] - a[1] || cands.findIndex(c => c[i] === b[0]) - cands.findIndex(c => c[i] === a[0]))[0]; e2e += top[0]; minAgree = Math.min(minAgree, top[1]); }
    return { e2e, votes: cands.length, unanimous: minAgree === cands.length, minAgree };
  }
  // "alta" só quando 2+ leituras independentes concordam em tudo E o final do ID não tem caracteres que o OCR costuma trocar (0/O, 1/I/l, 5/S...). Fora isso: "baixa" = mostrar o recorte e pedir confirmação.
  // Extras só para foto (parseReceipt fica intacto): valor inteiro "R$ 15" (só se TODAS as ocorrências concordam) e data com mês por extenso ("07/nov/2026 - 23:12", "8 NOV 2026", "7 de novembro de 2026, às 23:06").
  const OCR_MESES = { jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11 };
  function ocrTextDate(text) {
    const m = /\b(\d{1,2})\s*(?:de\s+|\/|-|\.)?\s*(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]{0,6}\.?\s*(?:de\s+|\/|-|\.)?\s*(20\d{2})(?!\d)(?:\D{1,12}?(\d{1,2})\s*[:hH]\s*(\d{2}))?/i.exec(String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " "));
    if (!m) return "";
    const day = +m[1], hh = m[4] === undefined ? 0 : +m[4], mi = m[5] === undefined ? 0 : +m[5];
    if (day < 1 || day > 31 || hh > 23 || mi > 59) return "";
    const dt = new Date(+m[3], OCR_MESES[m[2].toLowerCase()], day, hh, mi); return Number.isNaN(dt.getTime()) || dt.getDate() !== day ? "" : dt.toISOString();
  }
  function ocrIntAmount(text) {
    const vals = [...String(text || "").matchAll(/R\s?\$\s*(\d{1,5})(?![\d.,]|\s?[.,]\d)/g)].map(m => +m[1]); if (!vals.length || vals.some(v => v !== vals[0]) || !(vals[0] > 0)) return 0;
    return vals[0];
  }
  function ocrExtract(raw, reads, now) {
    const fixed = ocrFixNumbers(raw), out = parseReceipt(fixed);
    if (!(out.amount > 0)) { const iv = ocrIntAmount(fixed); if (iv) out.amount = iv; }
    if (!out.at) out.at = ocrTextDate(fixed);
    out.ocr0 = null;
    if (out.at) { const n = (now instanceof Date ? now : new Date()).getTime(), d = Date.parse(out.at); if (d > n + 86400000 || d < n - 400 * 86400000) { out.at = ""; out.ocr0 = "date_range"; } }   // ano mal lido (2026 → 2031) não pode virar data
    const when = out.at ? new Date(out.at) : null;
    out.ocr = { conf: "baixa", votes: 0, tailRisk: false, dateRejected: out.ocr0 === "date_range" }; delete out.ocr0;
    const v = ocrVoteE2E(reads, when);
    if (v && v.votes >= 1 && e2eInfo(v.e2e).ok) { out.e2e = v.e2e; out.ocr.votes = v.votes; out.ocr.tailRisk = OCR_CONFUSABLE.test(v.e2e.slice(21)); out.ocr.conf = v.votes >= 2 && v.unanimous && !out.ocr.tailRisk ? "alta" : "baixa"; }
    else { const f = ocrFindE2E(fixed, when); if (f && e2eInfo(f.e2e).ok) { out.e2e = f.e2e; out.ocr.votes = 1; out.ocr.tailRisk = OCR_CONFUSABLE.test(f.e2e.slice(21)); } }
    return out;
  }

  // Junta várias leituras (passes com pré-processamentos diferentes) da MESMA imagem. Regra de segurança: se duas leituras discordam num campo, o campo fica vazio e vai para confirmação; nunca se escolhe no "palpite".

  /* ---------- Calibração do leitor: texto-gabarito (imagem em tests/ocr/calibracao-peppe.png) e nota por passada ---------- */
  const OCR_CALIB = ["CALIBRACAO PEPPE V1", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789", "Áá Àà Ââ Ãã Çç Éé Êê Íí Óó Ôô Õõ Úú", "Valor: R$ 1.234,56 · R$ 0,10 · R$ 250,00", "Data: 07/10/2026 - 20:27:58", "CPF ***.953.728-** CNPJ 51.666.659/0008-99", "Pares dificeis: 0O 1lI 5S 8B 2Z 6G rn m cl d vv w", "E60746948202610072327A0015goYA5k", "Paroquia Santa Isabel da Hungria", "Pix Enviado - Comprovante de transferencia"];
  const calibIs = text => /calibra[cç][aã]o\s*peppe/i.test(String(text || "")) || /CALIBRACAOPEPPE/i.test(normTxt(String(text || "")).replace(/\s+/g, ""));
  function ocrCalibScore(text) {
    const A = OCR_CALIB.join("").replace(/\s+/g, ""), B = String(text || "").replace(/\s+/g, ""), n = A.length, m = B.length;
    if (!calibIs(text) || !n || !m) return null;
    const d = new Uint16Array((n + 1) * (m + 1)), W = m + 1;
    for (let i = 0; i <= n; i++) d[i * W] = i; for (let j = 0; j <= m; j++) d[j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i * W + j] = Math.min(d[(i - 1) * W + j] + 1, d[i * W + j - 1] + 1, d[(i - 1) * W + j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    let i = n, j = m; const subs = new Map(), hit = new Uint8Array(n);
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && d[i * W + j] === d[(i - 1) * W + j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1)) { if (A[i - 1] === B[j - 1]) hit[i - 1] = 1; else { const k = A[i - 1] + "→" + B[j - 1]; subs.set(k, (subs.get(k) || 0) + 1); } i--; j--; }
      else if (i > 0 && d[i * W + j] === d[(i - 1) * W + j] + 1) { const k = A[i - 1] + "→∅"; subs.set(k, (subs.get(k) || 0) + 1); i--; }
      else { j--; }
    }
    const cls = re => { let t = 0, h = 0; for (let k = 0; k < n; k++) if (re.test(A[k])) { t++; h += hit[k]; } return t ? Math.round(h / t * 1000) / 10 : 100; };
    return { acc: Math.max(0, Math.round((1 - d[n * W + m] / n) * 1000) / 10), letras: cls(/[A-Za-zÀ-ÿ]/), numeros: cls(/\d/), simbolos: cls(/[^A-Za-zÀ-ÿ\d]/), erros: [...subs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, c]) => k + (c > 1 ? " ×" + c : "")) };
  }

  /* ---------- Porta de entrada inteligente: 1) que ARQUIVO é (pelos primeiros bytes, não pela extensão); 2) que DOCUMENTO é (pelo texto) ---------- */
  function sniffKind(b) {
    const u = b instanceof Uint8Array ? b : new Uint8Array(b || []), at = (i, str) => [...str].every((ch, k) => u[i + k] === ch.charCodeAt(0));
    if (at(0, "%PDF")) return "pdf"; if (u[0] === 0x89 && at(1, "PNG")) return "png"; if (u[0] === 0xFF && u[1] === 0xD8) return "jpeg"; if (at(0, "GIF8")) return "gif";
    if (at(0, "RIFF") && at(8, "WEBP")) return "webp"; if (at(4, "ftyp") && /^(heic|heix|hevc|mif1|msf1)$/.test(String.fromCharCode(u[8], u[9], u[10], u[11]))) return "heic";
    if (u.length && [...u.slice(0, 64)].every(x => x === 9 || x === 10 || x === 13 || (x >= 32 && x < 127) || x >= 0xC2)) return "text"; return "";
  }
  function docType(text) {
    const raw = String(text || ""), t = normTxt(raw), flat = raw.replace(/\s+/g, " "), has = re => re.test(t);
    const hasAmt = parseReceipt(raw).amount > 0, e2e = /\bE\d{20}[A-Za-z0-9]{11}\b/.test(flat);
    if (/\b\d{5}\.\d{5} \d{5}\.\d{6} \d{5}\.\d{6} \d \d{14}\b/.test(flat) || (has(/LINHA DIGITAVEL|BOLETO/) && has(/VENCIMENTO|BENEFICIARIO|CEDENTE/) && !e2e)) return { type: "boleto" };
    if (has(/DANFE|NFC E|NFCE|CUPOM FISCAL|NOTA FISCAL|CHAVE DE ACESSO/) && !e2e && !has(/COMPROVANTE DE (?:TRANSFERENCIA|PAGAMENTO)/)) return { type: "nota" };
    if (e2e || (has(/\bPIX\b|TRANSFERENCIA|PAGAMENTO|COMPROVANTE|PAGO|ENVIADO/) && hasAmt)) return { type: "comprovante" };
    return { type: "outro" };
  }

  /* ---------- Intervalo de páginas ("1-3, 5") e relatório dos comprovantes (CSV / JSON / HTML) ---------- */
  function parsePageRange(str, max) {
    const out = new Set(); String(str || "").split(/[,;\s]+/).filter(Boolean).forEach(part => {
      const m = /^(\d+)(?:-(\d+))?$/.exec(part); if (!m) return; let a = +m[1], b = m[2] ? +m[2] : a; if (a > b) [a, b] = [b, a];
      for (let i = Math.max(1, a); i <= Math.min(max, b); i++) out.add(i);
    }); return [...out].sort((x, y) => x - y);
  }
  const escHtml = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function proofRows(list, fmtDate) {
    const f = fmtDate || (ts => new Date(ts).toLocaleString("pt-BR"));
    return (list || []).map(p => ({ data: f(p.ts), cliente: p.client || "", descricao: p.desc || p.name || "", valor: Number(p.amount) || 0, situacao: p.level || "", leitura: p.ocr || "", e2e: p.e2e || "", arquivo: p.name || "", hash: String(p.hash || "").slice(0, 12), avisos: (p.warns || []).join(", ") }));
  }
  function proofsToCsv(list, fmtDate) {
    const rows = proofRows(list, fmtDate), head = ["data", "cliente", "descricao", "valor", "situacao", "leitura", "e2e", "arquivo", "hash", "avisos"];
    return "\ufeff" + toCsv([head].concat(rows.map(r => head.map(k => k === "valor" ? r.valor.toFixed(2).replace(".", ",") : r[k]))), ";");
  }
  function proofsToHtml(list, opts) {
    opts = opts || {}; const rows = proofRows(list, opts.fmtDate), total = rows.reduce((s, r) => s + r.valor, 0), money = v => "R$ " + v.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    const by = {}; rows.forEach(r => { by[r.situacao || "—"] = (by[r.situacao || "—"] || 0) + 1; });
    const label = { conferido: "Conferido", atencao: "Atenção", evidencia: "Só evidência" }, wl = { no_e2e: "sem ID da transação", dup_e2e: "ID já usado", dup_photo: "arquivo repetido", e2e_date: "data do ID diferente", refund: "devolução", scheduled: "agendado", failed: "falhou" }, wtxt = a => String(a || "").split(", ").filter(Boolean).map(x => wl[x] || x).join(", ");
    return "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + escHtml(opts.title || "Comprovantes") + "</title><style>" +
      ":root{--bg:#f4f6fb;--card:#fff;--tx:#1c2333;--mut:#667;--ln:#e3e7f0;--ac:#2f6fed;--ok:#14803c;--wn:#b45309;--ev:#6b7280}@media (prefers-color-scheme:dark){:root{--bg:#10131c;--card:#181c28;--tx:#e8ebf4;--mut:#9aa3b8;--ln:#2a3042;--ac:#7aa2ff;--ok:#4ade80;--wn:#fbbf24;--ev:#9ca3af}}" +
      "*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.45 system-ui,Segoe UI,Roboto,sans-serif;padding:20px 16px}.w{max-width:1100px;margin:0 auto}h1{margin:0 0 4px;font-size:1.5rem}.sub{color:var(--mut);margin:0 0 16px}" +
      ".kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:16px}.k{background:var(--card);border:1px solid var(--ln);border-radius:14px;padding:12px 14px}.k b{display:block;font-size:1.35rem}.k span{color:var(--mut);font-size:.85rem}" +
      "table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--ln);border-radius:14px;overflow:hidden}th,td{padding:9px 11px;text-align:left;border-bottom:1px solid var(--ln);vertical-align:top}th{font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:var(--mut);background:rgba(127,127,127,.07)}td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}" +
      ".p{display:inline-block;padding:2px 9px;border-radius:99px;font-size:.78rem;font-weight:700;border:1px solid currentColor}.conferido{color:var(--ok)}.atencao{color:var(--wn)}.evidencia{color:var(--ev)}.m{font-family:ui-monospace,Consolas,monospace;font-size:.78rem;color:var(--mut);word-break:break-all}.ft{color:var(--mut);font-size:.8rem;margin-top:14px}" +
      "@media (max-width:640px){th:nth-child(n+6),td:nth-child(n+6){display:none}}@media print{body{background:#fff;color:#000;padding:0}.k,table{border-color:#bbb}}</style></head><body><div class=\"w\"><h1>" + escHtml(opts.title || "Comprovantes") + "</h1><p class=\"sub\">" + escHtml(opts.sub || "") + "</p>" +
      "<div class=\"kp\"><div class=\"k\"><b>" + rows.length + "</b><span>comprovantes</span></div><div class=\"k\"><b>" + money(total) + "</b><span>soma dos valores</span></div>" + Object.keys(by).map(k => "<div class=\"k\"><b>" + by[k] + "</b><span>" + escHtml(label[k] || k) + "</span></div>").join("") + "</div>" +
      "<table><thead><tr><th>Data</th><th>Cliente / cobrança</th><th class=\"n\">Valor</th><th>Situação</th><th>Leitura</th><th>ID da transação</th></tr></thead><tbody>" +
      rows.map(r => "<tr><td>" + escHtml(r.data) + "</td><td><b>" + escHtml(r.cliente) + "</b>" + (r.cliente ? "<br>" : "") + escHtml(r.descricao) + "</td><td class=\"n\">" + money(r.valor) + "</td><td><span class=\"p " + escHtml(r.situacao) + "\">" + escHtml(label[r.situacao] || r.situacao || "—") + "</span>" + (r.avisos ? "<br><small>" + escHtml(wtxt(r.avisos)) + "</small>" : "") + "</td><td>" + escHtml(r.leitura || "—") + "</td><td class=\"m\">" + escHtml(r.e2e || "—") + "</td></tr>").join("") +
      "</tbody></table><p class=\"ft\">Gerado pelo Leitor QR Peppe. Os valores vêm da conferência feita no app; confirme sempre no extrato do banco.</p></div></body></html>";
  }
  /* ---- Banco dentro do ID da transação (E2E): «E» + ISPB (8 dígitos) do banco de quem pagou + data/hora + 11 caracteres. Lista parcial dos principais (conferida em guia público de ISPB do Banco Central); banco fora da lista é normal. ---- */
  const ISPB = { "00000000": "Banco do Brasil", "00360305": "Caixa", "60701190": "Itaú", "60746948": "Bradesco", "90400888": "Santander", "18236120": "Nubank", "00416968": "Inter", "10573521": "Mercado Pago", "22896431": "PicPay", "31872495": "C6 Bank", "30306294": "BTG Pactual", "01181521": "Sicredi", "02038232": "Sicoob", "92702067": "Banrisul", "08561701": "PagBank", "92894922": "Original", "58160789": "Safra", "20855875": "Neon" };
  // ok = banco conhecido; near = 1 caractere diferente de um banco conhecido (provável erro de leitura); unknown = banco fora da lista (normal para bancos menores)
  function e2eBank(e2e) {
    const m = String(e2e || "").match(/^E([0-9A-Za-z]{8})/); if (!m) return null; const k = m[1];
    if (ISPB[k]) return { ispb: k, name: ISPB[k], state: "ok" };
    const near = Object.keys(ISPB).filter(c => { let d = 0; for (let i = 0; i < 8; i++) if (c[i] !== k[i]) d++; return d === 1; });
    return near.length === 1 ? { ispb: k, state: "near", near: near[0], name: ISPB[near[0]] } : { ispb: k, state: "unknown" };
  }
  /* ---- Onde o leitor viu cada campo: posição na FOTO ORIGINAL (para o destaque vermelho lado a lado) ---- */
  // Caixa [x0,y0,x1,y1] no quadro já endireitado → fração (0..1) da foto original. g = { W, H (foto escalada), nw, nh (quadro endireitado), rad }.

  /* ---------- Leitor OCR: layout por posição + sugestões (listas, tabelas) ---------- */
  // Reconstrói as linhas pela POSIÇÃO das palavras (n = caixa normalizada 0..1). Detecta colunas de verdade (corredor vazio com ≥2 palavras por linha dos dois lados);
  // coluna de preços (1 palavra por linha) NÃO conta como coluna: o preço volta para a linha do nome.
  function ocrLayout(words) {
    const ws = (words || []).filter(w => w && w.n && w.n.length === 4 && String(w.t || "").trim()).map(w => ({ w, x0: w.n[0], y0: w.n[1], x1: w.n[2], y1: w.n[3], cy: (w.n[1] + w.n[3]) / 2, h: Math.max(0.002, w.n[3] - w.n[1]) }));
    if (!ws.length) return { text: "", lines: [], order: [], cols: 0 };
    const hs = ws.map(o => o.h).sort((a, b) => a - b), mh = hs[hs.length >> 1] || 0.01;
    const rowsOf = list => { const a = list.slice().sort((p, q) => p.cy - q.cy), rows = []; a.forEach(o => { const r = rows[rows.length - 1]; if (r && Math.abs(o.cy - r.cy) <= mh * 0.6) { r.items.push(o); r.cy = (r.cy * (r.items.length - 1) + o.cy) / r.items.length; } else rows.push({ cy: o.cy, items: [o] }); }); rows.forEach(r => r.items.sort((p, q) => p.x0 - q.x0)); return rows; };
    // corredores: bins de 0,5% da largura com (quase) nenhuma palavra por cima
    const NB = 200, cov = new Int32Array(NB); ws.forEach(o => { for (let b = Math.max(0, Math.floor(o.x0 * NB)); b <= Math.min(NB - 1, Math.floor(o.x1 * NB)); b++) cov[b]++; });
    const peak = Math.max(...cov), thr = Math.max(3, Math.round(peak * 0.1)); let first = 0, last = NB - 1; while (first < NB && cov[first] <= thr) first++; while (last > 0 && cov[last] <= thr) last--;
    const cuts = [], gr = []; if (ws.length >= 40) for (let b = first; b <= last;) { if (cov[b] <= thr) { let e = b; while (e + 1 <= last && cov[e + 1] <= thr) e++; if ((e - b + 1) / NB >= 0.018) { cuts.push((b + e + 1) / 2 / NB); gr.push([b, e + 1]); } b = e + 1; } else b++; }
    // corredor só vale entre colunas "de verdade" (≥2 palavras com letras por linha); coluna de preços/números não conta e volta para a linha do nome
    const wordy = r => r.items.filter(o => /\p{L}/u.test(o.w.t) && !/^R\$$/.test(o.w.t.trim())).length, split = (cs) => { const bd = [0, ...cs.map(c => c[0]), 1.0001], out = []; for (let i = 0; i < bd.length - 1; i++) out.push(ws.filter(o => { const cx = (o.x0 + o.x1) / 2; return cx >= bd[i] && cx < bd[i + 1]; })); return out; };
    for (let i = cuts.length - 1; i >= 0; i--) { const sg = split(cuts.map((c, k) => [c, gr[k]])), rs = rowsOf(sg[i + 1] || []), med = rs.map(wordy).sort((x, y) => x - y)[rs.length >> 1] || 0; if (med < 2) { cuts.splice(i, 1); gr.splice(i, 1); } }
    // linhas que atravessam um corredor (título, cabeçalho, rodapé) ficam inteiras, em cima ou embaixo das colunas
    const bridge = o => gr.some(([b, e]) => (Math.min(o.x1 * NB, e) - Math.max(o.x0 * NB, b)) >= (e - b) * 0.4), spanRows = cuts.length ? rowsOf(ws).filter(r => r.items.some(bridge)) : [], spanSet = new Set(); spanRows.forEach(r => r.items.forEach(o => spanSet.add(o)));
    const body = ws.filter(o => !spanSet.has(o)), bodyTop = body.length ? Math.min(...body.map(o => o.cy)) : 0;
    let bounds = [0, ...cuts, 1.0001], segs = []; for (let i = 0; i < bounds.length - 1; i++) segs.push(body.filter(o => { const cx = (o.x0 + o.x1) / 2; return cx >= bounds[i] && cx < bounds[i + 1]; }));
    segs = segs.filter(x => x.length);
    const lines = [], order = [], addRow = r => { let t = ""; const idx = []; r.items.forEach((o, k) => { if (k) { const gap = o.x0 - r.items[k - 1].x1; t += gap > mh * 3 ? "  " : " "; } t += o.w.t.trim(); idx.push(o.w); order.push(o.w); }); lines.push({ text: t, words: idx }); };
    spanRows.filter(r => r.cy < bodyTop).forEach(addRow);
    segs.forEach((seg, si) => { if (si && lines.length) lines.push({ text: "", words: [], blank: true }); rowsOf(seg).forEach(addRow); });
    const tail = spanRows.filter(r => r.cy >= bodyTop); if (tail.length && lines.length) lines.push({ text: "", words: [], blank: true }); tail.forEach(addRow);
    return { text: lines.map(l => l.text).join("\n"), lines, order, cols: segs.length };
  }
  const OCR_SIZES = new Set([30, 50, 60, 70, 90, 100, 120, 125, 130, 150, 170, 180, 200, 250, 300, 340, 350, 360, 380, 400, 450, 500, 600, 700, 750, 800, 900, 1000, 1500, 2000]);
  const OCR_CONF = { "6": ["G", "0"], G: ["6", "0"], "0": ["O"], O: ["0"], "5": ["S"], S: ["5"], "1": ["I", "L"], I: ["1"], L: ["1"], "8": ["B"], B: ["8"], Z: ["2"] };
  const OCR_QTY = /^(\d{1,4}(?:[.,]\d)?)(G|KG|ML|L|UN)$/;
  function ocrQtyOk(t) { const m = OCR_QTY.exec(t); if (!m) return false; const n = parseFloat(m[1].replace(",", ".")), u = m[2]; return u === "G" || u === "ML" ? n >= 10 && n <= 2000 : u === "KG" ? n >= 0.1 && n <= 100 : u === "L" ? n >= 0.1 && n <= 300 : n >= 1 && n <= 99; }
  // Sugere a quantidade provável de um token duvidoso: troca até 2 caracteres parecidos (6↔G, 0↔O…) ou apaga 1 sobrando (1K6G → 1KG)
  function ocrQtySuggest(tok) {
    const T = String(tok || "").toUpperCase().replace(/[^A-Z0-9.,]/g, ""); if (T.length < 3 || T.length > 8 || !/\d/.test(T) && !/^[GOILSBZ]UN$/.test(T)) return null;
    const mT = OCR_QTY.exec(T), uncommon = !!mT && ocrQtyOk(T) && (mT[2] === "G" || mT[2] === "ML") && !OCR_SIZES.has(parseFloat(mT[1])); const digitsOnly = /^\d+$/.test(T); if (ocrQtyOk(T) && !uncommon) return null;   // válido mas tamanho incomum (406ML): só sugere se uma troca der um tamanho comum
    const found = new Map(); // variante → custo
    const walk = (i, cur, cost) => { if (cost > 2) return; if (i === T.length) { if (cost && ocrQtyOk(cur)) found.set(cur, Math.min(found.get(cur) ?? 9, cost)); return; } walk(i + 1, cur + T[i], cost); (OCR_CONF[T[i]] || []).forEach(c => walk(i + 1, cur + c, cost + 1)); };
    walk(0, "", 0); for (let i = 0; i < T.length; i++) { const v = T.slice(0, i) + T.slice(i + 1); if (ocrQtyOk(v)) found.set(v, Math.min(found.get(v) ?? 9, 1)); }
    if (uncommon || digitsOnly) for (const v of [...found.keys()]) { const m = OCR_QTY.exec(v); if (!(OCR_SIZES.has(parseFloat(m[1])) && found.get(v) === 1 && v.length === T.length)) found.delete(v); }
    if (!found.size) return null;
    const score = v => { const m = OCR_QTY.exec(v), n = parseFloat(m[1].replace(",", ".")), common = (m[2] === "G" || m[2] === "ML") ? OCR_SIZES.has(n) : true; return found.get(v) * 10 - (common ? 5 : 0) + (v.length === T.length ? 0 : 1); };
    const best = [...found.keys()].sort((a, b) => score(a) - score(b) || a.length - b.length)[0], sec = [...found.keys()].filter(v => v !== best).sort((a, b) => score(a) - score(b))[0];
    // sem tamanho comum e com rival do mesmo custo → melhor não sugerir
    if (sec && score(sec) === score(best) && !(OCR_SIZES.has(parseFloat(OCR_QTY.exec(best)[1])))) return null;
    return best;
  }
  const ocrEd = (a, b) => { if (a === b) return 0; if (!a.length || !b.length) return Math.max(a.length, b.length); let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; };
  // Para cada palavra (na ordem do texto) diz se vale conferir e o que sugerir: regras (quantidade, número de item em sequência, número com letra),
  // correções já confirmadas pela pessoa (learn.fixes) e vocabulário aprendido (learn.vocab). Confiança baixa só conta abaixo de 50.
  function ocrSuspects(layout, learn) {
    const lines = (layout && layout.lines) || [], out = new Map(), fixes = (learn && learn.fixes) || {}, vocab = (learn && learn.vocab) || {};
    const put = (w, sug, why) => { if (!out.has(w)) out.set(w, { suggest: sug || "", why }); };
    const clean = t => String(t).replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, "");
    // 1) lista numerada: 1ª palavra de cada linha em sequência 1,2,3…
    const lead = []; lines.forEach((l, i) => { const w = l.words && l.words[0]; if (w && /^[0-9OolISBZ]{1,4}$/.test(String(w.t).trim()) && /\d/.test(String(w.t))) lead.push({ i, w, t: String(w.t).trim() }); });
    const numeric = lead.filter(x => /^\d+$/.test(x.t)).length;
    if (lead.length >= 8 && numeric >= lead.length * 0.6) {
      let exp = null, width = 2;
      lead.forEach(x => {
        const norm = x.t.replace(/[Oo]/g, "0").replace(/[lI]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2"), val = parseInt(norm, 10);
        if (exp === null) { if (val === 1) { exp = 2; width = x.t.length; } return; }
        const want = String(exp).padStart(Math.max(width, String(exp).length), "0");
        if (x.t === want) { exp++; width = Math.max(width, x.t.length); return; }
        if (/^\d+$/.test(x.t) && val > exp && val <= exp + 3 && x.t.length === String(val).padStart(width, "0").length) { exp = val + 1; return; }   // item removido da lista: ressincroniza
        put(x.w, want, "seq"); exp++;
      });
    }
    // 2) demais regras, palavra a palavra
    lines.forEach(l => {
      const priced = /R\$|\d+[.,]\d{2}\b/.test(l.text), alpha = (l.text.match(/\p{L}{3,}/gu) || []).length;
      (l.words || []).forEach((w, k) => {
        if (out.has(w)) return; const raw = String(w.t).trim(), t = clean(raw); if (!t) return;
        if (/\*{2}$|^[*+]{2,}|-\*+$/.test(raw)) return;      // CPF/CNPJ mascarado do banco («***.953.728-**»): é de propósito, não é erro de leitura
        if (fixes[raw] && fixes[raw].final && fixes[raw].final !== raw) { put(w, fixes[raw].final, "learned"); return; }
        const mp = /^R\$(\d)\1(,\d{2})$/.exec(raw); if (mp) { put(w, "R$" + mp[1] + mp[2], "price"); return; }   // R$55,50 / R$66,20: o «R$» colado soltou um dígito repetido
        if (/^\d{4}$/.test(t) && priced && alpha >= 1 && k > 0) { const q4 = ocrQtySuggest(t); if (q4) { put(w, q4, "qty"); return; } }   // 5006 numa linha de produto com preço = 500G
        if (/^R?\$?\d+(?:[.,]\d+)*$/.test(raw) || /^\d{1,2}[/:.]\d{1,2}([/:.]\d{2,4})?$/.test(raw)) return;      // números e datas limpos: ok
        let q = null;
        if (/^[GOILSBZ]UN$/i.test(t) || (/\d/.test(t) && /[A-Za-z]/.test(t)) ) q = ocrQtySuggest(t);
        if (q) { put(w, q, "qty"); return; }
        // número com letra parecida no meio (7O → 70, 2O,00 → 20,00)
        if (/^R?\$?[\dOolISBZ]*\d[\dOolISBZ]*(?:[.,][\dOolISBZ]+)?$/.test(raw) && /[OolISBZ]/.test(raw)) { const f = raw.replace(/[Oo]/g, "0").replace(/[lI]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2"); if (f !== raw) { put(w, f, "digit"); return; } }
        // vocabulário aprendido: palavra de baixa certeza que parece (1–2 letras de diferença) com uma já confirmada
        const key = t.toLowerCase();
        if (/^\p{L}{4,}$/u.test(t) && !(vocab[key] > 0) && (w.c == null || w.c < 85)) { let best = null, bd = 9; for (const v in vocab) { if (Math.abs(v.length - key.length) > 2) continue; const d = ocrEd(key, v); if (d < bd && d <= (key.length >= 8 ? 2 : 1)) { bd = d; best = v; } } if (best) { const hit = /^[A-ZÀ-Ý]+$/.test(t) ? best.toUpperCase() : /^[A-ZÀ-Ý]/.test(t) ? best[0].toUpperCase() + best.slice(1) : best; put(w, hit, "vocab"); return; } }
        if (w.c != null && w.c < 50 && !(vocab[key] > 0) && !/^R\$$/.test(raw) && !ocrQtyOk(t.toUpperCase()) && !/^[\d.,:/-]+$/.test(raw)) put(w, "", (w.c < 35 && t.length <= 4) ? "noise" : "low");
      });
    });
    return out;
  }

  function ocrUnrotate(b, g) {
    if (!g || !g.W || !g.H) return null;
    const rad = g.rad || 0, cs = Math.cos(-rad), sn = Math.sin(-rad), xs = [], ys = [];
    [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].forEach(([x, y]) => {
      const dx = x - (g.nw || g.W) / 2, dy = y - (g.nh || g.H) / 2;
      xs.push((dx * cs - dy * sn + g.W / 2) / g.W); ys.push((dx * sn + dy * cs + g.H / 2) / g.H);
    });
    const cl = v => Math.min(1, Math.max(0, v));
    return [cl(Math.min(...xs)), cl(Math.min(...ys)), cl(Math.max(...xs)), cl(Math.max(...ys))];
  }
  // "08/12/2026 17:55" (ou "08/12/26 17:55") digitado → ISO local; "" se não for uma data/hora válida
  // Texto lido só do trecho do valor (só dígitos, vírgula e ponto) → «R$ 20,00», ou "" se não parece dinheiro
  function moneyFromRead(str) { const m = String(str || "").replace(/[Oo]/g, "0").replace(/B/g, "8").replace(/S/g, "5").replace(/Z/g, "2").replace(/[^\d.,]/g, "").match(/(\d{1,3}(?:\.\d{3})+|\d+)[,.](\d{2})$/); return m ? "R$ " + m[1].replace(/\./g, "") + "," + m[2] : ""; }
  // Texto lido só do trecho de data/hora → "HH:MM" (ou "")
  function timeFromRead(str) { const m = String(str || "").replace(/[Oo]/g, "0").match(/(?:^|\D)([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?!\d)/); return m ? String(m[1]).padStart(2, "0") + ":" + m[2] : ""; }
  function parseBrDateTime(str) {
    const m = String(str || "").trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})(?:[ T,]+(\d{1,2})[:h.](\d{2}))?$/); if (!m) return "";
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), mo = Number(m[2]), d = Number(m[1]), h = Number(m[4] || 0), mi = Number(m[5] || 0);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return "";
    const dt = new Date(y, mo - 1, d, h, mi); if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) return "";
    return dt.toISOString();
  }
  function ocrLocate(passes, merged, hint) {
    const m = merged || {}, oc = m.ocr || {}, out = [], fix = s => String(s).replace(/[Oo]/g, "0").replace(/[lI|!]/g, "1"), N = w => w.n || null;
    const all = []; (passes || []).forEach((p, pi) => (p.words || []).forEach((w, wi) => { if (N(w) && w.t) all.push({ w, pi, wi, p }); }));
    const union = list => [Math.min(...list.map(x => N(x.w)[0])), Math.min(...list.map(x => N(x.w)[1])), Math.max(...list.map(x => N(x.w)[2])), Math.max(...list.map(x => N(x.w)[3]))];
    const sameLine = (a, b) => { const A = N(a.w), B = N(b.w), h = Math.max(A[3] - A[1], B[3] - B[1]); return Math.abs((A[1] + A[3]) / 2 - (B[1] + B[3]) / 2) < h * 0.8; };
    const best = list => list.slice().sort((a, b) => (b.w.c || 0) - (a.w.c || 0))[0];
    const money = tok => { const z = fix(tok.replace(/^R\$/i, "")).replace(/B/g, "8").replace(/[SZ]/g, x => (x === "S" ? "5" : "2")); return /^\d{1,3}(?:\.\d{3})*,\d{2}$|^\d+[.,]\d{2}$/.test(z) ? Math.round(parseFloat(z.replace(/\./g, "").replace(",", ".")) * 100) : null; };
    // valor
    {
      const cents = m.amount > 0 ? Math.round(m.amount * 100) : 0, cands0 = all.filter(x => money(x.w.t) !== null);
      // âncoras por linha: «Tarifa/Saldo/Limite…» não é o valor do Pix; «Valor/Total/Pago» é
      const NOISE = /^(tarifa|saldo|limite|taxa|desconto|juros|multa|iof)/i, LABEL = /^(valor|total|pago|pix)/i, score = x => { const ln = all.filter(y => y.pi === x.pi && sameLine(x, y)).map(y => y.w.t); return ln.some(z => NOISE.test(z)) ? -1 : ln.some(z => LABEL.test(z)) ? 2 : 1; };
      const top = cands0.reduce((mx, x) => Math.max(mx, score(x)), -1), cands = cands0.filter(x => score(x) === top), hit = cands0.filter(x => money(x.w.t) === cents && score(x) > 0), pick = cents ? best(hit) : null, any = pick || best(cands);
      const conflict = (oc.conflicts || []).includes("amount"), votes = oc.amountVotes || 0;
      let doubt = false, why = "";
      if (!cents) { doubt = true; why = "missing"; } else if (conflict) { doubt = true; why = "conflict"; } else if (votes < 2) { doubt = true; why = "votes"; } else if (pick && pick.w.c < 75) { doubt = true; why = "conf"; } 
      // Sugestão pelo valor da cobrança (só agiliza; a pessoa sempre confere na foto e confirma): sem leitura nenhuma, ou quando uma das leituras em conflito é igual à cobrança
      let prop = cents ? (cents / 100).toFixed(2).replace(".", ",") : "", sug = "";
      if (!cents && hint && hint.charge > 0) {
        const cc = Math.round(hint.charge * 100), reads = (passes || []).map(p => ocrExtract(p.text, p.reads).amount).filter(a => a > 0).map(a => Math.round(a * 100));
        if (!reads.length) { prop = (cc / 100).toFixed(2).replace(".", ","); sug = "charge"; } else if (reads.includes(cc)) { prop = (cc / 100).toFixed(2).replace(".", ","); sug = "read"; }
      }
      out.push({ key: "amount", read: any ? any.w.t : "", prop, box: any ? N(any.w) : null, conf: any ? any.w.c : 0, doubt: doubt || !!sug, why: sug ? "suggested" : why, suggested: sug });
    }
    // data e hora
    {
      const hhmm = m.at && new Date(m.at).getTime() ? ((d) => d.getHours() * 60 + d.getMinutes())(new Date(m.at)) : -1, dm = m.at ? new Date(m.at) : null;
      const times = all.filter(x => /^\d{1,2}:\d{2}(:\d{2})?$/.test(fix(x.w.t))), dates = all.filter(x => /^\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}$/.test(fix(x.w.t)));
      const tHit = hhmm >= 0 ? times.filter(x => { const z = fix(x.w.t).split(":"); return Number(z[0]) * 60 + Number(z[1]) === hhmm; }) : [], tp = best(tHit) || best(times);
      const dHit = dm ? dates.filter(x => { const z = fix(x.w.t).split(/[\/.\-]/).map(Number); return z[0] === dm.getDate() && z[1] === dm.getMonth() + 1; }) : [], dp = best(dHit.filter(x => !tp || x.pi === tp.pi)) || best(dHit) || best(dates);
      const parts = [dp, tp].filter(Boolean).filter((x, i, a) => i === 0 || sameLine(a[0], x) || x.pi === a[0].pi);
      const hasTime = dm && (dm.getHours() + dm.getMinutes() > 0), conflict = (oc.conflicts || []).some(k => k === "at" || k === "time");
      let doubt = false, why = ""; if (!m.at) { doubt = true; why = "missing"; } else if (conflict || oc.timeDropped) { doubt = true; why = "conflict"; } else if ((oc.atVotes || 0) < 2) { doubt = true; why = "votes"; } else if (parts.some(x => x.w.c < 75)) { doubt = true; why = "conf"; } else if (!hasTime) { doubt = true; why = "notime"; }
      const pad = n => String(n).padStart(2, "0");
      out.push({ key: "at", read: parts.map(x => x.w.t).join(" "), prop: dm ? pad(dm.getDate()) + "/" + pad(dm.getMonth() + 1) + "/" + dm.getFullYear() + (hasTime ? " " + pad(dm.getHours()) + ":" + pad(dm.getMinutes()) : "") : "", box: parts.length ? union(parts) : null, conf: parts.length ? Math.min(...parts.map(x => x.w.c || 0)) : 0, doubt, why });
    }
    // ID da transação
    if (m.e2e || all.some(x => /^E[0-9OIlSBZsGTqg|!]{6,}/.test(x.w.t))) {
      const heads = all.filter(x => /^E[0-9OIlSBZsGTqg|!]{6,}/.test(x.w.t)), h = best(heads);
      let box = null, read = "", conf = 0;
      if (h) {
        const chain = [h]; let last = h; for (let i = h.wi + 1; i < h.p.words.length && chain.length < 8; i++) { const w = h.p.words[i]; if (!N(w) || !/^[A-Za-z0-9|!]+$/.test(w.t)) break; const cand = { w, pi: h.pi, wi: i, p: h.p }; if (!sameLine(last, cand)) break; chain.push(cand); last = cand; if (chain.map(x => x.w.t).join("").length >= 32) break; }
        box = union(chain); read = chain.map(x => x.w.t).join(""); conf = Math.min(...chain.map(x => x.w.c || 0));
      }
      const conflict = (oc.conflicts || []).includes("e2e");
      let doubt = false, why = ""; if (!m.e2e) { doubt = true; why = "missing"; } else if (conflict) { doubt = true; why = "conflict"; } else if (oc.conf !== "alta" || oc.tailRisk) { doubt = true; why = "votes"; } else if (conf && conf < 70) { doubt = true; why = "conf"; }
      const bank = e2eBank(m.e2e || read); if (!doubt && bank && bank.state === "near") { doubt = true; why = "bank"; }
      out.push({ key: "e2e", read, prop: m.e2e || "", box, conf, doubt, why, bank });
    }
    // quem recebeu
    if (m.payee) {
      const toks = String(m.payee).toLowerCase().split(/\s+/).filter(x => x.length > 1).slice(0, 2); let hit = null;
      if (toks.length) for (const x of all) { const w = x.w.t.toLowerCase(); if (w === toks[0] || w.replace(/[^a-zà-ú]/g, "") === toks[0].replace(/[^a-zà-ú]/g, "")) { const nx = x.p.words[x.wi + 1], c2 = nx && N(nx) ? { w: nx, pi: x.pi, wi: x.wi + 1, p: x.p } : null; hit = c2 && sameLine(x, c2) ? [x, c2] : [x]; break; } }
      out.push({ key: "payee", read: hit ? hit.map(x => x.w.t).join(" ") : "", prop: m.payee, box: hit ? union(hit) : null, conf: hit ? Math.min(...hit.map(x => x.w.c || 0)) : 0, doubt: false, why: "" });
    }
    return out;
  }
  /* Voto por posição do dígito, pesado pela confiança de cada leitura: «78,60», «78,80» e «79,60» (cada passada errou um dígito diferente) resultam em 78,60.
     Só vale com 3+ leituras do mesmo tamanho e maioria (>50% do peso) em CADA posição; o resultado entra como PROPOSTA, sempre marcada para conferir. */
  function ocrCharVote(cands) {
    const g = new Map(); (cands || []).forEach(c => { const sx = String(Math.round(c.cents)); if (!/^\d{2,}$/.test(sx)) return; const a = g.get(sx.length) || []; a.push({ s: sx, w: c.w > 0 ? c.w : 50 }); g.set(sx.length, a); });
    let best = null; g.forEach(a => { const tw = a.reduce((z, x) => z + x.w, 0); if (!best || tw > best.tw) best = { a, tw }; });
    if (!best || best.a.length < 3) return null;
    let out = ""; for (let i = 0; i < best.a[0].s.length; i++) { const sc = {}; best.a.forEach(x => { sc[x.s[i]] = (sc[x.s[i]] || 0) + x.w; }); const [d, wv] = Object.entries(sc).sort((x, y) => y[1] - x[1])[0]; if (wv * 2 <= best.tw) return null; out += d; }
    return { cents: parseInt(out, 10), support: best.a.filter(x => x.s === out).length, n: best.a.length };
  }
  function ocrMerge(passes) {
    const outs = (passes || []).map(p => ocrExtract(p.text, p.reads)), m = parseReceipt("");
    m.ocr = { passes: outs.length, conflicts: [], amountVotes: 0, atVotes: 0, conf: "baixa", tailRisk: false };
    if (!outs.length) return m;
    const tally = (vals, keyf) => { const c = new Map(); vals.forEach(v => { const k = keyf(v); c.set(k, (c.get(k) || { v, n: 0 })); c.get(k).n++; }); return [...c.values()]; };
    const am = tally(outs.filter(o => o.amount > 0).map(o => o.amount), v => Math.round(v * 100));
    if (am.length === 1) { m.amount = am[0].v; m.ocr.amountVotes = am[0].n; } else if (am.length > 1) { am.sort((a, b) => b.n - a.n); if (am[0].n >= 3 && am[1].n <= 1) { m.amount = am[0].v; m.ocr.amountVotes = am[0].n; m.ocr.conflicts.push("amount_minor"); } else { m.ocr.conflicts.push("amount");
      const cv = ocrCharVote((passes || []).map((p, i) => { const a = outs[i].amount; if (!(a > 0)) return null; const cents = Math.round(a * 100), wd = ((p.words || []).filter(x => x && x.t && /\d[.,]\d{2}$/.test(String(x.t).replace(/O/g, "0")) && x.c >= 0)[0] || {}); return { cents, w: wd.c }; }).filter(Boolean));
      if (cv) { m.amount = cv.cents / 100; m.ocr.amountVotes = cv.support; m.ocr.charVote = true; } } }   // valor: só vence por maioria clara (3+ leituras iguais contra no máximo 1 de cada outro); mesmo assim fica marcado para conferir
    const dayOf = iso => { const d = new Date(iso); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); };
    const ats = tally(outs.filter(o => o.at).map(o => o.at), dayOf);
    if (ats.length === 1) {
      const same = outs.filter(o => o.at && dayOf(o.at) === dayOf(ats[0].v)).map(o => o.at), hasTime = iso => { const d = new Date(iso); return d.getHours() + d.getMinutes() > 0; };
      const times = tally(same.filter(hasTime), v => v), top = times.sort((a, b) => b.n - a.n)[0];
      m.ocr.atVotes = ats[0].n;
      if (top && top.n >= 2 && times.length === 1) m.at = top.v;   // horário só vale com 2+ leituras idênticas (um "4" lido como "6" mudaria o horário)
      else { const d = new Date(same[0]); m.at = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString(); if (times.length) { m.ocr.timeDropped = true; m.ocr.conflicts.push("time"); } }
    } else if (ats.length > 1) m.ocr.conflicts.push("at");
    const ids = tally(outs.filter(o => o.e2e).map(o => o.e2e), v => v);
    // ID: 2 de 3 leituras iguais vence pelo voto; só é conflito se empatar
    if (ids.length) { ids.sort((a, b) => b.n - a.n || ((e2eBank(b.v) || {}).state === "ok") - ((e2eBank(a.v) || {}).state === "ok")); m.e2e = ids[0].v; if (ids.length > 1 && !(ids[0].n >= 2 && ids[0].n > ids[1].n)) m.ocr.conflicts.push("e2e"); m.ocr.tailRisk = OCR_CONFUSABLE.test(m.e2e.slice(21)); }
    const best = outs.find(o => o.e2e === m.e2e && o.ocr.conf === "alta");
    m.ocr.conf = best && ids.length === 1 && !m.ocr.tailRisk ? "alta" : "baixa";
    ["refund", "scheduled", "failed", "pix", "ambiguous"].forEach(k => { m[k] = outs.some(o => o[k]); });   // sinais que BLOQUEIAM valem se qualquer leitura os viu
    m.payee = (outs.find(o => o.payee) || {}).payee || ""; m.payer = (outs.find(o => o.payer) || {}).payer || ""; m.text = (outs[0] || {}).text || "";
    return m;
  }

  // Confere o FAVORECIDO lido na foto com o esperado (nome e/ou CNPJ/CPF da chave). Só evidência: nome parecido não prova que é a mesma conta.
  // Tolera erro de leitura (1 a 2 letras por palavra) e CNPJ parcialmente mascarado ("51.***.***/0008-9*"). Junta o texto de todas as leituras.
  function editDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { const cur = [i]; let min = i; for (let j = 1; j <= b.length; j++) { const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); cur[j] = v; if (v < min) min = v; } if (min > max) return max + 1; prev = cur; }
    return prev[b.length];
  }
  function ocrPayeeCheck(texts, expect) {
    const all = [].concat(texts || []).map(t => String(t || "")), out = { name: "sem_dado", doc: "sem_dado", nameHit: 0, nameOf: 0, docHit: 0 };
    const words = new Set(); all.forEach(t => normTxt(t).toLowerCase().split(/[^a-z0-9]+/).forEach(w => { if (w.length >= 3) words.add(w); }));
    const wantOf = s => normTxt(s || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    const hitsOf = want => want.filter(w => { const max = w.length >= 7 ? 2 : w.length >= 5 ? 1 : 0; return [...words].some(x => editDist(x, w, max) <= max); }).length;
    const want = wantOf(expect && expect.name);
    if (want.length) {
      out.nameOf = want.length; out.nameHit = hitsOf(want);
      out.name = out.nameHit >= 3 && out.nameHit / want.length >= 0.7 ? "confere" : out.nameHit >= 2 ? "parcial" : "nao";
    }
    // Apelidos do recebedor («Paróquia Santa Isabel da Hungria», «Diocese de Lins»…): o banco pode mostrar outro nome para o mesmo recebedor. Nome curto: basta quase tudo bater (≥2 palavras e ≥70%).
    out.alias = "";
    ((expect && expect.aliases) || []).forEach(al => {
      if (out.name === "confere") return; const wa = wantOf(al); if (wa.length < 2) return;
      const h = hitsOf(wa); if (h >= 2 && h / wa.length >= 0.7) { out.name = "confere"; out.alias = String(al); out.nameOf = wa.length; out.nameHit = h; }
    });
    const doc = String((expect && expect.doc) || "").replace(/\D/g, "");
    if (doc.length === 14 || doc.length === 11) {
      let best = 0, near = false, clash = false;
      for (const t of all) for (const m of t.matchAll(/[\d*Xx][\d*Xx.,\/\-\s]{9,22}[\d*Xx]/g)) {
        const raw = m[0].replace(/[.,\/\-\s]/g, ""); if (raw.length !== doc.length) continue;
        let hit = 0, bad = 0; for (let i = 0; i < raw.length; i++) { if (/\d/.test(raw[i])) { if (raw[i] === doc[i]) hit++; else bad++; } }
        if (bad === 0) best = Math.max(best, hit); else if (bad === 1 && hit >= 8) near = true; else if (hit + bad >= 8) clash = true;   // 1 dígito errado = leitura duvidosa; 2+ = outro documento
      }
      out.docHit = best; out.doc = best >= 6 ? "confere" : near ? "parcial" : clash ? "diferente" : "nao";
    }
    out.identity = out.doc === "confere" ? "cnpj" : out.doc === "diferente" ? "outro" : out.name === "confere" ? "so_nome" : "incerta";   // o documento manda: nome pode variar ("DIOCESE DE LINS" com o mesmo CNPJ); nome sozinho é só pista
    if (false) {
    }
    return out;
  }

  const maskCpfDisplay = s => { const d = String(s || "").replace(/\D/g, ""); return d.length === 11 ? "***." + d.slice(3, 6) + "." + d.slice(6, 9) + "-**" : ""; };

  /* ---------- Loja: produtos, estoque (saldo = soma dos movimentos) e vendas com carrinho. Tudo puro e testável. ---------- */
  const STORE_METHODS = ["pix", "dinheiro", "cartao"], r2 = n => Math.round(n * 100) / 100, DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
  // Contas a pagar/receber vivem no armazém do setor (sincronizam como o resto). A limpeza é a do motor de contas (um lugar só).
  const contasMotor = () => typeof PeppeContasMotor !== "undefined" ? PeppeContasMotor : require("./js/contas-motor.js");
  const contasClean = lista => contasMotor().limpa(lista);
  /* Vigia dos prazos: o que está atrasado, vence nos próximos dias, e se o caixa previsto fica negativo. Calcula na hora, com o relógio de quem pergunta (painel ou app). */
  function contasAlertas(st, now, o) {
    o = o || {}; const M = contasMotor(), hoje = M.hojeISO(now instanceof Date ? now : new Date()), dias = o.dias == null ? 3 : o.dias, itens = (st && st.contas) || [], out = [];
    M.atrasadas(itens, hoje).forEach(x => out.push({ type: x.tipo === "pagar" ? "conta_atrasada" : "receber_atrasada", desc: x.desc, valor: x.valor, venc: x.venc, atraso: M.difDias(x.venc, hoje) }));
    M.agenda(itens, hoje, M.somaDias(hoje, dias)).filter(x => !x.pago && x.tipo === "pagar").forEach(x => out.push({ type: "conta_vence", desc: x.desc, valor: x.valor, venc: x.venc, dias: M.difDias(hoje, x.venc) }));
    if (st && st.saldo && itens.length) { const fl = M.fluxo({ hoje, saldo: st.saldo.valor, dias: o.horizonte || 15, itens }); if (fl.falta) out.push({ type: "caixa_falta", venc: fl.falta.dia, valor: fl.falta.falta, dias: M.difDias(hoje, fl.falta.dia), saldoEm: st.saldo.em || "", saldoIdade: st.saldo.em && M.dataOk(st.saldo.em) ? M.difDias(st.saldo.em, hoje) : null }); }
    return out;
  }
  function contasAlertaTexto(a) {
    const m = n => "R$ " + (Math.round(Number(n) * 100) / 100).toFixed(2).replace(".", ","), d = s => s.slice(8) + "/" + s.slice(5, 7);
    if (a.type === "conta_atrasada") return "Conta ATRASADA: " + a.desc + " " + m(a.valor) + ", venceu " + d(a.venc) + " (" + a.atraso + (a.atraso === 1 ? " dia" : " dias") + ")";
    if (a.type === "receber_atrasada") return "A receber ATRASADO: " + a.desc + " " + m(a.valor) + ", venceu " + d(a.venc) + " (" + a.atraso + (a.atraso === 1 ? " dia" : " dias") + ")";
    if (a.type === "conta_vence") return "Vence " + (a.dias === 0 ? "HOJE" : a.dias === 1 ? "amanhã" : "em " + a.dias + " dias (" + d(a.venc) + ")") + ": " + a.desc + " " + m(a.valor);
    if (a.type === "caixa_falta") return "Caixa não aguenta: no dia " + d(a.venc) + " faltam " + m(a.valor) + (a.saldoIdade > 7 ? " (o saldo foi informado há " + a.saldoIdade + " dias: atualize)" : "");
    return a.type;
  }
  function cleanStore(raw) {
    const o = raw && typeof raw === "object" ? raw : {}, str = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
    const products = (Array.isArray(o.products) ? o.products : []).filter(p => p && typeof p.id === "string" && str(p.name, 40)).slice(0, 200).map(p => ({ id: p.id.slice(0, 40), name: str(p.name, 40), price: Number(p.price) > 0 ? r2(Number(p.price)) : 0, group: str(p.group, 24), min: Math.max(0, Math.floor(Number(p.min) || 0)), quick: !!p.quick, off: !!p.off, alias: str(p.alias, 60), code: String(p.code == null ? "" : p.code).replace(/[^\w.-]/g, "").slice(0, 24), icon: str(p.icon, 8), ncm: /^\d{8}$/.test(String(p.ncm == null ? "" : p.ncm)) ? String(p.ncm) : "", cost: Number(p.cost) > 0 ? Math.round(Number(p.cost) * 1e4) / 1e4 : 0, img: typeof p.img === "string" && p.img.length <= 9000 && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/=]+$/.test(p.img) ? p.img : "" }));
    const moves = (Array.isArray(o.moves) ? o.moves : []).filter(m => m && typeof m.id === "string" && ["in", "adjust", "sale", "void"].includes(m.type) && Number.isFinite(Number(m.qty))).slice(-20000).map(m => ({ id: m.id.slice(0, 40), ts: String(m.ts || "").slice(0, 30), type: m.type, pid: String(m.pid || "").slice(0, 40), qty: Math.trunc(Number(m.qty)), sale: String(m.sale || "").slice(0, 40) }));
    const sales = (Array.isArray(o.sales) ? o.sales : []).filter(x => x && typeof x.id === "string" && Array.isArray(x.items)).slice(-5000).map(x => ({ id: x.id.slice(0, 40), ts: String(x.ts || "").slice(0, 30), method: STORE_METHODS.includes(x.method) ? x.method : "dinheiro", total: r2(Number(x.total) || 0), chargeId: String(x.chargeId || "").slice(0, 40), void: !!x.void, ...(x.voidReason ? { voidReason: String(x.voidReason).slice(0, 80), voidAt: String(x.voidAt || "").slice(0, 30) } : {}),
      items: x.items.slice(0, 100).map(i => ({ pid: String(i.pid || "").slice(0, 40), name: str(i.name, 40), qty: Math.max(1, Math.floor(Number(i.qty) || 1)), price: Number(i.price) > 0 ? r2(Number(i.price)) : (String(i.pid || "").startsWith("btn:") && Number(i.price) < 0 ? r2(Math.max(-99999, Number(i.price))) : 0), cost: Number(i.cost) > 0 ? Math.round(Number(i.cost) * 1e4) / 1e4 : 0, ...(i.promo && Number(i.list) > 0 ? { list: r2(Number(i.list)), promo: str(i.promo, 40) } : {}) })) }));
    const paid = (Array.isArray(o.paid) ? o.paid : []).filter(x => typeof x === "string" && x).slice(-5000).map(x => x.slice(0, 40));
    const notes = (Array.isArray(o.notes) ? o.notes : []).filter(n => n && /^\d{44}$/.test(String(n.chave || ""))).slice(-500).map(n => ({ chave: String(n.chave), nf: str(n.nf, 12), serie: str(n.serie, 4), emit: str(n.emit, 60), cnpj: String(n.cnpj || "").replace(/\D/g, "").slice(0, 14), total: Number(n.total) > 0 ? r2(Number(n.total)) : 0, ts: String(n.ts || "").slice(0, 30), n: Math.max(0, Math.floor(Number(n.n) || 0)) }));
    const contas = contasClean(o.contas), sv = o.saldo && typeof o.saldo === "object" && Number.isFinite(Number(o.saldo.valor)) ? { valor: r2(Number(o.saldo.valor)), em: DATA_ISO.test(String(o.saldo.em || "")) ? String(o.saldo.em) : "", ts: String(o.saldo.ts || "").slice(0, 30) } : null;
    const conflitos = (Array.isArray(o.conflitos) ? o.conflitos : []).filter(c => c && typeof c.id === "string" && c.vigor && c.proposta && c.vigor.payload && c.proposta.payload && typeof c.vigor.kind === "string" && typeof c.proposta.kind === "string").slice(-50).map(c => ({ id: c.id.slice(0, 64), rec: String(c.rec || "").slice(0, 60), ts: String(c.ts || "").slice(0, 30), vigor: { kind: c.vigor.kind, payload: c.vigor.payload, por: str(c.vigor.por, 40) }, proposta: { kind: c.proposta.kind, payload: c.proposta.payload, por: str(c.proposta.por, 40) }, votos: c.votos && typeof c.votos === "object" ? Object.fromEntries(Object.entries(c.votos).filter(([k, v]) => k && (v === "vigor" || v === "proposta")).slice(0, 2).map(([k, v]) => [k.slice(0, 40), v])) : {} }));
    const fornecedores = (Array.isArray(o.fornecedores) ? o.fornecedores : []).filter(f => f && typeof f.id === "string" && str(f.nome, 40)).slice(0, 200).map(f => ({ id: f.id.slice(0, 40), nome: str(f.nome, 40), doc: String(f.doc == null ? "" : f.doc).replace(/\D/g, "").slice(0, 14), chave: String(f.chave == null ? "" : f.chave).trim().toLowerCase().slice(0, 77), cat: str(f.cat, 24) }));
    const GR = ["receita", "custo", "despesa", "fora"], plano = (Array.isArray(o.plano) ? o.plano : []).filter(x => x && typeof x.id === "string" && str(x.nome, 24) && GR.includes(x.grupo)).slice(0, 80).map(x => ({ id: x.id.slice(0, 40), nome: str(x.nome, 24), grupo: x.grupo, ativo: x.ativo !== false }));
    return { products, moves, sales, paid, notes, contas, saldo: sv, conflitos, fornecedores, plano };
  }
  function storeBalances(store) {
    const b = {}; (store.products || []).forEach(p => { b[p.id] = 0; });
    (store.moves || []).forEach(m => { if (!(m.pid in b)) return; b[m.pid] += m.type === "sale" ? -m.qty : m.qty; });
    return b;
  }
  const rid = () => Math.random().toString(36).slice(2, 7);
  const storeMove = (store, type, pid, qty, now, sale) => { const m = { id: "m" + (store.moves.length + 1) + "-" + now.getTime().toString(36) + "-" + rid(), ts: now.toISOString(), type, pid, qty, sale: sale || "" }; store.moves.push(m); return m; };
  // Entrada de mercadoria (qty > 0) ou contagem (count = quanto TEM agora: grava a diferença como ajuste)
  function storeStockIn(store, pid, qty, now) { qty = Math.floor(Number(qty)); if (!(qty > 0) || !store.products.some(p => p.id === pid)) return false; const m = storeMove(store, "in", pid, qty, now || new Date()); return m; }
  function storeCount(store, pid, count, now) { count = Math.floor(Number(count)); if (!(count >= 0) || !store.products.some(p => p.id === pid)) return null; const d = count - storeBalances(store)[pid]; let move = null; if (d !== 0) move = storeMove(store, "adjust", pid, d, now || new Date()); return { d, move }; }
  // Venda: baixa o estoque na hora. Vender além do saldo é permitido (a festa não pára), mas volta em `negative` para o resumo apontar a diferença.
  function storeSell(store, items, method, now, chargeId) {
    now = now || new Date(); const lines = [];
    for (const it of items || []) { const p = store.products.find(x => x.id === it.pid), q = Math.floor(Number(it.qty)); if (p && q > 0) lines.push({ pid: p.id, name: p.name, qty: q, price: (Number.isFinite(it.price) && it.price >= 0 && it.price < p.price) ? r2(it.price) : p.price, cost: p.cost > 0 ? p.cost : 0, ...((Number.isFinite(it.price) && it.price >= 0 && it.price < p.price && it.promo) ? { list: p.price, promo: String(it.promo).slice(0, 40) } : {}) }); }   // promoção: a venda guarda o preço cobrado (a receita/DRE usam ele) e o de tabela
    if (!lines.length || !STORE_METHODS.includes(method)) return null;
    const sale = { id: "v" + (store.sales.length + 1) + "-" + now.getTime().toString(36) + "-" + rid(), ts: now.toISOString(), method, chargeId: chargeId || "", void: false, items: lines, total: r2(lines.reduce((s, l) => s + l.qty * l.price, 0)) };
    store.sales.push(sale); const moves = lines.map(l => storeMove(store, "sale", l.pid, l.qty, now, sale.id));
    const bal = storeBalances(store); return { sale, moves, negative: lines.filter(l => bal[l.pid] < 0).map(l => ({ pid: l.pid, name: l.name, balance: bal[l.pid] })) };
  }
  function storeVoid(store, saleId, now) {
    const s = store.sales.find(x => x.id === saleId); if (!s || s.void) return false;
    s.void = true; const moves = s.items.filter(i => !String(i.pid).startsWith("btn:")).map(i => storeMove(store, "void", i.pid, i.qty, now || new Date(), s.id)); return { saleId: s.id, moves };
  }
  /* ---------- Conta no final (consumo por cliente, pago só no fechamento) ----------
   * Retirada: baixa o estoque na hora (movimento «sale» com sale = "tab:<conta>"), mas NÃO cria venda: a receita só nasce quando a conta é paga.
   * Pagamento: cria vendas (uma por parte; a 1ª leva os itens, as outras vêm sem itens) SEM mexer no estoque de novo. Preço = o do cadastro no momento da retirada. */
  // Celular brasileiro: DDD (11–99) + 9 + 8 dígitos = 11 dígitos. Máscara «(14) 99642-4016» enquanto digita.
  // Nome de pessoa com cara profissional: «vinicius DIAS peppe» → «Vinicius Dias Peppe» (de/da/do/dos/das/e ficam minúsculas; II, III, IV mantidas)
  const NAME_LOW = new Set(["de", "da", "do", "das", "dos", "e", "di", "du", "del", "della"]), NAME_ROMAN = new Set(["II", "III", "IV", "VI"]);
  function nameCase(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().split(" ").map((w, i) => {
      if (!w) return w; if (NAME_ROMAN.has(w)) return w; const low = w.toLowerCase();
      if (i > 0 && NAME_LOW.has(low)) return low;
      return low.replace(/(^|[-'’.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    }).join(" ");
  }
  const phoneDigits = v => String(v == null ? "" : v).replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "").slice(0, 11);
  const phoneOk = v => { const d = phoneDigits(v); return d.length === 11 && Number(d.slice(0, 2)) >= 11 && d[2] === "9"; };
  const TAB_MAX = 300, TAB_LINES = 400;
  function tabClean(list) {
    const str = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
    const out = (Array.isArray(list) ? list : []).filter(a => a && typeof a.id === "string" && str(a.name, 40)).slice(-TAB_MAX).map(a => ({
      id: a.id.slice(0, 40), num: /^CT-\d{4,6}$/.test(String(a.num || "")) ? a.num : "", ...(a.saldo && Number(a.saldo.amount) > 0 ? { saldo: { amount: r2(Number(a.saldo.amount)), ts: String(a.saldo.ts || "").slice(0, 30) } } : {}), ...(a.moved && Number(a.moved.amount) > 0 ? { moved: { amount: r2(Number(a.moved.amount)), to: str(a.moved.to, 40), ts: String(a.moved.ts || "").slice(0, 30) } } : {}), ...(a.forgive && Number(a.forgive.amount) > 0 ? { forgive: { amount: r2(Number(a.forgive.amount)), reason: str(a.forgive.reason, 80), ts: String(a.forgive.ts || "").slice(0, 30) } } : {}), name: nameCase(str(a.name, 40)), phone: String(a.phone == null ? "" : a.phone).replace(/\D/g, "").slice(0, 15), ts: String(a.ts || "").slice(0, 30), status: a.status === "closed" ? "closed" : "open", wel: String(a.wel || "").slice(0, 30), closedAt: String(a.closedAt || "").slice(0, 30),
      lines: (Array.isArray(a.lines) ? a.lines : []).filter(l => l && typeof l.id === "string").slice(-TAB_LINES).map(l => ({ id: l.id.slice(0, 40), wid: str(l.wid, 40), ts: String(l.ts || "").slice(0, 30), pid: String(l.pid || "").slice(0, 40), name: str(l.name, 40), qty: Math.max(1, Math.floor(Number(l.qty) || 1)), price: Number(l.price) > 0 ? r2(Number(l.price)) : (l.disc && Number(l.price) !== 0 && Number.isFinite(Number(l.price)) ? r2(Math.max(-99999, Math.min(99999, Number(l.price)))) : 0), cost: Number(l.cost) > 0 ? Math.round(Number(l.cost) * 1e4) / 1e4 : 0, void: !!l.void, ...(l.disc ? { disc: true } : {}) })),
      pays: (Array.isArray(a.pays) ? a.pays : []).slice(-40).map(x => ({ ts: String(x && x.ts || "").slice(0, 30), method: STORE_METHODS.includes(x && x.method) ? x.method : "dinheiro", amount: r2(Number(x && x.amount) || 0), sale: String(x && x.sale || "").slice(0, 40) })).filter(x => x.amount > 0) }));
    let mx = 0; out.forEach(a => { const m = /^CT-(\d+)$/.exec(a.num); if (m) mx = Math.max(mx, Number(m[1])); });
    out.forEach(a => { if (!a.num) a.num = "CT-" + String(++mx).padStart(4, "0"); });   // número sequencial da conta (CT-0001…): identifica a conta mesmo com o mesmo cliente em dias diferentes
    return out;
  }
  const tabLive = a => (a.lines || []).filter(l => !l.void);
  const tabTotal = a => r2(tabLive(a).reduce((s, l) => s + l.qty * l.price, 0));
  const tabPaid = a => r2((a.pays || []).reduce((s, x) => s + x.amount, 0));
  const tabRemaining = a => Math.max(0, r2(tabTotal(a) - tabPaid(a) - (a.forgive ? a.forgive.amount : 0) - (a.moved ? a.moved.amount : 0)));
  // Encerrar a conta DEIXANDO o que falta como saldo no nome da pessoa (nada some: continua a receber). Perdoar = decisão com motivo.
  function tabLeave(acc, now) { const r = tabRemaining(acc); if (!acc || acc.status !== "open" || !(r > 0.004) || !tabLive(acc).length) return null; acc.status = "closed"; acc.closedAt = (now || new Date()).toISOString(); acc.saldo = { amount: r, ts: acc.closedAt }; return r; }
  function tabForgive(acc, reason, now) { const r = tabRemaining(acc), why = String(reason || "").replace(/\s+/g, " ").trim().slice(0, 80); if (!acc || !(r > 0.004) || why.length < 3) return null; const d = (now || new Date()).toISOString(); acc.forgive = { amount: r, reason: why, ts: d }; delete acc.saldo; if (acc.status === "open") { acc.status = "closed"; acc.closedAt = d; } return r; }
  // Saldo antigo da mesma pessoa vira uma linha «Saldo anterior CT-xxxx» na conta nova (só com concordância do cliente, decidida pelo vendedor)
  function tabMoveSaldo(store, oldAcc, newAcc, now) {
    if (!oldAcc || !newAcc || oldAcc.id === newAcc.id || oldAcc.status !== "closed") return null; const r = tabRemaining(oldAcc); if (!(r > 0.004)) return null;
    const w = tabWithdraw(store, newAcc, [{ pid: "btn:saldo:" + (oldAcc.num || oldAcc.id).slice(0, 20), qty: 1, name: ("Saldo anterior " + (oldAcc.num || "")).trim().slice(0, 40), price: r }], now || new Date()); if (!w) return null;
    oldAcc.moved = { amount: r, to: newAcc.num || newAcc.id, ts: (now || new Date()).toISOString() }; delete oldAcc.saldo; return r;
  }
  function tabReopenSaldo(acc) { if (!acc || acc.status !== "closed" || !(tabRemaining(acc) > 0.004)) return false; acc.status = "open"; delete acc.closedAt; delete acc.saldo; return true; }
  // Itens agrupados por produto (para o resumo final e para a 1ª venda)
  function tabItems(a) { const m = new Map(); tabLive(a).forEach(l => { const k = l.pid + "|" + l.price, x = m.get(k) || { pid: l.pid, name: l.name, qty: 0, price: l.price, cost: l.cost, ...(l.disc ? { disc: true } : {}) }; x.qty += l.qty; m.set(k, x); }); return [...m.values()]; }
  function tabNew(name, phone, now) { const n = nameCase(name).slice(0, 40); if (!n) return null; return { id: "t" + (now || new Date()).getTime().toString(36) + "-" + rid(), name: n, phone: String(phone || "").replace(/\D/g, "").slice(0, 15), ts: (now || new Date()).toISOString(), wel: "", status: "open", closedAt: "", lines: [], pays: [] }; }
  // items: [{pid, qty}] → { lines, moves } ou null. Conta fechada ou com pagamento iniciado não recebe retirada.
  function tabWithdraw(store, acc, items, now) {
    now = now || new Date(); if (!acc || acc.status !== "open" || (acc.pays || []).length) return null;
    const wid = "w" + now.getTime().toString(36) + "-" + rid(), lines = [], moves = [];
    for (const it of items || []) { const q = Math.floor(Number(it.qty)); if (!(q > 0)) continue;
      if (String(it.pid).startsWith("btn:")) {   // botão do Você: só nome e preço, SEM estoque
        const nm = String(it.name || "").replace(/\s+/g, " ").trim().slice(0, 40), pr = r2(Number(it.price)), dc = !!it.disc;   // disc: desconto/promoção do Você (valor negativo, 1 linha)
        if (!nm || (dc ? pr === 0 : !(pr > 0))) continue;
        lines.push({ id: "l" + now.getTime().toString(36) + "-" + rid(), wid, ts: now.toISOString(), pid: String(it.pid).slice(0, 40), name: nm, qty: dc ? 1 : q, price: pr, cost: 0, void: false, ...(dc ? { disc: true } : {}) }); continue; }
      const p = store.products.find(x => x.id === it.pid); if (!p || p.off) continue;
      const mv = storeMove(store, "sale", p.id, q, now, "tab:" + acc.id), l = { id: "l" + now.getTime().toString(36) + "-" + rid(), wid, ts: now.toISOString(), pid: p.id, name: p.name, qty: q, price: p.price, cost: p.cost > 0 ? p.cost : 0, void: false, mv: mv.id };
      lines.push(l); moves.push(mv); }
    if (!lines.length) return null;
    if (acc.lines.length + lines.length > TAB_LINES) { if (moves.length) store.moves.splice(store.moves.length - moves.length, moves.length); return null; }
    lines.forEach(l => { delete l.mv; acc.lines.push(l); }); return { wid, lines, moves };
  }
  function tabUndo(store, acc, lineId, now) {
    const l = acc && acc.lines.find(x => x.id === lineId); if (!l || l.void || acc.status !== "open" || (acc.pays || []).length) return null;
    l.void = true; const mv = String(l.pid).startsWith("btn:") ? null : storeMove(store, "void", l.pid, l.qty, now || new Date(), "tab:" + acc.id); return { line: l, move: mv };
  }
  // Desfaz UM pagamento da conta (a venda fica anulada, a conta reabre). Se ele levava os itens, os itens passam para o próximo pagamento.
  function tabUnpay(store, acc, saleId, reason, now) {
    if (!acc) return null; const k = (acc.pays || []).findIndex(p => p.sale === saleId); if (k < 0) return null;
    const sale = store.sales.find(x => x.id === saleId); if (!sale || sale.void) return null;
    const amount = acc.pays[k].amount; acc.pays.splice(k, 1); sale.void = true; if (reason) { sale.voidReason = String(reason).replace(/\s+/g, " ").trim().slice(0, 80); sale.voidAt = (now || new Date()).toISOString(); }
    if (sale.items.length) { const nx = acc.pays.map(p => store.sales.find(x => x.id === p.sale)).find(x => x && !x.void); if (nx) { nx.items = sale.items; sale.items = []; } }
    if (acc.status === "closed") { acc.status = "open"; delete acc.closedAt; } delete acc.saldo;
    return { amount, remaining: tabRemaining(acc) };
  }
  // Uma parte do pagamento. Fecha a conta quando o restante zera. Não mexe no estoque (a baixa foi nas retiradas).
  function tabPay(store, acc, method, amount, now, chargeId) {
    now = now || new Date(); amount = r2(Number(amount)); if (!acc || acc.status !== "open" || !STORE_METHODS.includes(method) || !(amount > 0)) return null;
    const rest = tabRemaining(acc); if (!(rest > 0) || amount > rest + 0.004) return null; if (amount > rest) amount = rest;
    const first = !(acc.pays || []).length, items = first ? tabItems(acc).map(i => ({ pid: i.pid, name: i.name, qty: i.qty, price: i.price, cost: i.cost })) : [];
    const sale = { id: "v" + (store.sales.length + 1) + "-" + now.getTime().toString(36) + "-" + rid(), ts: now.toISOString(), method, chargeId: chargeId || "", void: false, items, total: amount, tab: acc.id };
    store.sales.push(sale); acc.pays.push({ ts: now.toISOString(), method, amount, sale: sale.id });
    if (tabRemaining(acc) <= 0.004) { acc.status = "closed"; acc.closedAt = now.toISOString(); }
    return { sale, closed: acc.status === "closed", remaining: tabRemaining(acc) };
  }
  // Resumo do período. Dinheiro/cartão contam como recebidos na hora; Pix só quando a cobrança foi marcada como paga (receivedIds).
  function storeSummary(store, from, to, receivedIds) {
    const rec = new Set([...(receivedIds instanceof Set ? receivedIds : receivedIds || []), ...(store.paid || [])]), t0 = from ? from.getTime() : -Infinity, t1 = to ? to.getTime() : Infinity;
    const out = { n: 0, items: 0, revenue: 0, pending: 0, ticket: 0, voided: 0, byProduct: [], byMethod: { pix: 0, dinheiro: 0, cartao: 0 }, pendingPix: 0 }, prod = {};
    for (const s of store.sales) {
      const ts = Date.parse(s.ts); if (!(ts >= t0 && ts <= t1)) continue;
      if (s.void) { out.voided++; continue; }
      const paid = s.method !== "pix" || (s.chargeId && rec.has(s.chargeId));
      out.n++; if (paid) { out.revenue += s.total; out.byMethod[s.method] += s.total; } else { out.pending += s.total; out.pendingPix++; }
      s.items.forEach(i => { out.items += i.qty; const k = prod[i.pid] || (prod[i.pid] = { pid: i.pid, name: i.name, qty: 0, total: 0 }); k.qty += i.qty; k.total += i.qty * i.price; });
    }
    out.revenue = r2(out.revenue); out.pending = r2(out.pending); Object.keys(out.byMethod).forEach(k => { out.byMethod[k] = r2(out.byMethod[k]); });
    out.ticket = out.n ? r2((out.revenue + out.pending) / out.n) : 0; out.byProduct = Object.values(prod).map(x => ({ ...x, total: r2(x.total) })).sort((a, b) => b.qty - a.qty || b.total - a.total);
    return out;
  }
  // Aplica um evento (do servidor ou de outro aparelho do mesmo setor). Idempotente: reaplicar o mesmo evento não muda nada.
  /* ---------- Guarda-chuva: dois aparelhos mudando o MESMO registro ----------
   * Só o que sobrescreve entra aqui (produto, conta, saldo); venda, estoque e «paguei» só somam e nunca brigam.
   * O servidor marca o evento com _conflito quando alguém já tinha mudado o registro depois do que o autor tinha visto.
   * Aqui: segura a proposta, devolve o valor em vigor e guarda os dois para o administrador escolher (conflito_resolve). */
  const SOBRESCREVE = ["product_set", "product_del", "conta_set", "conta_del", "saldo_set", "fornecedor_set", "fornecedor_del", "plano_set", "plano_del"];
  const nomeCurto = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 40), semMeta = x => { const o = Object.assign({}, x); delete o._base; delete o._dev; delete o._conflito; return o; };
  function recKey(kind, p) {
    if (!p || typeof p !== "object") return "";
    if (kind === "product_set") return p.product && p.product.id ? "p:" + p.product.id : ""; if (kind === "product_del") return p.id ? "p:" + p.id : "";
    if (kind === "conta_set") return p.conta && p.conta.id ? "c:" + p.conta.id : ""; if (kind === "conta_del") return p.id ? "c:" + p.id : "";
    if (kind === "fornecedor_set") return p.fornecedor && p.fornecedor.id ? "f:" + p.fornecedor.id : ""; if (kind === "fornecedor_del") return p.id ? "f:" + p.id : "";
    if (kind === "plano_set") return p.item && p.item.id ? "pc:" + p.item.id : ""; if (kind === "plano_del") return p.id ? "pc:" + p.id : "";
    return kind === "saldo_set" ? "saldo" : "";
  }
  const CAMPOS = { nome: "nome", doc: "CNPJ/CPF", chave: "chave Pix", forn: "fornecedor", name: "nome", price: "preço", cost: "custo", min: "estoque mínimo", group: "grupo", alias: "apelidos", code: "código", off: "pausado", quick: "botão rápido", icon: "ícone", ncm: "NCM", img: "foto", desc: "descrição", valor: "valor", venc: "vencimento", tipo: "tipo", cat: "categoria", rep: "repetição", ate: "até", grupo: "grupo", ativo: "ativa" };
  /* Quem pode votar: as duas pessoas envolvidas (a do valor em vigor e a da proposta). Sem os dois nomes, só o administrador resolve. */
  const conflitoPartes = c => c.vigor.por && c.proposta.por ? Array.from(new Set([c.vigor.por, c.proposta.por])) : [];
  function conflitoTexto(c) {
    const reg = (k, p) => k === "product_set" ? p.product : k === "conta_set" ? p.conta : k === "fornecedor_set" ? p.fornecedor : k === "plano_set" ? p.item : k === "saldo_set" ? { valor: p.valor } : null, money = n => "R$ " + (Math.round(Number(n) * 100) / 100).toFixed(2).replace(".", ",");
    const fmt = (campo, v) => v === true ? "sim" : v === false ? "não" : (campo === "price" || campo === "cost" || campo === "valor") ? money(v) : (campo === "img") ? (v ? "com foto" : "sem foto") : (v === "" || v == null) ? "(vazio)" : String(v);
    const nome = (k, p) => { const r = reg(k, p); return k === "saldo_set" ? "Saldo do caixa" : r ? (r.name || r.desc || r.nome || "") : ""; };
    const vr = reg(c.vigor.kind, c.vigor.payload), pr = reg(c.proposta.kind, c.proposta.payload), tipo = c.rec.startsWith("p:") ? "produto" : c.rec.startsWith("c:") ? "conta" : c.rec.startsWith("f:") ? "fornecedor" : c.rec.startsWith("pc:") ? "categoria" : "saldo";
    const titulo = (tipo === "saldo" ? "Saldo do caixa" : (tipo === "produto" ? "Produto" : tipo === "fornecedor" ? "Fornecedor" : tipo === "categoria" ? "Categoria" : "Conta") + " «" + (nome(c.vigor.kind, c.vigor.payload) || nome(c.proposta.kind, c.proposta.payload) || "?") + "»");
    const apagar = k => k === "product_del" || k === "conta_del" || k === "fornecedor_del" || k === "plano_del";
    if (apagar(c.vigor.kind) || apagar(c.proposta.kind)) return { titulo, tipo, vigor: apagar(c.vigor.kind) ? "foi apagado" : "continua cadastrado", proposta: apagar(c.proposta.kind) ? "apagar" : "manter e alterar", campos: [] };
    const campos = []; Object.keys(Object.assign({}, vr, pr)).filter(k => k !== "id" && k !== "pagos").forEach(k => { if (JSON.stringify(vr[k]) !== JSON.stringify(pr[k])) campos.push({ campo: CAMPOS[k] || k, vigor: fmt(k, vr[k]), proposta: fmt(k, pr[k]) }); });
    const lista = x => campos.length ? campos.map(f => f.campo + " " + f[x]).join("; ") : "sem diferença visível";
    return { titulo, tipo, vigor: lista("vigor"), proposta: lista("proposta"), campos };
  }
  /* Plano de contas gerencial mínimo (ids fixos: todo aparelho monta o mesmo). Grupos: receita, custo, despesa e «fora» (entra no caixa, não no lucro). */
  const PLANO_GRUPOS = { receita: "Receitas", custo: "Custo das vendas", despesa: "Despesas", fora: "Fora do resultado" };
  const PLANO_PADRAO = [["vendas", "Vendas", "receita"], ["aprazo", "Vendas a prazo", "receita"], ["outrasrec", "Outras receitas", "receita"], ["mercadoria", "Mercadoria", "custo"], ["insumos", "Embalagens e insumos", "custo"],
    ["aluguel", "Aluguel", "despesa"], ["energia", "Energia e água", "despesa"], ["internet", "Internet e telefone", "despesa"], ["pessoal", "Pessoal", "despesa"], ["taxas", "Taxas e tarifas", "despesa"], ["impostos", "Impostos", "despesa"], ["manutencao", "Manutenção", "despesa"], ["marketing", "Marketing", "despesa"], ["outras", "Outras", "despesa"],
    ["retirada", "Retirada do dono", "fora"], ["emprestimo", "Empréstimos", "fora"], ["investe", "Investimentos", "fora"]].map(([id, nome, grupo]) => ({ id: "pc-" + id, nome, grupo, ativo: true }));
  const planoLista = st => (st && Array.isArray(st.plano) && st.plano.length) ? st.plano : PLANO_PADRAO;
  const planoGrupoDe = (st, nome) => { const n = fzNorm(nome), x = planoLista(st).find(i => fzNorm(i.nome) === n); return x ? x.grupo : ""; };
  /* ---------- DRE gerencial: o mesmo período em duas leituras. COMPETÊNCIA = o que pertence ao período (venda feita, conta que venceu no período). CAIXA = o que de fato entrou e saiu (venda recebida, conta paga no período). ----------
     Não é contabilidade fiscal: imposto é só uma estimativa informada pela pessoa. Custo das vendas = custo do produto × quantidade (custo gravado na venda; sem ele usa o do produto; sem nenhum, conta como «sem custo»). */
  const isoLocal = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function dreGerencial(store, opt) {
    const M = contasMotor(), o = opt || {}, ini = o.ini, fim = o.fim, st = store || cleanStore(null), rec = new Set([...(o.receivedIds || []), ...(st.paid || [])]), pct = Math.max(0, Math.min(60, Number(o.impostoPct) || 0));
    const custoProd = new Map((st.products || []).map(p => [p.id, p.cost > 0 ? p.cost : 0])), plano = planoLista(st), grupoDe = cat => { const n = fzNorm(cat), x = plano.find(i => fzNorm(i.nome) === n); return x ? x.grupo : ""; };
    const base = () => ({ vendas: 0, outrasRec: 0, cmvProd: 0, custoContas: 0, despesas: 0, fora: 0, porCatDesp: {}, porCatCusto: {}, porCatFora: {}, porCatRec: {}, semCustoValor: 0, semCustoItens: 0, nVendas: 0 });
    const comp = base(), cx = base(), foraPlano = new Set();
    // vendas
    for (const s of st.sales || []) {
      if (s.void) continue; const dia = isoLocal(new Date(Date.parse(s.ts))); if (!(dia >= ini && dia <= fim)) continue;
      const pago = s.method !== "pix" || (s.chargeId && rec.has(s.chargeId)), alvo = [comp].concat(pago ? [cx] : []);
      let cmv = 0, semV = 0, semI = 0; for (const i of s.items) { const c = i.cost > 0 ? i.cost : custoProd.get(i.pid) || 0; if (c > 0) cmv += c * i.qty; else { semV += i.price * i.qty; semI += i.qty; } }
      alvo.forEach(b => { b.vendas += s.total; b.nVendas++; if (b === comp) { b.cmvProd += cmv; b.semCustoValor += semV; b.semCustoItens += semI; } });
    }
    // contas
    const de = M.somaDias(ini, -150), ate = M.somaDias(fim, 60), add = (b, mapa, nome, v) => { mapa[nome] = (mapa[nome] || 0) + v; return v; };
    for (const c of st.contas || []) for (const oc of M.ocorrencias(c, de, ate)) {
      const gr = grupoDe(oc.cat), nome = oc.cat || "Sem categoria", ehCharge = c.tipo === "receber" && String(c.ref || "").startsWith("charge:");
      if (ehCharge) continue;      // cobrança Pix já entra pela venda: não conta duas vezes
      const sem = !gr; if (sem) foraPlano.add(nome);
      const inComp = oc.venc >= ini && oc.venc <= fim, inCx = oc.pago && oc.pago >= ini && oc.pago <= fim;
      if (c.tipo === "receber") { if (inComp) comp.outrasRec += add(comp, comp.porCatRec, nome, oc.valor); if (inCx) cx.outrasRec += add(cx, cx.porCatRec, nome, oc.valor); continue; }
      const g = gr === "custo" || gr === "fora" ? gr : "despesa";
      if (inComp) { if (g === "custo") { if (fzNorm(nome) !== "mercadoria") comp.custoContas += add(comp, comp.porCatCusto, nome, oc.valor); } else if (g === "fora") comp.fora += add(comp, comp.porCatFora, nome, oc.valor); else comp.despesas += add(comp, comp.porCatDesp, nome, oc.valor); }
      if (inCx) { if (g === "custo") cx.custoContas += add(cx, cx.porCatCusto, nome, oc.valor); else if (g === "fora") cx.fora += add(cx, cx.porCatFora, nome, oc.valor); else cx.despesas += add(cx, cx.porCatDesp, nome, oc.valor); }
    }
    const lista = m => Object.entries(m).map(([nome, valor]) => ({ nome, valor: r2(valor) })).sort((a, b) => b.valor - a.valor);
    const fecha = (b, caixa) => {
      const receita = r2(b.vendas + b.outrasRec), custo = r2(caixa ? b.custoContas : b.cmvProd + b.custoContas), lb = r2(receita - custo), res = r2(lb - b.despesas), imp = r2(b.vendas * pct / 100), ll = r2(res - imp), sobra = r2(ll - b.fora);
      const mb = receita > 0 ? lb / receita : 0, ml = receita > 0 ? ll / receita : 0, pe = mb > 0 ? r2(b.despesas / mb) : 0;
      return { vendas: r2(b.vendas), outrasRec: r2(b.outrasRec), receita, custo, custoProdutos: r2(b.cmvProd), custoContas: r2(b.custoContas), lucroBruto: lb, despesas: r2(b.despesas), resultado: res, imposto: imp, lucroLiquido: ll, fora: r2(b.fora), sobra, margemBruta: mb, margemLiquida: ml, pontoEquilibrio: pe, nVendas: b.nVendas,
        semCusto: { valor: r2(b.semCustoValor), itens: b.semCustoItens }, despesasPorCat: lista(b.porCatDesp), custoPorCat: lista(b.porCatCusto), foraPorCat: lista(b.porCatFora), receitaPorCat: lista(b.porCatRec) };
    };
    const C1 = fecha(comp, false), C2 = fecha(cx, true), avisos = [];
    if (C1.semCusto.valor > 0 && C1.vendas > 0) avisos.push({ tipo: "sem_custo", pct: C1.semCusto.valor / C1.vendas, valor: C1.semCusto.valor });
    if (foraPlano.size) avisos.push({ tipo: "fora_plano", nomes: [...foraPlano].slice(0, 6) });
    if (C2.custoContas === 0 && C1.cmvProd > 0) avisos.push({ tipo: "caixa_sem_compras" });
    return { ini, fim, impostoPct: pct, competencia: C1, caixa: C2, avisos };
  }
  /* «Onde está o ralo»: avisos curtos comparando o mês com o anterior (competência). Só fala do que tem base nos lançamentos; cada aviso diz o número e o que olhar. */

  /* ---------- Curva ABC: quais produtos sustentam a venda (e o lucro) do período ---------- */
  function curvaABC(store, opt) {
    const o = opt || {}, st = store || cleanStore(null), custoProd = new Map((st.products || []).map(p => [p.id, p.cost > 0 ? p.cost : 0])), mapa = new Map();
    for (const s of st.sales || []) {
      if (s.void) continue; const dia = isoLocal(new Date(Date.parse(s.ts))); if (!(dia >= o.ini && dia <= o.fim)) continue;
      for (const i of s.items || []) {
        const k = i.pid || fzNorm(i.name), r = mapa.get(k) || { nome: i.name, qtd: 0, venda: 0, lucro: 0, semCusto: 0 }, c = i.cost > 0 ? i.cost : custoProd.get(i.pid) || 0, v = i.price * i.qty;
        r.qtd += i.qty; r.venda += v; if (c > 0) r.lucro += v - c * i.qty; else r.semCusto += v; mapa.set(k, r);
      }
    }
    const lista = [...mapa.values()].map(r => ({ ...r, venda: Math.round(r.venda * 100) / 100, lucro: Math.round(r.lucro * 100) / 100, temCusto: r.semCusto < r.venda }));
    const classifica = (arr, f) => {
      const itens = arr.filter(r => f(r) > 0).sort((a, b) => f(b) - f(a) || a.nome.localeCompare(b.nome, "pt-BR")), total = itens.reduce((a, r) => a + f(r), 0); let acum = 0;
      return { total: Math.round(total * 100) / 100, itens: itens.map(r => { const antes = total ? acum / total : 0; acum += f(r); return { ...r, valor: f(r), pct: total ? f(r) / total : 0, acum: total ? acum / total : 0, classe: antes < 0.8 ? "A" : antes < 0.95 ? "B" : "C" }; }) };
    };
    const fat = classifica(lista, r => r.venda), luc = classifica(lista.filter(r => r.temCusto), r => r.lucro);
    const perde = lista.filter(r => r.temCusto && r.lucro < 0).sort((a, b) => a.lucro - b.lucro).map(r => ({ nome: r.nome, lucro: r.lucro, venda: r.venda }));
    return { faturamento: fat, lucro: luc, perdem: perde, semCusto: lista.filter(r => !r.temCusto).length, produtos: lista.length };
  }
  function dreRalo(store, opt) {
    const o = opt || {}, M = contasMotor(), st = store || cleanStore(null), hoje = o.hoje || M.hojeISO(), mes = o.mes || hoje.slice(0, 7), [y, n] = mes.split("-").map(Number);
    const faixa = (yy, nn) => { const m = yy + "-" + String(nn).padStart(2, "0"); return [m + "-01", m + "-" + String(new Date(yy, nn, 0).getDate()).padStart(2, "0")]; }, pv = new Date(y, n - 2, 1), [i1, f1] = faixa(y, n), [i0, f0] = faixa(pv.getFullYear(), pv.getMonth() + 1);
    const a = dreGerencial(st, { ini: i1, fim: f1, receivedIds: o.receivedIds, impostoPct: 0 }).competencia, b = dreGerencial(st, { ini: i0, fim: f0, receivedIds: o.receivedIds, impostoPct: 0 }).competencia, out = [], brl = v => "R$ " + (Math.round(v * 100) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), pc = v => (Math.round(v * 1000) / 10).toLocaleString("pt-BR") + "%";
    const emAndamento = hoje.slice(0, 7) === mes;
    // 1) categorias de despesa que subiram
    const antes = new Map(b.despesasPorCat.map(c => [c.nome, c.valor]));
    for (const c of a.despesasPorCat) { const v0 = antes.get(c.nome) || 0; if (v0 > 0 && c.valor >= v0 * 1.25 && c.valor - v0 >= 30) out.push({ tipo: "despesa_subiu", sev: "alerta", valor: c.valor - v0, texto: c.nome + " subiu " + pc(c.valor / v0 - 1) + " contra o mês passado (" + brl(v0) + " → " + brl(c.valor) + ")." }); }
    // 2) taxas e tarifas pesadas
    const taxas = (a.despesasPorCat.find(c => fzNorm(c.nome) === "taxas e tarifas") || { valor: 0 }).valor; if (a.vendas > 0 && taxas / a.vendas >= 0.03) out.push({ tipo: "taxas", sev: "alerta", valor: taxas, texto: "Taxas e tarifas levam " + pc(taxas / a.vendas) + " das suas vendas (" + brl(taxas) + "). Vale comparar maquininha, banco e Pix." });
    // 3) margem bruta caiu
    if (a.receita > 0 && b.receita > 0 && !(a.semCusto.valor > a.vendas * 0.3) && b.margemBruta - a.margemBruta >= 0.05) out.push({ tipo: "margem_caiu", sev: "alerta", texto: "A margem bruta caiu de " + pc(b.margemBruta) + " para " + pc(a.margemBruta) + ". Veja se o custo subiu ou se o preço ficou parado." });
    // 4) produtos: vende abaixo do custo, custo que subiu, concentração
    const mp = (ini, fim) => { const r = new Map(); for (const s of st.sales || []) { if (s.void) continue; const dia = isoLocal(new Date(Date.parse(s.ts))); if (dia < ini || dia > fim) continue; for (const i of s.items) { const k = r.get(i.pid) || { nome: i.name, qty: 0, rec: 0, cust: 0, qc: 0 }; k.qty += i.qty; k.rec += i.qty * i.price; if (i.cost > 0) { k.cust += i.cost * i.qty; k.qc += i.qty; } r.set(i.pid, k); } } return r; };
    const A = mp(i1, f1), B = mp(i0, f0), lucros = [];
    for (const [pid, k] of A) {
      const cu = k.qc ? k.cust / k.qc : 0, pu = k.qty ? k.rec / k.qty : 0, p0 = B.get(pid), cu0 = p0 && p0.qc ? p0.cust / p0.qc : 0, pu0 = p0 && p0.qty ? p0.rec / p0.qty : 0;
      if (cu > 0 && pu > 0 && pu < cu) out.push({ tipo: "abaixo_custo", sev: "alerta", texto: k.nome + " está sendo vendido abaixo do custo (preço médio " + brl(pu) + ", custo " + brl(cu) + "): cada unidade dá prejuízo." });
      else if (cu > 0 && pu > 0 && (pu - cu) / pu < 0.15 && k.qty >= 5) out.push({ tipo: "margem_baixa", sev: "info", texto: k.nome + " dá só " + pc((pu - cu) / pu) + " de margem. Pouco para cobrir despesas." });
      if (cu > 0 && cu0 > 0 && cu >= cu0 * 1.1 && pu0 > 0 && pu <= pu0 * 1.02) out.push({ tipo: "custo_subiu", sev: "alerta", texto: "O custo de " + k.nome + " subiu " + pc(cu / cu0 - 1) + " (" + brl(cu0) + " → " + brl(cu) + ") e o preço de venda ficou igual." });
      if (cu > 0) lucros.push({ nome: k.nome, l: k.rec - k.cust });
    }
    lucros.sort((x, z) => z.l - x.l); const totL = lucros.reduce((t, x) => t + Math.max(0, x.l), 0);
    if (lucros.length >= 4 && totL > 0) { let ac = 0, q = 0; for (const x of lucros) { ac += Math.max(0, x.l); q++; if (ac / totL >= 0.7) break; } if (q <= Math.ceil(lucros.length * 0.3)) out.push({ tipo: "concentracao", sev: "info", texto: q + " de " + lucros.length + " produtos dão 70% do seu lucro bruto (" + lucros.slice(0, q).map(x => x.nome).join(", ") + "). Nunca deixe faltar." }); }
    // 5) categoria genérica pesada
    const gen = a.despesasPorCat.filter(c => ["outras", "sem categoria"].includes(fzNorm(c.nome))).reduce((t, c) => t + c.valor, 0); if (a.despesas > 0 && gen / a.despesas >= 0.15 && gen >= 50) out.push({ tipo: "outras_alto", sev: "info", texto: pc(gen / a.despesas) + " das despesas (" + brl(gen) + ") estão em «Outras». Classifique para eu mostrar onde está o gasto." });
    // 6) ponto de equilíbrio no mês em andamento
    if (emAndamento && a.pontoEquilibrio > 0 && a.vendas < a.pontoEquilibrio) out.push({ tipo: "equilibrio", sev: "info", valor: a.pontoEquilibrio - a.vendas, texto: "Faltam " + brl(a.pontoEquilibrio - a.vendas) + " em vendas para o mês cobrir as despesas (equilíbrio em " + brl(a.pontoEquilibrio) + ")." });
    // 7) resultado negativo
    if (a.receita > 0 && a.resultado < 0 && (!emAndamento || hoje.slice(8) >= "15")) out.push({ tipo: "prejuizo", sev: "alerta", valor: -a.resultado, texto: "O mês está no vermelho em " + brl(-a.resultado) + " antes do imposto." });
    const ord = { alerta: 0, info: 1 }; return out.sort((x, z) => ord[x.sev] - ord[z.sev]).slice(0, 8);
  }
  /* Sugere a categoria pelo que a pessoa escreveu (a pessoa pode trocar depois). Só devolve nomes que existem no plano; senão «Outras» (ou «Vendas a prazo» se for a receber). */
  const PLANO_PALAVRAS = [["energia", /\b(luz|energia|agua|esgoto|saneamento|cemig|enel|sabesp|copel)\b/], ["aluguel", /\b(aluguel|alugue|condominio|iptu)\b/], ["internet", /\b(internet|telefone|celular|fibra|wifi|vivo|claro|tim)\b/], ["pessoal", /\b(salario|funcionario|ajudante|diarista|pro labore|ferias|13)\b/], ["taxas", /\b(taxa|tarifa|maquininha|banco|anuidade|juros|mdr)\b/], ["impostos", /\b(imposto|das|simples|darf|iss|icms|inss|fgts)\b/], ["manutencao", /\b(manutencao|conserto|reparo|reforma|pecas?)\b/], ["marketing", /\b(propaganda|anuncio|marketing|panfleto|divulgacao|instagram)\b/], ["insumos", /\b(embalagem|embalagens|sacola|sacolas|descartavel|descartaveis|copo|copos|guardanapo)\b/], ["mercadoria", /\b(compra|mercadoria|fornecedor|estoque|atacado|revenda|refrigerante|bebida|insumo|carne|queijo|farinha)\b/]];
  function planoSugere(st, desc, tipo) {
    const t = fzNorm(desc), lista = planoLista(st).filter(x => x.ativo), por = id => { const x = lista.find(i => i.id === "pc-" + id); return x ? x.nome : ""; };
    if (tipo === "receber") return por("aprazo") || por("vendas") || (lista.find(x => x.grupo === "receita") || {}).nome || "Outras";
    const exato = lista.find(x => x.grupo !== "receita" && t && fzNorm(x.nome).length > 3 && t.includes(fzNorm(x.nome))); if (exato) return exato.nome;
    for (const [id, re] of PLANO_PALAVRAS) if (re.test(t) && por(id)) return por(id);
    return por("outras") || (lista.find(x => x.grupo === "despesa") || {}).nome || "Outras";
  }
  /* Fornecedor já conhecido: pelo CNPJ/CPF ou pela chave Pix (ambos não mudam); senão pelo nome igual (sem acento/maiúscula). */
  function achaFornecedor(store, q) {
    const l = (store && store.fornecedores) || [], doc = String(q && q.doc || "").replace(/\D/g, ""), chave = String(q && q.chave || "").trim().toLowerCase(), nome = fzNorm(q && q.nome || "");
    return (doc && l.find(f => f.doc && f.doc === doc)) || (chave && l.find(f => f.chave && f.chave === chave)) || (nome && l.find(f => fzNorm(f.nome) === nome)) || null;
  }
  function storeApply(store, kind, p) {
    if (!p || typeof p !== "object") return false;
    if (p._conflito && SOBRESCREVE.includes(kind) && p._conflito.vigor && p._conflito.id) {      // proposta que perdeu a corrida: não aplica, guarda e devolve o valor em vigor
      const c = p._conflito; store.conflitos = store.conflitos || []; if (store.conflitos.some(x => x.id === c.id)) return false;
      storeApply(store, c.vigor.kind, semMeta(c.vigor.payload));
      if (nomeCurto(c.por)) store.conflitos = store.conflitos.filter(x => !(x.rec === String(c.rec || recKey(kind, p)) && x.proposta.por === nomeCurto(c.por)));      // a mesma pessoa propôs de novo no mesmo registro: a proposta velha dela deixa de valer
      store.conflitos.push({ id: String(c.id).slice(0, 64), rec: String(c.rec || recKey(kind, p)).slice(0, 60), ts: String(c.ts || "").slice(0, 30), vigor: { kind: c.vigor.kind, payload: semMeta(c.vigor.payload), por: nomeCurto(c.vigor.por) }, proposta: { kind, payload: semMeta(p), por: nomeCurto(c.por) } });
      if (store.conflitos.length > 50) store.conflitos = store.conflitos.slice(-50); return true;
    }
    const has = (arr, id) => arr.some(x => x.id === id), addMoves = ms => { let ch = false; (Array.isArray(ms) ? ms : []).forEach(m => { const c = cleanStore({ moves: [m] }).moves[0]; if (c && !has(store.moves, c.id)) { store.moves.push(c); ch = true; } }); return ch; };
    if (kind === "product_set") { const c = cleanStore({ products: [p.product] }).products[0]; if (!c) return false; const i = store.products.findIndex(x => x.id === c.id); if (i < 0) store.products.push(c); else if (JSON.stringify(store.products[i]) === JSON.stringify(c)) return false; else store.products[i] = c; return true; }
    if (kind === "product_del") { const n = store.products.length; store.products = store.products.filter(x => x.id !== p.id); return store.products.length !== n; }
    if (kind === "stock_in" || kind === "stock_count") return addMoves([p.move]);
    if (kind === "sale") { const c = cleanStore({ sales: [p.sale] }).sales[0]; let ch = false; if (c && !has(store.sales, c.id)) { store.sales.push(c); ch = true; } return addMoves(p.moves) || ch; }
    if (kind === "sale_void") { const s2 = store.sales.find(x => x.id === p.saleId); let ch = false; if (s2 && !s2.void) { s2.void = true; ch = true; } return addMoves(p.moves) || ch; }
    if (kind === "nfe_import") { const c = cleanStore({ notes: [p.note] }).notes[0]; if (!c) return false; store.notes = store.notes || []; if (store.notes.some(x => x.chave === c.chave)) return false; store.notes.push(c); return true; }
    if (kind === "fornecedor_set") { const c = cleanStore({ fornecedores: [p.fornecedor] }).fornecedores[0]; if (!c) return false; store.fornecedores = store.fornecedores || []; const i = store.fornecedores.findIndex(x => x.id === c.id); if (i < 0) { if (store.fornecedores.length >= 200) return false; store.fornecedores.push(c); return true; } if (JSON.stringify(store.fornecedores[i]) === JSON.stringify(c)) return false; store.fornecedores[i] = c; return true; }
    if (kind === "plano_set") { const c = cleanStore({ plano: [p.item] }).plano[0]; if (!c) return false; store.plano = store.plano || []; const i = store.plano.findIndex(x => x.id === c.id); if (i < 0) { if (store.plano.length >= 80) return false; store.plano.push(c); } else if (JSON.stringify(store.plano[i]) === JSON.stringify(c)) return false; else store.plano[i] = c; return true; }
    if (kind === "plano_del") { const n = (store.plano || []).length; store.plano = (store.plano || []).filter(x => x.id !== p.id); return store.plano.length !== n; }
    if (kind === "fornecedor_del") { const n = (store.fornecedores || []).length; store.fornecedores = (store.fornecedores || []).filter(x => x.id !== p.id); return store.fornecedores.length !== n; }
    if (kind === "conflito_voto") {      // cada envolvido vota; se TODOS os envolvidos votam igual, resolve sozinho (o servidor carimba _por com quem votou)
      const c = (store.conflitos || []).find(x => x.id === p.conflito), por = nomeCurto(p._por); if (!c || !por || !["vigor", "proposta"].includes(p.escolha)) return false;
      const partes = conflitoPartes(c); if (!partes.includes(por)) return false; c.votos = c.votos || {}; if (c.votos[por] === p.escolha) return false; c.votos[por] = p.escolha;
      if (partes.every(n => c.votos[n] === p.escolha)) storeApply(store, "conflito_resolve", { conflito: c.id, escolha: p.escolha }); return true;
    }
    if (kind === "conflito_resolve") {      // o administrador escolheu: «vigor» mantém o que valia; «proposta» aplica o que ficou guardado
      const c = (store.conflitos || []).find(x => x.id === p.conflito); if (!c) return false; store.conflitos = store.conflitos.filter(x => x.id !== c.id);
      if (p.escolha === "proposta") storeApply(store, c.proposta.kind, c.proposta.payload); return true;
    }
    if (kind === "conta_set") {      // define a conta (tipo, valor, vencimento...); o «pago» vem só por conta_pago, assim dois aparelhos não se atropelam
      const c = contasClean([Object.assign({}, p.conta, { pagos: {} })])[0]; if (!c) return false; store.contas = store.contas || []; const i = store.contas.findIndex(x => x.id === c.id);
      if (i < 0) { if (store.contas.length >= 500) return false; store.contas.push(c); return true; }
      const n = Object.assign({}, c, { pagos: store.contas[i].pagos }); if (JSON.stringify(n) === JSON.stringify(store.contas[i])) return false; store.contas[i] = n; return true;
    }
    if (kind === "conta_pago") {
      const c = (store.contas || []).find(x => x.id === p.id), venc = String(p.venc || ""); if (!c || !DATA_ISO.test(venc)) return false; const pago = String(p.pago || "");
      if (pago) { if (!DATA_ISO.test(pago) || c.pagos[venc] === pago) return false; c.pagos[venc] = pago; return true; }
      if (!(venc in c.pagos)) return false; delete c.pagos[venc]; return true;
    }
    if (kind === "conta_del") { const n = (store.contas || []).length; store.contas = (store.contas || []).filter(x => x.id !== p.id); return store.contas.length !== n; }
    if (kind === "saldo_set") {      // o mais novo vence; evento velho que chega atrasado não desfaz o saldo atual
      const v = Number(p.valor); if (!Number.isFinite(v)) return false; const ts = String(p.ts || "").slice(0, 30); if (store.saldo && store.saldo.ts && ts && ts < store.saldo.ts) return false;
      const n = { valor: r2(v), em: DATA_ISO.test(String(p.em || "")) ? String(p.em) : "", ts }; if (JSON.stringify(n) === JSON.stringify(store.saldo)) return false; store.saldo = n; return true;
    }
    if (kind === "charge_paid") { const id = String(p.chargeId || "").slice(0, 40); if (!id || store.paid.includes(id)) return false; store.paid.push(id); return true; }
    return false;
  }

  /* ================= Nota fiscal (XML): conferência, vínculo com o catálogo e entrada de estoque ================= */
  const nfeNum = v => { const n = Number(String(v == null ? "" : v).trim()); return Number.isFinite(n) ? n : 0; };
  const nfeGtin = it => [it.cEAN, it.cEANTrib].map(x => String(x || "").trim()).find(x => gtinValid(x)) || "";
  const nfeTitle = t => String(t || "").replace(/\s+/g, " ").trim().toLowerCase().replace(/(^|[\s\/(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).slice(0, 40);
  const nfeFmtChave = ch => String(ch || "").replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ").trim();
  // nota: {chave, idChave, nNF, serie, mod, dhEmi, emit:{doc,nome}, items:[{n,cProd,cEAN,cEANTrib,xProd,NCM,uCom,qCom,vUnCom,vProd,vDesc,vFrete,vSeg,vOutro}], total:{...}, prot:{cStat}|null, signed}
  /* Parcelas (duplicatas) da nota: vencimento e valor de cada uma, só as válidas. Avisa se a soma não bate com o total da nota. */

  /* ---------- NFC-e / NF-e: chave de acesso do QR (offline) e texto colado da consulta pública ---------- */
  const NF_UF = { 11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO", 21: "MA", 22: "PI", 23: "CE", 24: "RN", 25: "PB", 26: "PE", 27: "AL", 28: "SE", 29: "BA", 31: "MG", 32: "ES", 33: "RJ", 35: "SP", 41: "PR", 42: "SC", 43: "RS", 50: "MS", 51: "MT", 52: "GO", 53: "DF" };
  function nfceChave(s) {
    s = String(s == null ? "" : s); let ch = "", url = "", suspeita = "";
    if (/^https?:\/\//i.test(s.trim())) {
      url = s.trim(); const m = url.match(/[?&](?:p|chNFe)=(\d{44})(?!\d)/i); if (m) ch = m[1];
      let host = ""; try { host = new URL(url).hostname.toLowerCase(); } catch { /* */ }
      if (!/^https:\/\//i.test(url) || !/\.gov\.br$/.test(host)) { suspeita = host || url.slice(0, 40); url = ""; }      // só vira «Consultar na SEFAZ» se o endereço for mesmo de governo (.gov.br)
    }
    if (!ch) { const m = s.replace(/[\s.-]/g, "").match(/(?:^|\D)(\d{44})(?:\D|$)/); if (m) ch = m[1]; }
    if (!ch) return null;
    let soma = 0, peso = 2; for (let i = 42; i >= 0; i--) { soma += Number(ch[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
    const r = soma % 11, dv = r < 2 ? 0 : 11 - r, uf = Number(ch.slice(0, 2)), mod = ch.slice(20, 22);
    if (!NF_UF[uf] || (mod !== "65" && mod !== "55")) return null;
    return { chave: ch, uf, ufSigla: NF_UF[uf], ano: 2000 + Number(ch.slice(2, 4)), mes: Number(ch.slice(4, 6)), cnpj: ch.slice(6, 20), mod, serie: Number(ch.slice(22, 25)), numero: Number(ch.slice(25, 34)), dvOk: dv === Number(ch[43]), url, suspeita };
  }
  const nfNum = x => { const t = String(x == null ? "" : x).replace(/[^\d.,]/g, ""); if (!t) return NaN; return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); };
  function nfceTexto(texto) {
    const raw = String(texto == null ? "" : texto).replace(/\r/g, "").replace(/ /g, " "), out = { emitente: "", cnpj: "", data: "", total: NaN, itens: [], pagamento: "", chave: "", avisos: [] };
    if (raw.trim().length < 20) return out;
    const linhas = raw.split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    const mc = raw.match(/CNPJ[:\s]*([\d]{2}\.?[\d]{3}\.?[\d]{3}\/?[\d]{4}-?[\d]{2})/i); if (mc) out.cnpj = mc[1].replace(/\D/g, "");
    const ic = linhas.findIndex(l => /CNPJ/i.test(l)); if (ic > 0 && !/^(CNPJ|CPF|NFC|DANFE|Documento|Consulta)/i.test(linhas[ic - 1]) && linhas[ic - 1].length <= 80) out.emitente = linhas[ic - 1];
    else if (ic === 0 && /^CNPJ[:\s]*[\d./-]+\s+\S/.test(linhas[0])) out.emitente = linhas[0].replace(/^CNPJ[:\s]*[\d./-]+\s*/i, "");
    const md = raw.match(/Emiss[ãa]o[:\s]*(\d{2})\/(\d{2})\/(\d{4})/i); if (md) out.data = md[3] + "-" + md[2] + "-" + md[1];
    const mch = raw.replace(/[\s.]/g, "").match(/(\d{44})/); if (mch) out.chave = mch[1];
    const mt = raw.match(/Valor\s+(?:total|a\s+pagar)[^\d\n]{0,12}R?\$?\s*:?\s*([\d.]+,\d{2})/i); if (mt) out.total = nfNum(mt[1]);
    const mp = raw.match(/(Dinheiro|Cart[ãa]o\s+de\s+(?:Cr[ée]dito|D[ée]bito)|Pix|Vale\s+\w+)/i); if (mp) out.pagamento = mp[1];
    const re1 = /([^\n]+?)\s*\(\s*C[óo]digo:?\s*([^)\s]+)\s*\)\s*Qtde\.?:?\s*([\d.,]+)\s*UN:?\s*([A-Za-z]{1,4})\s*Vl\.?\s*Unit\.?:?\s*(?:R\$)?\s*([\d.,]+)\s*Vl\.?\s*Total:?\s*(?:R\$)?\s*([\d.,]+)/gi;
    let m; const flat = raw.replace(/[ \t]+/g, " ");
    while ((m = re1.exec(flat))) out.itens.push({ desc: m[1].replace(/^[\s\d]+(?=[A-Za-zÀ-ú])/, "").trim().slice(0, 60), cod: m[2], qtd: nfNum(m[3]), un: m[4].toUpperCase(), vu: nfNum(m[5]), vt: nfNum(m[6]) });
    if (!out.itens.length) {
      const re2 = /^(?:\d+\s+)?(.+?)\s+([\d.,]+)\s+([A-Za-z]{1,4})\s+(?:R\$\s*)?([\d.]*\d,\d{2,4})\s+(?:R\$\s*)?([\d.]*\d,\d{2})\s*$/;
      for (const l of linhas) { const k = l.match(re2); if (k && !/total|pagar|troco/i.test(k[1]) && /[A-Za-zÀ-ú]{3}/.test(k[1])) out.itens.push({ desc: k[1].trim().slice(0, 60), cod: "", qtd: nfNum(k[2]), un: k[3].toUpperCase(), vu: nfNum(k[4]), vt: nfNum(k[5]) }); }
    }
    out.itens = out.itens.filter(i => i.desc && isFinite(i.vt) && i.vt >= 0);
    const soma = Math.round(out.itens.reduce((a, i) => a + i.vt, 0) * 100) / 100;
    if (!isFinite(out.total) && out.itens.length) { out.total = soma; out.avisos.push("O valor total não apareceu no texto; usei a soma dos itens."); }
    if (isFinite(out.total) && out.itens.length && Math.abs(soma - out.total) > 0.05) out.avisos.push("A soma dos itens (" + soma.toFixed(2).replace(".", ",") + ") difere do total da nota (" + out.total.toFixed(2).replace(".", ",") + "). Pode haver desconto ou item que não li; confira.");
    if (!out.itens.length && !isFinite(out.total)) out.avisos.push("Não reconheci itens nem total neste texto. Copie a página inteira da nota (Ctrl+A, Ctrl+C).");
    return out;
  }

  /* Itens da nota → produto do cadastro (sugestão para atualizar o custo): todas as palavras do nome do produto (≥3 letras) precisam aparecer, de início de palavra, na descrição da nota. Empate = sem sugestão. */
  function nfceMatchProdutos(products, itens) {
    const toks = t => fzNorm(t).split(" ").filter(w => w.length >= 3);
    return (itens || []).map(it => {
      const dw = toks(it.desc); let melhor = null, empate = false;
      for (const p of products || []) {
        if (p.off) continue; const pw = toks(p.name); if (!pw.length || !pw.every(w => dw.some(d => d.startsWith(w) || (w.length >= 5 && d.length >= 4 && w.startsWith(d))))) continue;
        if (!melhor || pw.length > melhor.n) { melhor = { p, n: pw.length }; empate = false; } else if (pw.length === melhor.n) empate = true;
      }
      const p = melhor && !empate ? melhor.p : null, vu = isFinite(it.vu) && it.vu > 0 ? it.vu : (it.qtd > 0 && isFinite(it.vt) ? Math.round(it.vt / it.qtd * 100) / 100 : NaN);
      return { desc: it.desc, vu, pid: p ? p.id : "", nome: p ? p.name : "", custoAtual: p && p.cost > 0 ? p.cost : 0, variacao: p && p.cost > 0 && isFinite(vu) ? Math.round((vu / p.cost - 1) * 1000) / 10 : null };
    });
  }

  /* ---------- Qualidade da foto: nitidez (variância do laplaciano ÷ variância da luz), claridade e contraste ---------- */
  const IMGQ = { nitidezMin: 0.15, escuro: 55, claro: 244, contrasteMin: 22, estouradaContraste: 32 };
  function imgQualidade(gray, w, h) {
    if (!gray || w < 8 || h < 8 || gray.length < w * h) return { nivel: "invalida", nitidez: 0, brilho: 0, contraste: 0, avisos: ["invalida"] };
    let soma = 0, soma2 = 0; const n = w * h;
    for (let i = 0; i < n; i++) { const v = gray[i]; soma += v; soma2 += v * v; }
    const media = soma / n, varLuz = Math.max(0, soma2 / n - media * media);
    let ls = 0, ls2 = 0, m = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, l = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w]; ls += l; ls2 += l * l; m++; }
    const varLap = m ? ls2 / m - (ls / m) * (ls / m) : 0, nitidez = varLap / (varLuz + 1), contraste = Math.sqrt(varLuz), avisos = [];
    if (nitidez < IMGQ.nitidezMin) avisos.push("borrada");
    if (media < IMGQ.escuro) avisos.push("escura"); else if (media > IMGQ.claro && contraste < IMGQ.estouradaContraste) avisos.push("estourada");   // fundo branco com texto nítido (comprovante salvo como imagem, captura de tela) NÃO é foto estourada: só vale se o contraste também sumiu
    if (contraste < IMGQ.contrasteMin && !avisos.includes("escura") && !avisos.includes("estourada")) avisos.push("sem_contraste");
    return { nivel: avisos.length ? "atencao" : "ok", nitidez: Math.round(nitidez * 1000) / 1000, brilho: Math.round(media), contraste: Math.round(contraste), avisos };
  }
  function nfeParcelas(nota) {
    const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + "T12:00:00Z")), lista = ((nota && nota.dups) || []).filter(d => d && ok(String(d.dVenc || "")) && Number(d.vDup) > 0).slice(0, 36);
    const parcelas = lista.map((d, i) => ({ i: i + 1, nDup: String(d.nDup || ""), venc: d.dVenc, valor: Math.round(Number(d.vDup) * 100) / 100 })), soma = Math.round(parcelas.reduce((a, x) => a + x.valor, 0) * 100) / 100;
    const tot = Number(nota && nota.total && nota.total.vNF), invalidas = ((nota && nota.dups) || []).length - lista.length; let aviso = "";
    if (invalidas > 0) aviso = invalidas + " parcela(s) da nota estão sem data ou valor válido e foram ignoradas. ";
    if (parcelas.length && Number.isFinite(tot) && tot > 0 && Math.abs(soma - tot) > 0.05) aviso += "A soma das parcelas (" + soma.toFixed(2).replace(".", ",") + ") não bate com o total da nota (" + tot.toFixed(2).replace(".", ",") + "). Confira antes de pagar.";
    return { parcelas, soma, aviso: aviso.trim() };
  }
  function nfeCheck(nota, opts) {
    const o = opts || {}, now = o.now ? new Date(o.now) : new Date(), out = [], add = (level, code, text) => out.push({ level, code, text });
    if (!nfeValid(String(nota.chave || ""))) add("erro", "chave", "A chave de acesso (44 dígitos) não confere: dígito verificador, estado ou modelo inválidos.");
    else if (nota.idChave && nota.idChave !== nota.chave) add("erro", "chave_id", "A chave do protocolo é diferente da chave da nota.");
    if ((o.known || []).includes(nota.chave)) add("erro", "duplicada", "Esta nota já foi lançada neste setor. Importar de novo duplicaria o estoque.");
    if (!nota.prot) add("aviso", "sem_protocolo", "O arquivo não traz o protocolo de autorização da SEFAZ (pode ser a nota sem o envelope, ou rascunho). Confirme no site da SEFAZ se for importante.");
    else if (String(nota.prot.cStat) !== "100") add("erro", "nao_autorizada", "Situação " + nota.prot.cStat + " no protocolo: a nota NÃO está autorizada para uso (código 100).");
    if (!nota.signed) add("aviso", "sem_assinatura", "Não encontrei a assinatura digital no XML.");
    const doc = String(nota.emit && nota.emit.doc || "").replace(/\D/g, "");
    if (doc.length === 14 ? !cnpjValid(doc) : doc.length === 11 ? !cpfValid(doc) : true) add("erro", "emit_doc", "O CNPJ/CPF do emitente é inválido ou ausente.");
    else if (nfeValid(String(nota.chave || "")) && doc.length === 14 && nota.chave.slice(6, 20) !== doc) add("erro", "emit_chave", "O CNPJ do emitente não bate com o CNPJ dentro da chave de acesso.");
    const dt = nota.dhEmi ? new Date(nota.dhEmi) : null;
    if (!dt || isNaN(dt)) add("aviso", "data", "Data de emissão ausente ou ilegível."); else if (dt.getTime() > now.getTime() + 86400000) add("erro", "data_futura", "A data de emissão está no futuro.");
    const items = nota.items || []; if (!items.length) add("erro", "sem_itens", "A nota não tem itens.");
    let soma = 0; const seen = new Set();
    items.forEach(it => {
      soma += nfeNum(it.vProd); const lab = "Item " + it.n + " (" + String(it.xProd || "").slice(0, 30) + ")";
      if (!(nfeNum(it.qCom) > 0)) add("erro", "qtd", lab + ": quantidade zero ou negativa.");
      const calc = nfeNum(it.qCom) * nfeNum(it.vUnCom); if (Math.abs(calc - nfeNum(it.vProd)) > Math.max(0.02, nfeNum(it.vProd) * 0.0005)) add("aviso", "item_total", lab + ": quantidade × valor unitário (" + calc.toFixed(2) + ") difere do total do item (" + nfeNum(it.vProd).toFixed(2) + ").");
      const e = String(it.cEAN || "").trim(); if (e && !/^SEM GTIN$/i.test(e) && !gtinValid(e)) add("aviso", "gtin", lab + ": código de barras " + e + " com dígito verificador inválido.");
      if (!/^\d{8}$/.test(String(it.NCM || "").trim())) add("aviso", "ncm", lab + ": NCM ausente ou fora do padrão de 8 dígitos.");
      const k = String(it.cProd || "") + "|" + String(it.xProd || ""); if (seen.has(k)) add("aviso", "item_dup", lab + ": mesmo código e descrição aparecem em mais de um item."); seen.add(k);
    });
    const t = nota.total || {};
    if (items.length && t.vProd != null && Math.abs(soma - nfeNum(t.vProd)) > 0.02) add("erro", "soma", "A soma dos itens (" + soma.toFixed(2) + ") não bate com o total de produtos da nota (" + nfeNum(t.vProd).toFixed(2) + ").");
    if (t.vNF != null && t.vProd != null) {
      const esp = nfeNum(t.vProd) - nfeNum(t.vDesc) - nfeNum(t.vICMSDeson) + nfeNum(t.vST) + nfeNum(t.vFCPST) + nfeNum(t.vFrete) + nfeNum(t.vSeg) + nfeNum(t.vOutro) + nfeNum(t.vII) + nfeNum(t.vIPI) + nfeNum(t.vIPIDevol);
      if (Math.abs(esp - nfeNum(t.vNF)) > 0.05) add("aviso", "vnf", "O valor total da nota (" + nfeNum(t.vNF).toFixed(2) + ") difere do calculado pelos campos de totais (" + esp.toFixed(2) + "). Pode haver imposto ou ajuste que este app não calcula.");
    }
    return out;
  }
  // Para cada item: produto já cadastrado (por código de barras) ou parecido (por nome) ou novo.
  function nfeMatch(nota, products) {
    return (nota.items || []).map(it => {
      const gtin = nfeGtin(it), byCode = gtin ? (products || []).find(p => p.code === gtin) : null;
      if (byCode) return { item: it, gtin, how: "gtin", product: byCode };
      const sim = fuzzyFind(products || [], it.xProd, 1)[0] || null;
      return { item: it, gtin, how: sim ? "similar" : "new", product: sim };
    });
  }
  // Preço de venda sugerido: custo + margem %, arredondado para cima em múltiplos de R$ 0,50.
  const nfePrice = (cost, marginPct) => { cost = Number(cost); if (!(cost > 0)) return 0; return Math.ceil(cost * (1 + (Number(marginPct) || 0) / 100) * 2 - 1e-9) / 2; };
  const nfeUnitCost = (it, mult) => { const q = nfeNum(it.qCom) * (mult > 0 ? mult : 1); if (!(q > 0)) return 0; return Math.round(Math.max(0, nfeNum(it.vProd) + nfeNum(it.vFrete) + nfeNum(it.vSeg) + nfeNum(it.vOutro) - nfeNum(it.vDesc)) / q * 1e4) / 1e4; };
  // Aplica as escolhas do usuário ao estoque e devolve os eventos para sincronizar. choices[i]: {action:"new"|"link"|"skip", pid, mult, price, name, group}
  function nfeApply(store, nota, choices, now, genId) {
    const ev = [], n0 = store.products.length; let qtyTotal = 0, itemsDone = 0;
    (nota.items || []).forEach((it, i) => {
      const ch = (choices || [])[i] || { action: "skip" }; if (ch.action === "skip") return;
      const mult = ch.mult > 0 ? Number(ch.mult) : 1, qty = Math.round(nfeNum(it.qCom) * mult); if (!(qty > 0)) return;
      const gtin = nfeGtin(it), cost = nfeUnitCost(it, mult), ncm = /^\d{8}$/.test(String(it.NCM || "")) ? String(it.NCM) : "";
      let p;
      if (ch.action === "link") {
        p = store.products.find(x => x.id === ch.pid); if (!p) return;
        const upd = Object.assign({}, p, { ncm: p.ncm || ncm, cost: cost || p.cost, code: p.code || gtin }); const c = cleanStore({ products: [upd] }).products[0];
        if (c && (c.ncm !== p.ncm || c.cost !== p.cost || c.code !== p.code)) { storeApply(store, "product_set", { product: c }); ev.push({ kind: "product_set", payload: { product: c } }); p = c; }
      } else {
        if (store.products.length >= 200) return;
        const c = cleanStore({ products: [{ id: genId(), name: ch.name || nfeTitle(it.xProd), price: Number(ch.price) > 0 ? Number(ch.price) : 0, group: ch.group || "", code: gtin, ncm, cost }] }).products[0]; if (!c) return;
        storeApply(store, "product_set", { product: c }); ev.push({ kind: "product_set", payload: { product: c } }); p = c;
      }
      const mv = storeStockIn(store, p.id, qty, now); if (mv) { ev.push({ kind: "stock_in", payload: { move: mv } }); qtyTotal += qty; itemsDone++; }
    });
    if (itemsDone) { const note = { chave: nota.chave, nf: nota.nNF, serie: nota.serie, emit: nota.emit && nota.emit.nome, cnpj: nota.emit && nota.emit.doc, total: nfeNum(nota.total && nota.total.vNF), ts: now.toISOString(), n: itemsDone }; if (storeApply(store, "nfe_import", { note })) ev.push({ kind: "nfe_import", payload: { note } }); }
    return { events: ev, items: itemsDone, qty: qtyTotal, created: store.products.length - n0 };
  }
  // "Vinícius Dias Peppe" → "vinicius.dias.peppe": nome de acesso válido (3–30 letras minúsculas, números, ponto, hífen, sublinhado).
  function userSlug(text) {
    let t = String(text == null ? "" : text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    if (/^[a-z0-9._-]{3,30}$/.test(t)) return t;
    t = t.replace(/[^a-z0-9._-]+/g, ".").replace(/\.{2,}/g, ".").replace(/^[._-]+|[._-]+$/g, "").slice(0, 30).replace(/[._-]+$/, "");
    return t.length >= 3 ? t : "";
  }
  // Busca tolerante (sem acento, maiúscula, erro de digitação, parte do nome ou código de barras), como a de um supermercado.
  const fzNorm = v => String(v == null ? "" : v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  function fuzzyFind(products, query, limit) {
    const q = fzNorm(query), raw = String(query || "").replace(/\s+/g, "").toLowerCase(); if (!q) return [];
    const toks = q.split(" "), out = [];
    for (const p of products || []) {
      const name = fzNorm(p.name + " " + (p.alias || "")), words = name.split(" "), grp = fzNorm(p.group); let score = 0;
      if (p.code && p.code.toLowerCase() === raw) score = 1000;
      else if (p.code && raw.length >= 4 && p.code.toLowerCase().startsWith(raw)) score = 300;
      if (!score) {
        let sum = 0, all = true;
        for (const tk of toks) {
          let s1 = 0;
          if (name.startsWith(tk)) s1 = 100; else if (words.some(w => w.startsWith(tk))) s1 = 80; else if (name.includes(tk)) s1 = 55; else if (grp && grp.includes(tk)) s1 = 20;
          else { const mx = tk.length >= 7 ? 2 : tk.length >= 4 ? 1 : 0; if (mx) { const best = Math.min(...words.map(w => editDist(w.slice(0, tk.length + 1), tk)), ...words.map(w => editDist(w, tk))); if (best <= mx) s1 = 40 - best * 10; } }
          if (!s1) { all = false; break; } sum += s1;
        }
        if (all) score = sum + (name === q ? 50 : 0);
      }
      if (score) out.push({ p, score });
    }
    return out.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name)).slice(0, limit || 8).map(x => x.p);
  }
  const storeLow = store => { const b = storeBalances(store); return store.products.filter(p => b[p.id] <= p.min && (p.min > 0 || b[p.id] < 0)).map(p => ({ pid: p.id, name: p.name, balance: b[p.id], min: p.min })); };
  const storeCartDesc = lines => lines.map(l => l.qty + "x " + l.name).join(", ").slice(0, 60);

  // Painel do administrador: junta os eventos de TODOS os setores (cada setor vira um armazém) e devolve totais, alertas e atividade.
  // Só lê e soma; não corrige nada. Pix só conta como recebido quando a cobrança foi marcada paga.
  function adminOverview(events, sectors, users, now, period, opt) {
    now = now || new Date(); opt = opt || {}; const pendMin = opt.pendMin || 10;
    const day = period !== "all", from = day ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : null, to = day ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999) : null;
    const inP = ts => { const x = Date.parse(ts); return !day || (x >= from.getTime() && x <= to.getTime()); };
    const uname = id => { const u = (users || []).find(x => x.id === id); return u ? u.name || u.username : "?" };
    const stores = {}, saleUser = {}, voidEv = [], lastSec = {}, lastUser = {}, feed = [], countEv = [];
    const evs = (events || []).slice().sort((a, b) => a.seq - b.seq);
    for (const e of evs) {
      const st = stores[e.sector_id] || (stores[e.sector_id] = cleanStore(null)), p = e.payload || {};
      if (e.kind === "sale" && p.sale && p.sale.id) saleUser[e.sector_id + ":" + p.sale.id] = e.user_id;
      storeApply(st, e.kind, p);
      if (e.kind === "sale_void") voidEv.push(e);
      if (e.kind === "stock_count" && p.move && Number(p.move.qty) < 0) countEv.push(e);
      if (!lastSec[e.sector_id] || e.ts > lastSec[e.sector_id]) lastSec[e.sector_id] = e.ts;
      if (!lastUser[e.user_id] || e.ts > lastUser[e.user_id]) lastUser[e.user_id] = e.ts;
    }
    const prodName = (st, pid) => { const q = st && st.products.find(x => x.id === pid); return q ? q.name : "?" };
    const secName = id => { const s = (sectors || []).find(x => x.id === id); return s ? s.name : "#" + id };
    const out = { period: day ? "day" : "all", totals: { revenue: 0, pending: 0, n: 0, voided: 0, items: 0, byMethod: { pix: 0, dinheiro: 0, cartao: 0 } }, sectors: [], alerts: [], feed: [], sales: [], users: [], topProducts: [] };
    const tp = {};
    for (const sec of sectors || []) {
      const st = stores[sec.id] || cleanStore(null), sum = storeSummary(st, from, to, []), low = storeLow(st);
      out.sectors.push({ id: sec.id, name: sec.name, active: sec.active !== 0, sum, low, last: lastSec[sec.id] || "" });
      const T = out.totals; T.revenue += sum.revenue; T.pending += sum.pending; T.n += sum.n; T.voided += sum.voided; T.items += sum.items; Object.keys(T.byMethod).forEach(k => { T.byMethod[k] += sum.byMethod[k]; });
      sum.byProduct.forEach(x => { const k = tp[x.name] || (tp[x.name] = { name: x.name, qty: 0, total: 0 }); k.qty += x.qty; k.total += x.total; });
      contasAlertas(st, now).forEach(a => out.alerts.push(Object.assign(a, { sector: sec.name, sectorId: sec.id })));
      low.forEach(l => out.alerts.push({ type: l.balance < 0 ? "stock_neg" : "stock_low", sector: sec.name, sectorId: sec.id, name: l.name, balance: l.balance, min: l.min }));
      for (const s of st.sales) {
        if (!inP(s.ts)) continue;
        const paid = s.method !== "pix" || (s.chargeId && st.paid.includes(s.chargeId)), uid = saleUser[sec.id + ":" + s.id];
        out.sales.push({ sector: sec.name, user: uname(uid), ts: s.ts, desc: storeCartDesc(s.items), method: s.method, total: s.total, status: s.void ? "void" : paid ? "ok" : "pending" });
        if (!s.void && !paid && (now.getTime() - Date.parse(s.ts)) / 60000 >= pendMin) out.alerts.push({ type: "pix_pending", sector: sec.name, sectorId: sec.id, user: uname(uid), ts: s.ts, total: s.total, minutes: Math.floor((now.getTime() - Date.parse(s.ts)) / 60000) });
      }
    }
    for (const e of voidEv) {
      if (!inP(e.ts)) continue; const st = stores[e.sector_id], s = st && st.sales.find(x => x.id === (e.payload || {}).saleId);
      out.alerts.push({ type: "void", sector: secName(e.sector_id), sectorId: e.sector_id, user: uname(e.user_id), ts: e.ts, total: s ? s.total : 0, desc: s ? storeCartDesc(s.items) : "" });
    }
    for (const e of countEv) if (inP(e.ts)) out.alerts.push({ type: "count_short", sector: secName(e.sector_id), sectorId: e.sector_id, user: uname(e.user_id), ts: e.ts, name: prodName(stores[e.sector_id], e.payload.move.pid), qty: -Number(e.payload.move.qty) });
    const rank = { void: 0, count_short: 1, pix_pending: 2, stock_neg: 3, stock_low: 4 };
    out.alerts.sort((a, b) => rank[a.type] - rank[b.type] || String(b.ts || "").localeCompare(String(a.ts || "")));
    for (const e of evs.slice(-40).reverse()) {
      const st = stores[e.sector_id], p = e.payload || {}, f = { seq: e.seq, ts: e.ts, kind: e.kind, sector: secName(e.sector_id), user: uname(e.user_id) };
      if (e.kind === "sale" && p.sale) { f.total = p.sale.total; f.method = p.sale.method; f.desc = storeCartDesc(p.sale.items || []); }
      else if (e.kind === "sale_void") { const s = st && st.sales.find(x => x.id === p.saleId); f.total = s ? s.total : 0; }
      else if (e.kind === "stock_in" || e.kind === "stock_count") { f.qty = p.move ? p.move.qty : 0; f.name = prodName(st, p.move && p.move.pid); }
      else if (e.kind === "product_set") f.name = p.product ? p.product.name : "";
      else if (e.kind === "rodada") { f.total = p.total || 0; f.desc = (Array.isArray(p.items) ? p.items : []).map(i => i.qty + "× " + i.label).join(", "); }
      else if (e.kind === "rodada_paga") f.total = p.total || 0;
      out.feed.push(f);
    }
    out.users = (users || []).map(u => ({ id: u.id, name: u.name || u.username, role: u.role, active: u.active !== 0, sector: u.sector_id ? secName(u.sector_id) : "", last: lastUser[u.id] || "" }));
    const T = out.totals; T.revenue = r2(T.revenue); T.pending = r2(T.pending); Object.keys(T.byMethod).forEach(k => { T.byMethod[k] = r2(T.byMethod[k]); });
    out.topProducts = Object.values(tp).map(x => ({ ...x, total: r2(x.total) })).sort((a, b) => b.qty - a.qty || b.total - a.total).slice(0, 8);
    out.sales.sort((a, b) => b.ts.localeCompare(a.ts)); out.sectors.sort((a, b) => b.sum.revenue - a.sum.revenue);
    return out;
  }
  // Reconstrói o armazém de cada setor a partir dos eventos (usado pelo painel e pela conferência por setor)
  function adminStores(events) {
    const stores = {}; for (const e of (events || []).slice().sort((a, b) => a.seq - b.seq)) storeApply(stores[e.sector_id] || (stores[e.sector_id] = cleanStore(null)), e.kind, e.payload || {});
    return stores;
  }
  // Sugere terminal → setor quando o nome do setor aparece no nome do terminal (ex.: "POS-02 (Bingo)"). Só sugere; o administrador confirma.
  function suggestTermMap(terminals, sectors) {
    const out = {}, n = v => fzNorm(v);
    for (const tk of terminals || []) { const nt = " " + n(tk) + " "; const hit = (sectors || []).filter(s => n(s.name) && nt.includes(" " + n(s.name) + " ")); if (hit.length === 1) out[tk] = hit[0].id; }
    return out;
  }
  /* ---------- Privacidade das consultas externas (florzinha) ----------
   * Antes de qualquer texto sair do aparelho (consulta de produto, link), passa por aqui. Só sai código de barras válido ou nome de produto;
   * CPF, CNPJ, telefone, e-mail, chave Pix aleatória e número de cartão BLOQUEIAM a consulta (não é "apagar e seguir": nada sai). */
  const gtinValid = d => { d = String(d || ""); if (!/^\d+$/.test(d) || ![8, 12, 13, 14].includes(d.length)) return false; let s = 0; for (let i = 0; i < d.length - 1; i++) s += Number(d[d.length - 2 - i]) * (i % 2 ? 1 : 3); return (10 - s % 10) % 10 === Number(d[d.length - 1]); };
  const luhnOk = d => { let s = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = Number(d[i]); if (alt) { n *= 2; if (n > 9) n -= 9; } s += n; alt = !alt; } return s % 10 === 0; };
  function privacyKinds(text) {
    const x = String(text == null ? "" : text), out = new Set();
    if (/[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(x)) out.add("e-mail");
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(x)) out.add("chave Pix");
    for (const m of x.matchAll(/\+?\d[\d.\-\/() ]{7,}\d/g)) {
      const d = m[0].replace(/\D/g, "");
      if (d.length === 11 && cpfValid(d)) out.add("CPF"); else if (d.length === 14 && cnpjValid(d)) out.add("CNPJ");
      else if (gtinValid(d) && !/[()\s.\-\/]/.test(m[0])) continue;                       // código de barras puro
      else if (d.length >= 15 && d.length <= 19 && luhnOk(d)) out.add("cartão");
      else if (d.length === 10 || d.length === 11 || ((d.length === 12 || d.length === 13) && d.startsWith("55"))) out.add("telefone");
    }
    return [...out];
  }
  const LOOKUP_HOSTS = ["world.openfoodfacts.org"];
  function lookupQuery(input) {
    const q = String(input == null ? "" : input).replace(/\s+/g, " ").trim(); if (!q) return { ok: false, why: "vazio" };
    const kinds = privacyKinds(q); if (kinds.length) return { ok: false, why: "privado", kinds };
    if (/^\d+$/.test(q.replace(/\s/g, ""))) { const d = q.replace(/\s/g, ""); return gtinValid(d) ? { ok: true, kind: "ean", value: d } : { ok: false, why: "codigo_invalido" }; }
    const nm = q.replace(/[^\p{L}\p{N} .'-]/gu, "").slice(0, 60).trim(); return nm.length >= 3 ? { ok: true, kind: "nome", value: nm } : { ok: false, why: "curto" };
  }
  function lookupUrl(lq) {
    if (!lq || !lq.ok) return ""; const h = LOOKUP_HOSTS[0];
    return lq.kind === "ean" ? "https://" + h + "/api/v2/product/" + lq.value + ".json?fields=code,product_name,brands,quantity"
      : "https://" + h + "/cgi/search.pl?search_simple=1&action=process&json=1&page_size=5&fields=code,product_name,brands,quantity&search_terms=" + encodeURIComponent(lq.value);
  }
  function lookupParse(j) {
    const list = j && j.product ? [j.product] : j && Array.isArray(j.products) ? j.products : [];
    return list.map(p => ({ code: String(p.code || ""), name: [p.product_name, String(p.brands || "").split(",")[0].trim(), p.quantity].map(v => String(v || "").trim()).filter(Boolean).filter((v, i, a) => a.findIndex(w => w.toLowerCase() === v.toLowerCase()) === i).join(" ").slice(0, 60) })).filter(p => p.name).slice(0, 5);
  }
  // Link só https e sem dado pessoal; devolve {ok, url, host} ou {ok:false, why}
  function safeLink(u) {
    let x; try { x = new URL(String(u || "").trim()); } catch { return { ok: false, why: "invalido" }; }
    if (x.protocol !== "https:") return { ok: false, why: "so_https" };
    const k = privacyKinds(decodeURIComponent(x.pathname + x.search + x.hash)); if (k.length) return { ok: false, why: "privado", kinds: k };
    return { ok: true, url: x.href, host: x.hostname };
  }
  function storeSummaryText(sum, low, title) {
    const m = v => "R$ " + Number(v).toFixed(2).replace(".", ","), L = [title, "Recebido: " + m(sum.revenue) + (sum.pending ? " (+ " + m(sum.pending) + " de Pix aguardando)" : ""), "Vendas: " + sum.n + " · itens: " + sum.items + (sum.voided ? " · desfeitas: " + sum.voided : ""),
      "Pix " + m(sum.byMethod.pix) + " · dinheiro " + m(sum.byMethod.dinheiro) + " · cartão " + m(sum.byMethod.cartao)];
    if (sum.byProduct.length) L.push("Mais vendidos: " + sum.byProduct.slice(0, 5).map(x => x.qty + "× " + x.name).join(", "));
    if (low && low.length) L.push("Estoque baixo: " + low.slice(0, 6).map(x => x.name + " (" + x.balance + ")").join(", "));
    return L.join("\n");
  }
  function storeReportSpec(o) {
    const sum = o.sum, m = v => "R$ " + Number(v).toFixed(2).replace(".", ",");
    return { meta: { title: o.title, subject: "Leitor QR - Peppe" }, footer: { left: o.footer || "Leitor QR - Peppe", disclaimer: "Resumo gerado no aparelho a partir das vendas registradas. Pix só conta como recebido quando confirmado.", page: "Página {p} de {n}" },
      blocks: [{ type: "title", title: o.title, subtitle: m(sum.revenue) + " recebidos", meta: o.when || "" },
        { type: "kv", items: [{ label: "Vendas", value: String(sum.n) }, { label: "Itens", value: String(sum.items) }, { label: "Pix aguardando", value: m(sum.pending) }, { label: "Desfeitas", value: String(sum.voided) }, { label: "Pix", value: m(sum.byMethod.pix) }, { label: "Dinheiro", value: m(sum.byMethod.dinheiro) }, { label: "Cartão", value: m(sum.byMethod.cartao) }] },
        { type: "heading", text: "Produtos" }, { type: "table", cols: [{ title: "Produto", w: 3 }, { title: "Qtd", w: 1, align: "right" }, { title: "Total", w: 1.4, align: "right" }], rows: sum.byProduct.map(x => ({ cells: [x.name, String(x.qty), m(x.total)] })), empty: "Nenhuma venda no período." },
        ...(o.low && o.low.length ? [{ type: "heading", text: "Estoque baixo" }, { type: "table", cols: [{ title: "Produto", w: 3 }, { title: "Saldo", w: 1, align: "right" }, { title: "Mínimo", w: 1, align: "right" }], rows: o.low.map(x => ({ cells: [x.name, String(x.balance), String(x.min || 0)], level: x.balance < 0 ? "bad" : "warn" })), empty: "" }] : [])] };
  }
  // Fluxos que a pessoa ensina à florzinha: só ações da lista, parâmetros curtos, limites fixos (o que vier de fora é descartado)
  const FLOW_ACTIONS = { abrir: ["tela"], falar: ["texto"], csv: [], pdf: ["periodo"], zap: ["fone", "periodo"], link: ["url"], copiar: ["periodo"] };
  function cleanFlows(list) {
    const out = [], seen = new Set(); if (!Array.isArray(list)) return out;
    for (const f of list.slice(0, 20)) {
      if (!f || typeof f !== "object") continue; const id = String(f.id || "").replace(/[^\w-]/g, "").slice(0, 24), name = String(f.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
      if (!id || !name || seen.has(id)) continue; seen.add(id);
      const steps = (Array.isArray(f.steps) ? f.steps : []).slice(0, 12).filter(s => s && FLOW_ACTIONS[s.a] !== undefined).map(s => { const p = {}; for (const k of FLOW_ACTIONS[s.a]) p[k] = String((s.p || {})[k] == null ? "" : s.p[k]).slice(0, 200); return { a: s.a, p }; });
      out.push({ id, name, phrases: String(f.phrases || "").replace(/\s+/g, " ").trim().slice(0, 120), steps });
    }
    return out;
  }
  // Conferência por setor: cada maquininha (terminal) é ligada a um setor; compara cartão e dinheiro de cada setor.
  // Pix e extrato são da conta toda (não têm setor): ficam numa linha geral. Terminal sem setor é apontado, nunca distribuído.
  function reconcileBySector(o) {
    const stores = adminStores(o.events), termMap = o.termMap || {}, entries = o.machine ? o.machine.entries : [], res = { sectors: [], unmapped: {}, unmappedTotal: 0, global: null };
    const mapped = new Set(Object.keys(termMap).filter(k => termMap[k]));
    for (const sec of o.sectors || []) {
      const st = stores[sec.id] || cleanStore(null), mine = o.machine ? { entries: entries.filter(e => String(termMap[e.terminal || "?"]) === String(sec.id)) } : null;
      const cash = o.cash && o.cash[sec.id] !== undefined && o.cash[sec.id] !== null && o.cash[sec.id] !== "" ? Number(o.cash[sec.id]) : null;
      const r = reconcileTotals({ store: st, receivedIds: [], from: o.from, to: o.to, machine: mine, stmt: null, cashCounted: cash });
      res.sectors.push({ id: sec.id, name: sec.name, terminals: [...mapped].filter(k => String(termMap[k]) === String(sec.id)), rec: r, lines: r.lines.filter(l => l.key !== "pix"), pix: { sales: r.sales.byMethod.pix, machine: r.machine ? r.machine.pix : 0, pending: r.sales.pending } });
    }
    if (o.machine) { const t0 = o.from ? o.from.getTime() : -Infinity, t1 = o.to ? o.to.getTime() : Infinity;
      for (const e of entries) { if (e.status !== "ok") continue; const ts = e.at ? Date.parse(e.at) : NaN; if (e.at && !(ts >= t0 && ts <= t1)) continue; const k = e.terminal || "?"; if (mapped.has(k)) continue; res.unmapped[k] = r2((res.unmapped[k] || 0) + e.gross); res.unmappedTotal = r2(res.unmappedTotal + e.gross); } }
    const all = reconcileTotals({ store: cleanStore(null), receivedIds: [], from: o.from, to: o.to, machine: o.machine || null, stmt: o.stmt || null, cashCounted: null });
    const pixSales = res.sectors.reduce((a, x) => a + x.pix.sales, 0), expected = r2(pixSales + (all.machine ? all.machine.pix : 0)), actual = all.credits;
    const d = actual === null ? null : r2(actual - expected);
    res.global = { expected, actual, diff: d, status: d === null ? "sem_dado" : Math.abs(d) < 0.005 ? "ok" : d > 0 ? "sobra" : "falta" };
    res.ok = res.sectors.every(x => x.lines.every(l => l.status === "ok" || l.status === "sem_dado")) && !res.unmappedTotal && (res.global.status === "ok" || res.global.status === "sem_dado");
    return res;
  }
  // Conferência do período: o que a LOJA registrou × o que a maquininha informou × o que entrou no extrato × o dinheiro contado.
  // Só aponta diferenças (nunca corrige nada). Pix do app (QR) + Pix na maquininha devem aparecer como entradas no extrato.
  function reconcileTotals(o) {
    const from = o.from || null, to = o.to || null, t0 = from ? from.getTime() : -Infinity, t1 = to ? to.getTime() : Infinity;
    const sales = storeSummary(o.store, from, to, o.receivedIds), lines = [], tol = 0.005;
    const line = (key, expected, actual, extra) => { const d = actual === null || actual === undefined ? null : r2(actual - expected); lines.push(Object.assign({ key, expected: r2(expected), actual: actual === null || actual === undefined ? null : r2(actual), diff: d, status: d === null ? "sem_dado" : Math.abs(d) < tol ? "ok" : d > 0 ? "sobra" : "falta" }, extra || {})); };
    let m = null;
    if (o.machine) {
      m = { pix: 0, cartao: 0, n: 0, mismatch: 0, excluded: 0, unknown: 0, byTerminal: {} };
      for (const e of o.machine.entries) {
        const ts = e.at ? Date.parse(e.at) : NaN; if (e.at && !(ts >= t0 && ts <= t1)) continue;
        if (e.status === "excluida") { m.excluded++; continue; } if (e.status !== "ok") { m.unknown++; continue; }
        if (!e.netOk) m.mismatch++;
        const kd = /pix/i.test(e.method) || /pix/i.test(e.brand) ? "pix" : "cartao"; m[kd] = r2(m[kd] + e.gross); m.n++; const tk = e.terminal || "?"; m.byTerminal[tk] = r2((m.byTerminal[tk] || 0) + e.gross);
      }
    }
    let credits = null;
    if (o.stmt) {
      credits = 0;
      for (const e of o.stmt) { if (!(e.amount > 0) || /DEVOL|ESTORN|REEMBOLS|REVERS|CANCEL/.test(normTxt(e.desc))) continue; const ts = Date.parse(e.day + "T12:00:00"); if (ts >= t0 - 43200000 && ts <= t1 + 43200000) credits += e.amount; }
      credits = r2(credits);
    }
    line("cartao", sales.byMethod.cartao, m ? m.cartao : null);
    line("pix", sales.byMethod.pix + (m ? m.pix : 0), credits);
    line("dinheiro", sales.byMethod.dinheiro, o.cashCounted === null || o.cashCounted === undefined || Number.isNaN(o.cashCounted) ? null : o.cashCounted);
    const alerts = []; if (sales.pendingPix) alerts.push({ code: "pix_pending", n: sales.pendingPix, total: sales.pending }); if (m && m.mismatch) alerts.push({ code: "net_mismatch", n: m.mismatch }); if (m && m.unknown) alerts.push({ code: "status_unknown", n: m.unknown });
    return { sales, machine: m, credits, lines, alerts, ok: lines.every(l => l.status === "ok" || l.status === "sem_dado") && !alerts.some(a => a.code !== "pix_pending") };
  }

  /* ---------- SHA-256 puro (funciona também em página sem HTTPS, onde crypto.subtle não existe) + histórico de auditoria encadeado ---------- */
  const K256 = (() => { const k = [], isP = n => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; }; for (let n = 2; k.length < 64; n++) if (isP(n)) k.push(Math.floor((Math.cbrt(n) % 1) * 4294967296) >>> 0); return k; })();
  function sha256Bytes(bytes) {
    const H = [2, 3, 5, 7, 11, 13, 17, 19].map(n => Math.floor((Math.sqrt(n) % 1) * 4294967296) >>> 0), l = bytes.length, total = (((l + 9 + 63) >> 6) << 6), buf = new Uint8Array(total);
    buf.set(bytes); buf[l] = 0x80;
    const dv = new DataView(buf.buffer); dv.setUint32(total - 8, Math.floor((l * 8) / 4294967296)); dv.setUint32(total - 4, (l * 8) >>> 0);
    const w = new Uint32Array(64), rr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) { const a = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3), b = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + a + w[i - 7] + b) >>> 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0, t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) >>> 0; });
    }
    return H.map(v => v.toString(16).padStart(8, "0")).join("");
  }
  const sha256Hex = str => sha256Bytes(new TextEncoder().encode(String(str)));
  const auditHash = (prev, e) => sha256Hex([prev, e.n, e.ts, e.type, e.id, e.d].join("|"));
  const auditHead = store => store.list.length ? store.list[store.list.length - 1].h : store.base || "";
  function auditAppend(store, type, id, d, ts, cap) {
    const prev = auditHead(store), n = store.list.length ? store.list[store.list.length - 1].n + 1 : (store.n0 || 0) + 1;
    const e = { n, ts: ts || new Date().toISOString(), type: String(type).slice(0, 24), id: String(id || "").slice(0, 40), d: String(d || "").slice(0, 200), prev };
    e.h = auditHash(prev, e); store.list.push(e);
    while (store.list.length > (cap || 1000)) { const r = store.list.shift(); store.base = r.h; store.n0 = r.n; }
    return e;
  }
  function auditVerify(store) {
    let prev = store.base || "", n = store.list.length ? store.list[0].n - 1 : 0;
    for (const e of store.list) {
      if (e.prev !== prev || e.n !== n + 1 || e.h !== auditHash(prev, e)) return { ok: false, brokenAt: e.n, count: store.list.length };
      prev = e.h; n = e.n;
    }
    return { ok: true, count: store.list.length, head: prev };
  }

  /* ---------- Extrato bancário (CSV/OFX): ler as entradas e conferir com as cobranças ---------- */
  function stmtNumber(raw) {
    let s = String(raw == null ? "" : raw).trim(); if (!s) return NaN;
    let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bD$/i.test(s) || /\bDB\b/i.test(s);
    s = s.replace(/R\$|\s|[()CD]|DB|CR/gi, "").replace(/^[-+]|-$/g, "");
    if (!/^[\d.,]+$/.test(s)) return NaN;
    const lc = s.lastIndexOf(","), ld = s.lastIndexOf(".");
    if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (lc >= 0) s = s.replace(/\./g, "").replace(",", ".");
    else if (ld >= 0 && !/^\d{1,3}(\.\d{3})+$/.test(s)) s = s;          // 78.60 → decimal
    else s = s.replace(/\./g, "");
    const n = Number(s); return Number.isFinite(n) ? (neg ? -n : n) : NaN;
  }
  function stmtDate(raw) {
    const s = String(raw || ""), t = /(\d{2}):(\d{2})/.exec(s);
    let m = /(\d{2})\/(\d{2})\/(\d{4}|\d{2})\b/.exec(s), y, mo, d;
    if (m) { d = +m[1]; mo = +m[2]; y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; }
    else if ((m = /(\d{4})-(\d{2})-(\d{2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{4})(\d{2})(\d{2})/.exec(s.trim()))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else return null;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { day: y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0"), time: t ? t[1] + ":" + t[2] : "" };
  }
  function splitCsvLine(line, d) {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true; else if (ch === d) { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur); return out.map(x => x.trim());
  }
  const stmtEntry = (day, time, amount, desc, fitid) => {
    const e = { day, time: time || "", amount: Math.round(amount * 100) / 100, desc: String(desc || "").replace(/\s+/g, " ").trim().slice(0, 140), fitid: String(fitid || "").slice(0, 60) };
    e.id = sha256Hex([e.day, e.time, e.amount, e.desc, e.fitid].join("|")).slice(0, 24);
    const m = /\bE\d{20}[A-Za-z0-9]{11}\b/.exec(e.desc + " " + e.fitid); e.e2e = m && e2eInfo(m[0]).ok ? m[0] : "";
    return e;
  };
  function parseOfx(text) {
    const out = [];
    for (const b of text.split(/<STMTTRN>/i).slice(1)) {
      const tag = n => { const m = new RegExp("<" + n + ">([^<\\r\\n]*)", "i").exec(b); return m ? m[1].trim() : ""; };
      const d = stmtDate(tag("DTPOSTED")), amt = stmtNumber(tag("TRNAMT"));
      if (!d || !Number.isFinite(amt) || amt === 0) continue;
      const dt = tag("DTPOSTED"), time = /^\d{8}(\d{2})(\d{2})/.exec(dt);
      out.push(stmtEntry(d.day, time ? time[1] + ":" + time[2] : "", amt, [tag("NAME"), tag("MEMO")].filter(Boolean).join(" "), tag("FITID")));
    }
    return out;
  }
  function parseCsvStatement(text) {
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
    const sample = lines.slice(0, 30).join("\n"), cnt = ch => (sample.match(new RegExp(ch === "\t" ? "\\t" : "\\" + ch, "g")) || []).length;
    const delim = [";", ",", "\t"].sort((a, b) => cnt(b) - cnt(a))[0], rows = lines.map(l => splitCsvLine(l, delim));
    let h = -1, col = {};
    for (let i = 0; i < Math.min(rows.length, 40) && h < 0; i++) {
      const n = rows[i].map(normTxt);
      if (n.some(x => /^DATA/.test(x)) && n.some(x => /VALOR|CREDITO|DEBITO|ENTRADA|SAIDA/.test(x))) {
        h = i; col = { date: n.findIndex(x => /^DATA/.test(x)), cred: n.findIndex(x => /CREDITO|ENTRADA/.test(x)), deb: n.findIndex(x => /DEBITO|SAIDA/.test(x)), val: n.findIndex(x => /^VALOR/.test(x)), desc: [], id: n.findIndex(x => /DOCTO|DOCUMENTO|IDENTIFICADOR|^ID$|CODIGO|FITID/.test(x)) };
        n.forEach((x, k) => { if (/HISTORICO|DESCRICAO|LANCAMENTO|MEMO|^NOME|DETALHE|FAVORECIDO|TIPO/.test(x)) col.desc.push(k); });
      }
    }
    const out = [];
    if (h < 0) return out;
    for (const r of rows.slice(h + 1)) {
      const d = stmtDate(r[col.date]); if (!d) continue;
      let amt = NaN;
      if (col.cred >= 0 || col.deb >= 0) { const cr = col.cred >= 0 ? stmtNumber(r[col.cred]) : NaN, db = col.deb >= 0 ? stmtNumber(r[col.deb]) : NaN; amt = (Number.isFinite(cr) ? Math.abs(cr) : 0) - (Number.isFinite(db) ? Math.abs(db) : 0); if (!Number.isFinite(cr) && !Number.isFinite(db)) amt = NaN; if (col.val >= 0 && !amt) amt = stmtNumber(r[col.val]); }
      else if (col.val >= 0) amt = stmtNumber(r[col.val]);
      if (!Number.isFinite(amt) || amt === 0) continue;
      out.push(stmtEntry(d.day, d.time, amt, col.desc.map(k => r[k]).filter(Boolean).join(" "), col.id >= 0 ? r[col.id] : ""));
    }
    return out;
  }
  function parseStatement(text) {
    const s = String(text || ""), isOfx = /<OFX>|<STMTTRN>/i.test(s), entries = isOfx ? parseOfx(s) : parseCsvStatement(s);
    return { format: isOfx ? "ofx" : "csv", entries: entries.slice(0, 5000) };
  }
  // Para cada ENTRADA (crédito) do extrato, procura cobranças com o mesmo valor. Quem decide é a pessoa.
  // Relatório de maquininha (PagBank e similares), colado/CSV/TSV: soma só o que foi APROVADO, separa por meio e por terminal e valida Bruto − Taxa = Líquido.
  function parseMachineReport(text) {
    const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
    const nk = h => String(h || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const hi = lines.findIndex(l => /valor\s+bruto/i.test(nk(l)) || (/bruto/.test(nk(l)) && /liquido/.test(nk(l)))); if (hi < 0) return null;
    const delim = [["\t", "\t"], [";", ";"], [",", ","]].map(([d]) => [d, lines[hi].split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const head = lines[hi].split(delim).map(nk), col = re => head.findIndex(h => re.test(h));
    const ix = { at: col(/^data/), code: col(/codigo|^id |nsu|transacao/), method: col(/meio|forma|tipo/), brand: col(/bandeira/), inst: col(/parcela/), gross: col(/bruto/), fee: col(/^taxa/), net: col(/liquido/), status: col(/status|situacao/), term: col(/terminal|barraca|serie|apelido|maquina/) };
    if (ix.gross < 0) return null;
    const money = v => { const t = String(v || "").trim(); if (!/\d/.test(t)) return null; const neg = /-/.test(t) || /^\(.*\)$/.test(t); const n = Number(t.replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? Math.round((neg ? -n : n) * 100) / 100 : null; };
    const entries = [], sum = { approved: 0, gross: 0, fee: 0, net: 0, excluded: 0, unknown: 0, mismatch: 0, byMethod: {}, byTerminal: {}, byKind: { pix: 0, cartao: 0 } };
    for (const l of lines.slice(hi + 1)) {
      const c = l.split(delim); if (c.length < 3) continue;
      const g = money(c[ix.gross]); if (g === null) continue;
      const fee = ix.fee >= 0 ? Math.abs(money(c[ix.fee]) || 0) : 0, net = ix.net >= 0 ? money(c[ix.net]) : null, st = nk(ix.status >= 0 ? c[ix.status] : "");
      const status = /aprovad|disponivel|concluid|pago|paga\b/.test(st) ? "ok" : /recusad|estornad|cancelad|negad|devolvid|falh/.test(st) ? "excluida" : "desconhecido";
      const m = /(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(c[ix.at >= 0 ? ix.at : 0] || "");
      const e = { at: m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).toISOString() : "", code: ix.code >= 0 ? c[ix.code].trim() : "", method: ix.method >= 0 ? c[ix.method].trim() : "", brand: ix.brand >= 0 ? c[ix.brand].trim() : "", gross: g, fee, net: net === null ? Math.round((g - fee) * 100) / 100 : net, status, statusText: ix.status >= 0 ? c[ix.status].trim() : "", terminal: ix.term >= 0 ? c[ix.term].trim() : "" };
      e.netOk = net === null || Math.abs(g - fee - net) < 0.005; if (!e.netOk) sum.mismatch++;
      entries.push(e);
      if (status === "ok") { sum.approved++; sum.gross += g; sum.fee += fee; sum.net += e.net; const mk = nk(e.method) || "?", tk = e.terminal || "?"; sum.byMethod[mk] = Math.round(((sum.byMethod[mk] || 0) + g) * 100) / 100; const kd = /pix/.test(mk) || /pix/.test(nk(e.brand)) ? "pix" : "cartao"; sum.byKind[kd] = Math.round((sum.byKind[kd] + g) * 100) / 100; sum.byTerminal[tk] = Math.round(((sum.byTerminal[tk] || 0) + g) * 100) / 100; }
      else if (status === "excluida") sum.excluded++; else sum.unknown++;
    }
    ["gross", "fee", "net"].forEach(k => { sum[k] = Math.round(sum[k] * 100) / 100; });
    return entries.length ? { entries, summary: sum } : null;
  }
  // Baixa pelo extrato: saídas (débitos) do extrato × contas a pagar em aberto; entradas × contas a receber avulsas (as de cobrança Pix já têm o seu casamento).
  // Casa por valor EXATO e data próxima do vencimento; nome do fornecedor/descrição e código do boleto reforçam. Quem decide é a pessoa.
  function matchContas(entries, contas, used, hoje, fornecedores) {
    const M = contasMotor(), usedSet = new Set(used || []), fs = Array.isArray(fornecedores) ? fornecedores : [], dias = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 864e5);
    const ocs = M.agenda(Array.isArray(contas) ? contas : [], M.somaDias(hoje, -120), M.somaDias(hoje, 60));
    const cents = n => Math.round(n * 100), cx = new Map((Array.isArray(contas) ? contas : []).map(c => [c.id, c]));
    for (let i = ocs.length - 1; i >= 0; i--) { const c = cx.get(ocs[i].id) || {}; if (ocs[i].pago || (ocs[i].tipo === "receber" && String(c.ref || "").startsWith("charge:"))) ocs.splice(i, 1); }
    const first = t => { const w = normTxt(t).split(" ").filter(x => x.length > 3); return w[0] || ""; };
    return (entries || []).filter(e => e.amount !== 0 && !/DEVOL|ESTORN|REEMBOLS|REVERS|CANCEL/.test(normTxt(e.desc))).map(e => {
      if (usedSet.has(e.id)) return { entry: e, tipo: e.amount < 0 ? "pagar" : "receber", status: "used", candidates: [] };
      const tipo = e.amount < 0 ? "pagar" : "receber", txt = normTxt(e.desc), digs = String(e.desc || "").replace(/\D/g, ""), cands = [];
      for (const o of ocs) {
        if (o.tipo !== tipo || cents(o.valor) !== cents(Math.abs(e.amount))) continue;
        const diff = dias(e.day, o.venc); if (diff < -20 || diff > 60) continue;
        const c = cx.get(o.id) || {}, f = fs.find(x => x.id === c.forn), notes = []; let score = 5 - Math.min(3, Math.abs(diff) * 0.05);
        const nf = f ? first(f.nome) : "", nd = first(o.desc);
        if (nf && txt.includes(nf)) { score += 3; notes.push("fornecedor"); } else if (nd && txt.includes(nd)) { score += 2; notes.push("descricao"); }
        if (c.bol && digs.length >= 8 && String(c.bol).includes(digs.slice(-8))) { score += 3; notes.push("boleto"); }
        cands.push({ contaId: o.id, venc: o.venc, desc: o.desc, valor: o.valor, tipo, score: Math.round(score * 10) / 10, notes });
      }
      cands.sort((a, b) => b.score - a.score || (a.venc < b.venc ? -1 : 1));
      for (let k = cands.length - 1; k >= 0; k--) if (cands.findIndex(x => x.contaId === cands[k].contaId) !== k) cands.splice(k, 1);   // conta repetida (mensal): vale só a ocorrência mais próxima; não é ambiguidade
      const status = !cands.length ? "none" : cands.length === 1 || cands[0].score - cands[1].score >= 2 ? "match" : "ambiguous";
      return { entry: e, tipo, status, candidates: cands };
    });
  }
  function matchStatement(entries, charges, used) {
    const usedSet = new Set(used || []), dayMs = d => Date.parse(d + "T12:00:00");
    // devolução/estorno/reembolso que CAI na conta não é pagamento de cliente: nunca vira baixa
    return entries.filter(e => e.amount > 0 && !/DEVOL|ESTORN|REEMBOLS|REVERS|CANCEL/.test(normTxt(e.desc))).map(e => {
      if (usedSet.has(e.id)) return { entry: e, status: "used", candidates: [] };
      const txt = normTxt(e.desc), cands = [];
      for (const c of charges) {
        if (c.stmtId || !(c.amount > 0) || Math.round(c.amount * 100) !== Math.round(e.amount * 100)) continue;
        const start = Date.parse((c.ts || "").slice(0, 10) + "T00:00:00") - 86400000, end = (c.expiresAt ? Date.parse(c.expiresAt) : c.due ? Date.parse(c.due + "T23:59:59") + 7 * 86400000 : Date.parse(c.ts) + 30 * 86400000) + 2 * 86400000, at = dayMs(e.day), warns = [], notes = [];
        if (at < start) warns.push("before"); else if (at > end) warns.push("late");
        let score = warns.length ? 0 : 5;
        const first = normTxt(c.client).split(" ")[0]; if (first && first.length > 2 && txt.includes(first)) { score += 3; notes.push("client"); }
        if (e.e2e) { const pe = (typeof c.e2e === "string" && c.e2e === e.e2e); if (pe) { score += 4; notes.push("e2e"); } }
        if (/PIX/.test(txt)) { score += 1; notes.push("pix"); }
        if (!c.received) score += 1;
        score -= Math.min(3, Math.abs(at - Date.parse((c.ts || "").slice(0, 10) + "T12:00:00")) / 86400000 * 0.1);
        cands.push({ chargeId: c.id, score: Math.round(score * 10) / 10, warns, notes });
      }
      cands.sort((a, b) => b.score - a.score);
      const ok = cands.filter(x => !x.warns.length);
      let status = !cands.length ? "none" : ok.length === 1 ? "match" : ok.length > 1 && ok[0].score - ok[1].score >= 2 ? "match" : "ambiguous";
      if (status === "match" && ok.length && !ok[0].warns.length) cands.unshift(cands.splice(cands.indexOf(ok[0]), 1)[0]);
      if (status === "match" && !ok.length) status = "ambiguous";
      return { entry: e, status, candidates: cands };
    });
  }

  function cleanVoce(list) {
    return (Array.isArray(list) ? list : []).filter(b => b && typeof b.id === "string" && String(b.label || "").trim()).slice(0, 24).map(b => ({
      id: b.id.slice(0, 40), label: String(b.label).replace(/\s+/g, " ").trim().slice(0, 24), desc: String(b.desc || "").slice(0, 60),
      amount: Number.isFinite(Number(b.amount)) && Number(b.amount) > 0 ? Math.round(Number(b.amount) * 100) / 100 : 0,
      ...(VOCE_TC.includes(b.tc) && b.tc !== "up" ? { tc: b.tc } : {}),
      ...(typeof b.icon === "string" && b.icon.trim() ? { icon: Array.from(b.icon.trim()).slice(0, 4).join("") } : {}),
      ...(typeof b.img === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.img) && b.img.length <= 24000 ? { img: b.img } : {}),
      ...(b.glass === true ? { glass: true } : {})
    }));
  }
  /* Aparência do botão de valor (só visual: o nome digitado é o que vai para a venda). up = MAIÚSCULAS (padrão) · low = minúsculas · title = Primeira Maiúscula de cada palavra · asis = como digitado */
  const VOCE_TC = ["up", "low", "title", "asis"];
  function voceCase(label, mode) {
    const s = String(label || "");
    if (mode === "low") return s.toLocaleLowerCase("pt-BR");
    if (mode === "asis") return s;
    if (mode === "title") { const small = new Set(["de", "da", "do", "das", "dos", "e", "com", "a", "o", "para"]); return s.toLocaleLowerCase("pt-BR").replace(/(^|\s)(\S)(\S*)/g, (m, sp, f, r, off) => sp + (off > 0 && small.has(f + r) ? f : f.toLocaleUpperCase("pt-BR")) + r); }
    return s.toLocaleUpperCase("pt-BR");
  }

  return {
    voceCase, VOCE_TC,
    F1D, F2D, FORMAT_LABELS, formatLabel, stripAccents, crc16, tlv, parseTLV,
    sanitizePixText, normalizePixKey, pixKeyKind, buildPix, checkPixCrc, parsePix,
    INV_CAP, INV_KINDS, invKey, splitDelimited, parseExpected, inventoryReport, inventoryLookup, inventoryCsv,
    BATCH_CAP, batchKey, newBatch, batchAdd, batchRows, batchSummary, isProduct, isPay, csvSafe, toCsv, batchToCsv,
    SHORTENERS, BRANDS, brandCheck, analyzeUrl, assess, BANK_SITES, barcodeToLinha, parseWifi, parseVcard, gtinCheck, gtinKind,
    salesList, salesDash, saleStatus, SPLIT_MAX, splitEqual, phoneOk, phoneDigits, tabClean, tabTotal, tabPaid, tabRemaining, tabItems, tabNew, nameCase, tabLeave, tabForgive, tabReopenSaldo, tabMoveSaldo, tabWithdraw, tabUndo, tabUnpay, tabPay, proofFlags, closingPack, closingPackParse, closingStore, closingMerge, drawerClean, drawerDay, drawerKey, bankMark, bankConfirm, bankNote, bankState, splitRebalance, splitAdjust, splitUndo, splitSet, splitInfo, splitPay, splitPayer, splitReset, calcExpr, parseAdjPresets, adjPresetsText, ADJ_DEFAULT, FEATURES, FEATURE_PAGE, PROFILES, featureDefaults, featuresFromProfile, cleanFeatures, pageEnabled, BACKUP_MAX, backupBuild, backupParse, bankAppIntent, moneyMask, moneyParse, cpfMask, cnpjMask, phoneMask, KEY_TYPES, keyMask, cpfValid, cnpjValid, chargeRef, pixLista, caixaResumo, sellerSlug, saleCode, canonCode, codeInText, PAY_KINDS, maskPixKey, daysUntil, CHARGE_CAP, newCharge, chargeState, chargesSummary, waPhone, waLink, parseAliases, payBase, payLink, payLinkParse, parsePageRange, ocrCharVote, payPaid, payRest, payAdd, PAY_METHODS, maskDateTime, e2eBank, ISPB, ocrUnrotate, ocrLayout, ocrSuspects, ocrQtySuggest, moneyFromRead, timeFromRead, parseBrDateTime, ocrLocate, proofsToCsv, proofsToHtml, proofRows, sniffKind, docType, ocrCalibScore, OCR_CALIB, stripAstral, stripAstral,
    ymKey, SOBRESCREVE, recKey, conflitoTexto, conflitoPartes, achaFornecedor, fzNorm, PLANO_GRUPOS, PLANO_PADRAO, dreGerencial, dreRalo, curvaABC, planoSugere, planoLista, planoGrupoDe, nfeParcelas, nfceChave, nfceTexto, nfceMatchProdutos, imgQualidade, IMGQ, contasAlertas, contasAlertaTexto, recurringState, cleanRecurring, cleanVoce, stmtNumber, stmtDate, parseStatement, matchStatement, matchContas, maskCpfDisplay, sha256Hex, sha256Bytes, auditAppend, auditVerify, auditHead, e2eInfo, parseReceipt, matchReceipt, normTxt, ocrFixNumbers, ocrFindE2E, ocrVoteE2E, ocrExtract, ocrMerge, ocrPayeeCheck, ocrTextDate, ocrIntAmount, parseMachineReport, STORE_METHODS, cleanStore, storeBalances, storeStockIn, storeCount, storeSell, storeVoid, storeSummary, storeApply, adminOverview, adminStores, reconcileBySector, suggestTermMap, gtinValid, privacyKinds, LOOKUP_HOSTS, lookupQuery, lookupUrl, lookupParse, safeLink, FLOW_ACTIONS, cleanFlows, storeSummaryText, storeReportSpec, fuzzyFind, storeLow, storeCartDesc, reconcileTotals, e2eKey, periodRange, closingSummary, chargesToCsv, fillTemplate, guideDirection, guideBox, guideHint, guideLevel, makeFallback,
    userSlug, nfeCheck, nfeMatch, nfePrice, nfeUnitCost, nfeApply, nfeFmtChave, nfeTitle, nfeGtin,
    BANKS, mod11Boleto, mod10, linhaToBarcode, dueDate, nfeValid, parseBoleto, classify
  };
});
