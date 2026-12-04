/* Leitor QR - Peppe · js/flor.js
 * Florzinha: ajudante flutuante que ENSINA passo a passo (destaca o campo, abre a tela, lê em voz alta) e EXECUTA ações/fluxos que a pessoa ensina
 * (abrir tela, PDF/CSV do resumo, WhatsApp com prévia, link, consulta de produto). Não é IA externa: tudo roda no aparelho. O que sai passa por C.privacyKinds/lookupQuery/safeLink.
 * Voz: a mesma escolha do app (prefere Thalita, depois Francisca, depois qualquer voz pt-BR). Textos só em português (o navegador traduz).
 * Depende de: base.js (el, $, go, synth, pickVoice, jget/jset), core.js, loja.js (lojaTab). Script clássico: escopo global compartilhado.
 */
"use strict";
PeppeGuard.mod("flor");

const FLOR_OPEN = { vender: ["voce", "sell"], produtos: ["voce", "prod"], estoque: ["voce", "stock"], resumo: ["voce", "sum"], conferir: ["voce", "conf"], contas: ["voce", "contas"], resultado: ["voce", "dre"], rapido: ["voce", "quick"], pix: ["pix"], ler: ["read"], ajustes: ["settings"] };
const FLOR_TOPICS = [
  { id: "vender", title: "Vender no balcão (carrinho)", kw: "venda vender carrinho caixa cobrar cliente finalizar balcao pagamento", ctx: ["voce:sell"], open: "vender", steps: [
    { t: "Abra Você e toque em Vender.", open: "vender" },
    { t: "Digite o nome do produto (ou bipe o código) na busca e tecle Enter. Também pode tocar no produto: cada toque soma 1.", sel: "#ljSearch" },
    { t: "Confira o carrinho e o total.", sel: "#lojaCart" },
    { t: "Escolha a forma de pagamento: Pix (QR), dinheiro ou cartão.", sel: "#lojaMethod" },
    { t: "Toque em Finalizar venda. No Pix aparece o QR para o cliente pagar; a venda só conta como recebida quando o Pix é confirmado.", sel: "#lojaFinish" },
    { t: "No cartão, a venda fica registrada aqui e o valor é passado na maquininha. Depois a conferência compara os dois." }] },
  { id: "produto", title: "Cadastrar um produto", kw: "cadastrar produto novo preco codigo barras apelido grupo minimo item", ctx: ["voce:prod"], open: "produtos", steps: [
    { t: "Abra Você e toque em Produtos.", open: "produtos" },
    { t: "Escreva o nome e o preço.", sel: "#ljName" },
    { t: "Se quiser, informe grupo, estoque mínimo, código de barras e apelidos. Os apelidos entram na busca: com o apelido coca, aparece o Refrigerante.", sel: "#ljCode" },
    { t: "Marque botão rápido se quiser que um toque gere o Pix e baixe 1 do estoque.", sel: "#ljQuick" },
    { t: "Toque em Cadastrar produto.", sel: "#ljAdd" }] },
  { id: "estoque", title: "Dar entrada e contar o estoque", kw: "estoque entrada contagem saldo chegou mercadoria inventario contar bipar", ctx: ["voce:stock"], open: "estoque", steps: [
    { t: "Abra Você e toque em Estoque.", open: "estoque" },
    { t: "Para dar entrada de 1 unidade: digite o nome ou bipe o código na busca e tecle Enter.", sel: "#ljStockSearch" },
    { t: "Em cada produto, informe a quantidade e use Entrada quando chegou mais, ou Contagem para dizer quanto realmente tem agora. A diferença da contagem fica registrada." },
    { t: "O saldo é: entradas e contagens menos vendas. Produto abaixo do mínimo aparece em destaque no Resumo." }] },
  { id: "rapido", title: "Botão rápido (Pix em um toque)", kw: "botao rapido atalho pix um toque combo", ctx: ["voce:quick"], open: "rapido", steps: [
    { t: "Em Produtos, marque o produto como botão rápido (a estrelinha ⚡ na lista ou a caixa ao cadastrar).", open: "produtos", sel: "#ljQuick" },
    { t: "Volte em Rápido: o produto aparece como botão.", open: "rapido" },
    { t: "Um toque gera o QR do Pix com o preço e já baixa 1 unidade do estoque. Antes, o perfil Pix precisa estar preenchido na aba Pix." }] },
  { id: "estorno", title: "Desfazer (estornar) uma venda", kw: "estorno desfazer cancelar venda errada voltar estoque", ctx: ["voce:sum"], open: "resumo", steps: [
    { t: "Abra Você e toque em Resumo.", open: "resumo" },
    { t: "Nas últimas vendas, ache a venda errada e toque em Desfazer. O estoque volta.", sel: "#ljRecent" },
    { t: "Quando o app está conectado ao servidor da festa, o administrador vê o estorno no painel, com quem fez e a hora. Isso é só um aviso, não uma acusação." }] },
  { id: "conferir", title: "Conferir com a maquininha e o dinheiro", kw: "conferir conferencia maquininha extrato relatorio dinheiro diferenca sobra falta", ctx: ["voce:conf"], open: "conferir", steps: [
    { t: "Abra Você e toque em Conferir.", open: "conferir" },
    { t: "Carregue o relatório da maquininha (arquivo CSV ou TSV que ela exporta).", sel: "#cfMachineBtn" },
    { t: "Se quiser, carregue também o extrato do banco para conferir os Pix.", sel: "#cfStmtBtn" },
    { t: "Conte o dinheiro da gaveta e digite o valor.", sel: "#cfCash" },
    { t: "O resultado mostra, para cartão, Pix e dinheiro, se está tudo certo, se sobrou ou se faltou. Quando há diferença, ele só aponta onde olhar." }] },
  { id: "pix", title: "Gerar uma cobrança Pix", kw: "pix cobranca qr chave valor gerar receber", ctx: ["page:pix"], open: "pix", steps: [
    { t: "Abra a aba Pix.", open: "pix" },
    { t: "Na primeira vez, preencha a chave Pix e o nome de quem recebe.", sel: "#pixKey" },
    { t: "Informe o valor e toque em gerar. O QR aparece para o cliente pagar.", sel: "#makePix" },
    { t: "Confira sempre o nome do recebedor na tela do banco do cliente antes de ele confirmar." }] },
  { id: "ler", title: "Ler um QR Code, código de barras ou boleto", kw: "ler qr codigo barras boleto camera escanear leitura", ctx: ["page:read"], open: "ler", steps: [
    { t: "Abra a aba Ler códigos.", open: "ler" },
    { t: "Aponte a câmera para o código, ou escolha uma imagem da galeria." },
    { t: "O app mostra o conteúdo e o que dá para fazer com ele. Links só abrem quando você manda." }] },
  { id: "offline", title: "O que acontece sem internet", kw: "offline internet caiu sem conexao fila sincronizar pendente", ctx: [], steps: [
    { t: "O app continua funcionando: vender, cadastrar e contar estoque não dependem de internet." },
    { t: "Conectado ao servidor da festa, o que você faz fica numa fila neste aparelho e a faixa de cima mostra quantos itens estão pendentes." },
    { t: "Quando a internet volta, tudo é enviado sozinho, sem duplicar. Não limpe os dados do navegador enquanto houver pendente." },
    { t: "Gerar um QR de Pix funciona sem internet, mas confirmar que o Pix caiu depende do banco." }] },
  { id: "entrar", title: "Entrar no servidor da festa", kw: "entrar login senha usuario setor servidor trocar senha acesso", ctx: [], steps: [
    { t: "Abra o endereço da festa que o administrador passou e entre com seu usuário e a senha provisória." },
    { t: "No primeiro acesso o app obriga a trocar a senha. Escolha uma que só você saiba." },
    { t: "Você enxerga só o seu setor. O administrador enxerga todos." },
    { t: "Para sair, use o botão Sair na faixa de cima, principalmente em aparelho emprestado." }] },
  { id: "dre", title: "Resultado: quanto sobrou (DRE gerencial)", kw: "resultado dre lucro margem custo despesa sobrou ganhei perdi competencia caixa imposto", ctx: ["voce:dre"], open: "resultado", steps: [
    { t: "Abra Você e toque em 📊 Resultado.", open: "resultado" },
    { t: "Escolha o mês. A tabela mostra a Competência (o que pertence ao mês) e o Caixa (o que entrou e saiu de verdade), mais o mês anterior para comparar.", sel: "#dreTab" },
    { t: "Para o lucro ser real, preencha o custo dos produtos (Produtos › 💲) e lance as contas em Contas, cada uma na sua categoria." },
    { t: "O imposto é só uma estimativa que você informa; a carga tributária real deve ser confirmada com o contador.", sel: "#dreImp" } ] },
  { id: "contas", title: "Contas a pagar e fluxo de caixa", kw: "contas pagar receber vencimento boleto fluxo caixa saldo despesa dinheiro suficiente falta plano", ctx: ["voce:contas"], open: "contas", steps: [
    { t: "Abra Você e toque em Contas.", open: "contas" },
    { t: "Toque em Informar saldo e digite quanto você tem hoje disponível (banco + gaveta). Atualize de vez em quando.", sel: "#ctSaldoBtn" },
    { t: "Mais rápido: em Ler códigos, leia o boleto ou o Pix do fornecedor e toque em ➕ Criar conta a pagar; o app já traz valor e vencimento. Notas fiscais (XML) com parcelas também viram contas." },
    { t: "Em Nova conta, lance o que vai pagar (aluguel, luz, fornecedor) e o que vai receber, com o vencimento. Marque «Todo mês» nas contas fixas.", sel: "#ctDesc" },
    { t: "O aviso no topo diz se o caixa aguenta os vencimentos ou quanto vai faltar e em que dia. O Plano B sugere o que dá para negociar. É uma previsão, não uma garantia.", sel: "#ctRes" },
    { t: "Quando pagar ou receber, toque em Paguei ou Recebi; o app pergunta se desconta do saldo." }] },
  { id: "autoteste", title: "Testar este celular antes da festa (Autoteste)", kw: "autoteste teste celular aparelho relogio internet voz camera velocidade comprovante diagnostico campo", ctx: [], open: "ajustes", steps: [
    { t: "Abra Ajustes e procure Autoteste do aparelho.", open: "ajustes", sel: "#selftestBox" },
    { t: "Toque em Rodar autoteste. Ele confere internet, servidor da festa, relógio, armazenamento, voz e câmera.", sel: "#stRun" },
    { t: "Toque em Testar leitura de comprovante para medir quanto o leitor demora neste celular e se acerta o valor. Demora alguns segundos.", sel: "#stOcr" },
    { t: "Erros precisam ser resolvidos antes da festa; avisos você lê e decide. Toque em Copiar relatório para mandar o resultado.", sel: "#stCopy" }] },
  { id: "painel", title: "Painel do administrador", kw: "painel administrador alertas tempo real setores atividade csv ao vivo", admin: true, ctx: [], steps: [
    { t: "O painel abre sozinho quando o administrador entra. Depois, use o botão 📊 Painel na faixa de cima.", sel: "#admOpen", open: "painel" },
    { t: "Os cartões mostram recebido, Pix aguardando, vendas, itens, estornos e alertas do período. Troque entre Hoje e Tudo.", sel: "#admPeriod" },
    { t: "Os alertas apontam estorno, contagem a menos, Pix sem confirmação, estoque baixo e vendas além do saldo. Servem para você ir olhar, não para acusar.", sel: "#admAlerts" },
    { t: "O botão de CSV baixa as vendas de todos os setores.", sel: "#admCsv" }] },
  { id: "equipe", title: "Cadastrar setores e usuários", kw: "usuario setor cadastrar equipe senha provisoria desativar administrador pessoa", admin: true, ctx: [], open: "ajustes", steps: [
    { t: "Abra Ajustes e procure o bloco Festa: setores e usuários.", open: "ajustes", sel: "#teamBox" },
    { t: "Primeiro crie os setores (por exemplo Bingo, Pastel, Cozinha).", sel: "#tmSecName" },
    { t: "Depois crie cada pessoa: login, nome, senha provisória e o setor dela.", sel: "#tmUName" },
    { t: "Para tirar alguém, use Desativar. A pessoa é desconectada na hora e o histórico fica guardado." }] },
  { id: "conf-setor", title: "Conferência por setor (maquininhas)", kw: "conferencia setor maquininha terminal barraca diferenca ligar", admin: true, ctx: [], steps: [
    { t: "No painel do administrador, vá em Conferência por setor.", open: "painel", sel: "#admMachineBtn" },
    { t: "Carregue o relatório da maquininha. O app sugere o setor quando o nome aparece no terminal.", sel: "#admMachineBtn" },
    { t: "Confirme ou ajuste cada terminal na lista. Terminal sem setor fica separado e não é distribuído.", sel: "#admMap" },
    { t: "Digite o dinheiro contado de cada setor e veja ok, sobra ou falta." }] },
  { id: "backup", title: "Cópia de segurança do servidor", kw: "backup copia seguranca restaurar banco dados perda computador", admin: true, ctx: [], steps: [
    { t: "O servidor faz uma cópia do banco a cada 30 minutos e guarda as 10 últimas, na pasta de backups dele." },
    { t: "Se o arquivo do banco estragar, ele volta sozinho da última cópia boa." },
    { t: "Mesmo assim, copie a pasta de backups para um pen drive ou nuvem de vez em quando: se o computador quebrar, as cópias que estão nele vão junto." }] },
];

const flor = { view: "home", open: false, topic: null, step: 0, speaking: false, hiTimer: 0, speak: jget("peppe-flor-speak", true), hide: jget("peppe-flor-off", false) };
const florIsAdmin = () => typeof adm !== "undefined" && adm.on;
const florTopics = () => FLOR_TOPICS.filter(x => !x.admin || florIsAdmin());

function florCtx() {
  const pg = document.querySelector(".page:not(.hidden)"), page = pg ? pg.id.replace("page-", "") : "";
  if (page === "voce") { const m = { voceQuick: "quick", lojaSell: "sell", lojaProd: "prod", lojaStock: "stock", lojaSum: "sum", lojaConf: "conf", lojaContas: "contas", lojaDre: "dre" }; for (const k in m) { const n = $(k); if (n && !n.classList.contains("hidden")) return ["voce:" + m[k], "page:voce"]; } return ["page:voce"]; }
  return ["page:" + page];
}
async function florGo(key) {
  if (key === "painel") { if (typeof admShow === "function" && florIsAdmin()) admShow(true); return; }
  const o = FLOR_OPEN[key]; if (!o) return;
  if (typeof admShow === "function" && florIsAdmin()) admShow(false);
  await go(o[0]); if (o[1] && typeof lojaTab === "function") lojaTab(o[1]);
}
function florHi(sel) {
  document.querySelectorAll(".flor-hi").forEach(n => n.classList.remove("flor-hi")); clearTimeout(flor.hiTimer); if (!sel) return;
  const n = document.querySelector(sel); if (!n || n.closest(".hidden")) return;
  n.classList.add("flor-hi"); try { n.scrollIntoView({ block: "start", behavior: "smooth" }); } catch { /* */ }
  flor.hiTimer = setTimeout(() => n.classList.remove("flor-hi"), 6000);
}
// Fala sempre que a pessoa toca em "ler" (ignora o interruptor geral de voz, porque foi um pedido direto)
function florSay(text) {
  if (!synth || !text) return false;
  try {
    synth.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = LANGTAG[lang]; const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = Number(settings.rate) || 1; u.onend = u.onerror = () => { flor.speaking = false; florRender(); }; flor.speaking = true; setTimeout(() => { try { synth.speak(u); } catch { /* */ } }, 60); return true;
  } catch { return false; }
}
function florStop() { if (synth) { try { synth.cancel(); } catch { /* */ } } flor.speaking = false; }
const florTopicText = tp => tp.title + ". " + tp.steps.map((s, i) => "Passo " + (i + 1) + ". " + s.t).join(" ");

/* ---------- Ações e fluxos (versão 2) ---------- */
const FLOR_SCREENS = [["vender", "Vender"], ["produtos", "Produtos"], ["estoque", "Estoque"], ["resumo", "Resumo"], ["conferir", "Conferir"], ["contas", "Contas"], ["resultado", "Resultado (DRE)"], ["rapido", "Rápido"], ["pix", "Pix"], ["ler", "Ler códigos"], ["ajustes", "Ajustes"], ["painel", "Painel do administrador"]];
const FLOR_PER = [["hoje", "Hoje"], ["tudo", "Tudo"]];
const florRange = per => { const n = new Date(); return per === "tudo" ? [null, null] : [new Date(n.getFullYear(), n.getMonth(), n.getDate()), new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999)]; };
function florSummary(per) {
  const [from, to] = florRange(per), sum = C.storeSummary(store, from, to, ljReceived()), low = C.storeLow(store);
  return { sum, low, title: "Festa · " + (per === "tudo" ? "tudo" : "hoje") + " · " + new Date().toLocaleDateString(LANGTAG[lang]) };
}
const FLOR_ACTIONS = {
  abrir: { label: "Abrir uma tela", params: [{ k: "tela", label: "Tela", opts: FLOR_SCREENS }], run: async p => { if (p.tela === "painel" && !florIsAdmin()) throw new Error("O painel só abre para o administrador."); await florGo(p.tela); } },
  falar: { label: "Falar um texto em voz alta", params: [{ k: "texto", label: "Texto", ph: "O que ela deve dizer" }], run: async p => { if (!florSay(p.texto)) throw new Error("Este aparelho não tem voz."); } },
  csv: { label: "Baixar as vendas (CSV)", params: [], run: async () => { lojaCsv(); } },
  pdf: { label: "Gerar PDF do resumo", params: [{ k: "periodo", label: "Período", opts: FLOR_PER }], run: async p => { const r = florSummary(p.periodo); await savePdf(C.storeReportSpec({ title: r.title, sum: r.sum, low: r.low, when: new Date().toLocaleString(LANGTAG[lang]), footer: "Leitor QR - Peppe v" + APP_VERSION }), "resumo-festa-" + stamp() + ".pdf"); } },
  zap: { label: "Preparar o resumo no WhatsApp", sensitive: "abre o WhatsApp com o resumo (você revisa e toca em enviar)", params: [{ k: "fone", label: "Telefone (opcional)", ph: "DDD + número" }, { k: "periodo", label: "Período", opts: FLOR_PER }], run: async p => {
    const r = florSummary(p.periodo), text = C.storeSummaryText(r.sum, r.low, r.title); if (C.privacyKinds(text).length) throw new Error("O texto tem dado pessoal; não preparei.");
    if (typeof showWaPreview !== "function") throw new Error("Prévia do WhatsApp indisponível."); showWaPreview({ phone: p.fone || "", who: "", text }); } },
  link: { label: "Abrir um link", sensitive: "abre um site em outra aba", params: [{ k: "url", label: "Endereço (https://…)", ph: "https://" }], run: async p => {
    const s = C.safeLink(p.url); if (!s.ok) throw new Error(s.why === "privado" ? "O link tem " + s.kinds.join(", ") + "; não abri." : "Só abro links https válidos."); if (!openUrl(s.url)) throw new Error("O navegador bloqueou a nova aba."); } },
  copiar: { label: "Copiar o resumo", params: [{ k: "periodo", label: "Período", opts: FLOR_PER }], run: async p => { const r = florSummary(p.periodo); copyText(C.storeSummaryText(r.sum, r.low, r.title), "Resumo copiado."); } },
};
const FLOR_BUILTIN = [
  { id: "b-fechar", name: "Fechar o caixa (abrir resumo e gerar PDF)", phrases: "fechar caixa fim do dia encerrar festa resumo pdf", builtin: true, steps: [{ a: "abrir", p: { tela: "resumo" } }, { a: "pdf", p: { periodo: "hoje" } }] },
  { id: "b-zap", name: "Mandar o resumo no WhatsApp", phrases: "mandar enviar resumo zap whatsapp wpp", builtin: true, steps: [{ a: "zap", p: { fone: "", periodo: "hoje" } }] },
  { id: "b-csv", name: "Baixar as vendas (planilha CSV)", phrases: "baixar vendas planilha csv excel exportar", builtin: true, steps: [{ a: "csv", p: {} }] },
];
const florFlows = () => FLOR_BUILTIN.concat(C.cleanFlows(jget("peppe-flor-flows", [])));
const florSaveFlows = list => jset("peppe-flor-flows", C.cleanFlows(list));
const florUserFlows = () => C.cleanFlows(jget("peppe-flor-flows", []));
function florStepText(s) {
  const a = FLOR_ACTIONS[s.a]; if (!a) return s.a;
  const bits = a.params.map(pm => { const v = (s.p || {})[pm.k]; if (!v) return ""; const o = pm.opts && pm.opts.find(x => x[0] === v); return o ? o[1] : v; }).filter(Boolean);
  return a.label + (bits.length ? ": " + bits.join(" · ") : "");
}
async function florRunFlow(fl) {
  const sens = fl.steps.filter(s => FLOR_ACTIONS[s.a] && FLOR_ACTIONS[s.a].sensitive).map(s => FLOR_ACTIONS[s.a].label + " (" + FLOR_ACTIONS[s.a].sensitive + ")");
  if (sens.length && !(await uiConfirm("Esta ação vai: " + sens.join("; ") + ". Pode continuar?"))) return false;
  for (const s of fl.steps) { try { await FLOR_ACTIONS[s.a].run(s.p || {}); } catch (e) { toast("Parei em «" + florStepText(s) + "»: " + (e && e.message || "erro")); return false; } }
  toast("Pronto: " + fl.name); return true;
}
// Consulta de produto: só o código de barras válido (ou o nome) sai do aparelho, e só para o endereço permitido
async function florLookup(raw) {
  const lq = C.lookupQuery(raw);
  if (!lq.ok) return { err: lq.why === "privado" ? "Isso parece " + lq.kinds.join(", ") + ". Por segurança não consultei nada." : lq.why === "codigo_invalido" ? "Esse código de barras não é válido. Confira os números." : "Digite um código de barras ou pelo menos 3 letras do nome." };
  const url = C.lookupUrl(lq); if (!C.LOOKUP_HOSTS.includes(new URL(url).hostname)) return { err: "Endereço não permitido." };
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(url, { signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" }); if (!r.ok) throw new Error("http"); return { items: C.lookupParse(await r.json()), sent: lq.value }; }
  catch { return { err: "Não consegui consultar agora (sem internet ou serviço fora do ar)." }; } finally { clearTimeout(tm); }
}

function florFind(q) {
  const list = florTopics(), flows = florFlows(), map = list.map(x => ({ name: x.title, alias: x.kw, group: "", code: "", id: x.id, kind: "t" })).concat(flows.map(x => ({ name: x.name, alias: x.phrases, group: "", code: "", id: x.id, kind: "f" })));
  return C.fuzzyFind(map, q, 7).map(m => m.kind === "t" ? list.find(x => x.id === m.id) : Object.assign({ isFlow: true }, flows.find(x => x.id === m.id)));
}
function florSetStep(i) {
  const tp = flor.topic; if (!tp) return; flor.step = Math.max(0, Math.min(tp.steps.length - 1, i)); const s = tp.steps[flor.step];
  florRender(); Promise.resolve(s.open ? florGo(s.open) : null).then(() => florHi(s.sel)); if (flor.speak) florSay(s.t); else florStop();
}
function florShow(on) {
  flor.open = on; $("florPanel").classList.toggle("hidden", !on); $("florFab").setAttribute("aria-expanded", String(on)); if (on) { florRender(); setTimeout(() => $("florQ").focus(), 50); } else { florStop(); florHi(""); }
}
function florOpenItem(x) { florStop(); if (x.isFlow) { flor.view = "flow"; flor.flow = x; } else { flor.view = "topic"; flor.topic = x; flor.step = 0; flor.started = false; } florRender(); }
function florHome() { flor.ans = ""; florStop(); florHi(""); flor.view = "home"; flor.topic = null; flor.flow = null; flor.draft = null; flor.started = false; florRender(); }
function florRender() {
  const body = $("florBody"); if (!body) return; body.replaceChildren(); const v = flor.view || "home";
  $("florBack").classList.toggle("hidden", v === "home"); $("florQ").classList.toggle("hidden", v !== "home");
  $("florPanel").classList.toggle("chat", v === "chat"); $("florMax").classList.toggle("hidden", v !== "chat"); $("florClean").classList.toggle("hidden", v !== "chat");
  const btn = (text, fn, cls) => el("button", { type: "button", class: "small " + (cls || ""), text, onclick: fn });
  if (v === "chat") { if (typeof cvRender === "function") cvRender(); return; }
  if (v === "home") {
    const q = $("florQ").value.trim(), item = x => el("button", { class: "flor-item", type: "button", onclick: () => florOpenItem(x) }, el("b", { text: (x.isFlow ? "▶ " : "") + (x.title || x.name) }));
    if (flor.ans) body.append(el("p", { class: "flor-ans", role: "status", text: flor.ans }));
    if (q && typeof cbWorthy === "function" && cbWorthy(q)) { const cb = cerebro.rank(q).slice(0, 2); cb.forEach(x => body.append(el("button", { class: "flor-item", type: "button", onclick: () => florBrain(q) }, el("b", { text: "⚡ Fazer: " + x.skill.name })))); }
    if (q) { const r = florFind(q); body.append(...(r.length ? r.map(item) : [el("p", { class: "hint", text: "Não achei esse assunto. Tente: vender, estoque, estorno, maquininha, Pix, resumo, ou ensine uma ação nova." })]));
      if (!r.length && flor.teach === q && typeof cerebro !== "undefined") {   // não entendeu: deixa a pessoa ensinar (vale só neste aparelho)
        body.append(el("h4", { text: "Ensinar: o que você queria?" }), ...[...cerebro.skills.values()].map(sk => el("button", { class: "flor-item", type: "button", onclick: async () => { cbTeach(sk.id, q); flor.teach = ""; toast("Aprendi: «" + q + "» = " + sk.name); await florBrain(q); } }, el("span", { text: sk.name }))));
      } return; }
    if (typeof cvAbrir === "function") body.append(el("button", { class: "flor-item flor-chat", type: "button", onclick: cvAbrir }, el("b", { text: "💬 Conversar com a florzinha" }), el("span", { class: "hint", text: " pergunte como se faz" })));
    const ctx = florCtx(), here = florTopics().filter(x => x.ctx.some(c => ctx.includes(c)));
    if (here.length) body.append(el("h4", { text: "Para esta tela" }), ...here.map(item));
    body.append(el("h4", { text: "Ações" }), ...florFlows().map(x => item(Object.assign({ isFlow: true }, x))));
    body.append(el("div", { class: "actions" }, btn("➕ Ensinar uma ação", () => { flor.view = "edit"; flor.draft = { id: "f" + Date.now().toString(36), name: "", phrases: "", steps: [], isNew: true }; florRender(); }), btn("🔎 Consultar produto", () => { flor.view = "lookup"; flor.lk = null; florRender(); })));
    body.append(el("h4", { text: "Assuntos" }), ...florTopics().filter(x => !here.includes(x)).map(item));
    if (typeof cbCaderno === "function" && (jget("peppe-flor-miss", []).length || jget("peppe-flor-learn", []).length)) body.append(el("div", { class: "actions" }, btn("📓 Baixar caderno de frases", cbCaderno)), el("p", { class: "hint", text: "Frases que a florzinha não entendeu e o que você ensinou. Mande o arquivo para evoluirmos as regras." }));
    return;
  }
  if (v === "flow") {
    const f = flor.flow; body.append(el("h4", { text: f.name }), el("ol", { class: "flor-steps" }, ...f.steps.map(s => el("li", { text: florStepText(s) }))));
    body.append(el("div", { class: "actions" }, btn("▶ Executar", async () => { await florRunFlow(f); }, "primary"), ...(f.builtin ? [] : [btn("✏️ Editar", () => { flor.view = "edit"; flor.draft = JSON.parse(JSON.stringify(f)); florRender(); }), btn("🗑 Apagar", async () => { if (!(await uiConfirm("Apagar «" + f.name + "»?", { danger: true, ok: "Apagar" }))) return; florSaveFlows(florUserFlows().filter(x => x.id !== f.id)); florHome(); })])));
    body.append(el("p", { class: "hint", text: "Os passos rodam em ordem e param se algum falhar. Passos que abrem WhatsApp ou sites sempre pedem sua confirmação." })); return;
  }
  if (v === "edit") {
    const d = flor.draft, nameI = el("input", { type: "text", maxlength: "40", placeholder: "Nome (ex.: Fechar o caixa)", "aria-label": "Nome da ação", value: d.name, oninput: () => { d.name = nameI.value; } }),
      phrI = el("input", { type: "text", maxlength: "120", placeholder: "Como você chama (ex.: fechar caixa, fim do dia)", "aria-label": "Frases para achar a ação", value: d.phrases, oninput: () => { d.phrases = phrI.value; } });
    body.append(el("h4", { text: d.isNew ? "Ensinar uma ação" : "Editar ação" }), nameI, phrI, el("h4", { text: "Passos" }));
    if (!d.steps.length) body.append(el("p", { class: "hint", text: "Adicione os passos abaixo, na ordem em que devem acontecer." }));
    d.steps.forEach((s, i) => body.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: (i + 1) + ". " + florStepText(s) }),
      btn("↑", () => { if (i) { [d.steps[i - 1], d.steps[i]] = [d.steps[i], d.steps[i - 1]]; florRender(); } }), btn("↓", () => { if (i < d.steps.length - 1) { [d.steps[i + 1], d.steps[i]] = [d.steps[i], d.steps[i + 1]]; florRender(); } }), btn("✕", () => { d.steps.splice(i, 1); florRender(); }))));
    const act = el("select", { id: "florAct", "aria-label": "Tipo de passo" }, ...Object.entries(FLOR_ACTIONS).filter(([k]) => k !== "abrir" || true).map(([k, a]) => el("option", { value: k, text: a.label }))), pbox = el("div"), vals = {};
    const drawParams = () => { pbox.replaceChildren(); const a = FLOR_ACTIONS[act.value]; a.params.forEach(pm => { vals[pm.k] = pm.opts ? pm.opts[0][0] : ""; const inp = pm.opts ? el("select", { "aria-label": pm.label, onchange: () => { vals[pm.k] = inp.value; } }, ...pm.opts.map(o => el("option", { value: o[0], text: o[1] }))) : el("input", { type: "text", maxlength: "200", placeholder: pm.ph || pm.label, "aria-label": pm.label, oninput: () => { vals[pm.k] = inp.value; } }); pbox.append(inp); }); };
    act.onchange = drawParams; drawParams();
    body.append(act, pbox, el("div", { class: "actions" }, btn("＋ Adicionar passo", () => { if (d.steps.length >= 12) { toast("No máximo 12 passos."); return; } d.steps.push({ a: act.value, p: Object.assign({}, vals) }); florRender(); }),
      btn("💾 Salvar", () => { const nm = d.name.replace(/\s+/g, " ").trim(); if (!nm) { toast("Dê um nome à ação."); return; } if (!d.steps.length) { toast("Adicione pelo menos um passo."); return; }
        const all = florUserFlows(); if (d.isNew && all.length >= 20) { toast("Limite de 20 ações."); return; } const rec = { id: d.id, name: nm, phrases: d.phrases, steps: d.steps }; const ix = all.findIndex(x => x.id === d.id); if (ix >= 0) all[ix] = rec; else all.push(rec); florSaveFlows(all); toast("Ação salva."); florHome(); }, "primary")));
    return;
  }
  if (v === "lookup") {
    const inp = el("input", { type: "search", placeholder: "Código de barras ou nome do produto", "aria-label": "Produto a consultar", autocomplete: "off", value: flor.lk && flor.lk.q || "" }), out = el("div");
    const go1 = async () => { const q = inp.value; flor.lk = { q }; out.replaceChildren(el("p", { class: "hint", text: "Consultando…" })); const r = await florLookup(q); flor.lk = { q, r }; drawRes(r); };
    const drawRes = r => { out.replaceChildren(); if (!r) return; if (r.err) { out.append(el("p", { class: "loja-low", text: r.err })); return; } if (!r.items.length) { out.append(el("p", { class: "hint", text: "Não achei esse produto na base. Cadastre pelo nome na aba Produtos." })); return; }
      out.append(el("p", { class: "hint", text: "Enviado só: «" + r.sent + "». Confira o nome antes de cadastrar." }), ...r.items.map(it => el("div", { class: "loja-row" }, el("span", { class: "grow", text: it.name }), btn("Cadastrar", () => { if (typeof lojaCreateProduct === "function") lojaCreateProduct(it.name, C.gtinValid(it.code) ? it.code : ""); })))); };
    inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go1(); } };
    body.append(el("h4", { text: "Consultar produto" }), el("p", { class: "hint", text: "Pergunto só o código de barras (ou o nome) ao site world.openfoodfacts.org. Nunca envio CPF, telefone, e-mail, chave Pix nem dados seus: se o texto parecer um desses, não consulto." }), inp, el("div", { class: "actions" }, btn("🔎 Consultar", go1, "primary")), out);
    if (flor.lk && flor.lk.r) drawRes(flor.lk.r); setTimeout(() => inp.focus(), 30); return;
  }
  const tp = flor.topic;
  body.append(el("h4", { text: tp.title }), el("ol", { class: "flor-steps" }, ...tp.steps.map((s, i) => el("li", { class: i === flor.step ? "on" : "", onclick: () => florSetStep(i) }, s.t))));
  body.append(el("div", { class: "actions" },
    el("button", { type: "button", class: "small", text: "◀", "aria-label": "Passo anterior", disabled: flor.step === 0 ? "" : null, onclick: () => florSetStep(flor.step - 1) }),
    el("button", { type: "button", class: "primary small", text: flor.step === 0 && !flor.started ? "▶ Começar passo a passo" : "Próximo ▶", disabled: flor.step >= tp.steps.length - 1 && flor.started ? "" : null, onclick: () => { if (!flor.started) { flor.started = true; florSetStep(0); } else florSetStep(flor.step + 1); } }),
    el("button", { type: "button", class: "small", text: flor.speaking ? "⏹ Parar" : "🔊 Ler tudo", onclick: () => { if (flor.speaking) { florStop(); florRender(); } else if (!florSay(florTopicText(tp))) toast("Este aparelho não tem voz para ler em voz alta."); } })));
  body.append(el("label", { class: "check" }, el("input", { type: "checkbox", checked: flor.speak ? "" : null, onchange: e => { flor.speak = e.target.checked; jset("peppe-flor-speak", flor.speak); if (!flor.speak) florStop(); } }), el("span", { text: "Falar cada passo" })));
}
function florApplyHide() { $("florFab").classList.toggle("hidden", !!flor.hide); if (flor.hide && flor.open) florShow(false); const c = $("setFlor"); if (c) c.checked = !flor.hide; }
PeppeGuard.step("flor#1", () => {
  $("florFab").onclick = () => { if (!flor.open) { flor.view = "home"; flor.topic = null; flor.started = false; $("florQ").value = ""; } florShow(!flor.open); };
  $("florClose").onclick = () => florShow(false);
  $("florMax").onclick = () => { const g = $("florPanel").classList.toggle("max"); jset("peppe-flor-max", g); $("florMax").setAttribute("aria-pressed", String(g)); setTimeout(() => { const l = document.querySelector(".cv-log"); if (l) l.scrollTop = l.scrollHeight; }, 30); };
  $("florClean").onclick = () => { if (typeof cvNova === "function") cvNova(); };
  if (jget("peppe-flor-max", false)) $("florPanel").classList.add("max");
  $("florBack").onclick = () => { $("florQ").value = ""; florHome(); };
  $("florQ").oninput = () => { flor.ans = ""; florRender(); };
  $("florQ").onkeydown = async e => { if (e.key !== "Enter") return; const v = $("florQ").value; if (typeof florBrain === "function" && await florBrain(v)) return; const r = florFind(v); if (r[0]) florOpenItem(r[0]); else if (typeof cbWorthy === "function" && cbWorthy(v)) { cbMiss(v); flor.teach = v.trim(); florRender(); } };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && flor.open) { florShow(false); $("florFab").focus(); } });
  if ($("setFlor")) $("setFlor").onchange = e => { flor.hide = !e.target.checked; jset("peppe-flor-off", flor.hide); florApplyHide(); };
  florApplyHide();
});
