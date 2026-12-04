/* Leitor QR - Peppe · js/contas.js
 * Aba «💰 Contas» (modo Você): contas a pagar e a receber, saldo, linha do tempo do caixa e plano B.
 * Motor: js/contas-motor.js. Os dados ficam NESTE aparelho (por usuário); use «Baixar contas» como cópia.
 */
"use strict";
PeppeGuard.mod("contas");

const CT = () => window.PeppeContasMotor;
/* As contas moram no armazém do setor (store.contas / store.saldo) e sincronizam pelos eventos conta_set, conta_pago, conta_del e saldo_set. */
const ctUid = () => (typeof sync !== "undefined" && sync.user ? sync.user.id : 0);
const ctLoad = () => store.contas || [];
const ctSaldo = () => store.saldo || null;
function ctDo(kind, payload) { const ch = C.storeApply(store, kind, payload); if (ch) { saveStore(); emit(kind, payload); } return ch; }
const ctSaldoSet = valor => ctDo("saldo_set", { valor, em: CT().hojeISO(), ts: new Date().toISOString() });
/* Versão 6.32.0 guardava as contas só no aparelho (peppe-contas:<usuário>). Traz para o armazém uma vez, sem apagar a cópia antiga. */
function ctMigra() {
  const flag = "peppe-contas-migrado:" + ctUid(); if (jget(flag, false)) return; jset(flag, true);
  const velhas = CT().limpa(jget("peppe-contas:" + ctUid(), [])); if (!velhas.length && !jget("peppe-contas-saldo:" + ctUid(), null)) return;
  velhas.forEach(c => { if (!ctLoad().some(x => x.id === c.id)) { ctDo("conta_set", { conta: c }); Object.entries(c.pagos).forEach(([venc, pago]) => ctDo("conta_pago", { id: c.id, venc, pago })); } });
  const sd = jget("peppe-contas-saldo:" + ctUid(), null); if (sd && Number.isFinite(Number(sd.valor)) && !store.saldo) ctDo("saldo_set", { valor: Number(sd.valor), em: sd.em, ts: new Date().toISOString() });
}
const ctView = { dias: 30, cen: "cauteloso" };
const ctData = s => s ? s.slice(8) + "/" + s.slice(5, 7) : "";
const ctDiaSem = s => ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(s + "T12:00:00").getDay()];
const ctVendasRecebidas = () => (typeof store !== "undefined" ? store.sales : []).filter(s => !s.void && (s.method !== "pix" || (s.chargeId && (store.paid || []).includes(s.chargeId)))).map(s => ({ ts: s.ts, total: s.total }));

function ctCalc() {
  const M = CT(), hoje = M.hojeISO(), sd = ctSaldo(), itens = ctLoad(), est = M.estimaVendas(ctVendasRecebidas(), hoje);
  const usaEst = ctView.cen === "realista" && est.ok;
  const fl = sd ? M.fluxo({ hoje, saldo: sd.valor, dias: ctView.dias, itens, estima: usaEst ? est.fn : null }) : null;
  return { M, hoje, sd, itens, est, usaEst, fl, plano: fl ? M.planoB(fl, itens, hoje) : [] };
}

/* Cria uma conta (da aba Contas ou do leitor). Acha ou cadastra o fornecedor (pelo CNPJ, chave Pix ou nome) e não repete o mesmo boleto/cobrança (ref). */
function ctCriaConta(o) {
  const r = CT().novo({ tipo: o.tipo || "pagar", desc: o.desc || o.fornNome, valor: o.valor, venc: o.venc, rep: o.rep, cat: o.cat, ref: o.ref }); if (r.erros) return { erros: r.erros };
  if (o.ref) { const dup = ctLoad().find(c => c.ref === o.ref); if (dup) return { dup }; }
  const nome = String(o.fornNome || "").replace(/\s+/g, " ").trim().slice(0, 40); let f = null;
  if (nome || o.doc || o.chave) {
    f = C.achaFornecedor(store, { doc: o.doc, chave: o.chave, nome });
    if (!f && nome) { f = { id: "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nome, doc: String(o.doc || "").replace(/\D/g, "").slice(0, 14), chave: String(o.chave || "").toLowerCase().slice(0, 77), cat: String(o.cat || "").slice(0, 24) }; ctDo("fornecedor_set", { fornecedor: f }); }
    else if (f) { const up = Object.assign({}, f, { doc: f.doc || String(o.doc || "").replace(/\D/g, "").slice(0, 14), chave: f.chave || String(o.chave || "").toLowerCase().slice(0, 77), cat: f.cat || String(o.cat || "").slice(0, 24) }); if (JSON.stringify(up) !== JSON.stringify(f)) { ctDo("fornecedor_set", { fornecedor: up }); f = up; } }   // aprende o CNPJ/chave na primeira vez que aparecer
  }
  const item = Object.assign({}, r.item, { forn: f ? f.id : "" }); ctDo("conta_set", { conta: item }); return { item, forn: f };
}
const ctFornNome = id => { const f = (store.fornecedores || []).find(x => x.id === id); return f ? f.nome : ""; };
/* Cobranças Pix com vencimento (aba Pix) viram CONTAS A RECEBER sozinhas: entram na previsão de caixa, sincronizam e dão baixa quando a cobrança é marcada como recebida.
 * Só o sentido cobrança → conta (a baixa feita na aba Contas não mexe na cobrança). Cobrança sem vencimento não entra: sem data não há previsão. */
function ctSyncCobrancas() {
  if (typeof charges === "undefined" || !Array.isArray(charges) || typeof store === "undefined") return;
  const M = CT(), vistas = new Set(jget("peppe-cobr-vistas", [])), atuais = new Set(), hoje = M.hojeISO();
  for (const c of charges) {
    if (!c || !M.dataOk(c.due) || !(c.amount > 0)) continue; atuais.add(c.id); vistas.add(c.id);
    const ref = "charge:" + c.id, nome = String(c.client || "").trim(); let conta = ctLoad().find(x => x.ref === ref);
    if (!conta && !c.received) { const r = ctCriaConta({ tipo: "receber", desc: (nome ? nome + " · " : "") + (c.desc || "Cobrança Pix"), valor: c.amount, venc: c.due, cat: "Vendas a prazo", fornNome: nome, ref }); if (r.item) conta = r.item; }
    else if (conta && !c.received && !conta.pagos[conta.venc] && (conta.valor !== c.amount || conta.venc !== c.due)) { conta = Object.assign({}, conta, { valor: c.amount, venc: c.due }); ctDo("conta_set", { conta }); }   // a cobrança foi editada
    if (conta && c.received && !conta.pagos[conta.venc]) ctDo("conta_pago", { id: conta.id, venc: conta.venc, pago: M.dataOk(String(c.receivedAt || "").slice(0, 10)) ? String(c.receivedAt).slice(0, 10) : hoje });
  }
  for (const id of [...vistas]) if (!atuais.has(id)) { const conta = ctLoad().find(x => x.ref === "charge:" + id); if (conta) ctDo("conta_del", { id: conta.id }); vistas.delete(id); }   // a cobrança foi apagada
  jset("peppe-cobr-vistas", [...vistas].slice(-500));
}
async function ctPaguei(o, atual) {
  if (!ctLoad().some(i => i.id === o.id)) return;
  if (o.pago) { ctDo("conta_pago", { id: o.id, venc: o.venc, pago: "" }); renderContas(); return; }
  ctDo("conta_pago", { id: o.id, venc: o.venc, pago: CT().hojeISO() });
  const sd = ctSaldo();
  if (sd && await uiConfirm((o.tipo === "pagar" ? "Descontar " : "Somar ") + fmtMoney(o.valor) + (o.tipo === "pagar" ? " do" : " ao") + " saldo informado (" + fmtMoney(sd.valor) + ")?\n\nResponda «Sim» se o dinheiro ainda não estava no saldo que você digitou.", { ok: "Sim", cancel: "Não" })) ctSaldoSet(Math.round((sd.valor + (o.tipo === "pagar" ? -o.valor : o.valor)) * 100) / 100);
  renderContas();
}
async function ctSaldoEdit() {
  const sd = ctSaldo(), v = await uiPrompt("Quanto você tem hoje disponível (banco + gaveta)?", sd ? String(sd.valor).replace(".", ",") : "", { inputmode: "decimal", mask: C.moneyMask });
  if (v == null) return; const n = C.moneyParse(v || ""); if (!(n >= 0) || !String(v).trim()) { toast("Digite um valor, ex.: 1500,00."); return; }
  ctSaldoSet(n); renderContas();
}
function ctAdd() {
  const M = CT(), l = ctLoad(); if (l.length >= M.MAX_ITENS) { $("ctMsg").textContent = "Limite de " + M.MAX_ITENS + " contas. Apague as antigas."; return; }
  const r = ctCriaConta({ tipo: $("ctTipo").value, desc: $("ctDesc").value, valor: C.moneyParse($("ctValor").value || ""), venc: $("ctVenc").value, rep: $("ctRep").value, cat: $("ctCat").value, fornNome: $("ctForn").value });
  if (r.erros) { $("ctMsg").textContent = r.erros[0]; return; }
  $("ctMsg").textContent = ""; ["ctDesc", "ctValor", "ctForn"].forEach(i => { $(i).value = ""; }); toast("Conta guardada."); renderContas();
}
async function ctApaga(o) {
  if (!(await uiConfirm("Apagar «" + o.desc + "»" + (o.rep !== "nenhuma" ? " e todas as repetições" : "") + "?", { danger: true, ok: "Apagar" }))) return;
  ctDo("conta_del", { id: o.id }); renderContas();
}
function ctCsv() {
  const l = ctLoad(), esc = v => '"' + String(C.csvSafe ? C.csvSafe(v) : v).replace(/"/g, '""') + '"';
  const linhas = [["tipo", "descricao", "fornecedor", "categoria", "valor", "vencimento", "repete", "ate", "pagos"].join(";")].concat(l.map(i => [i.tipo, i.desc, ctFornNome(i.forn), i.cat, String(i.valor).replace(".", ","), i.venc, i.rep, i.ate, Object.entries(i.pagos).map(([k, v]) => k + "=" + v).join(" ")].map(esc).join(";")));
  downloadBlob(new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" }), "contas-" + stamp() + ".csv");
}

function renderContas() {
  const box = $("contasBox"); if (!box) return; ctMigra(); ctSyncCobrancas(); const k = ctCalc(), M = k.M; box.replaceChildren();
  const btn = (text, fn, cls, id) => el("button", { type: "button", class: "small " + (cls || ""), text, onclick: fn, id: id || null });
  /* atenção: o que já passou do prazo, vence logo ou deixa o caixa no vermelho */
  const al = C.contasAlertas(store, new Date());
  if (al.length) box.append(el("div", { id: "ctAlertas", class: "card-sub", role: "status" }, el("b", { text: "⏰ Atenção" }), ...al.map(a => el("p", { class: ["conta_atrasada", "receber_atrasada", "caixa_falta"].includes(a.type) ? "bad" : "warn", text: C.contasAlertaTexto(a) }))));
  /* saldo */
  box.append(el("div", { class: "loja-row", style: "flex-wrap:wrap" }, el("span", { class: "grow" }, el("b", { text: "Saldo de hoje: " }), el("span", { id: "ctSaldoTxt", text: k.sd ? fmtMoney(k.sd.valor) + " (informado em " + ctData(k.sd.em) + ")" : "ainda não informado" })), btn(k.sd ? "✏️ Atualizar saldo" : "Informar saldo", ctSaldoEdit, "primary", "ctSaldoBtn")));
  /* controles */
  const sel = el("select", { id: "ctDias", "aria-label": "Quantos dias olhar" }, ...[15, 30, 60, 90].map(n => el("option", { value: String(n), text: "Próximos " + n + " dias", selected: n === ctView.dias ? "" : null }))); sel.onchange = () => { ctView.dias = Number(sel.value); renderContas(); };
  const cen = el("select", { id: "ctCen", "aria-label": "Cenário" }, el("option", { value: "cauteloso", text: "Cauteloso (só o que está lançado)", selected: ctView.cen === "cauteloso" ? "" : null }), el("option", { value: "realista", text: "Realista (soma estimativa de vendas)", selected: ctView.cen === "realista" ? "" : null })); cen.onchange = () => { ctView.cen = cen.value; renderContas(); };
  box.append(el("div", { class: "field-row" }, el("div", { class: "field" }, el("label", { for: "ctDias", text: "Período" }), sel), el("div", { class: "field" }, el("label", { for: "ctCen", text: "Cenário" }), cen)));
  if (ctView.cen === "realista" && !k.est.ok) box.append(el("p", { class: "hint", id: "ctEstMsg", text: "Cenário realista indisponível: " + k.est.motivo + " Usando o cauteloso." }));
  /* resultado */
  if (!k.fl) box.append(el("p", { class: "warn", id: "ctRes", role: "status", text: "Informe o saldo de hoje para eu mostrar se o caixa aguenta os vencimentos." }));
  else {
    const f = k.fl; let cls = "ok", msg;
    if (f.falta) { cls = "bad"; msg = "⚠️ Dia " + ctData(f.falta.dia) + " (" + ctDiaSem(f.falta.dia) + "): faltam " + fmtMoney(f.falta.falta) + ". O menor saldo é " + fmtMoney(f.menor.saldo) + " em " + ctData(f.menor.dia) + "."; }
    else msg = "✅ O caixa aguenta os próximos " + ctView.dias + " dias. O menor saldo será " + fmtMoney(f.menor.saldo) + " em " + ctData(f.menor.dia) + ".";
    box.append(el("p", { class: cls, id: "ctRes", role: "status", text: msg }), el("p", { class: "hint", text: "Entram " + fmtMoney(f.totalEntra) + " e saem " + fmtMoney(f.totalSai) + (k.usaEst ? "; estimativa de vendas " + fmtMoney(f.totalEst) + " (média dos últimos " + k.est.dias + " dias, por faixa do mês)" : "") + ". Previsão, não garantia." }));
    if (k.plano.length) box.append(el("h4", { text: "Plano B (você decide)" }), el("ul", { id: "ctPlano" }, ...k.plano.map(p => el("li", { text: p.texto }))));
    const mov = f.dias.filter(d => d.entra || d.sai || d.est);
    box.append(el("h4", { text: "Linha do tempo do caixa" }), mov.length ? el("div", { class: "loja-list", id: "ctLinha" }, ...mov.map(d => el("div", { class: "loja-row" + (d.saldo < 0 ? " is-off" : "") }, el("span", { class: "grow", text: ctData(d.dia) + " " + ctDiaSem(d.dia) + (d.entra ? " · entra " + fmtMoney(d.entra) : "") + (d.sai ? " · sai " + fmtMoney(d.sai) : "") + (d.est ? " · vendas est. " + fmtMoney(d.est) : "") }), el("b", { text: (d.saldo < 0 ? "🔴 " : "") + fmtMoney(d.saldo) })))) : el("p", { class: "hint", text: "Nenhum vencimento neste período." }));
  }
  /* nova conta */
  box.append(el("h4", { text: "Nova conta" }),
    el("div", { class: "field-row" }, el("div", { class: "field" }, el("label", { for: "ctTipo", text: "Tipo" }), el("select", { id: "ctTipo" }, el("option", { value: "pagar", text: "A pagar" }), el("option", { value: "receber", text: "A receber" }))), el("div", { class: "field" }, el("label", { for: "ctValor", text: "Valor" }), el("input", { id: "ctValor", type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "R$ 0,00", oninput: e => { e.target.value = C.moneyMask(e.target.value); } }))),
    el("div", { class: "field" }, el("label", { for: "ctDesc", text: "Descrição (ex.: Aluguel, Compra de refrigerante)" }), el("input", { id: "ctDesc", type: "text", maxlength: "40", autocomplete: "off" })),
    el("div", { class: "field" }, el("label", { for: "ctForn", text: "Fornecedor ou cliente (opcional, fica cadastrado)" }), el("input", { id: "ctForn", type: "text", maxlength: "40", list: "ctFornList", autocomplete: "off" }), el("datalist", { id: "ctFornList" }, ...(store.fornecedores || []).map(f => el("option", { value: f.nome })))),
    el("div", { class: "field-row" }, el("div", { class: "field" }, el("label", { for: "ctVenc", text: "Vencimento" }), el("input", { id: "ctVenc", type: "date" })), el("div", { class: "field" }, el("label", { for: "ctRep", text: "Repete" }), el("select", { id: "ctRep" }, el("option", { value: "nenhuma", text: "Não repete" }), el("option", { value: "mensal", text: "Todo mês" }), el("option", { value: "semanal", text: "Toda semana" })))),
    el("div", { class: "field" }, el("label", { for: "ctCat", text: "Categoria (plano de contas)" }), ctCatSelect("ctCat", "")),
    el("p", { class: "bad", id: "ctMsg", role: "alert" }), el("div", { class: "actions" }, btn("➕ Guardar conta", ctAdd, "primary", "ctAdd"), btn("🧾 Ler nota fiscal", nfceAtalho, "", "ctNota")));
  /* agenda */
  const atr = M.atrasadas(k.itens, k.hoje), prox = M.agenda(k.itens, k.hoje, M.somaDias(k.hoje, 60)), linha = (o, atrasada) => el("div", { class: "loja-row" + (o.pago ? " is-off" : "") }, el("span", { class: "grow", text: (atrasada ? "⏰ " : "") + ctData(o.venc) + " · " + (o.tipo === "pagar" ? "pagar " : "receber ") + o.desc + (o.cat ? " (" + o.cat + ")" : "") + (o.forn && ctFornNome(o.forn) && ctFornNome(o.forn) !== o.desc ? " · " + ctFornNome(o.forn) : "") + (o.rep !== "nenhuma" ? " 🔁" : "") + " · " + fmtMoney(o.valor) + (o.pago ? " ✔ " + (o.tipo === "pagar" ? "pago" : "recebido") + " " + ctData(o.pago) : "") }), btn(o.pago ? "↩︎ Desfazer" : (o.tipo === "pagar" ? "✔ Paguei" : "✔ Recebi"), () => ctPaguei(o), "", null), btn("🏷", () => ctRecatUma(o), "", null), btn("✕", () => ctApaga(o), "", null));
  box.append(el("h4", { text: "Atrasadas" + (atr.length ? " (" + atr.length + ")" : "") }), atr.length ? el("div", { class: "loja-list", id: "ctAtrasadas" }, ...atr.map(o => linha(o, true))) : el("p", { class: "hint", text: "Nada atrasado. 👏" }));
  box.append(el("h4", { text: "Próximos 60 dias" }), prox.length ? el("div", { class: "loja-list", id: "ctAgenda" }, ...prox.map(o => linha(o, false))) : el("p", { class: "hint", text: "Nenhuma conta lançada para os próximos 60 dias." }));
  const fl = store.fornecedores || [];
  box.append(el("h4", { text: "Fornecedores e clientes (" + fl.length + ")" }), fl.length ? el("div", { class: "loja-list", id: "ctFornecedores" }, ...fl.map(f => el("div", { class: "loja-row" }, el("span", { class: "grow", text: f.nome + (f.doc ? " · " + f.doc : "") + (f.chave ? " · Pix " + f.chave : "") }), btn("✕", async () => { if (await uiConfirm("Apagar o cadastro de «" + f.nome + "»? As contas já lançadas continuam.", { danger: true, ok: "Apagar" })) { ctDo("fornecedor_del", { id: f.id }); renderContas(); } })))) : el("p", { class: "hint", text: "Quando você lança uma conta com o nome de quem recebe, ele fica cadastrado aqui. Na próxima, o app já reconhece." }));
  ctPlanoRender(box, btn);
  if (typeof DEMO !== "undefined" && DEMO) { ctLab(box, btn); if (typeof conflPanel === "function") conflPanel(); }
  box.append(el("div", { class: "actions" }, btn("⬇️ Baixar contas (CSV)", ctCsv, "", "ctCsv")), el("p", { class: "hint", text: "As contas são do setor e sincronizam com o servidor da festa (sem internet, ficam na fila e sobem depois). Baixe o CSV de vez em quando como cópia. Isto é controle de caixa, não contabilidade: impostos e balanço são com o contador." }));
}

/* ---------- Do leitor de códigos: «➕ Criar conta a pagar» (boleto ou Pix) ---------- */
const ctBonito = n => { n = String(n || "").replace(/\s+/g, " ").trim(); return n && n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : n; };   // o Pix manda o nome em MAIÚSCULAS
function contasDoLeitor(info) {
  const box = $("contaQuick"); if (!box) return; const d = info.data, M = CT(), hoje = M.hojeISO();
  const ehBoleto = info.kind === "boleto", chave = ehBoleto ? "" : String(d.key || ""), conhecido = C.achaFornecedor(store, { chave, nome: ehBoleto ? "" : ctBonito(d.name) });
  const ref = ehBoleto ? "boleto:" + d.barcode : d.dynamic && d.url ? "pix:" + d.url : d.txid && d.txid !== "***" ? "pix:" + chave + ":" + d.txid : "";
  const dupe = ref && ctLoad().find(c => c.ref === ref || c.bol === ref);
  const aberta = c => c.ref && c.ref.startsWith("nfe:") && !c.bol && !c.pagos[c.venc], nfes = ctLoad().filter(aberta), valor = Number(d.amount) || 0;
  const igual = nfes.find(c => ehBoleto && d.due && Math.abs(c.valor - valor) < 0.005 && c.venc === d.due), vencIgual = !igual && ehBoleto && d.due && nfes.find(c => c.venc === d.due), valorIgual = !igual && ehBoleto && valor > 0 && nfes.find(c => Math.abs(c.valor - valor) < 0.005);
  const f = (id, label, input) => el("div", { class: "field" }, el("label", { for: id, text: label }), input);
  box.replaceChildren(el("b", { text: "➕ Criar conta a pagar" }), dupe ? el("p", { class: "warn", id: "cqDup", role: "alert", text: "⚠ Este " + (ehBoleto ? "boleto" : "Pix") + " já foi lançado (" + dupe.desc + ", vence " + ctData(dupe.venc) + "). Não lance de novo para não pagar duas vezes." }) : "",
    !dupe && igual ? el("p", { class: "ok-line", id: "cqCasa", role: "status", text: "✅ Este boleto casa com " + igual.desc + " de " + (ctFornNome(igual.forn) || "fornecedor") + " (" + ctData(igual.venc) + ", " + fmtMoney(igual.valor) + "). Vincule para não lançar duas vezes." }) : "",
    !dupe && vencIgual ? el("p", { class: "warn", id: "cqAlerta", role: "alert", text: "⚠ Mesmo vencimento de " + vencIgual.desc + " (" + ctFornNome(vencIgual.forn) + "), mas o VALOR é diferente (nota " + fmtMoney(vencIgual.valor) + " × boleto " + fmtMoney(valor) + "). Pode ser juros, desconto ou boleto alterado: confirme com o fornecedor antes de pagar." }) : "",
    !dupe && valorIgual && !vencIgual ? el("p", { class: "warn", id: "cqAlerta", role: "alert", text: "⚠ Mesmo valor de " + valorIgual.desc + " (" + ctFornNome(valorIgual.forn) + "), mas o VENCIMENTO é diferente (nota " + ctData(valorIgual.venc) + " × boleto " + ctData(d.due) + "). Confira antes de pagar." }) : "",
    !dupe && ehBoleto && !igual && !vencIgual && !valorIgual && nfes.length ? el("p", { class: "hint", id: "cqSemNota", text: "Não achei parcela de nota com este valor e vencimento. Se for compra de mercadoria, confira com o fornecedor antes de pagar." }) : "",
    conhecido ? el("p", { class: "hint", id: "cqKnown", text: "Fornecedor conhecido: " + conhecido.nome + "." }) : "",
    f("cqForn", "Fornecedor (quem recebe)", el("input", { id: "cqForn", type: "text", maxlength: "40", list: "cqFornList", autocomplete: "off", value: conhecido ? conhecido.nome : (ehBoleto ? "" : ctBonito(d.name).slice(0, 40)) })), el("datalist", { id: "cqFornList" }, ...(store.fornecedores || []).map(x => el("option", { value: x.nome }))),
    f("cqDesc", "Descrição", el("input", { id: "cqDesc", type: "text", maxlength: "40", autocomplete: "off", value: ehBoleto ? ("Boleto " + (d.bankName || "")).trim() : "Pix" })),
    el("div", { class: "field-row" }, f("cqValor", "Valor", el("input", { id: "cqValor", type: "text", inputmode: "numeric", autocomplete: "off", value: Number(d.amount) > 0 ? C.moneyMask(String(Math.round(Number(d.amount) * 100))) : "", oninput: e => { e.target.value = C.moneyMask(e.target.value); } })), f("cqVenc", "Vencimento", el("input", { id: "cqVenc", type: "date", value: ehBoleto && d.due ? d.due : hoje }))),
    f("cqCat", "Categoria", ctCatSelect("cqCat", conhecido ? conhecido.cat : "")),
    ehBoleto ? "" : el("p", { class: "hint", text: d.amount ? "" : "Este Pix não traz valor: digite o valor." }),
    el("p", { class: "bad", id: "cqMsg", role: "alert" }),
    el("div", { class: "actions" }, !dupe && igual ? el("button", { id: "cqLink", class: "primary", type: "button", text: "Vincular a esta conta", onclick: () => { ctDo("conta_set", { conta: Object.assign({}, igual, { bol: ref }) }); box.classList.add("hidden"); toast("Boleto vinculado à conta da nota."); } }) : "", el("button", { id: "cqSave", class: igual ? "" : "primary", type: "button", text: igual ? "É outra conta: criar nova" : "Guardar conta", disabled: dupe ? "" : null, onclick: () => {
      const r = ctCriaConta({ tipo: "pagar", fornNome: $("cqForn").value, desc: $("cqDesc").value || $("cqForn").value, valor: C.moneyParse($("cqValor").value || ""), venc: $("cqVenc").value, cat: $("cqCat").value, chave, ref });
      if (r.erros) { $("cqMsg").textContent = r.erros[0]; return; } if (r.dup) { $("cqMsg").textContent = "Já lançado."; return; }
      box.classList.add("hidden"); toast("Conta guardada em Você › Contas."); } }), el("button", { class: "small", type: "button", text: "Cancelar", onclick: () => box.classList.add("hidden") })));
  box.classList.remove("hidden"); const first = $("cqValor"); if (first && !first.value) first.focus(); else if ($("cqForn") && !$("cqForn").value) $("cqForn").focus();
}

/* Aviso fora da aba: o botão 💰 na faixa de cima mostra quantos prazos pedem atenção (e reconta de tempos em tempos, porque o dia vira). */
function ctAvisoPrazos() {
  const b = $("prazosBtn"); if (!b) return; const n = sync.active && typeof store !== "undefined" ? C.contasAlertas(store, new Date()).length : 0;
  b.classList.toggle("hidden", !n); b.textContent = "💰 " + n + (n === 1 ? " prazo" : " prazos");
}
PeppeGuard.step("contas#prazos", () => { const b = $("prazosBtn"); if (b) b.onclick = () => { go("voce"); lojaTab("contas"); }; setInterval(() => { ctAvisoPrazos(); if (typeof adm !== "undefined" && adm.on && adm.open && typeof admRender === "function") admRender(); }, 600000); });

/* ---------- Laboratório (só na demonstração): monta notas, boletos, Pix e conflitos de exemplo para testar cada recurso ---------- */
function ctLab(box, btn) {
  const M = CT(), hoje = M.hojeISO(), p1 = M.somaDias(hoje, 6);
  const pixForn = () => C.buildPix("pedro.atacado@exemplo.invalid", "ATACADO DO PEDRO", "SAO PAULO", 90, "DEMOPIX" + Date.now().toString(36).toUpperCase().slice(-6));
  const lerNoLeitor = async txt => { await go("read"); handleScan(txt, ""); };
  box.append(el("div", { id: "ctLab", class: "card-sub" }, el("b", { text: "🧪 Laboratório da demonstração" }),
    el("p", { class: "hint", text: "Cada botão monta um exemplo para você testar um recurso. Nada disso toca nos seus dados reais." }),
    el("div", { class: "actions", style: "flex-wrap:wrap" },
      btn("1 · Nota com 2 parcelas", async () => { const n = demoNota(); await nfeLoadFile(new File([n.xml], "nota-demo-" + n.nNF + ".xml", { type: "text/xml" })); toast("Nota carregada em Estoque › Entrada por nota. Dê entrada e veja as 2 contas nascerem aqui."); }, "", "ctLabNota"),
      btn("2 · Boleto igual à parcela 1", () => lerNoLeitor(demoBoleto(p1, 90)), "", "ctLabBolOk"),
      btn("3 · Boleto com valor diferente", () => lerNoLeitor(demoBoleto(p1, 137.5)), "", "ctLabBolDif"),
      btn("4 · Pix do Pedro (fornecedor conhecido)", () => lerNoLeitor(pixForn()), "", "ctLabPix"),
      btn("5 · Simular conflito de preço", ctLabConflito, "", "ctLabConf"),
      btn("6 · Zerar o saldo (alerta de caixa)", () => { ctSaldoSet(50); renderContas(); toast("Saldo de R$ 50: veja o aviso de caixa."); }, "", "ctLabSaldo"))));
}
function ctLabConflito() {
  const pr = store.products.find(x => x.id === "pr1"); if (!pr) { toast("Produto de exemplo não encontrado."); return; }
  const base = { product: Object.assign({}, pr) }, prop = { product: Object.assign({}, pr, { price: 7.5 }) };
  const ok = C.storeApply(store, "product_set", Object.assign({}, prop, { _conflito: { id: "demo-conf-" + Date.now(), rec: "p:pr1", por: "Bia", ts: new Date().toISOString(), vigor: { kind: "product_set", payload: base, por: "Ana" } } }));
  saveStore(); lojaRender(); if (typeof conflPanel === "function") conflPanel(); toast(ok ? "Conflito criado: Ana e Bia mudaram o preço do refrigerante. Veja o aviso ⚠ no topo e vote." : "Já existe um conflito igual.");
}

/* ---------- Plano de contas gerencial: nomes + grupo (receita, custo, despesa, fora do resultado). Vem pronto, pode editar, apagar e incluir. ---------- */
const ctPlano = () => C.planoLista(store);
const ctPlanoGarante = () => { if (!(store.plano && store.plano.length)) C.PLANO_PADRAO.forEach(item => ctDo("plano_set", { item })); };   // 1ª edição: grava o padrão (ids fixos, não duplica entre aparelhos)
function ctCatSelect(id, valor) {
  const ativos = ctPlano().filter(x => x.ativo), sel = el("select", { id }), nomes = new Set(ativos.map(x => x.nome));
  Object.entries(C.PLANO_GRUPOS).forEach(([g, rot]) => { const l = ativos.filter(x => x.grupo === g); if (l.length) sel.append(el("optgroup", { label: rot }, ...l.map(x => el("option", { value: x.nome, text: x.nome })))); });
  if (valor && !nomes.has(valor)) sel.append(el("option", { value: valor, text: valor + " (fora do plano)" }));
  sel.value = valor && (nomes.has(valor) || valor) ? valor : (nomes.has("Outras") ? "Outras" : ""); return sel;
}
const ctCatDe = c => String(c || "").trim();
const ctForaDoPlano = () => { const nomes = new Set(ctPlano().map(x => C.fzNorm ? C.fzNorm(x.nome) : x.nome)); return ctLoad().filter(c => !nomes.has(C.fzNorm ? C.fzNorm(ctCatDe(c.cat)) : ctCatDe(c.cat))); };
function ctRecat(de, para) {      // troca a categoria nas contas (e fornecedores) que usam o nome antigo; devolve quantas contas mudaram
  let n = 0; ctLoad().filter(c => c.cat === de).forEach(c => { if (ctDo("conta_set", { conta: Object.assign({}, c, { cat: para }) })) n++; });
  (store.fornecedores || []).filter(f => f.cat === de).forEach(f => ctDo("fornecedor_set", { fornecedor: Object.assign({}, f, { cat: para }) })); return n;
}
function ctRecatUma(o) {
  const c = ctLoad().find(x => x.id === o.id); if (!c) return; const sel = ctCatSelect("ctRecatSel", c.cat || "");
  const box = el("div", { class: "card-sub", id: "ctRecatBox" }, el("b", { text: "Mudar a categoria de «" + c.desc + "»" }), sel, el("div", { class: "actions" }, el("button", { class: "small primary", type: "button", id: "ctRecatOk", text: "Salvar", onclick: () => { if (sel.value && sel.value !== c.cat) ctDo("conta_set", { conta: Object.assign({}, c, { cat: sel.value }) }); renderContas(); toast("Categoria atualizada."); } }), el("button", { class: "small", type: "button", text: "Cancelar", onclick: () => renderContas() })));
  const old = $("ctRecatBox"); if (old) old.remove(); $("contasBox").prepend(box); try { box.scrollIntoView({ block: "nearest" }); } catch { /* */ }
}
async function ctPlanoNovo() {
  const nome = ((await uiPrompt("Nome da nova categoria (até 24 letras):", "")) || "").replace(/\s+/g, " ").trim().slice(0, 24); if (!nome) return;
  if (ctPlano().some(x => C.fzNorm(x.nome) === C.fzNorm(nome))) { toast("Essa categoria já existe."); return; }
  const g = ((await uiPrompt("Grupo: digite 1 = Receita, 2 = Custo das vendas, 3 = Despesa, 4 = Fora do resultado", "3")) || "3").trim(), grupo = ["receita", "custo", "despesa", "fora"][Number(g) - 1] || "despesa";
  ctPlanoGarante(); ctDo("plano_set", { item: { id: "pc" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), nome, grupo, ativo: true } }); renderContas();
}
async function ctPlanoRenomeia(x) {
  const nome = ((await uiPrompt("Novo nome da categoria:", x.nome)) || "").replace(/\s+/g, " ").trim().slice(0, 24); if (!nome || nome === x.nome) return;
  if (ctPlano().some(y => y.id !== x.id && C.fzNorm(y.nome) === C.fzNorm(nome))) { toast("Já existe uma categoria com esse nome."); return; }
  ctPlanoGarante(); ctDo("plano_set", { item: Object.assign({}, x, { nome }) }); const n = ctRecat(x.nome, nome); renderContas(); toast("Renomeada" + (n ? "; " + n + " conta(s) atualizada(s)." : "."));
}
async function ctPlanoApaga(x) {
  const usos = ctLoad().filter(c => c.cat === x.nome).length;
  if (!(await uiConfirm("Apagar a categoria «" + x.nome + "»?" + (usos ? "\n\n" + usos + " conta(s) usam esse nome e ficarão «fora do plano»; você poderá reclassificar em lote." : ""), { ok: "Apagar", cancel: "Cancelar" }))) return;
  ctPlanoGarante(); ctDo("plano_del", { id: x.id }); renderContas();
}
function ctPlanoRender(box, btn) {
  const lista = ctPlano(), fora = ctForaDoPlano(), det = el("details", { id: "ctPlano" + "Box", open: fora.length ? true : null });
  det.append(el("summary", { text: "📒 Plano de contas (" + lista.filter(x => x.ativo).length + " categorias)" }), el("p", { class: "hint", text: "Cada conta é lançada numa categoria; o DRE gerencial soma por grupo. Já vem pronto: renomeie, apague ou inclua as suas. Resultado gerencial, para decidir no dia a dia: a carga tributária real deve ser confirmada com o contador." }));
  Object.entries(C.PLANO_GRUPOS).forEach(([g, rot]) => {
    const l = lista.filter(x => x.grupo === g); det.append(el("h4", { text: rot }));
    l.forEach(x => { const uso = ctLoad().filter(c => c.cat === x.nome).length; det.append(el("div", { class: "loja-row" + (x.ativo ? "" : " is-off") }, el("span", { class: "grow", text: x.nome + (uso ? " · " + uso + " conta(s)" : "") + (x.ativo ? "" : " (desativada)") }),
      btn("✏️", () => ctPlanoRenomeia(x), "", null), btn(x.ativo ? "⏸" : "▶", () => { ctPlanoGarante(); ctDo("plano_set", { item: Object.assign({}, x, { ativo: !x.ativo }) }); renderContas(); }, "", null), btn("✕", () => ctPlanoApaga(x), "", null))); });
  });
  det.append(el("div", { class: "actions" }, btn("➕ Nova categoria", ctPlanoNovo, "primary", "ctPlanoNovo")));
  if (fora.length) {
    const sel = ctCatSelect("ctForaSel", "Outras");
    det.append(el("div", { id: "ctForaBox", class: "card-sub" }, el("b", { text: fora.length + " conta(s) com categoria fora do plano" }), el("p", { class: "hint", text: fora.slice(0, 4).map(c => c.desc + " (" + (c.cat || "sem categoria") + ")").join(" · ") + (fora.length > 4 ? "…" : "") }), sel,
      el("div", { class: "actions" }, btn("Reclassificar todas", () => { fora.forEach(c => ctDo("conta_set", { conta: Object.assign({}, c, { cat: sel.value }) })); renderContas(); toast(fora.length + " conta(s) reclassificada(s)."); }, "primary", "ctForaOk"))));
  }
  box.append(det);
}


/* ---------- Do leitor de códigos: «🧾 Nota fiscal (NFC-e)» — chave do QR + texto colado da consulta pública ---------- */
const nfCnpj = c => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
let nfWait = null;
function nfceDoLeitor(nf) {
  const box = $("contaQuick"); if (!box) return; const M = CT(), hoje = M.hojeISO(), ref = "nfce:" + nf.chave;
  const conhecido = C.achaFornecedor(store, { doc: nf.cnpj, nome: "" }), dupe = ctLoad().find(c => c.ref === ref);
  const f = (id, label, input) => el("div", { class: "field" }, el("label", { for: id, text: label }), input);
  let dados = null, nfMatch = [];
  const lerTexto = txt => {
    const r = C.nfceTexto(txt); if (!r.itens.length && !isFinite(r.total)) { $("nfMsg").textContent = r.avisos[0] || "Não reconheci a nota."; return false; }
    dados = r; $("nfMsg").textContent = ""; nfWaitStop();
    const lista = $("nfItens"); lista.replaceChildren(...r.itens.map(i => el("div", { class: "loja-row" }, el("span", { class: "grow", text: i.desc }), el("span", { class: "hint", text: (isFinite(i.qtd) ? i.qtd : "") + " " + i.un + " × " + (isFinite(i.vu) ? fmtMoney(i.vu) : "") }), el("b", { text: fmtMoney(i.vt) }))));
    $("nfAvisos").replaceChildren(...r.avisos.map(a => el("p", { class: "warn", role: "alert", text: "⚠ " + a })));
    if (isFinite(r.total)) $("nfValor").value = C.moneyMask(String(Math.round(r.total * 100)));
    if (r.emitente && !$("nfForn").value) $("nfForn").value = ctBonito(r.emitente).slice(0, 40);
    if (r.data && M.dataOk(r.data)) $("nfVenc").value = r.data;
    const mt = C.nfceMatchProdutos(store.products, r.itens), cb = $("nfCustos"); cb.replaceChildren();
    if (mt.length && (store.products || []).length) { cb.append(el("b", { text: "💲 Atualizar o custo dos produtos" }), el("p", { class: "hint", text: "Escolha o produto de cada item para gravar o custo da compra (valor por unidade da nota). Deixe «não atualizar» no que não quiser. Confira a unidade (kg, caixa…)." }));
      mt.forEach((m, k) => { const sel = el("select", { id: "nfCusto" + k, "aria-label": "Produto para " + m.desc }, el("option", { value: "", text: "não atualizar" }), ...store.products.filter(p => !p.off).map(p => el("option", { value: p.id, text: p.name }))); sel.value = m.pid;
        cb.append(el("div", { class: "field" }, el("label", { for: "nfCusto" + k, text: m.desc + " · " + (isFinite(m.vu) ? fmtMoney(m.vu) : "?") + (m.variacao === null ? "" : " (custo atual " + fmtMoney(m.custoAtual) + ", " + (m.variacao >= 0 ? "+" : "") + String(m.variacao).replace(".", ",") + "%)") }), sel)); }); }
    nfMatch = mt;
    $("nfLer").classList.remove("hidden"); return true;
  };
  const nfWaitStop = () => { if (nfWait) { window.removeEventListener("focus", nfWait); document.removeEventListener("visibilitychange", nfWait); nfWait = null; } const w = $("nfAguarda"); if (w) w.classList.add("hidden"); };
  const doClip = async quiet => { try { const tx = await navigator.clipboard.readText(); if (tx && tx.length > 20) { if (lerTexto(tx)) toast("Nota lida da área de transferência."); } else if (!quiet) $("nfMsg").textContent = "A área de transferência está vazia. Copie a nota (Ctrl+A, Ctrl+C) e tente de novo."; } catch { if (!quiet) $("nfMsg").textContent = "O navegador não deixou ler a área de transferência. Cole o texto no campo abaixo."; } };
  const aguarda = () => { nfWaitStop(); nfWait = () => { if (document.visibilityState === "visible") doClip(true); }; window.addEventListener("focus", nfWait); document.addEventListener("visibilitychange", nfWait); $("nfAguarda").classList.remove("hidden"); };
  box.replaceChildren(el("b", { text: "🧾 Nota fiscal (NFC-e)" }),
    el("p", { class: "hint", id: "nfFatos", text: "Emitente CNPJ " + nfCnpj(nf.cnpj) + " · " + nf.ufSigla + " · emitida em " + String(nf.mes).padStart(2, "0") + "/" + nf.ano + " · " + (nf.mod === "65" ? "NFC-e" : "NF-e") + " nº " + nf.numero + " série " + nf.serie + (nf.dvOk ? " · chave válida ✅" : " · ⚠ dígito verificador não confere: pode ser QR adulterado ou lido errado") }),
    nf.suspeita ? el("p", { class: "warn", id: "nfSuspeita", role: "alert", text: "⚠ Este QR aponta para «" + nf.suspeita + "», que não é um site do governo (.gov.br). Não abra: pode ser golpe. O app só usa a chave da nota." }) : "",
    dupe ? el("p", { class: "warn", id: "nfDup", role: "alert", text: "⚠ Esta nota já foi lançada (" + dupe.desc + "). Não lance de novo." }) : "",
    conhecido ? el("p", { class: "hint", id: "nfKnown", text: "Fornecedor conhecido: " + conhecido.nome + "." }) : "",
    el("p", { class: "hint", text: "O QR traz só a chave da nota, não os itens. Para ver os itens: consulte na SEFAZ, resolva o captcha, copie a página inteira (Ctrl+A, Ctrl+C) e volte aqui; o app lê sozinho." }),
    el("div", { class: "actions" }, nf.url ? el("button", { id: "nfConsulta", type: "button", class: "primary", text: "Consultar na SEFAZ", onclick: () => { if (!window.open(nf.url, "_blank", "noopener")) toast("O navegador bloqueou a nova aba."); aguarda(); } }) : "", el("button", { id: "nfClip", type: "button", text: "Ler área de transferência", onclick: () => doClip(false) })),
    el("p", { class: "hint hidden", id: "nfAguarda", role: "status", text: "⏳ Aguardando você copiar a nota e voltar para este app…" }),
    el("div", { class: "field" }, el("label", { for: "nfCola", text: "Ou cole aqui o texto da nota" }), el("textarea", { id: "nfCola", rows: "3", placeholder: "Cole o texto da consulta da nota" }), el("button", { id: "nfColaBtn", type: "button", class: "small", text: "Ler texto", onclick: () => lerTexto($("nfCola").value) })),
    el("p", { class: "bad", id: "nfMsg", role: "alert" }), el("div", { id: "nfAvisos" }),
    el("div", { id: "nfLer", class: "hidden" }, el("div", { class: "loja-list", id: "nfItens" }), el("div", { id: "nfCustos", class: "card-sub" }),
      f("nfForn", "Fornecedor", el("input", { id: "nfForn", type: "text", maxlength: "40", list: "nfFornList", autocomplete: "off", value: conhecido ? conhecido.nome : "" })), el("datalist", { id: "nfFornList" }, ...(store.fornecedores || []).map(x => el("option", { value: x.nome }))),
      el("div", { class: "field-row" }, f("nfValor", "Valor total", el("input", { id: "nfValor", type: "text", inputmode: "numeric", autocomplete: "off", oninput: e => { e.target.value = C.moneyMask(e.target.value); } })), f("nfVenc", "Data / vencimento", el("input", { id: "nfVenc", type: "date", value: hoje }))),
      f("nfCat", "Categoria", ctCatSelect("nfCat", conhecido && conhecido.cat ? conhecido.cat : "Mercadoria")),
      el("label", { class: "check-row" }, el("input", { id: "nfPaga", type: "checkbox", checked: true }), " Já paguei (compra no balcão)"),
      el("div", { class: "actions" }, !dupe ? el("button", { id: "nfLanca", type: "button", class: "primary", text: "➕ Lançar compra", onclick: () => {
        const venc = $("nfVenc").value || hoje, r = ctCriaConta({ tipo: "pagar", fornNome: $("nfForn").value || (dados && dados.emitente) || "Compra NFC-e", doc: nf.cnpj, desc: "NFC-e " + nf.numero, valor: C.moneyParse($("nfValor").value || ""), venc, cat: $("nfCat").value, ref });
        if (r.erros) { $("nfMsg").textContent = r.erros[0]; return; } if (r.dup) { $("nfMsg").textContent = "Já lançada."; return; }
        if ($("nfPaga").checked) ctDo("conta_pago", { id: r.item.id, venc: r.item.venc, pago: venc });
        let nCusto = 0; nfMatch.forEach((m, k) => { const sel = $("nfCusto" + k), p = sel && sel.value ? store.products.find(x => x.id === sel.value) : null; if (p && isFinite(m.vu) && m.vu > 0) { p.cost = m.vu; emit("product_set", { product: p }); nCusto++; } });
        if (nCusto) { saveStore(); if (typeof renderProd === "function") renderProd(); }
        box.classList.add("hidden"); nfWaitStop(); toast("Compra guardada em Você › Contas." + (typeof nCusto === "number" && nCusto ? " Custo atualizado em " + nCusto + " produto(s)." : ""));
      } }) : "", el("button", { class: "small", type: "button", text: "Fechar", onclick: () => { box.classList.add("hidden"); nfWaitStop(); } }))));
  box.classList.remove("hidden");
}

/* Atalho «🧾 Ler nota fiscal»: abre o leitor e liga a câmera (Contas, florzinha e menu ⋮ do administrador). O QR da NFC-e abre sozinho o botão da nota. */
async function nfceAtalho() {
  try { await go("read"); } catch (e) { PeppeGuard.log("nfce:go", e); }
  try { const m = $("admMenu"); if (m) m.classList.add("hidden"); if (typeof startCamera === "function" && !running) await startCamera(); } catch (e) { PeppeGuard.log("nfce:cam", e); }
  toast("Aponte a câmera para o QR da nota fiscal.");
}
