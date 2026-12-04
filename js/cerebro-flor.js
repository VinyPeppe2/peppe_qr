
/* Cerebro da Florzinha 🧠 — camada de habilidades OFFLINE para máquinas fracas (Celeron, 4GB).
 * Sem LLM, sem dependências, sem internet: intenções + preenchimento de dados + execução na whitelist da Florzinha.
 * Uso no navegador: <script src="cerebro-flor.js"></script>; no Node: const { Cerebro } = require("./cerebro-flor.js");
 *
 * Como "ensinar" uma habilidade (é SÓ declarar):
 *   cerebro.skill({
 *     id: "fechar-caixa",
 *     name: "Fechar o caixa",
 *     examples: ["fechar o caixa", "quero fechar o caixa agora", "encerrar as vendas"],
 *     slots: [],                                  // dados que ela precisa perguntar se faltar
 *     steps: [ { a: "abrir", p: { tela: "resumo" } }, { a: "pdf", p: { periodo: "hoje" } } ],
 *   });
 * Ela aprende pelos exemplos (pode cadastrar mais exemplos depois, sem mexer no motor).
 */
(function (root) {
  "use strict";

  const norm = v => String(v == null ? "" : v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9$., ]+/g, " ").replace(/\s+/g, " ").trim();
  /* Ideias trazidas do "entendedor" do Assistente de RH: plural (stem), números por extenso ("rodada dois" = "rodada 2") e NEGAÇÃO ("não quero pausar" nunca vira pausar). */
  const stem = t => { if (t.length > 4 && t.endsWith("oes")) return t.slice(0, -3) + "ao"; if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1); return t; };
  const UN = { zero: 0, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19 }, DZ = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };
  function numeros(t) { const w = norm(t).split(" "), out = []; for (let i = 0; i < w.length; i++) { const x = w[i];
    if (x in DZ) { let v = DZ[x]; if (w[i + 1] === "e" && w[i + 2] in UN && UN[w[i + 2]] > 0 && UN[w[i + 2]] < 10) { v += UN[w[i + 2]]; i += 2; } out.push(String(v)); continue; }
    if (x in UN) { out.push(String(UN[x])); continue; } out.push(x); } return out.join(" "); }
  const negacao = t => /\b(nao|nunca|jamais|nem)\b/.test(norm(t));
  const assinatura = t => (numeros(t).match(/\d+/g) || []).map(Number).sort((a, b) => a - b).join(",");
  // Palavras que não dizem nada sozinhas: nunca decidem uma intenção (evita "o", "de", "quero" acionarem algo).
  const STOP = new Set("a o as os um uma uns umas de do da dos das em no na nos nas por pra para com sem e ou que se me meu minha eu voce vc ja so mais muito favor porfavor ai la aqui isso isto esse essa este esta quero queria gostaria preciso poderia pode podia vamos vai faz fazer fazendo ver mostra mostrar".split(" "));
  const sig = q => q.split(" ").filter(w => w && !STOP.has(w) && (w.length >= 3 || /\d/.test(w))).map(stem);
  function editDist(a, b, max) {
    if (max == null) max = 99;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let min = i;
      for (let j = 1; j <= b.length; j++) {
        const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        cur[j] = v; if (v < min) min = v;
      }
      if (min > max) return max + 1; prev = cur;
    }
    return prev[b.length];
  }
  /* Pega o valor de um slot direto do texto: padrão próprio ou lista de opções */
  function extractSlot(text, slot) {
    const t = " " + norm(text) + " ";
    if (typeof slot.resolve === "function") { const r = slot.resolve(String(text || "")); if (r != null && r !== "") return r; }
    if (slot.pattern) { const m = t.match(slot.pattern); if (m) return (m[1] || m[0]).trim(); }
    if (slot.options) {
      for (const [val, frases] of Object.entries(slot.options))
        for (const f of frases) if (t.includes(" " + norm(f) + " ")) return val;
    }
    return null;
  }
  const gtinOk = d => { if (!/^\d+$/.test(d) || ![8, 12, 13, 14].includes(d.length)) return false; let s = 0; for (let i = 0; i < d.length - 1; i++) s += Number(d[d.length - 2 - i]) * (i % 2 ? 1 : 3); return (10 - s % 10) % 10 === Number(d[d.length - 1]); };
  function privacyKinds(text) { // versão enxuta (a completa está em florzinha.js; passe deps.privacy para usá-la)
    const x = String(text == null ? "" : text), out = new Set();
    if (/[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(x)) out.add("e-mail");
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(x)) out.add("chave Pix");
    for (const m of x.matchAll(/\d[\d.\-\/() ]{6,}\d/g)) { const d = m[0].replace(/\D/g, ""); if (gtinOk(d) && !/[()\s.\-\/]/.test(m[0])) continue; if (d.length === 11) out.add("CPF"); else if (d.length === 14) out.add("CNPJ"); else if (d.length >= 10 && d.length <= 13) out.add("telefone"); }
    return [...out];
  }

  const CANCEL = /^(cancel\w*|deixa( pra la)?|esquece\w*|nao( quero)?|desisti\w*)$/;
  function create(deps) {
    deps = deps || {};
    const skills = new Map(), exemplos = new Map(); // skillId -> lista de frases de exemplo
    const S = { pending: null }, licoes = new Set();   // licoes: frases ensinadas pela conversa                     // skill aguardando dado (conversa em 2 tempos)

    const ask = deps.ask || (q => q);                // como perguntar (voz/painel); deve devolver a resposta da pessoa (string ou Promise)
    const say = deps.say || (t => t);
    const actions = deps.actions || {};              // whitelist da Florzinha: { nome: { label, params:[k], sensitive?, run } }
    const privacy = deps.privacy || privacyKinds;
    const confirmQ = deps.confirm || (m => root.confirm ? root.confirm(m) : true);
    const context = deps.context || (() => []);      // onde a pessoa está: ["page:vender", ...]

    function skill(def) {
      if (!def || !def.id || !def.name) throw new Error("skill precisa de id e name");
      if (!Array.isArray(def.examples) || def.examples.length < 2) throw new Error("«" + def.id + "» precisa de ao menos 2 exemplos de como a pessoa fala");
      if (Array.isArray(def.steps) && def.steps.some(s => actions[s.a] && actions[s.a].mutates) && !def.sensitive) throw new Error("«" + def.id + "» muda dados (" + def.steps.filter(s => actions[s.a] && actions[s.a].mutates).map(s => s.a).join(",") + ") e precisa de «sensitive» (confirmação antes).");
      if (Array.isArray(def.steps) && def.steps.some(s => !actions[s.a])) throw new Error("«" + def.id + "» usa ação fora da whitelist: " + def.steps.map(s => s.a).filter(a => !actions[a]).join(","));
      skills.set(def.id, Object.assign({ slots: [], steps: [], ctx: [], examples: [] }, def));
      exemplos.set(def.id, def.examples.map(norm));
    }
    function learn(id, frase) { // ensinar falando: "quando eu disser X, é isto" — adiciona exemplo na hora
      const e = exemplos.get(id); if (!e) return false; const f = norm(numeros(frase)); if (!f || e.includes(f)) return !!f; e.push(f); licoes.add(f); return true;
    }

    /* Pontua cada habilidade pelas PALAVRAS QUE IMPORTAM da pergunta (sem "o", "de", "quero"…).
     * palavra igual 70 · começa igual (≥4 letras) 60 · 1 letra errada (≥5 letras) 55 · outro erro de digitação 35. Média sobre as palavras importantes; frase exata +60.
     * Precisa de pelo menos uma palavra sólida (≥55) e média ≥ 40. Devolve também o 2º colocado (para detectar empate). */
    function rank(text) {
      text = numeros(text); const q = norm(text), toks = sig(q), negQ = negacao(text), sq = assinatura(text); if (!toks.length) return [];
      const list = [];
      for (const [id, exs] of exemplos) {
        const sk = skills.get(id);
        if (sk.ctx && sk.ctx.length && !sk.ctx.some(c => context().includes(c))) continue;
        let bestScore = 0;
        for (const ex of exs) {
          const et = ex.split(" ").map(stem); let sum = 0, solid = 0, hit = 0; const lic = licoes.has(ex);
          if (lic && assinatura(ex) !== sq) continue;                                  // lição ensinada com números só vale se os números baterem («rodada 1» ≠ «rodada 2»)
          if (negQ && !deps._ignoraNeg && !negacao(ex)) continue;                                           // frase negada nunca vira a ação que ela nega
          for (const t of toks) {
            let s = 0;
            if (et.includes(t)) s = 70; else if (t.length >= 4 && et.some(w => w.length >= 4 && (w.startsWith(t) || t.startsWith(w)))) s = 60;
            else { const mx = t.length >= 6 ? 2 : t.length >= 4 ? 1 : 0; if (mx) { const d = Math.min(...et.map(w => editDist(w, t, mx))); if (d <= mx) s = d <= 1 && t.length >= 5 ? 55 : 35; } }
            if (s >= 55) solid++; if (s) hit++; sum += s;
          }
          const open = sk.slots.some(x => x.resolve || x.pattern);                       // habilidade com "alvo" livre (ex.: nome do produto): só UMA palavra livre (o alvo) não pune
          let score = sum / (open ? Math.max(hit, toks.length - 1, 1) : toks.length); if (ex === q) score += 60;
          if (solid && score > bestScore) bestScore = score;
        }
        if (bestScore >= 40) list.push({ skill: sk, score: bestScore });
      }
      return list.sort((a, b) => b.score - a.score);
    }
    function rankIgnorandoNegacao(text) { const antes = deps._ignoraNeg; deps._ignoraNeg = true; try { return rank(text)[0] || null; } finally { deps._ignoraNeg = antes; } }
    function best(text) { const r = rank(text); return r[0] || null; }
    function fill(sk, text) {
      const slots = {};
      for (const sl of sk.slots) { const v = extractSlot(text, sl); if (v != null) slots[sl.k] = v; }
      return slots;
    }

    async function run(sk, slots) {
      for (const sl of sk.slots) {                 // pergunta o que faltar, um por vez
        if ((slots[sl.k] == null || slots[sl.k] === "") && sl.def != null) slots[sl.k] = sl.def;      // valor padrão: não pergunta
        if (slots[sl.k] == null || slots[sl.k] === "") {
          S.pending = { id: sk.id, got: slots, missing: sl.k };
          const ans = await ask(typeof sl.ask === "function" ? sl.ask(slots) : (sl.ask || ("Qual " + sl.k + "?")));
          S.pending = null;
          if (CANCEL.test(norm(ans))) { await say("Tudo bem, cancelei."); return false; }
          const v = extractSlot(ans, sl) || norm(ans);
          if (sl.validate && !sl.validate(v)) { await say("Não entendi esse valor de " + sl.k + "."); return false; }
          slots[sl.k] = v;
        }
      }
      if (sk.sensitive && !(await confirmQ(typeof sk.sensitive === "function" ? sk.sensitive(slots) : sk.sensitive))) return false;
      for (const st of sk.steps) {
        const a = actions[st.a]; if (!a) continue;
        const p = {}; for (const k of a.params) { const v = (st.p || {})[k]; p[k] = typeof v === "string" && v.startsWith("$") ? slots[v.slice(1)] : v; }
        const bad = Object.values(p).filter(v => typeof v === "string" && privacy(v).length);
        if (bad.length) { await say("Isso parece dado pessoal (" + privacy(bad.join(" ")).join(", ") + "); por segurança não executei."); return false; }
        try { await a.run(p); } catch (e) { await say("Parei em «" + a.label + "»: " + (e && e.message || "erro")); return false; }
      }
      if (sk.reply) await say(typeof sk.reply === "function" ? sk.reply(slots) : sk.reply);
      return true;
    }

    async function handle(text) {
      if (S.pending) {
        const pd = S.pending; S.pending = null; const sk = skills.get(pd.id);
        if (!sk) return false;
        const sl = sk.slots.find(x => x.k === pd.missing) || {};
        let v = extractSlot(text, sl) || norm(text);
        if (sl.validate && !sl.validate(v)) { await say("Não entendi esse valor de " + pd.missing + "."); return false; }
        return run(sk, Object.assign(pd.got, { [pd.missing]: v }));
      }
      if (negacao(text)) { const alvo = rankIgnorandoNegacao(text); if (alvo) { await say("Vi um «não» na frase, então não fiz nada. Se quis dizer «" + alvo.skill.name + "», escreva sem o «não»."); return false; } }
      const r = rank(text); if (!r.length) { if (deps.onMiss) { try { deps.onMiss(text); } catch { /* */ } } await say(deps.fallback || "Não entendi. Tente outras palavras ou ensine uma ação nova."); return false; }
      if (r[1] && r[0].score - r[1].score < 8 && r[0].score < 130) { await say("Você quis dizer «" + r[0].skill.name + "» ou «" + r[1].skill.name + "»? Diga com mais detalhes."); return false; }  // empate: não executa no chute
      return run(r[0].skill, fill(r[0].skill, numeros(text)));
    }
    return { skill, learn, handle, best, rank, numeros, negada: text => negacao(text) && !!rankIgnorandoNegacao(text), significant: text => sig(norm(text)), skills, state: S,
      examples: id => exemplos.get(id) || [], stats: () => ({ skills: skills.size, exemplos: [...exemplos.values()].reduce((n, e) => n + e.length, 0) }) };
  }

  const api = { create, version: "1.2.0" };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.FlorCerebro = api;
})(typeof window !== "undefined" ? window : globalThis);
