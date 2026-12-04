/* Resultado (DRE gerencial) — o mesmo mês em duas leituras lado a lado: COMPETÊNCIA (o que pertence ao mês) e CAIXA (o que entrou e saiu de fato).
   Para o dono entender onde ganha e onde perde. NÃO é contabilidade fiscal: o imposto é só uma estimativa informada por quem usa. */
PeppeGuard.mod("dre");
const dreView = { mes: "" };
const drePct = v => (Math.round(v * 1000) / 10).toLocaleString("pt-BR") + "%";
const dreMeses = () => { const h = new Date(), out = []; for (let i = 0; i < 12; i++) { const d = new Date(h.getFullYear(), h.getMonth() - i, 1); out.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); } return out; };
const dreRotuloMes = m => { const [y, n] = m.split("-").map(Number); return new Date(y, n - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); };
const dreFaixa = m => { const [y, n] = m.split("-").map(Number); return [m + "-01", m + "-" + String(new Date(y, n, 0).getDate()).padStart(2, "0")]; };
const dreMesAnt = m => { const [y, n] = m.split("-").map(Number), d = new Date(y, n - 2, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
const drePctImposto = () => { const v = Number(jget("peppe-dre-imposto", 0)); return Number.isFinite(v) ? Math.max(0, Math.min(60, v)) : 0; };
function dreCalc(mes) { const [ini, fim] = dreFaixa(mes); return C.dreGerencial(store, { ini, fim, receivedIds: typeof ljReceived === "function" ? ljReceived() : [], impostoPct: drePctImposto() }); }

function renderDre() {
  const box = $("dreBox"); if (!box) return; box.replaceChildren();
  const meses = dreMeses(); if (!meses.includes(dreView.mes)) dreView.mes = meses[0];
  const a = dreCalc(dreView.mes), p = dreCalc(dreMesAnt(dreView.mes)), K = a.competencia, X = a.caixa, P = p.competencia, andamento = dreView.mes === meses[0];
  const sel = el("select", { id: "dreMes", "aria-label": "Mês" }, ...meses.map(m => el("option", { value: m, text: dreRotuloMes(m) })));
  sel.value = dreView.mes; sel.onchange = () => { dreView.mes = sel.value; renderDre(); };
  const imp = el("input", { id: "dreImp", type: "text", inputmode: "decimal", value: drePctImposto() ? String(drePctImposto()).replace(".", ",") : "", placeholder: "0", "aria-label": "Imposto estimado em % da venda", size: "4" });
  imp.onchange = () => { const v = Number(String(imp.value).replace(",", ".")); jset("peppe-dre-imposto", Number.isFinite(v) ? Math.max(0, Math.min(60, v)) : 0); renderDre(); };
  box.append(el("div", { class: "field-row" }, el("div", { class: "field" }, el("label", { for: "dreMes", text: "Mês" }), sel), el("div", { class: "field" }, el("label", { for: "dreImp", text: "Imposto estimado (% das vendas)" }), imp)));
  box.append(el("p", { class: "hint", id: "dreAviso", text: "Resultado gerencial, para decidir no dia a dia. O imposto aqui é só uma estimativa que você informa; a carga tributária real depende do regime da empresa e deve ser confirmada com o contador." }));
  const ralo = C.dreRalo(store, { mes: dreView.mes, receivedIds: typeof ljReceived === "function" ? ljReceived() : [] });
  const rb = el("div", { id: "dreRalo", class: "card-sub" }, el("b", { text: "🕳️ Onde está o ralo" }));
  if (!ralo.length) rb.append(el("p", { class: "hint", text: "Nada preocupante apareceu neste mês, com base no que foi lançado. Quanto mais completo o custo dos produtos e as contas por categoria, mais esta lista enxerga." }));
  ralo.forEach(r => rb.append(el("p", { class: r.sev === "alerta" ? "loja-low" : "hint", text: (r.sev === "alerta" ? "⚠️ " : "💡 ") + r.texto })));
  box.append(rb);
  (a.avisos || []).forEach(av => {
    const txt = av.tipo === "sem_custo" ? "⚠️ " + drePct(av.pct) + " das vendas do mês (" + fmtMoney(av.valor) + ") são de produtos sem custo: o lucro bruto aparece maior do que é. Preencha em Produtos › 💲."
      : av.tipo === "fora_plano" ? "⚠️ Contas com categoria fora do plano (" + av.nomes.join(", ") + "): contadas como despesa. Reclassifique em Contas › Plano de contas."
      : av.tipo === "caixa_sem_compras" ? "ℹ️ Na leitura de caixa, o custo só aparece quando você lança as compras de mercadoria em Contas e as marca como pagas." : "";
    if (txt) box.append(el("p", { class: "loja-low", text: txt }));
  });
  if (andamento) box.append(el("p", { class: "hint", text: "Mês em andamento: os números ainda vão mudar. Na competência já entram as contas que vencem até o fim do mês." }));
  const col = (v, neg) => el("td", { class: "num" + (v < 0 ? " loja-neg" : ""), text: (neg && v ? "−" : "") + fmtMoney(Math.abs(v) < 0.005 ? 0 : (neg ? Math.abs(v) : v)) });
  const linhas = [];
  const L = (rot, f, o) => { o = o || {}; linhas.push(el("tr", { class: (o.forte ? "dre-forte " : "") + (o.sub ? "dre-sub" : "") }, el("td", { text: (o.sub ? "   " : "") + rot }), col(f(K), o.neg), col(f(X), o.neg), col(f(P), o.neg))); };
  L("Vendas", x => x.vendas); if (K.outrasRec || X.outrasRec || P.outrasRec) L("Outras receitas", x => x.outrasRec);
  L("= Receita", x => x.receita, { forte: true });
  L("(−) Custo das vendas", x => x.custo, { neg: true }); L("= Lucro bruto", x => x.lucroBruto, { forte: true });
  L("(−) Despesas", x => x.despesas, { neg: true });
  const cats = [...new Set([...K.despesasPorCat, ...X.despesasPorCat].map(c => c.nome))]; cats.forEach(n => { const g = x => (x.despesasPorCat.find(c => c.nome === n) || { valor: 0 }).valor; L(n, g, { sub: true, neg: true }); });
  L("= Resultado antes do imposto", x => x.resultado, { forte: true });
  if (drePctImposto()) { L("(−) Imposto estimado (" + String(drePctImposto()).replace(".", ",") + "%)", x => x.imposto, { neg: true }); L("= Lucro após imposto estimado", x => x.lucroLiquido, { forte: true }); }
  if (K.fora || X.fora || P.fora) { L("(−) Fora do resultado (retiradas, empréstimos…)", x => x.fora, { neg: true }); L("= Sobra do mês", x => x.sobra, { forte: true }); }
  const tbl = el("table", { id: "dreTab", class: "dre-tab" }, el("thead", null, el("tr", null, el("th", { text: "" }), el("th", { text: "Competência" }), el("th", { text: "Caixa" }), el("th", { text: "Mês anterior" }))), el("tbody", null, ...linhas));
  box.append(el("div", { class: "dre-wrap" }, tbl));
  box.append(el("p", { class: "hint", text: "Competência: vendas feitas no mês e contas que vencem no mês. Caixa: o que realmente entrou (Pix só quando recebido) e saiu (conta paga) no mês. Mês anterior: leitura de competência." }));
  const k = [["Margem bruta", K.receita > 0 ? drePct(K.margemBruta) : "—"], ["Ponto de equilíbrio", K.pontoEquilibrio ? fmtMoney(K.pontoEquilibrio) + " em vendas" : "—"], ["Vendas no mês", String(K.nVendas)]];
  box.append(el("div", { class: "stats", id: "dreKpi" }, ...k.map(([l, v]) => el("div", { class: "stat" }, el("b", { text: v }), el("span", { text: l })))));
  try { dreAbc(box); } catch (e) { PeppeGuard.log("dre:abc", e); }
  box.append(el("div", { class: "actions" }, el("button", { class: "small", type: "button", id: "dreCsv", text: "⬇️ Baixar (CSV)", onclick: dreCsv })));
}
const abcView = { modo: "faturamento" };
function dreAbc(box) {
  const [ini, fim] = dreFaixa(dreView.mes), r = C.curvaABC(store, { ini, fim }), sec = el("div", { id: "dreAbc", class: "card-sub" }, el("b", { text: "⭐ Curva ABC: quem sustenta o seu mês" }));
  if (!r.produtos) { sec.append(el("p", { class: "hint", text: "Sem vendas neste mês ainda." })); box.append(sec); return; }
  const modoSel = el("select", { id: "abcModo", "aria-label": "Ordenar por" }, el("option", { value: "faturamento", text: "Por faturamento" }), el("option", { value: "lucro", text: "Por lucro" })); modoSel.value = abcView.modo; modoSel.onchange = () => { abcView.modo = modoSel.value; renderDre(); };
  sec.append(el("div", { class: "field" }, el("label", { for: "abcModo", text: "Ver" }), modoSel));
  const R = abcView.modo === "lucro" ? r.lucro : r.faturamento, A = R.itens.filter(x => x.classe === "A");
  if (R.itens.length) sec.append(el("p", { class: "hint", id: "abcResumo", text: A.length + " de " + r.produtos + " produto(s) " + (abcView.modo === "lucro" ? "dão" : "fazem") + " cerca de 80% " + (abcView.modo === "lucro" ? "do lucro" : "da venda") + " (classe A): " + A.slice(0, 3).map(x => x.nome).join(", ") + (A.length > 3 ? "…" : "") + ". Não deixe faltar esses; os de classe C vendem pouco e valem a revisão (preço, estoque parado ou tirar da lista)." }));
  else sec.append(el("p", { class: "hint", text: abcView.modo === "lucro" ? "Sem lucro para mostrar: preencha o custo dos produtos (Produtos › 💲)." : "Sem vendas neste mês." }));
  const linha = x => el("tr", null, el("td", { text: x.classe }), el("td", { text: x.nome }), el("td", { class: "num", text: fmtMoney(x.valor) }), el("td", { class: "num", text: drePct(x.pct) }), el("td", { class: "num", text: drePct(x.acum) }));
  if (R.itens.length) sec.append(el("div", { class: "dre-wrap" }, el("table", { id: "abcTab", class: "dre-tab" }, el("thead", null, el("tr", null, ...["", "Produto", abcView.modo === "lucro" ? "Lucro" : "Venda", "%", "Acum."].map((h, i) => el("th", { text: h, style: i === 1 ? "text-align:left" : "" })))), el("tbody", null, ...R.itens.slice(0, 15).map(linha)))));
  if (R.itens.length > 15) sec.append(el("details", null, el("summary", { text: "Ver os outros " + (R.itens.length - 15) }), el("div", { class: "dre-wrap" }, el("table", { class: "dre-tab" }, el("tbody", null, ...R.itens.slice(15).map(linha))))));
  if (r.perdem.length) sec.append(el("p", { class: "loja-low", id: "abcPerde", text: "⚠️ Vendem abaixo do custo neste mês: " + r.perdem.slice(0, 4).map(x => x.nome + " (" + fmtMoney(x.lucro) + ")").join("; ") + "." }));
  if (r.semCusto) sec.append(el("p", { class: "hint", text: r.semCusto + " produto(s) sem custo ficam fora da curva por lucro." }));
  box.append(sec);
}
function dreCsv() {
  const a = dreCalc(dreView.mes), K = a.competencia, X = a.caixa, esc = v => '"' + String(C.csvSafe ? C.csvSafe(v) : v).replace(/"/g, '""') + '"', n = v => String(v).replace(".", ",");
  const L = [["Linha", "Competência", "Caixa"], ["Vendas", K.vendas, X.vendas], ["Outras receitas", K.outrasRec, X.outrasRec], ["Receita", K.receita, X.receita], ["Custo das vendas", K.custo, X.custo], ["Lucro bruto", K.lucroBruto, X.lucroBruto], ["Despesas", K.despesas, X.despesas],
    ...[...new Set([...K.despesasPorCat, ...X.despesasPorCat].map(c => c.nome))].map(nm => ["  " + nm, (K.despesasPorCat.find(c => c.nome === nm) || { valor: 0 }).valor, (X.despesasPorCat.find(c => c.nome === nm) || { valor: 0 }).valor]),
    ["Resultado antes do imposto", K.resultado, X.resultado], ["Imposto estimado (" + a.impostoPct + "%)", K.imposto, X.imposto], ["Lucro após imposto estimado", K.lucroLiquido, X.lucroLiquido], ["Fora do resultado", K.fora, X.fora], ["Sobra", K.sobra, X.sobra]];
  downloadBlob(new Blob(["﻿" + L.map(r => r.map((c, i) => esc(i ? n(c) : c)).join(";")).join("\r\n") + "\r\n" + esc("Resultado gerencial; imposto é estimativa informada pelo usuário. Confirme a carga tributária com o contador.")], { type: "text/csv;charset=utf-8" }), "resultado-" + dreView.mes + ".csv");
}
