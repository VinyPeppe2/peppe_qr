/* Leitor QR - Peppe · js/contas-motor.js
 * Contas a pagar e a receber + FLUXO DE CAIXA previsto. Lógica pura (sem tela), testável no Node.
 * Cada lançamento guarda tipo, categoria, vencimento e (por ocorrência) a data em que foi pago:
 * assim o DRE gerencial (receita, custo, despesa, lucro) e o fluxo de caixa saem dos mesmos dados.
 * É ESTIMATIVA para decidir; não é contabilidade nem garantia de venda futura.
 */
(function (root) {
  "use strict";
  const r2 = n => Math.round(n * 100) / 100, pad = n => String(n).padStart(2, "0");
  const TIPOS = ["pagar", "receber"], REPS = ["nenhuma", "semanal", "mensal"], MAX_ITENS = 500, MAX_OCOR = 400;
  const CATS = ["Mercadoria", "Aluguel", "Energia e água", "Internet e telefone", "Pessoal", "Taxas e tarifas", "Impostos", "Outras"];

  function parte(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); if (!m) return null; const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(Date.UTC(y, mo - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? { y, mo, d } : null; }
  const dataOk = s => !!parte(s);
  const isoDe = dt => dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
  const utc = s => { const p = parte(s); return Date.UTC(p.y, p.mo - 1, p.d); };
  const hojeISO = (d) => { d = d || new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const somaDias = (s, n) => isoDe(new Date(utc(s) + n * 864e5));
  const difDias = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
  function somaMeses(s, n, diaBase) { const p = parte(s), t = p.y * 12 + (p.mo - 1) + n, y = Math.floor(t / 12), mo = t % 12 + 1, ult = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return y + "-" + pad(mo) + "-" + pad(Math.min(diaBase || p.d, ult)); }
  const fim = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

  /* Limpa o que veio do armazenamento (ou de um backup) */
  function limpa(lista) {
    return (Array.isArray(lista) ? lista : []).filter(x => x && typeof x.id === "string" && TIPOS.includes(x.tipo) && dataOk(x.venc) && Number(x.valor) > 0 && fim(x.desc)).slice(0, MAX_ITENS).map(x => {
      const pagos = {}; if (x.pagos && typeof x.pagos === "object") for (const [k, v] of Object.entries(x.pagos)) if (dataOk(k) && dataOk(v)) pagos[k] = v;
      return { id: x.id.slice(0, 40), tipo: x.tipo, desc: fim(x.desc).slice(0, 40), valor: r2(Number(x.valor)), venc: x.venc, cat: fim(x.cat).slice(0, 24), rep: REPS.includes(x.rep) ? x.rep : "nenhuma", ate: dataOk(x.ate) ? x.ate : "", forn: fim(x.forn).slice(0, 40), ref: fim(x.ref).slice(0, 70), bol: fim(x.bol).slice(0, 70), pagos };
    });
  }
  function novo(o) {
    const e = []; const desc = fim(o && o.desc), valor = r2(Number(o && o.valor));
    if (!o || !TIPOS.includes(o.tipo)) e.push("Escolha se é conta a pagar ou a receber.");
    if (!desc) e.push("Escreva a descrição."); if (!(valor > 0)) e.push("Informe um valor maior que zero.");
    if (!dataOk(o && o.venc)) e.push("Informe o vencimento.");
    if (o && o.ate && !dataOk(o.ate)) e.push("A data final está inválida."); if (o && dataOk(o.ate) && dataOk(o.venc) && o.ate < o.venc) e.push("A data final é anterior ao vencimento.");
    if (e.length) return { erros: e };
    return { item: { id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), tipo: o.tipo, desc: desc.slice(0, 40), valor, venc: o.venc, cat: fim(o.cat).slice(0, 24), rep: REPS.includes(o.rep) ? o.rep : "nenhuma", ate: dataOk(o.ate) ? o.ate : "", forn: fim(o.forn).slice(0, 40), ref: fim(o.ref).slice(0, 70), bol: fim(o.bol).slice(0, 70), pagos: {} } };
  }

  /* Ocorrências de um lançamento entre duas datas (inclusive). Repetição semanal/mensal anda a partir do 1º vencimento. */
  function ocorrencias(it, de, ate) {
    const out = []; let k = 0;
    for (let n = 0; n < MAX_OCOR; n++) {
      const v = it.rep === "mensal" ? somaMeses(it.venc, n, parte(it.venc).d) : it.rep === "semanal" ? somaDias(it.venc, 7 * n) : it.venc;
      if (v > ate || (it.ate && v > it.ate)) break;
      if (v >= de) out.push({ id: it.id, tipo: it.tipo, desc: it.desc, valor: it.valor, venc: v, cat: it.cat, rep: it.rep, forn: it.forn || "", pago: it.pagos[v] || "" });
      if (it.rep === "nenhuma") break; k++;
    }
    return out;
  }
  const diaDe = ts => { const s = String(ts || ""); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const d = new Date(s); return isNaN(d) ? s.slice(0, 10) : hojeISO(d); };   // dia LOCAL (23h em Brasília não vira o dia seguinte)
  const agenda = (itens, de, ate) => itens.flatMap(it => ocorrencias(it, de, ate)).sort((a, b) => a.venc.localeCompare(b.venc) || a.tipo.localeCompare(b.tipo) || a.desc.localeCompare(b.desc));
  const atrasadas = (itens, hoje) => agenda(itens, "0000-01-01", somaDias(hoje, -1)).filter(o => !o.pago);

  /* Estimativa de vendas por dia do mês (faixas 1–4, 5–10, 11–20, 21–31), só com o que realmente entrou. Pede 14+ dias de histórico. */
  const FAIXAS = [[1, 4], [5, 10], [11, 20], [21, 31]], faixaDe = d => FAIXAS.findIndex(f => d >= f[0] && d <= f[1]);
  function estimaVendas(vendas, hoje) {
    const v = (vendas || []).filter(x => x && Number(x.total) > 0 && dataOk(diaDe(x.ts))).map(x => ({ dia: diaDe(x.ts), total: Number(x.total) })).filter(x => x.dia < hoje);   // hoje ainda está incompleto: não entra
    if (!v.length) return { ok: false, motivo: "Ainda não há vendas registradas." };
    const ini = v.reduce((m, x) => x.dia < m ? x.dia : m, v[0].dia), span = difDias(ini, hoje);
    if (span < 14) return { ok: false, motivo: "Só há " + Math.max(span, 1) + " dia(s) de histórico; preciso de pelo menos 14." };
    const soma = [0, 0, 0, 0], cont = [0, 0, 0, 0];
    for (let n = 0; n < span && n < 400; n++) cont[faixaDe(parte(somaDias(ini, n)).d)]++;
    v.forEach(x => { soma[faixaDe(parte(x.dia).d)] += x.total; });
    const media = soma.map((s, i) => cont[i] ? r2(s / cont[i]) : 0);
    return { ok: true, desde: ini, dias: span, media, fn: dia => media[faixaDe(parte(dia).d)] };
  }

  /* Fluxo de caixa dia a dia. saldo = dinheiro disponível hoje (banco + gaveta). Atrasadas contam no 1º dia. */
  function fluxo(o) {
    const hoje = o.hoje, n = Math.max(1, Math.min(180, o.dias | 0 || 30)), itens = o.itens || [], fimJ = somaDias(hoje, n - 1);
    const mov = new Map(); const add = (dia, k, o2) => { const m = mov.get(dia) || { entra: 0, sai: 0, est: 0, itens: [] }; m[k] += o2.valor; if (o2.item) m.itens.push(o2.item); mov.set(dia, m); };
    atrasadas(itens, hoje).forEach(x => add(hoje, x.tipo === "pagar" ? "sai" : "entra", { valor: x.valor, item: Object.assign({ atrasada: true }, x) }));
    agenda(itens, hoje, fimJ).filter(x => !x.pago).forEach(x => add(x.venc, x.tipo === "pagar" ? "sai" : "entra", { valor: x.valor, item: x }));
    let s = r2(Number(o.saldo) || 0); const dias = []; let menor = null, falta = null;
    for (let i = 0; i < n; i++) {
      const dia = somaDias(hoje, i), m = mov.get(dia) || { entra: 0, sai: 0, itens: [] }, est = o.estima && i > 0 ? r2(o.estima(dia)) : 0;   // não estima o dia de hoje: já tem o que foi vendido
      s = r2(s + m.entra - m.sai + est); dias.push({ dia, entra: r2(m.entra), sai: r2(m.sai), est, saldo: s, itens: m.itens });
      if (!menor || s < menor.saldo) menor = { dia, saldo: s }; if (!falta && s < 0) falta = { dia, saldo: s, falta: r2(-s) };
    }
    return { dias, menor, falta, fim: s, saldoInicial: r2(Number(o.saldo) || 0), totalSai: r2(dias.reduce((a, d) => a + d.sai, 0)), totalEntra: r2(dias.reduce((a, d) => a + d.entra, 0)), totalEst: r2(dias.reduce((a, d) => a + d.est, 0)) };
  }

  /* Plano B: o que dá para mexer quando falta caixa. Só sugestões; quem decide é o dono. */
  function planoB(fl, itens, hoje) {
    if (!fl.falta) return [];
    const out = [], buraco = fl.falta.falta, ate = fl.falta.dia;
    const pagar = fl.dias.flatMap(d => d.itens).filter(x => x.tipo === "pagar" && x.venc <= ate && !x.atrasada).concat(fl.dias.flatMap(d => d.itens).filter(x => x.tipo === "pagar" && x.atrasada)).sort((a, b) => b.valor - a.valor);
    const cobrar = fl.dias.flatMap(d => d.itens).filter(x => x.tipo === "receber" && x.atrasada);
    const unico = pagar.find(x => x.valor >= buraco); let acum = 0; const combo = [];
    if (unico) out.push({ k: "adiar", itens: [unico], valor: unico.valor, texto: "Combinar novo prazo de «" + unico.desc + "» (" + unico.valor.toFixed(2).replace(".", ",") + ") cobre o buraco." });
    else { for (const x of pagar) { if (acum >= buraco) break; combo.push(x); acum += x.valor; } if (acum >= buraco && combo.length) out.push({ k: "adiar", itens: combo, valor: r2(acum), texto: "Negociar prazo de " + combo.map(x => "«" + x.desc + "»").join(" + ") + " cobre o buraco." }); }
    if (cobrar.length) out.push({ k: "cobrar", itens: cobrar, valor: r2(cobrar.reduce((a, x) => a + x.valor, 0)), texto: "Cobrar o que está atrasado a receber: " + cobrar.map(x => "«" + x.desc + "»").join(", ") + "." });
    out.push({ k: "vender", itens: [], valor: buraco, texto: "Vender mais R$ " + buraco.toFixed(2).replace(".", ",") + " (além do esperado) até " + ate.slice(8) + "/" + ate.slice(5, 7) + " resolve sem mexer em conta." });
    return out;
  }

  const api = { TIPOS, REPS, CATS, MAX_ITENS, dataOk, hojeISO, diaDe, somaDias, somaMeses, difDias, limpa, novo, ocorrencias, agenda, atrasadas, estimaVendas, fluxo, planoB };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PeppeContasMotor = api;
})(typeof window !== "undefined" ? window : globalThis);
