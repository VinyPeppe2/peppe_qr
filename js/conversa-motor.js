/* Leitor QR - Peppe · js/conversa-motor.js
 * Motor das CONVERSAS da florzinha (estilo WhatsApp). Puro: sem tela, sem rede; roda no Node para testar.
 * Ideia vinda do motor de fluxos do Assistente de RH (Aninha), reescrita para o Peppe: um GRAFO único de passos que se ligam entre si
 * (cada conversa pode mandar para outra), em vez de listas isoladas.
 *   grafo = { inicio:'menu', passos:{ id:{...} }, entradas:[{ id, titulo, kw, passo }] }
 * Tipos de passo (só estes; nada executa código):
 *   msg       { texto:'…' | ['bolha 1','bolha 2'], vai? }          mostra balões
 *   botoes    { texto, opcoes:[{ rotulo, vai }] }                   respostas rápidas (até 8)
 *   confirmar { texto, vai, vaiNao }                                Sim/Não
 *   pergunta  { texto, var, vai }                                   espera a pessoa escrever; guarda em {var}
 *   acao      { acao:'tela'|'topico'|'caixa', destino?, texto?, vai? } faz algo na tela e SEGUE para `vai` (ou termina)
 * Variáveis nos textos: {nome} {primeiro_nome} {saudacao} {hoje} {hora} {caixa_nome} + as que a pessoa criar em "pergunta".
 * Limites contra laço infinito: MAX_EXEC passos por interação; ciclo só de mensagens é recusado na validação. */
(function (root) {
  "use strict";
  const TIPOS = ["msg", "botoes", "confirmar", "pergunta", "acao"], ACOES = ["tela", "topico", "caixa", "qr", "categoria", "conta", "nota"];
  const VARS_FIXAS = ["nome", "primeiro_nome", "saudacao", "hoje", "hora", "caixa_nome"];
  const MAX_TXT = 700, MAX_OPC = 8, MAX_ROT = 40, MAX_EXEC = 30, ID_RE = /^[a-z][a-z0-9_]{0,31}$/, VAR_RE = /^[a-z][a-z0-9_]{0,19}$/, VAR_USO = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
  const textos = p => [].concat(p.texto == null ? [] : p.texto).map(String);

  /* confere o grafo inteiro; devolve lista de erros em português (vazia = ok). ctx = { telas:[chaves], topicos:[ids] } (opcional) */
  function valida(g, ctx) {
    const e = [], P = g && g.passos; ctx = ctx || {};
    if (!P || typeof P !== "object") return ["O grafo precisa de passos."];
    const ids = Object.keys(P), vars = new Set();
    for (const id of ids) { const p = P[id]; if (p && (p.tipo === "pergunta") && VAR_RE.test(p.var || "")) vars.add(p.var); }
    const existe = v => !v || Object.prototype.hasOwnProperty.call(P, v);
    for (const id of ids) {
      const p = P[id], nm = "«" + id + "»";
      if (!ID_RE.test(id)) { e.push(nm + ": código inválido (minúsculas, números e _)."); continue; }
      if (!p || typeof p !== "object" || !TIPOS.includes(p.tipo)) { e.push(nm + ": tipo inválido."); continue; }
      const ts = textos(p);
      if (p.tipo !== "acao" && !ts.length) e.push(nm + ": escreva o texto.");
      ts.forEach(t => { if (t.length > MAX_TXT) e.push(nm + ": texto passa de " + MAX_TXT + " letras."); if (!t.trim()) e.push(nm + ": balão vazio."); for (const m of t.matchAll(VAR_USO)) if (!VARS_FIXAS.includes(m[1]) && !vars.has(m[1])) e.push(nm + ": a variável {" + m[1] + "} não existe."); });
      if (p.tipo === "botoes") {
        if (!Array.isArray(p.opcoes) || !p.opcoes.length) e.push(nm + ": coloque ao menos 1 botão."); else if (p.opcoes.length > MAX_OPC) e.push(nm + ": no máximo " + MAX_OPC + " botões.");
        else p.opcoes.forEach((o, k) => { if (!o || !String(o.rotulo || "").trim()) e.push(nm + ": botão " + (k + 1) + " sem nome."); else if (o.rotulo.length > MAX_ROT) e.push(nm + ": botão " + (k + 1) + " com nome longo."); if (!o || !o.vai || !existe(o.vai)) e.push(nm + ": o botão «" + (o && o.rotulo) + "» leva a um passo que não existe."); });
      } else if (p.tipo === "confirmar") { if (!p.vai || !existe(p.vai)) e.push(nm + ": o passo do «Sim» não existe."); if (!p.vaiNao || !existe(p.vaiNao)) e.push(nm + ": o passo do «Não» não existe."); }
      else {
        if (!existe(p.vai)) e.push(nm + ": o próximo passo não existe.");
        if (p.tipo === "pergunta") { if (!VAR_RE.test(p.var || "")) e.push(nm + ": nome da resposta inválido."); else if (VARS_FIXAS.includes(p.var)) e.push(nm + ": «" + p.var + "» é variável do sistema."); if (!p.vai) e.push(nm + ": a pergunta precisa de um próximo passo."); }
        if (p.tipo === "acao") {
          if (!ACOES.includes(p.acao)) e.push(nm + ": ação inválida.");
          else if (p.acao === "tela" && (!p.destino || (ctx.telas && !ctx.telas.includes(p.destino)))) e.push(nm + ": tela «" + p.destino + "» não existe.");
          else if (p.acao === "topico" && (!p.destino || (ctx.topicos && !ctx.topicos.includes(p.destino)))) e.push(nm + ": assunto «" + p.destino + "» não existe.");
        }
      }
    }
    if (!existe(g.inicio) || !g.inicio) e.push("O início «" + g.inicio + "» não existe.");
    for (const en of g.entradas || []) { if (!en.id || !en.titulo || !existe(en.passo) || !en.passo) e.push("Entrada «" + (en.id || "?") + "» aponta para passo inexistente."); }
    if (!e.length) {                                           // ciclo só de mensagens/ações sem esperar a pessoa = repete sem parar
      const vis = {}, volta = id => { const p = P[id]; if (!p || !(p.tipo === "msg" || p.tipo === "acao") || !p.vai) return null; if (vis[id] === 1) return id; if (vis[id] === 2) return null; vis[id] = 1; const r = volta(p.vai); vis[id] = 2; return r; };
      for (const id of ids) { const r = volta(id); if (r) { e.push("Os passos «" + r + "»… repetem sem parar: coloque botões ou pergunta no meio."); break; } }
      const alc = new Set(), pil = [g.inicio, ...(g.extras || []), ...(g.entradas || []).map(x => x.passo)];             // passo que ninguém alcança = lixo esquecido
      while (pil.length) { const id = pil.pop(); if (!id || alc.has(id) || !P[id]) continue; alc.add(id); const p = P[id]; [p.vai, p.vaiNao, ...(p.opcoes || []).map(o => o.vai)].forEach(v => v && pil.push(v)); }
      ids.filter(id => !alc.has(id)).forEach(id => e.push("«" + id + "» não é alcançado por nenhum botão nem entrada."));
    }
    return e;
  }
  const troca = (t, vars) => String(t == null ? "" : t).replace(VAR_USO, (m, k) => (vars && k in vars ? String(vars[k]) : m));
  function roda(g, estado, de) {
    const st = { vars: Object.assign({}, estado && estado.vars), n: 0 }, saidas = []; let id = de;
    while (id) {
      if (++st.n > MAX_EXEC) { saidas.push({ k: "erro", texto: "Esta conversa deu voltas demais e foi parada por segurança." }); st.fim = true; return { saidas, estado: st }; }
      const p = g.passos[id]; if (!p) { saidas.push({ k: "erro", texto: "Passo não encontrado." }); st.fim = true; return { saidas, estado: st }; }
      if (p.tipo === "msg") { textos(p).forEach(t => saidas.push({ k: "msg", texto: troca(t, st.vars) })); id = p.vai || ""; continue; }
      if (p.tipo === "botoes") { st.espera = { tipo: "botao", passo: id }; saidas.push({ k: "botoes", texto: troca(textos(p).join("\n"), st.vars), opcoes: p.opcoes.map((o, i) => ({ i, rotulo: troca(o.rotulo, st.vars) })) }); return { saidas, estado: st }; }
      if (p.tipo === "confirmar") { st.espera = { tipo: "botao", passo: id }; saidas.push({ k: "botoes", texto: troca(textos(p).join("\n"), st.vars), opcoes: [{ i: 0, rotulo: "Sim" }, { i: 1, rotulo: "Não" }] }); return { saidas, estado: st }; }
      if (p.tipo === "pergunta") { st.espera = { tipo: "texto", passo: id }; saidas.push({ k: "pergunta", texto: troca(textos(p).join("\n"), st.vars) }); return { saidas, estado: st }; }
      if (p.tipo === "acao") { saidas.push({ k: "acao", acao: p.acao, destino: p.destino || "", texto: troca(p.texto || "", st.vars), vars: Object.assign({}, st.vars) }); id = p.vai || ""; continue; }
      id = "";
    }
    st.fim = true; return { saidas, estado: st };
  }
  const inicia = (g, passo, vars) => roda(g, { vars: Object.assign({}, vars) }, passo === undefined ? g.inicio : passo);
  /* a pessoa tocou num botão (entrada = índice) ou escreveu (entrada = texto) */
  function responde(g, estado, entrada) {
    const w = estado && estado.espera; if (!w) return { saidas: [], estado };
    const p = g.passos[w.passo]; if (!p) return { saidas: [{ k: "erro", texto: "Passo não encontrado." }], estado: Object.assign({}, estado, { fim: true, espera: null }) };
    const base = { vars: Object.assign({}, estado.vars) };
    if (w.tipo === "botao") { const o = p.tipo === "confirmar" ? [{ vai: p.vai }, { vai: p.vaiNao }][Number(entrada)] : p.opcoes[Number(entrada)]; if (!o) return { saidas: [], estado }; return roda(g, base, o.vai); }
    const v = String(entrada == null ? "" : entrada).replace(/\s+/g, " ").trim().slice(0, 200); if (!v) return { saidas: [{ k: "msg", texto: "Escreva a resposta, por favor." }], estado };
    base.vars[p.var] = v; return roda(g, base, p.vai);
  }
  /* texto livre → entrada do grafo (usa a busca tolerante a erro de digitação do core). Devolve a entrada ou null. */
  function achaEntrada(g, texto, fuzzy) { const l = fuzzy((g.entradas || []).map(x => ({ name: x.titulo, alias: x.kw, ref: x })), texto, 1); return l[0] ? l[0].ref : null; }
  const api = { TIPOS, ACOES, VARS_FIXAS, MAX_OPC, MAX_EXEC, valida, troca, inicia, responde, achaEntrada };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PeppeConversaMotor = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
