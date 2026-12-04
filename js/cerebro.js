/* Leitor QR - Peppe · js/cerebro.js
 * Cérebro da Florzinha: entende FRASES ("acabou a coca", "quanto vendi hoje", "pausar rodada 2") sem internet e sem IA.
 * Motor: js/cerebro-flor.js (FlorCerebro). Aqui só declaramos as habilidades (exemplos + dados + passos) e as ações permitidas.
 * Só age com 2 ou mais palavras que importam (uma palavra solta continua abrindo o assunto, como antes).
 * Segurança: usa só ações desta lista; o que muda algo (pausar, WhatsApp) pede confirmação; passa tudo por C.privacyKinds.
 * Depende de: flor.js (FLOR_ACTIONS, florSay, florGo, florSummary, flor), loja.js (store, ljPause), core.js.
 */
"use strict";
PeppeGuard.mod("cerebro");

const cbNorm = v => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const CB_TRIGGER = new Set("quanto quantos quantas tem tenho resta restam saldo estoque produto produtos acabou acabaram esgotou esgotaram pausar pausa pause reativar reativa voltou voltaram tirar tira da do venda vender".split(" "));
// Acha um produto (ou um grupo inteiro, ex.: uma rodada) citado na frase: "acabou a coca" → produto Coca; "pausar bingo" → grupo Bingo.
function cbFindTarget(text) {
  if (typeof store === "undefined") return null;
  const words = cbNorm(text).split(" ").filter(w => w && !CB_TRIGGER.has(w) && (w.length >= 2 || /^\d$/.test(w))).map(w => w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w), tries = [];
  if (words.length) tries.push(words.join(" ")); words.forEach(w => tries.push(w)); for (let i = 0; i + 1 < words.length; i++) tries.push(words[i] + " " + words[i + 1]);
  for (const q of tries) {                                    // 1 só achado, ou só 1 cujo nome contém a frase («rodada 2» não pega a «rodada 1»); na dúvida, não chuta
    const r = C.fuzzyFind(store.products, q, 6), inc = r.filter(p => cbNorm(p.name).includes(q));
    if (r.length === 1) return "p:" + r[0].id; if (inc.length === 1) return "p:" + inc[0].id;
  }
  const groups = [...new Set(store.products.map(p => p.group).filter(Boolean))];
  for (const q of tries) { const g = groups.find(x => cbNorm(x) === q || cbNorm(x).split(" ").includes(q) || (q.length >= 3 && cbNorm(x).startsWith(q))); if (g) return "g:" + g; }
  return null;
}
const cbList = t => { if (!t) return []; return t.startsWith("p:") ? store.products.filter(p => p.id === t.slice(2)) : store.products.filter(p => p.group === t.slice(2)); };
const cbName = t => { const l = cbList(t); return t && t.startsWith("g:") ? "grupo " + t.slice(2) : l[0] ? l[0].name : ""; };
const cbMoney = v => "R$ " + Number(v).toFixed(2).replace(".", ",");
function cbSay(text) { flor.ans = (flor.ans ? flor.ans + "\n" : "") + text; if (flor.speak) florSay(text); florRender(); }

// Ações que o cérebro pode usar: as da Florzinha (abrir, pdf, csv, zap, copiar, falar…) + estas de consulta/ajuste.
const CB_ACTIONS = (() => {
  const out = {}; for (const [k, a] of Object.entries(FLOR_ACTIONS)) out[k] = { label: a.label, params: a.params.map(p => p.k), run: a.run, sensitive: a.sensitive, mutates: !!a.sensitive };
  out.vendas = { label: "Dizer quanto vendeu", params: ["periodo"], run: async p => {
    const per = p.periodo === "tudo" ? "tudo" : "hoje", r = florSummary(per), s = r.sum;
    cbSay((per === "tudo" ? "Na festa toda" : "Hoje") + ": " + cbMoney(s.revenue) + " recebidos em " + s.n + " venda" + (s.n === 1 ? "" : "s") + (s.pending ? ", mais " + cbMoney(s.pending) + " de Pix aguardando" : "") +
      ". Pix " + cbMoney(s.byMethod.pix) + ", dinheiro " + cbMoney(s.byMethod.dinheiro) + ", cartão " + cbMoney(s.byMethod.cartao) + "."); } };
  out.faltando = { label: "Dizer o que está acabando", params: [], run: async () => {
    const low = C.storeLow(store); cbSay(low.length ? "Está acabando: " + low.slice(0, 8).map(x => x.name + " (" + x.balance + ")").join(", ") + "." : "Nada abaixo do mínimo agora."); } };
  out.saldo = { label: "Dizer o saldo de um produto", params: ["alvo"], run: async p => {
    const l = cbList(p.alvo); if (!l.length) throw new Error("Não achei esse produto."); const b = C.storeBalances(store);
    cbSay(l.slice(0, 6).map(x => x.name + ": " + b[x.id] + (x.off ? " (pausado)" : "")).join("; ") + "."); } };
  out.pausar = { label: "Pausar produto ou grupo", params: ["alvo"], mutates: true, run: async p => { const l = cbList(p.alvo); if (!l.length) throw new Error("Não achei esse produto."); ljPause(l, true); cbSay("⏸ Pausei " + cbName(p.alvo) + "."); } };
  out.reativar = { label: "Reativar produto ou grupo", params: ["alvo"], mutates: true, run: async p => { const l = cbList(p.alvo); if (!l.length) throw new Error("Não achei esse produto."); ljPause(l, false); cbSay("▶ " + cbName(p.alvo) + " voltou a vender."); } };
  out.entrada = { label: "Dar entrada no estoque", params: ["alvo", "qtd"], mutates: true, run: async p => {
    const l = cbList(p.alvo); if (l.length !== 1 || !p.alvo.startsWith("p:")) throw new Error("Preciso de um produto só."); const mv = C.storeStockIn(store, l[0].id, p.qtd, new Date()); if (!mv) throw new Error("Quantidade inválida.");
    saveStore(); emit("stock_in", { move: mv }); renderStock(); cbSay("📦 Entrada de " + p.qtd + " em " + l[0].name + ". Saldo: " + C.storeBalances(store)[l[0].id] + "."); } };
  out.contagem = { label: "Registrar contagem do estoque", params: ["alvo", "qtd"], mutates: true, run: async p => {
    const l = cbList(p.alvo); if (l.length !== 1 || !p.alvo.startsWith("p:")) throw new Error("Preciso de um produto só."); const rc = C.storeCount(store, l[0].id, p.qtd, new Date()); if (rc === null) throw new Error("Quantidade inválida.");
    saveStore(); if (rc.move) emit("stock_count", { move: rc.move }); renderStock(); cbSay("🔢 Contagem de " + l[0].name + ": " + p.qtd + (rc.d ? " (diferença " + (rc.d > 0 ? "+" : "") + rc.d + ")" : " (sem diferença)") + "."); } };
  return out;
})();

/* Caderno: frases que a florzinha NÃO entendeu (só neste aparelho, sem dado pessoal) e lições ensinadas pela própria pessoa. */
const CB_MISS = "peppe-flor-miss", CB_LEARN = "peppe-flor-learn";
function cbMiss(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 120); if (t.length < 4 || C.privacyKinds(t).length) return;
  const l = jget(CB_MISS, []), x = l.find(m => m.t.toLowerCase() === t.toLowerCase()); if (x) x.n++; else l.unshift({ t, n: 1, ts: new Date().toISOString() });
  jset(CB_MISS, l.slice(0, 50));
}
function cbTeach(id, text) {
  if (!cerebro.learn(id, text)) return false;
  const t = String(text).replace(/\s+/g, " ").trim().slice(0, 120), l = jget(CB_LEARN, []).filter(x => !(x.id === id && x.t === t)); l.unshift({ id, t }); jset(CB_LEARN, l.slice(0, 100));
  jset(CB_MISS, jget(CB_MISS, []).filter(m => m.t.toLowerCase() !== t.toLowerCase())); return true;
}
function cbCaderno() {
  const data = { app: "Leitor QR - Peppe", gerado: new Date().toISOString(), naoEntendi: jget(CB_MISS, []), ensinadas: jget(CB_LEARN, []), habilidades: [...cerebro.skills.values()].map(s => ({ id: s.id, nome: s.name, exemplos: cerebro.examples(s.id) })) };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "caderno-da-florzinha-" + stamp() + ".json");
}
const cerebro = FlorCerebro.create({
  actions: CB_ACTIONS, privacy: C.privacyKinds, context: () => florCtx(),
  say: async m => cbSay(m), ask: async q => { const r = await uiPrompt(q); return r == null ? "cancelar" : r; },
  onMiss: t => cbMiss(t), confirm: m => uiConfirm(m), fallback: "Não entendi. Tente outras palavras (ex.: «quanto vendi hoje», «acabou a coca», «o que está acabando»).",
});
const alvoSlot = (ask) => ({ k: "alvo", ask, resolve: txt => cbFindTarget(txt) });
const prodSlot = ask => ({ k: "alvo", ask, resolve: txt => { const t = cbFindTarget(txt); return t && t.startsWith("p:") ? t : null; } });
const qtdSlot = ask => ({ k: "qtd", ask, resolve: txt => { const m = String(txt).match(/\b(\d{1,4})\b/); return m && Number(m[1]) > 0 ? m[1] : null; }, validate: v => /^\d{1,4}$/.test(String(v)) && Number(v) > 0 });
cerebro.skill({ id: "quanto-vendi", name: "Quanto vendi", examples: ["quanto vendi hoje", "quanto entrou de dinheiro", "total das vendas", "quanto faturei", "como estao as vendas"], slots: [{ k: "periodo", def: "hoje", options: { tudo: ["tudo", "festa toda", "festa inteira", "sempre"] } }], steps: [{ a: "vendas", p: { periodo: "$periodo" } }] });
cerebro.skill({ id: "acabando", name: "O que está acabando", examples: ["o que esta acabando", "o que falta repor", "estoque baixo", "o que precisa comprar"], steps: [{ a: "faltando", p: {} }] });
cerebro.skill({ id: "saldo", name: "Quanto tem de um produto", examples: ["quanto tem de coca", "quantos restam do produto", "saldo do produto", "quanto sobrou de"], slots: [alvoSlot("De qual produto?")], steps: [{ a: "saldo", p: { alvo: "$alvo" } }] });
cerebro.skill({ id: "pausar", name: "Pausar (esgotou)", examples: ["acabou a coca", "esgotou o produto", "pausar a rodada", "pausar produto", "tirar da venda"], slots: [alvoSlot("Qual produto ou grupo (rodada)?")], sensitive: s => "Pausar «" + cbName(s.alvo) + "»? Ele sai da venda (o estoque e o histórico continuam).", steps: [{ a: "pausar", p: { alvo: "$alvo" } }] });
cerebro.skill({ id: "reativar", name: "Reativar", examples: ["voltou a coca", "reativar produto", "reativar a rodada", "voltar a vender"], slots: [alvoSlot("Qual produto ou grupo (rodada)?")], sensitive: s => "Reativar «" + cbName(s.alvo) + "»? Ele volta a aparecer na venda.", steps: [{ a: "reativar", p: { alvo: "$alvo" } }] });
cerebro.skill({ id: "entrada", name: "Dar entrada no estoque", examples: ["entrou 24 coca", "chegou 24 de coca", "dar entrada de 24 coca", "recebi 24 coca", "chegaram 24 do produto"], slots: [prodSlot("De qual produto?"), qtdSlot("Quantas unidades chegaram?")],
  sensitive: s => "Dar entrada de " + s.qtd + " em «" + cbName(s.alvo) + "»? (soma ao estoque)", steps: [{ a: "entrada", p: { alvo: "$alvo", qtd: "$qtd" } }] });
cerebro.skill({ id: "contagem", name: "Registrar contagem", examples: ["contei 18 coca", "tem 18 de coca na prateleira", "contagem de 18 coca", "sobraram 18 coca"], slots: [prodSlot("De qual produto?"), qtdSlot("Quantas unidades você contou?")],
  sensitive: s => "Registrar que existem " + s.qtd + " de «" + cbName(s.alvo) + "» agora? (o saldo passa a ser esse; a diferença fica registrada)", steps: [{ a: "contagem", p: { alvo: "$alvo", qtd: "$qtd" } }] });
cerebro.skill({ id: "fechar-caixa", name: "Fechar o caixa", examples: ["fechar o caixa", "encerrar o dia", "fim do dia resumo pdf", "gerar pdf do resumo"], steps: [{ a: "abrir", p: { tela: "resumo" } }, { a: "pdf", p: { periodo: "hoje" } }] });
cerebro.skill({ id: "baixar-csv", name: "Baixar as vendas (planilha)", examples: ["baixar as vendas", "exportar vendas planilha", "gerar csv das vendas"], steps: [{ a: "csv", p: {} }] });
cerebro.skill({ id: "zap-resumo", name: "Resumo no WhatsApp", examples: ["mandar resumo no whatsapp", "enviar o resumo pelo zap"], sensitive: "Vou abrir o WhatsApp com o resumo (você revisa e toca em enviar). Pode continuar?", steps: [{ a: "zap", p: { fone: "", periodo: "hoje" } }] });
for (const [key, label] of FLOR_SCREENS) {
  if (key === "painel") continue;
  cerebro.skill({ id: "abrir-" + key, name: "Abrir " + label, examples: ["abrir " + label.toLowerCase(), "ir para " + label.toLowerCase(), "abrir a tela de " + label.toLowerCase()], steps: [{ a: "abrir", p: { tela: key } }] });
}

jget(CB_LEARN, []).forEach(x => { try { cerebro.learn(x.id, x.t); } catch { /* lição de habilidade que não existe mais */ } });
// Frase de verdade: 2+ palavras que importam, ou 3+ palavras (ex.: «o que está acabando»). Uma palavra só continua abrindo o assunto.
const cbWorthy = text => cerebro.significant(text).length >= 2 || String(text || "").trim().split(/\s+/).length >= 3;
// Chamado pela florzinha: devolve true se o cérebro tratou a frase.
async function florBrain(text) {
  if (!cbWorthy(text) || (!cerebro.rank(text).length && !cerebro.negada(text))) return false;
  flor.ans = ""; await cerebro.handle(text); florRender(); return true;
}
