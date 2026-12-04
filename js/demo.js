/* Leitor QR - Peppe · js/demo.js
 * Modo demonstração: troca o armazenamento por um em memória com dados simulados.
 * Os dados reais NUNCA são lidos nem alterados enquanto a demonstração está ligada; ao sair, tudo volta como estava.
 * Precisa rodar ANTES de base.js (depende só de core.js). Script clássico.
 */
"use strict";
let DEMO_REAL = null;
const DEMO = (() => {
  let real = null, on = false;
  try {
    real = DEMO_REAL = window.localStorage;
    if (/[?&]demo=1\b/.test(location.search)) real.setItem("peppedemo", "1");
    on = real.getItem("peppedemo") === "1";
  } catch { return false; }
  if (!on) return false;
  try {
    const C = window.PeppeCore;
    const keep = {}; ["peppe-lang", "peppe-theme"].forEach(k => { const v = real.getItem(k); if (v != null) keep[k] = v; });
    class Mem {
      getItem(k) { return Object.prototype.hasOwnProperty.call(this, k) ? this[k] : null; }
      setItem(k, v) { this[k] = String(v); }
      removeItem(k) { delete this[k]; }
      clear() { Object.keys(this).forEach(k => delete this[k]); }
      key(i) { return Object.keys(this)[i] || null; }
      get length() { return Object.keys(this).length; }
    }
    const mem = new Mem();
    Object.assign(mem, keep);
    const now = Date.now(), H = 3600000, D = 24 * H, iso = ms => new Date(ms).toISOString(), day = ms => { const d = new Date(ms); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    const KEY = "demo@exemplo.invalid", NAME = "LOJA DEMONSTRACAO", CITY = "SAO PAULO";
    const mk = (n, amount, desc, client, phone, o) => {
      const ref = "PEPDEMO" + String(n).padStart(4, "0");
      let payload = ""; try { payload = C.buildPix(KEY, NAME, CITY, amount, ref); } catch { /* sem payload */ }
      return Object.assign({ id: "demo" + n, ts: iso(now - 20 * H), amount, desc, due: "", phone, ref, expiresAt: "", payload, received: false, receivedAt: "", name: NAME, key: KEY, client }, o);
    };
    const charges = [
      mk(1, 78.6, "Corte + barba", "Ana Souza", "11900000001", { ts: iso(now - 1 * H), expiresAt: iso(now + 5 * H), opens: 2, firstOpenAt: iso(now - 40 * 60000) }),
      mk(2, 120, "Mensalidade", "Bruno Lima", "11900000002", { ts: iso(now - 6 * D), due: day(now - 3 * D) }),
      mk(3, 40, "Corte", "Carla Dias", "11900000003", { ts: iso(now - 3 * H), received: true, receivedAt: iso(now - 2 * H), proofIds: ["dp1"], proofLevel: "conferido" }),
      mk(4, 65, "Escova", "Ana Souza", "11900000001", { ts: iso(now - 1 * D), received: true, receivedAt: iso(now - 20 * H), bankPaid: true, proofIds: ["dp2"], proofLevel: "evidencia" }),
      mk(5, 30, "Barba", "Bruno Lima", "11900000002", { ts: iso(now - 9 * H), expiresAt: iso(now - 2 * H) }),
      mk(6, 200, "Pacote de aulas", "Carla Dias", "11900000003", { ts: iso(now - 2 * H), due: day(now + 5 * D) })
    ];
    /* Loja da demonstração: estoque, vendas de hoje, contas com prazos variados, fornecedores. Tudo relativo a «hoje», para os avisos de prazo sempre aparecerem. */
    const todayISO = d => day(now + d * D), P = (id, name, price, group, extra) => Object.assign({ id, name, price, group, min: 0, quick: false, off: false, alias: "", code: "" }, extra);
    const prods = [P("pr1", "Refrigerante lata", 6, "Bebida", { cost: 3.5, min: 12, quick: true, alias: "coca", code: "7891000100103" }), P("pr2", "Água 500ml", 4, "Bebida", { cost: 1.8, min: 12 }), P("pr3", "Pastel de carne", 9, "Salgado", { cost: 4.2, min: 10, quick: true }), P("pr4", "Pastel de queijo", 9, "Salgado", { cost: 3.9, min: 10 }),
      P("pr5", "Coxinha", 7, "Salgado", { cost: 2.9, off: true, min: 6 }), P("pr6", "Bolo no pote", 12, "Doce", { cost: 5.5, min: 5 }), P("pr7", "Pipoca", 5, "Doce")];
    const entradas = { pr1: 48, pr2: 36, pr3: 30, pr4: 30, pr5: 20, pr6: 15, pr7: 25 }, moves = Object.keys(entradas).map((pid, i) => ({ id: "dm-in" + i, ts: iso(now - 26 * H), type: "in", pid, qty: entradas[pid], sale: "" }));
    const nm = id => prods.find(x => x.id === id).name, pr = id => prods.find(x => x.id === id).price;
    const sales = [[8, "dinheiro", [["pr1", 2], ["pr3", 1]]], [7, "pix", [["pr3", 2], ["pr2", 1]]], [6, "cartao", [["pr6", 1], ["pr7", 2]]], [5, "dinheiro", [["pr1", 3]]], [4, "pix", [["pr4", 2]]], [3, "cartao", [["pr3", 3], ["pr1", 2]]], [2, "dinheiro", [["pr5", 4]]], [1, "pix", [["pr2", 2], ["pr7", 1]]]].map(([h, method, its], i) => {
      const items = its.map(([pid, qty]) => ({ pid, name: nm(pid), qty, price: pr(pid) })), id = "ds" + (i + 1), total = items.reduce((a, x) => a + x.qty * x.price, 0);
      items.forEach(x => moves.push({ id: "dm-" + id + x.pid, ts: iso(now - h * H), type: "sale", pid: x.pid, qty: x.qty, sale: id })); return { id, ts: iso(now - h * H), method, total, chargeId: method === "pix" && i === 7 ? "demo-pix-pendente" : "", void: i === 5, items };
    });
    sales.filter(x => x.void).forEach(x => moves.push({ id: "dm-v" + x.id, ts: iso(now - 90 * 60000), type: "void", pid: x.items[0].pid, qty: x.items[0].qty, sale: x.id }));
    const cta = (id, tipo, desc, valor, venc, o) => Object.assign({ id, tipo, desc, valor, venc, cat: "", rep: "nenhuma", ate: "", forn: "", ref: "", bol: "", pagos: {} }, o);
    const contas = [cta("dc1", "pagar", "Aluguel do salão", 1200, todayISO(9), { rep: "mensal", cat: "Aluguel" }), cta("dc2", "pagar", "Conta de luz", 310, todayISO(-2), { cat: "Energia e água" }), cta("dc3", "pagar", "Internet", 99, todayISO(2), { rep: "mensal", cat: "Internet e telefone" }),
      cta("dc4", "pagar", "Gás", 130, todayISO(1), { cat: "Outras", forn: "df2" }), cta("dc5", "receber", "Barraca da Maria", 250, todayISO(4), { cat: "Vendas a prazo" }), cta("dc6", "pagar", "Gelo", 40, todayISO(-5), { cat: "Mercadoria", forn: "df1", pagos: { [todayISO(-5)]: todayISO(-4) } })];
    const demoStore = { products: prods, moves, sales, paid: [], notes: [], contas, saldo: { valor: 800, em: todayISO(0), ts: iso(now) },
      fornecedores: [{ id: "df1", nome: "Atacado do Pedro", doc: "11222333000181", chave: "pedro.atacado@exemplo.invalid", cat: "Mercadoria" }, { id: "df2", nome: "Gás e Cia", doc: "", chave: "", cat: "Outras" }], conflitos: [] };
    /* Histórico de ~2 meses (vendas todo dia, contas do mês passado e deste mês) para o Resultado, o «ralo» e as comparações terem o que mostrar. Determinístico: sempre os mesmos números. */
    { let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }, hojeD = new Date(now), pm = m => { const d = new Date(hojeD.getFullYear(), hojeD.getMonth() - m, 1); return [d.getFullYear(), d.getMonth() + 1]; };
      const isoYMD = (y, m, d) => y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0"), mesAtual = isoYMD(hojeD.getFullYear(), hojeD.getMonth() + 1, 1).slice(0, 7), vendidos = {}, custoDe = (pid, dia) => ({ pr3: dia < mesAtual + "-01" ? 3.6 : 4.4 }[pid] || (prods.find(x => x.id === pid).cost));
      for (let k = 65; k >= 1; k--) {
        const dt = new Date(now - k * D), dow = dt.getDay(), n = 3 + rnd(4) + (dow === 0 || dow === 6 ? 3 : 0), dia = day(now - k * D);
        for (let j = 0; j < n; j++) {
          const r = rnd(100), method = r < 40 ? "dinheiro" : r < 75 ? "pix" : "cartao", its = [], nIt = 1 + rnd(3), id = "dh" + k + "_" + j;
          for (let q = 0; q < nIt; q++) { const pid = "pr" + (1 + rnd(7)), qty = 1 + rnd(3); if (!its.some(x => x.pid === pid)) its.push({ pid, name: nm(pid), qty, price: pr(pid), cost: custoDe(pid, dia) }); }
          const ts = iso(now - k * D - rnd(8) * H), total = its.reduce((a, x) => a + x.qty * x.price, 0), chargeId = method === "pix" ? "dhc" + k + "_" + j : "";
          demoStore.sales.push({ id, ts, method, total, chargeId, void: false, items: its }); if (chargeId) demoStore.paid.push(chargeId);
          its.forEach(x => { vendidos[x.pid] = (vendidos[x.pid] || 0) + x.qty; demoStore.moves.push({ id: "dm-" + id + x.pid, ts, type: "sale", pid: x.pid, qty: x.qty, sale: id }); });
        }
      }
      Object.keys(vendidos).forEach(pid => demoStore.moves.push({ id: "dm-hist-in" + pid, ts: iso(now - 70 * D), type: "in", pid, qty: vendidos[pid], sale: "" }));
      const [yp, mp] = pm(1), [yc, mc] = pm(0), conta = (id, tipo, desc, valor, y, m, d, cat, extra) => { const venc = isoYMD(y, m, d), passou = venc <= day(now); return cta(id, tipo, desc, valor, venc, Object.assign({ cat, pagos: passou ? { [venc]: venc } : {} }, extra || {})); };
      demoStore.contas.push(conta("dh1", "pagar", "Aluguel do salão (mês passado)", 1200, yp, mp, 5, "Aluguel"), conta("dh2", "pagar", "Conta de luz (mês passado)", 210, yp, mp, 20, "Energia e água"), conta("dh3", "pagar", "Internet (mês passado)", 99, yp, mp, 12, "Internet e telefone"),
        conta("dh4", "pagar", "Compra de bebidas e salgados", 650, yp, mp, 8, "Mercadoria", { forn: "df1" }), conta("dh5", "pagar", "Taxas da maquininha", 85, yp, mp, 28, "Taxas e tarifas"), conta("dh6", "pagar", "Despesas diversas", 40, yp, mp, 15, "Outras"),
        conta("dh7", "pagar", "Compra de bebidas e salgados", 720, yc, mc, 6, "Mercadoria", { forn: "df1" }), conta("dh8", "pagar", "Taxas da maquininha", 190, yc, mc, 27, "Taxas e tarifas"), conta("dh9", "pagar", "Despesas diversas", 160, yc, mc, 14, "Outras"), conta("dh10", "pagar", "Internet do depósito", 119, yc, mc, 12, "Internet e telefone"));
      if (todayISO(9).slice(0, 7) !== mesAtual) demoStore.contas.push(conta("dh11", "pagar", "Aluguel do salão", 1200, yc, mc, 5, "Aluguel"));
    }
    if (!/[?&]vazio=1\b/.test(location.search)) mem.setItem("peppe-store", JSON.stringify(demoStore));   // «vazio=1»: só para os testes automáticos, que precisam de loja limpa
    mem.setItem("peppe-settings", JSON.stringify({ onboarded: true, features: C.featureDefaults(true), biz: { name: "Loja Demonstração", phone: "(11) 90000-0000", doc: "" } }));
    mem.setItem("peppe-pixprofile", JSON.stringify({ key: KEY, name: NAME, city: CITY }));
    mem.setItem("peppe-charges", JSON.stringify(charges));
    mem.setItem("peppe-proofs", JSON.stringify([
      { id: "dp1", chargeId: "demo3", ts: iso(now - 2 * H), name: "comprovante-carla.pdf", type: "application/pdf", size: 48213, hash: "", e2e: "E18236120" + "202611220900" + "demo0000001", amount: 40, level: "conferido", warns: [], client: "Carla Dias", desc: "Corte", stored: false },
      { id: "dp2", chargeId: "demo4", ts: iso(now - 20 * H), name: "foto-ana.jpg", type: "image/jpeg", size: 210344, hash: "", e2e: "", amount: 65, level: "evidencia", warns: [], client: "Ana Souza", desc: "Escova", stored: false }]));
    mem.setItem("peppe-clients", JSON.stringify([{ id: "dc1", name: "Ana Souza", phone: "(11) 90000-0001" }, { id: "dc2", name: "Bruno Lima", phone: "(11) 90000-0002" }, { id: "dc3", name: "Carla Dias", phone: "(11) 90000-0003" }]));
    mem.setItem("peppe-voce", JSON.stringify([{ id: "dv1", label: "Corte", amount: 40, desc: "Corte" }, { id: "dv2", label: "Barba", amount: 25, desc: "Barba" }, { id: "dv3", label: "Combo", amount: 60, desc: "Corte + barba" }]));
    mem.setItem("peppe-recurring", JSON.stringify([{ id: "dr1", client: "Bruno Lima", desc: "Mensalidade", amount: 120, day: Math.min(28, new Date().getDate()), phone: "(11) 90000-0002", last: "" }, { id: "dr2", client: "Ana Souza", desc: "Plano mensal", amount: 80, day: 28, phone: "(11) 90000-0001", last: C.ymKey(new Date()) }]));
    Object.defineProperty(window, "localStorage", { value: mem, configurable: true });
    document.documentElement.classList.add("demo-mode");
    return true;
  } catch (e) { /* segue sem demo */ try { real.removeItem("peppedemo"); } catch { /* segue sem demo */ } return false; }
})();
/* ---------- Laboratório da demonstração: botões que montam notas, boletos, Pix e conflitos de exemplo para testar os recursos ---------- */
let demoNnf = 3000;
function demoNota() {
  const M = PeppeContasMotor, hoje = M.hojeISO(), nNF = ++demoNnf, cnpj = "11222333000181", b = "3526" + "11" + cnpj + "55" + "001" + String(nNF).padStart(9, "0") + "1" + "00001234";
  let sm = 0, k = 2; for (let i = b.length - 1; i >= 0; i--) { sm += Number(b[i]) * k; k = k === 9 ? 2 : k + 1; } const chave = b + (sm % 11 < 2 ? 0 : 11 - sm % 11);
  const itens = [{ n: 1, c: "A1", ean: "7891000100103", x: "REFRIGERANTE LATA", ncm: "22021000", q: "24.0000", u: "3.5000", v: "84.00" }, { n: 2, c: "B2", ean: "SEM GTIN", x: "SUCO DE UVA 1L", ncm: "20096100", q: "12.0000", u: "8.0000", v: "96.00" }], total = 180, p1 = M.somaDias(hoje, 6), p2 = M.somaDias(hoje, 36);
  const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe' + chave + '" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>' + nNF + '</nNF><dhEmi>' + hoje + 'T10:00:00-03:00</dhEmi></ide><emit><CNPJ>' + cnpj + '</CNPJ><xNome>ATACADO DO PEDRO LTDA</xNome></emit><dest><CPF>12345678909</CPF></dest>'
    + itens.map(i => '<det nItem="' + i.n + '"><prod><cProd>' + i.c + '</cProd><cEAN>' + i.ean + '</cEAN><xProd>' + i.x + '</xProd><NCM>' + i.ncm + '</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>' + i.q + '</qCom><vUnCom>' + i.u + '</vUnCom><vProd>' + i.v + '</vProd><cEANTrib>SEM GTIN</cEANTrib></prod><imposto/></det>').join("")
    + '<total><ICMSTot><vProd>180.00</vProd><vDesc>0.00</vDesc><vNF>180.00</vNF></ICMSTot></total><cobr><fat><nFat>' + nNF + '</nFat></fat><dup><nDup>001</nDup><dVenc>' + p1 + '</dVenc><vDup>90.00</vDup></dup><dup><nDup>002</nDup><dVenc>' + p2 + '</dVenc><vDup>90.00</vDup></dup></cobr></infNFe><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo/></Signature></NFe><protNFe versao="4.00"><infProt><chNFe>' + chave + '</chNFe><cStat>100</cStat><nProt>135260000000001</nProt></infProt></protNFe></nfeProc>';
  return { xml, nNF, total, parcelas: [[p1, 90], [p2, 90]] };
}
function demoBoleto(venc, valor) {
  const d97 = Math.round((Date.parse(venc + "T00:00:00Z") - Date.UTC(1997, 9, 7)) / 864e5), fator = d97 > 9999 ? d97 - 9000 : d97, sem = "341" + "9" + String(fator).padStart(4, "0") + String(Math.round(valor * 100)).padStart(10, "0") + "1".repeat(25);
  return sem.slice(0, 4) + PeppeCore.mod11Boleto(sem) + sem.slice(4);
}
const demoOff = () => { try { DEMO_REAL.removeItem("peppedemo"); } catch { /* sem armazenamento */ } location.href = location.pathname; };
