/* Leitor QR - Peppe · js/nfe.js
 * Lançar nota fiscal (XML de NF-e/NFC-e) no estoque: lê o arquivo no próprio aparelho, CONFERE a consistência (chave, protocolo, CNPJ, somas, GTIN, NCM),
 * liga cada item ao catálogo (por código de barras ou nome parecido) e dá entrada. Nada sai do aparelho; o XML não é alterado nem guardado
 * (só um resumo: chave, número, emitente, total) — assim a mesma nota não entra duas vezes.
 * Ideia do "Corretor XML": base de referência × arquivo → ok / divergente / novo, edição em massa com prévia antes de aplicar.
 * Limite: confere consistência, NÃO a tributação (isso é com o contador). Depende de: base.js, core.js, loja.js (store, saveStore, emit, newId, render*). Script clássico.
 */
PeppeGuard.mod("nfe");
const nfeState = { nota: null, rows: [], margin: 30, group: "", name: "", contas: true };
const NFE_BLOCK = new Set(["duplicada", "nao_autorizada", "chave", "sem_itens"]);

function nfeParse(text) {
  if (!text || text.length > 5e6) return { error: "Arquivo vazio ou grande demais (limite 5 MB)." };
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) return { error: "Este XML usa declarações externas (DOCTYPE/ENTITY) e foi recusado por segurança." };
  const doc = new DOMParser().parseFromString(text, "text/xml");
  if (doc.getElementsByTagName("parsererror").length) return { error: "Não consegui ler este XML (arquivo corrompido ou incompleto)." };
  const q = (n, name) => { if (!n) return null; const l = n.getElementsByTagNameNS("*", name); return l.length ? l[0] : null; };
  const tx = (n, name) => { const e = q(n, name); return e ? e.textContent.trim() : ""; };
  const inf = q(doc, "infNFe");
  if (!inf) return { error: q(doc, "infEvento") ? "Este XML é um EVENTO (cancelamento/carta de correção), não a nota. Use o XML da própria nota." : "Este XML não é uma NF-e/NFC-e (não achei <infNFe>)." };
  const ide = q(inf, "ide"), emit = q(inf, "emit"), tot = q(inf, "ICMSTot"), prot = q(doc, "infProt");
  const items = [...inf.getElementsByTagNameNS("*", "det")].map((d, i) => {
    const p = q(d, "prod"); const g = n => tx(p, n);
    return { n: d.getAttribute("nItem") || String(i + 1), cProd: g("cProd"), cEAN: g("cEAN"), cEANTrib: g("cEANTrib"), xProd: g("xProd"), NCM: g("NCM"), CFOP: g("CFOP"), uCom: g("uCom"), qCom: g("qCom"), vUnCom: g("vUnCom"), vProd: g("vProd"), vDesc: g("vDesc"), vFrete: g("vFrete"), vSeg: g("vSeg"), vOutro: g("vOutro") };
  });
  const cobr = q(inf, "cobr"), dups = cobr ? [...cobr.getElementsByTagNameNS("*", "dup")].slice(0, 36).map(d => ({ nDup: tx(d, "nDup"), dVenc: tx(d, "dVenc"), vDup: tx(d, "vDup") })) : [];
  const T = {}; ["vProd", "vDesc", "vFrete", "vSeg", "vOutro", "vNF", "vST", "vFCPST", "vICMSDeson", "vII", "vIPI", "vIPIDevol"].forEach(k => { const v = tx(tot, k); if (v !== "") T[k] = v; });
  return { nota: {
    chave: (inf.getAttribute("Id") || "").replace(/^NFe/i, ""), idChave: prot ? tx(prot, "chNFe") : "", nNF: tx(ide, "nNF"), serie: tx(ide, "serie"), mod: tx(ide, "mod"), dhEmi: tx(ide, "dhEmi") || tx(ide, "dEmi"),
    emit: { doc: tx(emit, "CNPJ") || tx(emit, "CPF"), nome: tx(emit, "xNome") || tx(emit, "xFant") }, items, dups, total: T, prot: prot ? { cStat: tx(prot, "cStat"), nProt: tx(prot, "nProt") } : null, signed: !!q(doc, "Signature") } };
}

function nfeRows(nota) {
  return C.nfeMatch(nota, store.products).map(m => {
    const it = m.item, mult = 1, cost = C.nfeUnitCost(it, mult), cand = m.product;
    return { it, m, action: m.how === "gtin" ? "link" : "new", pid: cand ? cand.id : "", mult, price: C.nfePrice(cost, nfeState.margin), priceEdited: false, name: C.nfeTitle(it.xProd) };
  });
}
function nfeRecalcPrices() { nfeState.rows.forEach(r => { if (!r.priceEdited) r.price = C.nfePrice(C.nfeUnitCost(r.it, r.mult), nfeState.margin); }); }
const nfeDate = s => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString(LANGTAG[lang]); };

function nfeRender() {
  const box = $("nfePanel"); box.replaceChildren(); const n = nfeState.nota; if (!n) { nfeHistory(); return; }
  const issues = C.nfeCheck(n, { known: (store.notes || []).map(x => x.chave) }), errs = issues.filter(i => i.level === "erro"), blocked = errs.some(i => NFE_BLOCK.has(i.code));
  box.append(el("div", { class: "card-sub" }, el("b", { text: "NF " + (n.nNF || "?") + (n.serie ? "/" + n.serie : "") + " · " + (n.emit.nome || "emitente?") }),
    el("div", { class: "hint", text: [nfeDate(n.dhEmi), n.total.vNF ? fmtMoney(Number(n.total.vNF)) : "", (n.items.length) + " item(ns)"].filter(Boolean).join(" · ") }),
    el("div", { class: "hint nfe-key", text: C.nfeFmtChave(n.chave) })));
  const vb = el("div", { class: "nfe-checks", role: "status" });
  if (!issues.length) vb.append(el("p", { class: "ok-line", text: "✅ Nota consistente: chave, protocolo, CNPJ, somas, códigos de barras e NCM conferem." }));
  issues.forEach(i => vb.append(el("p", { class: i.level === "erro" ? "bad-line" : "warn-line", text: (i.level === "erro" ? "⛔ " : "⚠️ ") + i.text })));
  vb.append(el("p", { class: "hint", text: "Isto confere a consistência do arquivo. Não valida tributação nem substitui a consulta oficial da nota — para isso fale com o contador." }));
  box.append(vb);
  const pc = C.nfeParcelas(n);
  if (pc.parcelas.length) box.append(el("div", { class: "card-sub", id: "nfeParcelas" }, el("label", { class: "chk" }, el("input", { id: "nfeContas", type: "checkbox", checked: nfeState.contas ? "" : null, onchange: e => { nfeState.contas = e.target.checked; } }), el("span", { text: " Criar " + pc.parcelas.length + " conta(s) a pagar com as parcelas da nota" })),
    el("div", { class: "hint", text: pc.parcelas.map(x => x.i + "/" + pc.parcelas.length + " · " + x.venc.slice(8) + "/" + x.venc.slice(5, 7) + " · " + fmtMoney(x.valor)).join("  |  ") }), pc.aviso ? el("p", { class: "warn-line", text: "⚠️ " + pc.aviso }) : ""));
  else box.append(el("p", { class: "hint", id: "nfeSemParcelas", text: "Esta nota não traz parcelas (pagamento à vista ou sem cobrança). Se houver boleto, leia o boleto no leitor e toque em ➕ Criar conta a pagar." }));
  const ctrl = el("div", { class: "field-row" },
    el("div", { class: "field" }, el("label", { for: "nfeMargin", text: "Margem para o preço (%)" }), el("input", { id: "nfeMargin", type: "number", min: "0", max: "500", inputmode: "decimal", value: String(nfeState.margin) })),
    el("div", { class: "field" }, el("label", { for: "nfeGroup", text: "Grupo dos produtos novos" }), el("input", { id: "nfeGroup", type: "text", maxlength: "24", value: nfeState.group, placeholder: "ex.: Bebida" })));
  box.append(ctrl);
  $("nfeMargin").oninput = e => { nfeState.margin = Math.max(0, Number(e.target.value) || 0); nfeRecalcPrices(); nfeRenderRows(); };
  $("nfeGroup").oninput = e => { nfeState.group = e.target.value; };
  box.append(el("div", { id: "nfeRows" }), el("p", { id: "nfeSum", class: "hint", role: "status" }));
  box.append(el("div", { class: "actions" }, el("button", { id: "nfeGo", class: "primary", type: "button", text: "Lançar no estoque", onclick: nfeGo, disabled: blocked ? "" : null }), el("button", { type: "button", text: "Cancelar", onclick: () => { nfeState.nota = null; nfeRender(); } })));
  if (blocked) box.append(el("p", { class: "bad-line", text: "Lançamento bloqueado: corrija o problema marcado acima (nota duplicada, não autorizada ou chave inválida)." }));
  nfeRenderRows();
}
function nfeRenderRows() {
  const box = $("nfeRows"); if (!box) return; box.replaceChildren();
  nfeState.rows.forEach((r, i) => {
    const it = r.it, sel = el("select", { "aria-label": "O que fazer com o item " + it.n });
    if (r.m.product) sel.append(el("option", { value: "link", text: "Entrar em: " + r.m.product.name + (r.m.how === "similar" ? " (parecido)" : "") }));
    sel.append(el("option", { value: "new", text: "Criar produto novo" }), el("option", { value: "skip", text: "Ignorar este item" }));
    sel.value = r.action === "link" && !r.m.product ? "new" : r.action;
    sel.onchange = () => { r.action = sel.value; nfeRenderRows(); };
    const mult = el("input", { type: "number", min: "1", step: "1", value: String(r.mult), inputmode: "numeric", "aria-label": "Unidades por " + (it.uCom || "embalagem") });
    mult.onchange = () => { r.mult = Math.max(1, Math.floor(Number(mult.value) || 1)); nfeRecalcPrices(); nfeRenderRows(); };
    const price = el("input", { type: "text", inputmode: "decimal", value: r.price ? C.moneyMask(String(Math.round(r.price * 100))) : "", "aria-label": "Preço de venda" });
    price.oninput = () => { price.value = C.moneyMask(price.value); r.price = C.moneyParse(price.value) || 0; r.priceEdited = true; };
    const gt = C.nfeGtin(it), cost = C.nfeUnitCost(it, r.mult);
    const badge = r.m.how === "gtin" ? "✓ já cadastrado" : r.m.how === "similar" ? "❓ parecido com um produto" : "🆕 novo";
    box.append(el("div", { class: "nfe-item" + (r.action === "skip" ? " skip" : "") },
      el("div", { class: "nfe-top" }, el("b", { text: C.nfeTitle(it.xProd) || it.xProd }), el("span", { class: "ptag", text: badge })),
      el("div", { class: "hint", text: [gt ? "GTIN " + gt : "sem código de barras", it.NCM ? "NCM " + it.NCM : "sem NCM", (it.qCom || "?") + " " + (it.uCom || "") + " × " + fmtMoney(Number(it.vUnCom) || 0)].join(" · ") }),
      el("div", { class: "field-row" }, el("div", { class: "field grow" }, sel),
        r.action === "skip" ? null : el("div", { class: "field" }, el("label", { text: "Unid. por " + (it.uCom || "emb.") }), mult),
        r.action === "new" ? el("div", { class: "field" }, el("label", { text: "Preço venda" + (cost ? " (custo " + fmtMoney(cost) + ")" : "") }), price) : null)));
  });
  const ch = nfeChoices(), done = ch.filter(c => c.action !== "skip").length, qty = nfeState.rows.reduce((s, r, i) => s + (ch[i].action === "skip" ? 0 : Math.round((Number(r.it.qCom) || 0) * r.mult)), 0), nw = ch.filter(c => c.action === "new").length;
  const sm = $("nfeSum"); if (sm) sm.textContent = done + " item(ns) · " + qty + " unidade(s) entram no estoque · " + nw + " produto(s) novo(s)" + (nfeState.rows.some((r, i) => ch[i].action === "new" && !r.price) ? " · atenção: há produto novo sem preço" : "");
}
const nfeChoices = () => nfeState.rows.map(r => ({ action: r.action === "link" && !r.m.product ? "new" : r.action, pid: r.m.product ? r.m.product.id : "", mult: r.mult, price: r.price, name: r.name, group: nfeState.group.trim().slice(0, 24) }));

async function nfeGo() {
  const n = nfeState.nota; if (!n) return;
  const issues = C.nfeCheck(n, { known: (store.notes || []).map(x => x.chave) }), errs = issues.filter(i => i.level === "erro");
  if (errs.some(i => NFE_BLOCK.has(i.code))) { toast("Lançamento bloqueado pela conferência."); return; }
  const ch = nfeChoices(); if (!ch.some(c => c.action !== "skip")) { toast("Nenhum item para lançar."); return; }
  if (errs.length && !(await uiConfirm("A conferência achou " + errs.length + " erro(s) nesta nota. Lançar mesmo assim?", { danger: true, ok: "Lançar mesmo assim" }))) return;
  const r = C.nfeApply(store, n, ch, new Date(), newId);
  if (!r.items) { toast("Nada foi lançado (itens sem quantidade?)."); return; }
  saveStore(); r.events.forEach(e => emit(e.kind, e.payload));
  let nContas = 0; if (nfeState.contas && typeof ctCriaConta === "function") { const pc = C.nfeParcelas(n); pc.parcelas.forEach(x => { const c = ctCriaConta({ tipo: "pagar", desc: "NF " + (n.nNF || "?") + " parc. " + x.i + "/" + pc.parcelas.length, valor: x.valor, venc: x.venc, cat: "Mercadoria", fornNome: ctBonito(n.emit.nome), doc: n.emit.doc, ref: "nfe:" + n.chave + ":" + x.i }); if (c.item) nContas++; }); }
  nfeState.nota = null; nfeState.rows = []; lojaRender(); nfeRender(); toast((nContas ? "✅ " + nContas + " conta(s) a pagar criada(s) · " : "") + "✅ Nota lançada: " + r.qty + " unidade(s) em " + r.items + " item(ns)" + (r.created ? " · " + r.created + " produto(s) novo(s)" : ""));
}
function nfeHistory() {
  const box = $("nfePanel"), list = (store.notes || []).slice(-5).reverse(); if (!list.length) return;
  box.append(el("div", { class: "hint", text: "Últimas notas lançadas" }));
  list.forEach(x => box.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: "NF " + x.nf + " · " + (x.emit || "") }), el("span", { class: "hint", text: (x.total ? fmtMoney(x.total) + " · " : "") + x.n + " item(ns) · " + nfeDate(x.ts) }))));
}
async function nfeLoadFile(file) {
  if (!file) return;
  let text = ""; try { text = await file.text(); } catch { toast("Não consegui ler o arquivo."); return; }
  const r = nfeParse(text); if (r.error) { nfeState.nota = null; nfeRender(); toast(r.error); return; }
  nfeState.nota = r.nota; nfeState.name = file.name; nfeState.rows = nfeRows(r.nota); nfeRender();
  try { $("nfePanel").scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* */ }
}
PeppeGuard.step("nfe#1", () => {
  const f = $("nfeFile"); if (!f) return;
  f.onchange = async e => { for (const file of [...e.target.files].slice(0, 1)) await nfeLoadFile(file); e.target.value = ""; };
  nfeRender();
});
