/* Leitor QR - Peppe · js/contafinal.js
 * «Conta no final»: o cliente consome durante o evento e paga tudo só no fim.
 *  - Ligar em Ajustes → Modo avançado. Aparece a aba «🧾 Conta no final» no «Você» (só contas abertas; quem fechou some da lista).
 *  - Cada retirada baixa o estoque na hora e abre o WhatsApp com a lista + total até agora (o vendedor toca em enviar = prova de entrega).
 *  - Desfazer item: devolve ao estoque e manda mensagem de correção. Fechar: resumo final por WhatsApp e pagamento em dinheiro/cartão/Pix, em partes.
 *  - As contas ficam neste aparelho (chave peppe-tab, entra no backup). A baixa de estoque sincroniza como qualquer movimento; a conta em si, não.
 * Depende de: base.js, core.js (tab*), loja.js (store, saveStore, emit, lojaTab), pix (voceCharge, voceCur), preview (pvDesktop)
 */
"use strict";
PeppeGuard.mod("contafinal");

let tabs = C.tabClean(jget("peppe-tab", [])), tbView = "", tbShowClosed = false, tbSrc = "";   // tbSrc: "btn" (botões do Você, sem estoque) | "prod" (produtos do estoque)
const tbDraft = new Map(), saveTabs = () => jset("peppe-tab", tabs), tbOn = () => !!(settings.tabAcc && settings.tabAcc.on);
const tbAcc = id => tabs.find(a => a.id === id), tbM = v => fmtMoney(v), tbHm = iso => { try { return new Date(iso).toLocaleTimeString(LANGTAG[lang], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const tbLabel = () => String((settings.mergeLabel || "")).trim();
const tbDesktop = () => !(navigator.userAgentData ? navigator.userAgentData.mobile : /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ""));   // no PC o emoji «astral» chega como � no WhatsApp Web
function tbSend(acc, text) {   // abre o WhatsApp com o texto pronto; quem vende toca em «enviar»
  if (tbDesktop()) text = String(text).replace(/[\u2600-\u27BF\u2B00-\u2BFF\u2300-\u23FF\uFE0F]/g, "");   // PC: o WhatsApp Web mostra � nesses símbolos
  openUrl(C.waLink(acc.phone, text, { noAstral: tbDesktop() }), "peppe_wa");
}
function tbHead(acc) { return "🧾 " + t("tb_msg_head", { n: acc.name }) + (acc.num ? " · " + acc.num : "") + (tbLabel() ? " · " + tbLabel() : ""); }
function tbUsed(acc) { return C.tabItems(acc).filter(i => i.price > 0).map(i => i.qty + "× " + i.name).join(", "); }
function tbMsgWithdraw(acc, lines, now) {
  const sub = lines.reduce((s, l) => s + l.qty * l.price, 0), rows = lines.map(l => "• " + l.qty + "× " + l.name + " — " + tbM(l.qty * l.price));
  return [tbHead(acc), t("tb_msg_w", { h: tbHm(now.toISOString()) }), ...rows, t("tb_msg_sub", { v: tbM(Math.round(sub * 100) / 100) }), "", t("tb_msg_used", { v: tbUsed(acc) }), "*" + t("tb_msg_tot", { v: tbM(C.tabTotal(acc)) }) + "*", t("tb_msg_foot")].join("\n");
}
function tbMsgFix(acc, l) { return [tbHead(acc), t("tb_msg_fix", { q: String(l.qty), p: l.name, v: tbM(l.qty * l.price) }), "*" + t("tb_msg_fix_tot", { v: tbM(C.tabTotal(acc)) }) + "*"].join("\n"); }
function tbMsgFinal(acc) {
  const rows = C.tabItems(acc).map(i => "• " + i.qty + "× " + i.name + " — " + tbM(i.qty * i.price)), paid = C.tabPaid(acc), rest = C.tabRemaining(acc);
  const pays = (acc.pays || []).map(p => "✔ " + tbHm(p.ts) + " · " + tbMethod(p.method) + " — " + tbM(p.amount));
  return [tbHead(acc).replace("🧾 ", "✅ "), t("tb_msg_final") + ":", ...rows, "*" + t("tb_msg_total", { v: tbM(C.tabTotal(acc)) }) + "*", ...(paid ? [...pays, "*" + t("tb_msg_rest", { v: tbM(rest) }) + "*"] : []), rest > 0 ? t("tb_msg_pay") : t("tb_msg_thanks")].join("\n");
}
function tbPixPending(acc) {   // Pix da conta que ainda não foi conferido no banco (cobrança sem «recebido»)
  return (acc.pays || []).filter(p => p.method === "pix").filter(p => { const sale = store.sales.find(x => x.id === p.sale), c = sale && sale.chargeId ? charges.find(x => x.id === sale.chargeId) : null; return !c || C.bankState(c, null) !== "ok"; }).length;   // «recebido» por confiança/foto NÃO basta: só vale a conferência no banco
}
async function tbSendReceipt(acc) {   // comprovante/resumo final: cliente entende como «quitado», então confirma o banco antes
  if (tbPixPending(acc) && !(await uiConfirm(t("tb_conf_q"), { ok: t("tb_conf_ok"), cancel: t("tb_conf_no") }))) { toast(t("tb_conf_later"), 6000); return; }
  tbSend(acc, tbMsgFinal(acc));
}
const tbMethod = m => m === "dinheiro" ? t("cx_cash") : m === "cartao" ? t("cx_card") : "Pix";
function tbMsgWelcome(acc) { return [tbHead(acc).replace("🧾 ", "👋 "), t("tb_msg_welcome", { n: acc.name }), t("tb_msg_welcome2"), t("tb_msg_welcome3")].join("\n"); }
const tbNorm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
function tbFind(q) {   // filtro coringa: nome (qualquer pedaço, sem acento) OU telefone (qualquer pedaço dos dígitos); contas (abertas e fechadas) + clientes cadastrados
  const qn = tbNorm(q), qd = String(q || "").replace(/\D/g, ""), onlyDigits = qd && /^[\d\s()+.\-]+$/.test(String(q)), seen = new Map();
  if (!qn && !qd) return [];
  const add = (name, phone, acc) => {
    const d = C.phoneDigits(phone), nn = tbNorm(name); if (!nn) return;
    const hit = onlyDigits ? (d && d.includes(qd)) : (nn.includes(qn) || (qd.length >= 3 && d.includes(qd)));
    if (!hit) return;
    const key = nn + "|" + d, cur = seen.get(key) || { name: String(name).replace(/\s+/g, " ").trim().slice(0, 40), phone: d, open: null, last: null };
    if (acc && acc.status === "open") cur.open = acc; else if (acc && (!cur.last || String(acc.closedAt || acc.ts) > String(cur.last.closedAt || cur.last.ts))) cur.last = acc;
    seen.set(key, cur);
  };
  tabs.forEach(a => add(a.name, a.phone, a));
  (typeof clients !== "undefined" ? clients : []).forEach(c => add(c.name, c.phone, null));
  return [...seen.values()].sort((x, y) => (y.open ? 1 : 0) - (x.open ? 1 : 0) || tbNorm(x.name).localeCompare(tbNorm(y.name))).slice(0, 5);
}
function tbNew(after) {
  if (typeof after !== "function") after = null;
  tbModal(b => {
    b.append(el("h2", { text: "➕ " + t("tb_new") }), el("p", { class: "hint", text: t("tb_new_hint") }),
      el("div", { class: "field" }, el("label", { for: "tbQ", text: "🔎 " + t("tb_search") }), el("input", { id: "tbQ", type: "search", maxlength: "40", autocomplete: "off", placeholder: t("tb_search_ph") })),
      el("div", { id: "tbSug", class: "tb-sug", role: "listbox" }),
      el("h3", { text: t("tb_new_data") }),
      el("div", { class: "field" }, el("label", { for: "tbNm", text: t("tb_ask_name") }), el("input", { id: "tbNm", type: "text", maxlength: "40", autocomplete: "off" })),
      el("div", { class: "field" }, el("label", { for: "tbPh", text: t("tb_ask_phone") }), el("input", { id: "tbPh", type: "tel", inputmode: "numeric", autocomplete: "off", maxlength: "15", placeholder: "(14) 99999-9999" })),
      el("p", { id: "tbPhChk", class: "hint" }),
      el("div", { class: "actions" }, el("button", { id: "tbNewGo", type: "button", class: "primary", disabled: true, text: "✅ " + t("tb_create") }), el("button", { id: "tbNewWel", type: "button", class: "primary", disabled: true, text: "📲 " + t("tb_create_wel") }), el("button", { type: "button", text: t("cancel"), onclick: tbModalClose })));
    const q = b.querySelector("#tbQ"), sug = b.querySelector("#tbSug"), nm = b.querySelector("#tbNm"), ph = b.querySelector("#tbPh"), chk = b.querySelector("#tbPhChk"), go = b.querySelector("#tbNewGo"), gw = b.querySelector("#tbNewWel");
    const upd = () => { const d = C.phoneDigits(ph.value), ok = C.phoneOk(d), name = nm.value.replace(/\s+/g, " ").trim();
      chk.textContent = !d ? "" : ok ? "✔ " + t("tb_confere", { v: C.phoneMask(d) }) : d.length < 11 ? t("tb_phone_short", { n: String(11 - d.length) }) : t("tb_bad_phone"); chk.classList.toggle("warn", !!d && !ok);
      go.disabled = gw.disabled = !(name && ok); };
    const pick = r => { if (r.open) { tbModalClose(); tbView = r.open.id; tbDraft.clear(); tbRender(); if (after) after(r.open); return; } nm.value = r.name; ph.value = r.phone ? C.phoneMask(r.phone) : ""; upd(); (r.phone ? go : ph).focus(); };
    const draw = () => {
      sug.replaceChildren(); const v = q.value.trim(); if (!v) return;
      tbFind(v).forEach(r => sug.append(el("button", { type: "button", class: "tb-sug-row", role: "option", onclick: () => pick(r) }, el("b", { text: r.name }), el("span", { class: "hint", text: " · " + (r.phone ? C.phoneMask(r.phone) : t("tb_no_phone")) }),
        el("span", { class: "hint", text: r.open ? " · 🟢 " + t("tb_st_open") + " (" + tbM(C.tabTotal(r.open)) + ")" : r.last ? " · " + t("tb_last_closed", { d: new Date(r.last.closedAt || r.last.ts).toLocaleDateString(LANGTAG[lang]), v: tbM(C.tabTotal(r.last)) }) : "" }))));
      const digits = /^[\d\s()+.\-]+$/.test(v);
      sug.append(el("button", { type: "button", class: "tb-sug-row tb-sug-new", onclick: () => { if (digits) { ph.value = C.phoneMask(v); upd(); nm.focus(); } else { nm.value = v.slice(0, 40); upd(); ph.focus(); } } }, "➕ " + t("tb_as_new", { v: v.slice(0, 24) })));
    };
    q.oninput = draw; ph.oninput = () => { ph.value = C.phoneMask(ph.value); upd(); }; nm.oninput = upd;
    go.onclick = () => tbCreate(nm.value, ph.value, after, false); gw.onclick = () => tbCreate(nm.value, ph.value, after, true);
    q.focus();
  });
}
const tbSaldosOf = acc => tabs.filter(a => a.id !== acc.id && a.status === "closed" && a.phone && a.phone === acc.phone && tbNorm(a.name) === tbNorm(acc.name) && C.tabRemaining(a) > 0.009);
function tbSaldoOffer(acc) {   // a pessoa já tem saldo de outra conta: o vendedor decide (nunca soma sozinho)
  const list = tbSaldosOf(acc); if (!list.length) { tbModalClose(); return; }
  tbModal(b => {
    b.append(el("h2", { text: "💼 " + t("tb_so_title", { n: acc.name }) }), el("p", { class: "hint", text: t("tb_so_hint") }));
    list.forEach(o => { const r = C.tabRemaining(o);
      b.append(el("div", { class: "tb-wel" }, el("b", { text: t("tb_so_line", { v: tbM(r), c: o.num || "", d: new Date(o.closedAt || o.ts).toLocaleDateString(LANGTAG[lang]) }) }),
        el("div", { class: "actions" },
          el("button", { type: "button", class: "primary", text: "➕ " + t("tb_so_add"), onclick: () => tbSaldoAdd(acc, o) }),
          el("button", { type: "button", text: "🎁 " + t("tb_forgive_short"), onclick: async () => { await tbForgive(o); tbSaldoOffer(acc); } }))));
    });
    b.append(el("div", { class: "actions" }, el("button", { type: "button", text: "⏳ " + t("tb_so_later"), onclick: tbModalClose })));
  });
}
async function tbSaldoAdd(acc, o) {
  const r = C.tabRemaining(o);
  if (!(await uiConfirm(t("tb_so_ask", { n: acc.name, v: tbM(r), c: o.num || "" }), { ok: t("tb_so_yes"), cancel: t("cancel") }))) return;
  const live = tabs.find(x => x.id === acc.id) || acc;
  const moved = C.tabMoveSaldo(store, o, live, new Date()); if (!moved) { toast(t("tb_so_cant"), 7000); return; }
  saveStore(); saveTabs(); auditLog("tab_saldo_move", null, (acc.name + " · " + (o.num || "") + " → " + (live.num || "") + " · " + tbM(moved) + " · cliente concordou").slice(0, 200));
  toast(t("tb_so_done", { v: tbM(moved) }), 6000); tbRender(); tbSaldoOffer(live);
}
async function tbCreate(name, phone, after, sendWel) {
  if (typeof after !== "function") after = null;
  const nm = String(name || "").replace(/\s+/g, " ").trim(), d = C.phoneDigits(phone); if (!nm || !C.phoneOk(d)) { toast(t("tb_bad_phone")); return; }
  const same = tabs.filter(a => a.status === "open" && a.phone === d);
  const dup = same.find(a => tbNorm(a.name) === tbNorm(nm));
  const openIt = a => { toast(t("tb_dup", { n: a.name }), 6000); $("tbModal").classList.add("hidden"); tbView = a.id; tbDraft.clear(); tbRender(); if (after) after(a); };
  if (dup) { openIt(dup); return; }
  if (same.length && !(await uiConfirm(t("tb_same_phone", { n: same[0].name, m: nm }), { ok: t("tb_same_ok", { m: nm }), cancel: t("tb_same_no", { n: same[0].name }) }))) { openIt(same[0]); return; }   // mesmo celular, outra pessoa (família): cada um com a sua conta
  const a = C.tabNew(nm, d, new Date()); if (!a) return;
  const known = tabs.find(x => x.phone === d && x.wel); if (known) a.wel = known.wel;   // número já confirmado por outra conta: não repete as boas-vindas
  tabs.push(a); tabs = C.tabClean(tabs); saveTabs(); auditLog("tab_open", null, a.name.slice(0, 60)); tbView = a.id; tbDraft.clear();
  $("tbModal").classList.add("hidden"); tbRender(); const cur = tabs.find(x => x.id === a.id) || a;
  if (after) after(cur); else if (sendWel) tbWelcomeSend(cur);
  else if (tbSaldosOf(cur).length) tbSaldoOffer(cur);   /* já tinha saldo em outra conta: avisa e deixa o vendedor decidir */   // «Criar conta»: abre com a faixa «Confirmar número»; «Criar e enviar boas-vindas»: já abre o WhatsApp
}
function tbWelcomeSend(acc) { tbSend(acc, tbMsgWelcome(acc)); acc.wel = new Date().toISOString(); saveTabs(); auditLog("tab_wel", null, acc.name.slice(0, 60)); tbRender(); }
function tbEditPhone(acc) {
  tbModal(b => {
    b.append(el("h2", { text: "✏️ " + t("tb_fix_phone") + " — " + acc.name }), el("div", { class: "field" }, el("label", { for: "tbPh2", text: t("tb_ask_phone") }), el("input", { id: "tbPh2", type: "tel", inputmode: "numeric", autocomplete: "off", maxlength: "15", value: C.phoneMask(acc.phone) })), el("p", { id: "tbPh2Chk", class: "hint" }),
      el("div", { class: "actions" }, el("button", { id: "tbPh2Go", type: "button", class: "primary", text: "✅ " + t("tb_save_phone") }), el("button", { type: "button", text: t("cancel"), onclick: tbModalClose })));
    const ph = b.querySelector("#tbPh2"), chk = b.querySelector("#tbPh2Chk"), go = b.querySelector("#tbPh2Go");
    const upd = () => { const d = C.phoneDigits(ph.value), ok = C.phoneOk(d); chk.textContent = !d ? "" : ok ? "✔ " + t("tb_confere", { v: C.phoneMask(d) }) : d.length < 11 ? t("tb_phone_short", { n: String(11 - d.length) }) : t("tb_bad_phone"); go.disabled = !ok; };
    ph.oninput = () => { ph.value = C.phoneMask(ph.value); upd(); }; upd();
    go.onclick = () => { const d = C.phoneDigits(ph.value); if (!C.phoneOk(d)) return; acc.phone = d; acc.wel = ""; saveTabs(); auditLog("tab_phone", null, acc.name.slice(0, 60)); tbModalClose(); };
    ph.focus();
  });
}
let tbFilter = "all";   // lista de contas: all · open (abertas) · part (parcial: já pagou algo e ainda falta) · paid (quitadas)
function tbList(box) {
  const open = tabs.filter(a => a.status === "open"), closed = tabs.filter(a => a.status === "closed");
  box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "➕ " + t("tb_new"), onclick: () => tbNew() })));
  if (tabs.length > 1) box.append(el("div", { class: "tb-seg", role: "group", "aria-label": t("tb_f_title") }, ...[["all", "tb_f_all"], ["open", "tb_f_open"], ["part", "tb_f_part"], ["saldo", "tb_f_saldo"], ["paid", "tb_f_paid"]].map(([k, key]) => el("button", { type: "button", class: "small" + (tbFilter === k ? " on" : ""), "aria-pressed": String(tbFilter === k), text: t(key), onclick: () => { tbFilter = k; tbRender(); } }))));
  if (!open.length) box.append(el("p", { class: "hint", text: t("tb_none") }));
  const rowFor = a => { const rest = C.tabRemaining(a), part = C.tabPaid(a) > 0;
    return el("div", { class: "loja-row tb-row tb-tap", role: "button", tabindex: "0", onclick: () => tbConsumo(a), onkeydown: e => { if (e.key === "Enter") tbConsumo(a); } }, el("span", { class: "grow" }, el("b", { text: a.name }), a.num ? el("span", { class: "hint", text: " " + a.num }) : el("span"), el("span", { class: "hint", text: a.phone ? " · " + C.phoneMask(a.phone) : " · " + t("tb_no_phone") }), a.forgive ? el("span", { class: "hint", text: " · 🎁 " + t("tb_tag_forgiven") }) : el("span"), a.moved ? el("span", { class: "hint", text: " · ↪ " + t("tb_tag_moved", { c: a.moved.to }) }) : el("span"), (part || a.status === "closed") && rest > 0 ? el("span", { class: "hint", text: " · " + t("tb_row_owes", { v: tbM(rest) }) }) : a.status === "closed" ? el("span", { class: "hint", text: " · " + new Date(a.closedAt || a.ts).toLocaleDateString(LANGTAG[lang]) }) : null),
      el("b", { text: tbM(C.tabTotal(a)) }), a.status === "open" ? el("button", { type: "button", class: "small primary", text: t("tb_open"), onclick: e => { e.stopPropagation(); tbView = a.id; tbDraft.clear(); tbRender(); } }) : el("span", { class: "hint", text: "›" })); };
  if (tbFilter !== "all" && tabs.length > 1) {   // filtro: mostra direto as contas da situação escolhida (abertas e fechadas juntas), mais novas primeiro
    const pick = tabs.filter(a => tbFilter === "open" ? a.status === "open" : tbFilter === "paid" ? a.status === "closed" && C.tabRemaining(a) < 0.01 : tbFilter === "saldo" ? a.status === "closed" && C.tabRemaining(a) > 0.009 : a.status === "open" && C.tabPaid(a) > 0 && C.tabRemaining(a) > 0).slice().reverse();
    if (!pick.length) box.append(el("p", { class: "hint", text: t("tb_f_none") })); pick.slice(0, 80).forEach(a => box.append(rowFor(a))); return;
  }
  open.forEach(a => box.append(rowFor(a)));
  const sum = open.reduce((s, a) => s + C.tabRemaining(a), 0);
  { const sd = closed.filter(a => C.tabRemaining(a) > 0.009), sv = sd.reduce((x, a) => x + C.tabRemaining(a), 0); if (sd.length) box.append(el("p", { class: "tb-owes", text: "💼 " + t("tb_saldos_sum", { n: String(sd.length), v: tbM(Math.round(sv * 100) / 100) }) })); }
  if (open.length) box.append(el("p", { class: "hint", text: t("tb_open_sum", { n: String(open.length), v: tbM(Math.round(sum * 100) / 100) }) }));
  if (closed.length) {
    box.append(el("button", { type: "button", class: "small", text: (tbShowClosed ? "▾ " : "▸ ") + t("tb_closed", { n: String(closed.length) }), onclick: () => { tbShowClosed = !tbShowClosed; tbRender(); } }));
    if (tbShowClosed) closed.slice().reverse().slice(0, 50).forEach(a => box.append(rowFor(a)));
  }
}
let tbAdj = null, tbNoPromo = new Set();   // desconto/acréscimo (%) e promoções tiradas — só do rascunho da retirada
function tbCalc() {   // roda o MESMO motor do Você (promoções + desconto/acréscimo) sobre o rascunho, sem mexer no carrinho do Você
  const base = [], map = new Map();
  [...tbDraft.entries()].forEach(([k, q]) => { const it = tbItem(k); if (!it) return; const key = k.startsWith("btn:") ? k.slice(4) : "prod:" + k; map.set(key, k); base.push({ key, label: it.name, price: it.price, qty: q }); });
  const sv = [voceCart, voceNoPromo, promoPartial]; let rows = [], limited = false;
  try {
    const now = new Date(), skip = new Set(tbNoPromo);
    base.forEach(i => { const p = typeof promoFor === "function" ? promoFor(i.key, now) : null; if (p && typeof promoQty === "function" && promoQty(p) > 0) { skip.add(i.key); limited = true; } });   // promoção com limite de unidades só vale na cobrança do Você (a conta não abate do limite)
    voceNoPromo = skip; voceCart = base.slice();
    if (tbAdj && base.length) voceCart.push({ key: "adj", base: tbAdj.base, label: tbAdj.base, price: 0, qty: 1, adj: true, pct: tbAdj.pct });
    vocePromoFix(); voceAdjFix(); rows = voceCart.map(i => Object.assign({}, i, { dk: map.get(i.key) || "" }));
  } finally { voceCart = sv[0]; voceNoPromo = sv[1]; promoPartial = sv[2]; }
  const total = Math.round(rows.reduce((a, i) => a + Math.round(i.price * 100) * i.qty, 0)) / 100;
  return { rows, total, limited };
}
function tbAccount(box, acc) {
  const paying = (acc.pays || []).length > 0, bal = C.storeBalances(store);
  box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "small", text: "← " + t("tb_back"), onclick: () => { tbView = ""; tbDraft.clear(); tbRender(); } })));
  box.append(el("div", { class: "cx-head" }, el("span", {}, el("b", { text: acc.name }), el("span", { class: "hint", text: acc.phone ? " · " + C.phoneMask(acc.phone) : " · " + t("tb_no_phone") })), el("span", { class: "cx-total", text: tbM(C.tabRemaining(acc)) })));
  if (acc.status === "open" && tbSaldosOf(acc).length) { const sd = tbSaldosOf(acc), tot = sd.reduce((x, o) => x + C.tabRemaining(o), 0); box.append(el("div", { class: "tb-wel" }, el("b", { text: "💼 " + t("tb_so_banner", { v: tbM(Math.round(tot * 100) / 100), c: sd.map(o => o.num).join(", ") }) }), el("div", { class: "actions" }, el("button", { type: "button", class: "small primary", text: t("tb_so_see"), onclick: () => tbSaldoOffer(acc) })))); }
  if (!paying && acc.status === "open") box.append(acc.wel
    ? el("p", { class: "hint" }, "✔ " + t("tb_wel_done", { h: tbHm(acc.wel) }) + " ", el("button", { type: "button", class: "small", text: "✏️ " + t("tb_fix_phone"), onclick: () => tbEditPhone(acc) }))
    : el("div", { class: "tb-wel" }, el("b", { text: "📲 " + t("tb_wel_title") }), el("div", { class: "tb-wel-num", text: C.phoneMask(acc.phone) }), el("p", { class: "hint", text: t("tb_wel_hint") }),
      el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "📲 " + t("tb_wel_send"), onclick: () => tbWelcomeSend(acc) }), el("button", { type: "button", text: "✏️ " + t("tb_fix_phone"), onclick: () => tbEditPhone(acc) }))));
  if (paying) box.append(el("p", { class: "hint", text: t("tb_paying", { p: tbM(C.tabPaid(acc)) }) }));
  if (!paying) {
    const src = tbSrc || (voceBtns.length ? "btn" : "prod");
    box.append(el("h3", { text: t("tb_pick") }),
      el("div", { class: "tb-seg", role: "tablist" }, ...[["btn", t("tb_src_btn")], ["prod", t("tb_src_prod")]].map(([k, label]) => el("button", { type: "button", "aria-selected": String(src === k), text: label, onclick: () => { tbSrc = k; tbRender(); } }))));
    if (src === "btn") box.append(el("p", { class: "hint", text: "ℹ️ " + t("tb_no_stock") }));
    const grid = el("div", { class: "voce-grid" }); box.append(grid);
    const dq = k => tbDraft.get(k) || 0;
    if (src === "btn") {
      const list = voceBtns.filter(x => x.amount > 0);
      if (!list.length) box.append(el("p", { class: "hint", text: t("tb_no_btn") }));
      list.forEach(x => grid.append(el("button", { class: "voce-btn", type: "button", onclick: () => { tbDraft.set("btn:" + x.id, dq("btn:" + x.id) + 1); tbRender(); } }, el("span", { class: "voce-l", text: x.label }), el("span", { class: "voce-v", text: tbM(x.amount) }), dq("btn:" + x.id) ? el("span", { class: "voce-n", text: String(dq("btn:" + x.id)) }) : null)));
    } else {
      store.products.filter(p => !p.off).forEach(p => grid.append(el("button", { class: "voce-btn", type: "button", onclick: () => { tbDraft.set(p.id, dq(p.id) + 1); tbRender(); } },
        el("span", { class: "voce-l", text: p.name }), el("span", { class: "voce-v", text: tbM(p.price) }), el("span", { class: "hint", text: t("lj_balance") + " " + bal[p.id] }), dq(p.id) ? el("span", { class: "voce-n", text: String(dq(p.id)) }) : null)));
      box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "small", text: "➕ " + t("tb_new_prod"), onclick: () => cpOpenManual() })));
    }
    if (tbDraft.size) {
      box.append(el("h3", { text: t("tb_draft") }));
      const calc = tbCalc();
      calc.rows.forEach(i => {
        if (i.promo) box.append(el("div", { class: "loja-row tb-disc" }, el("span", { class: "grow", text: "🏷 " + i.label }), el("b", { text: "−" + tbM(Math.abs(i.price)) }), el("button", { class: "small", type: "button", "aria-label": t("tb_disc_off"), text: "✕", onclick: () => { tbNoPromo.add(i.of); tbRender(); } })));
        else if (i.adj) box.append(el("div", { class: "loja-row tb-disc" }, el("span", { class: "grow", text: "🏷 " + i.label }), el("b", { text: (i.price < 0 ? "−" : "+") + tbM(Math.abs(i.price)) }), el("button", { class: "small", type: "button", "aria-label": t("tb_disc_off"), text: "✕", onclick: () => { tbAdj = null; tbRender(); } })));
        else box.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: i.label }),
          el("button", { class: "small", type: "button", text: "−", onclick: () => { if (i.qty <= 1) tbDraft.delete(i.dk); else tbDraft.set(i.dk, i.qty - 1); tbRender(); } }), el("b", { text: String(i.qty) }),
          el("button", { class: "small", type: "button", text: "+", onclick: () => { tbDraft.set(i.dk, i.qty + 1); tbRender(); } }), el("span", { text: tbM(i.qty * i.price) })));
      });
      if (calc.limited) box.append(el("p", { class: "hint", text: t("tb_promo_limited") }));
      const pres = C.parseAdjPresets(settings.adjPresets), use = pres.length ? pres : C.ADJ_DEFAULT;   // mesmos atalhos de desconto/acréscimo do Você
      box.append(el("div", { class: "tb-seg" }, ...use.map(x => el("button", { type: "button", class: "small", text: (x.l ? x.l + " " : "") + (x.p > 0 ? "+" : "−") + String(Math.abs(x.p)).replace(".", ",") + "%", onclick: () => { tbAdj = { base: x.l || (x.p < 0 ? "Desconto" : "Acréscimo"), pct: x.p }; tbRender(); } }))));
      box.append(el("div", { class: "cart-total" }, el("span", { text: t("tb_total_ret") }), el("b", { text: tbM(calc.total) })));
      box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "📲 " + t("tb_send", { v: tbM(calc.total) }), disabled: !(calc.total > 0), onclick: () => tbCommit(acc) }), el("button", { type: "button", text: t("tb_clear_draft"), onclick: () => { tbDraft.clear(); tbAdj = null; tbNoPromo = new Set(); tbRender(); } })));
    }
  }
  box.append(el("div", { class: "actions" }, el("button", { type: "button", text: "👁 " + t("tb_view"), onclick: () => tbConsumo(acc) }), el("button", { type: "button", class: "primary", text: "🏁 " + t("tb_close"), disabled: !C.tabTotal(acc), onclick: () => tbCloseOpen(acc) })));
}
const tbItem = key => key.startsWith("btn:") ? (() => { const x = voceBtns.find(b => "btn:" + b.id === key); return x ? { name: x.label, price: x.amount } : null; })() : (() => { const p = store.products.find(x => x.id === key); return p ? { name: p.name, price: p.price } : null; })();
function tbItemsFromRows(rows) {   // linhas do motor (itens + promoções + ajuste) → itens da retirada
  return rows.map(i => i.promo || i.adj ? { pid: "btn:" + (i.promo ? "promo:" + String(i.of).slice(0, 28) : "adj"), qty: 1, name: i.label, price: i.price, disc: true }
    : Object.assign({ pid: i.dk, qty: i.qty }, i.dk.startsWith("btn:") ? { name: i.label, price: i.price } : {}));
}
function tbCommit(acc) { const calc = tbCalc(); if (!(calc.total > 0)) { toast(t("tbc_bad")); return; } if (tbWithdrawItems(acc, tbItemsFromRows(calc.rows), "")) { tbAdj = null; tbNoPromo = new Set(); } }
function tbWithdrawItems(acc, items, pre) {   // pre: texto (boas-vindas) que vai antes da lista na MESMA mensagem
  const now = new Date(), stk0 = {}; items.forEach(i => { if (String(i.pid).startsWith("btn:") && !i.disc) { const k = String(i.pid).slice(4); if (typeof stockCtl === "function" && stockCtl(k)) stk0[k] = stockBal(k); } });
  const r = C.tabWithdraw(store, acc, items, now); if (!r) { toast(t("tb_cant")); return false; }
  try { Object.keys(stk0).forEach(k => stockAlert(k, stk0[k], stockBal(k))); } catch (e) { PeppeGuard.log("contafinal:estoque", e); }   /* baixa o estoque do botão e avisa nas faixas (50/20/10/acabou) */
  if (r.moves.length) saveStore(); r.moves.forEach(m => emit("stock_in", { move: m })); saveTabs(); auditLog("tab_add", null, (acc.name + " · " + r.lines.length + " item(ns) · " + tbM(r.lines.reduce((s, l) => s + l.qty * l.price, 0))).slice(0, 200));
  if (!acc.wel) { pre = tbMsgWelcome(acc); acc.wel = now.toISOString(); saveTabs(); }   // 1ª mensagem da conta leva a boas-vindas/teste junto
  tbDraft.clear(); const msg = (pre ? pre + "\n\n" : "") + tbMsgWithdraw(acc, r.lines, now); tbRender(); tbSend(acc, msg);
  const neg = r.lines.filter(l => !l.pid.startsWith("btn:") && C.storeBalances(store)[l.pid] < 0).map(l => l.name); if (neg.length) toast(t("lj_neg", { n: neg.join(", ") }), 6000);
  return true;
}
function tbFromCart() {   // Você → «Somar vários» → 🧾 Conta no final: passa o que está somado para a conta de uma pessoa
  if (!voceCart.length) return;
  const tot = voceCartSum(), items = voceCart.map(i => i.promo || i.adj ? { pid: "btn:" + (i.promo ? "promo:" + String(i.of).slice(0, 28) : "adj"), qty: 1, name: String(i.label).slice(0, 40), price: i.price, disc: true } : { pid: "btn:" + String(i.key).slice(0, 40), qty: i.qty, name: String(i.label).slice(0, 40), price: i.price });   // promoções e desconto do Você entram como linhas negativas
  if (!(tot > 0) || items.some(i => !i.disc && !(i.price > 0))) { toast(t("tbc_bad")); return; }
  const done = acc => { if (tbWithdrawItems(acc, items, "")) { voceCart = []; voceUndo = []; voceNotes = []; voceNotesWa = false; renderVoce(); $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden"); toast(t("tbc_done", { n: acc.name }), 4000); } };
  tbModal(b => {
    b.append(el("h2", { text: "🧾 " + t("tbc_title", { v: tbM(tot) }) }), el("p", { class: "hint", text: voceCartDesc() }));
    tabs.filter(a => a.status === "open" && !(a.pays || []).length).forEach(a => b.append(el("div", { class: "loja-row tb-row" }, el("span", { class: "grow" }, el("b", { text: a.name }), el("span", { class: "hint", text: a.phone ? " · " + C.phoneMask(a.phone) : " · " + t("tb_no_phone") })),
      el("b", { text: tbM(C.tabTotal(a)) }), el("button", { type: "button", class: "small primary", text: t("tbc_pick"), onclick: () => done(a, false) }))));
    b.append(el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "➕ " + t("tb_new"), onclick: () => tbNew(done) }), el("button", { type: "button", text: t("cancel"), onclick: () => $("tbModal").classList.add("hidden") })));
  });
}
function tbModal(build) { const m = $("tbModal"), b = $("tbModalBody"); b.replaceChildren(); build(b); m.classList.remove("hidden"); }
function tbModalClose() { $("tbModal").classList.add("hidden"); tbRender(); }
function tbConsumo(acc) {   // toque na conta: tudo de uma vez — retiradas, pagamentos, quanto falta
  const total = C.tabTotal(acc), paid = C.tabPaid(acc), rest = C.tabRemaining(acc), open = acc.status === "open", canUndo = open && !(acc.pays || []).length;
  tbModal(b => {
    b.append(el("div", { class: "cx-head" }, el("span", {}, el("b", { text: "👁 " + acc.name }), el("span", { class: "hint", text: (acc.num ? " · " + acc.num : "") + " · " + (acc.phone ? C.phoneMask(acc.phone) : t("tb_no_phone")) })), el("span", { class: "cx-total", text: rest > 0 ? tbM(rest) : "✔ " + tbM(0) })),
      el("p", { class: "hint", text: (open ? t("tb_st_open") : t("tb_st_closed", { d: new Date(acc.closedAt || acc.ts).toLocaleDateString(LANGTAG[lang]) })) + " · " + t("tb_since", { h: tbHm(acc.ts) }) }));
    b.append(el("div", { class: "tb-sum" }, el("span", { text: t("tb_sum_total", { v: tbM(total) }) }), el("span", { text: t("tb_sum_paid", { v: tbM(paid) }) }), el("b", { class: rest > 0 ? "tb-owes" : "", text: rest > 0 ? t("tb_sum_rest", { v: tbM(rest) }) : t("tb_sum_ok") })));
    b.append(el("h3", { text: t("tb_h_items") }));
    const byW = new Map(); acc.lines.forEach(l => { (byW.get(l.wid) || byW.set(l.wid, []).get(l.wid)).push(l); });
    if (!byW.size) b.append(el("p", { class: "hint", text: t("tb_empty") }));
    [...byW.values()].forEach(ls => {
      b.append(el("p", { class: "hint", text: "🕒 " + tbHm(ls[0].ts) }));
      ls.forEach(l => b.append(el("div", { class: "loja-row" + (l.void ? " hint" : "") }, el("span", { class: "grow", text: (l.void ? "↩ " : "") + l.qty + "× " + l.name }), el("span", { text: l.void ? t("tb_undone") : tbM(l.qty * l.price) }),
        !l.void && canUndo ? el("button", { type: "button", class: "small", text: "↩ " + t("tb_undo"), onclick: () => tbUndoLine(acc, l.id) }) : el("span"))));
    });
    b.append(el("h3", { text: t("tb_h_pays") }));
    if (!(acc.pays || []).length) b.append(el("p", { class: "hint", text: t("tb_no_pays") }));
    (acc.pays || []).forEach(p => { const sale = store.sales.find(x => x.id === p.sale), ch = sale && sale.chargeId ? charges.find(x => x.id === sale.chargeId) : null, n = ch ? (ch.proofIds || []).length : 0;
      b.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: "✔ " + tbHm(p.ts) + " · " + tbMethod(p.method) + (ch && ch.card ? " · " + t("rc_mode_" + ch.card.mode) + (ch.card.n > 1 ? " " + ch.card.n + "x" : "") : "") + (ch && ch.cash && ch.cash.change > 0 ? " · " + t("tb_troco_of", { v: tbM(ch.cash.change) }) : "") }), el("b", { text: tbM(p.amount) }),
        n ? el("button", { type: "button", class: "small", text: "📷 " + t("tb_see_photo", { n: String(n) }), onclick: () => svPhotoOpen(ch, 0) }) : el("span"),
        el("button", { type: "button", class: "small", text: "↩ " + t("tb_unpay"), onclick: () => tbUnpay(acc, p) }))); });
    if (!open && rest > 0.009) b.append(el("p", { class: "tb-owes", text: "💼 " + t("tb_saldo_line", { v: tbM(rest) }) }));
    if (acc.forgive) b.append(el("p", { class: "hint", text: "🎁 " + t("tb_forgiven_line", { v: tbM(acc.forgive.amount), w: acc.forgive.reason, d: new Date(acc.forgive.ts).toLocaleDateString(LANGTAG[lang]) }) }));
    const acts = [];
    if (!open && rest > 0.009) acts.push(el("button", { type: "button", class: "primary", text: "💰 " + t("tb_saldo_receive"), onclick: () => tbSaldoReceive(acc) }), el("button", { type: "button", text: "🎁 " + t("tb_forgive_short"), onclick: () => tbForgive(acc) }));
    if (open) acts.push(el("button", { type: "button", class: "primary", text: "➕ " + t("tb_launch"), onclick: () => { tbView = acc.id; tbDraft.clear(); tbModalClose(); } }));
    if (open && total > 0) acts.push(el("button", { type: "button", class: "primary", text: "🏁 " + t("tb_close"), onclick: () => tbCloseOpen(acc) }));
    acts.push(el("button", { type: "button", text: "📲 " + t("tb_resend"), disabled: !acc.lines.length, onclick: () => tbSendReceipt(acc) }), el("button", { type: "button", text: t("tb_done"), onclick: tbModalClose }));
    b.append(el("div", { class: "actions" }, ...acts));
  });
}
async function tbAskReason(what) {   // desfazer dinheiro já recebido é decisão que mexe no caixa: o motivo é OBRIGATÓRIO e vai para a auditoria
  for (;;) { const v = await uiPrompt(t("tb_reason_ask", { w: what }), ""); if (v === null || v === undefined) return null;
    const r = String(v).replace(/\s+/g, " ").trim().slice(0, 80); if (r.length >= 3) return r; toast(t("tb_reason_need"), 5000); }
}
function tbSplitTrim(acc) {   // a conta vai ser encerrada com saldo/perdoada: a divisão fecha só com as partes JÁ pagas (as abertas somem) e a cobrança deixa de ficar pendente
  const c = tbSplitLive(acc); if (!c) return; const sh = c.split.shares, paid = sh.filter(x => x.state === "paid");
  if (!paid.length) { c.cancelled = { at: new Date().toISOString(), reason: "Conta no final: encerrada sem receber nenhuma parte", by: "" }; c.dirty = true; }
  else { const map = new Map(); c.split.shares = paid.map((x, k) => { map.set(x.i, k); return Object.assign(x, { i: k }); }); c.split.n = c.split.shares.length; (c.parts || []).forEach(pt => { if (Number.isInteger(pt.share) && map.has(pt.share)) pt.share = map.get(pt.share); });
    c.trimmedFrom = c.amount; c.amount = Math.round(paid.reduce((a, x) => a + x.amount * 100, 0)) / 100; c.received = true; c.receivedAt = (c.parts && c.parts.length ? c.parts[c.parts.length - 1].at : new Date().toISOString()); c.dirty = true; }
  saveCharges(); if (typeof renderCharges === "function") renderCharges(); if (c.received && typeof afterReceived === "function") try { afterReceived(c, "dividida"); } catch (e) { PeppeGuard.log("contafinal:trim", e); }
  tbSplitCh = null;
}
async function tbLeave(acc) {   // encerra deixando o restante como saldo no nome da pessoa (continua a receber)
  const rest = C.tabRemaining(acc); if (!(rest > 0.009)) return;
  if (!(await uiConfirm(t("tb_leave_ask", { n: acc.name, v: tbM(rest) }), { ok: t("tb_leave_ok"), cancel: t("cancel") }))) return;
  tbSplitTrim(acc);
  if (!C.tabLeave(acc, new Date())) { toast(t("tb_cant")); return; }
  saveTabs(); auditLog("tab_saldo", null, (acc.name + " · " + (acc.num || "") + " · saldo " + tbM(rest)).slice(0, 200)); tbView = ""; tbModalClose(); tbRender(); toast(t("tb_leave_done", { v: tbM(rest) }), 6000);
}
async function tbForgive(acc) {   // perdoar o restante: decisão que mexe no caixa → motivo obrigatório + auditoria
  const rest = C.tabRemaining(acc); if (!(rest > 0.009)) return;
  const why = await tbAskReason(t("tb_forgive_what", { v: tbM(rest), n: acc.name })); if (!why) return;
  if (!(await uiConfirm(t("tb_forgive_ask", { n: acc.name, v: tbM(rest), w: why }), { ok: t("tb_forgive_ok"), cancel: t("cancel") }))) return;
  tbSplitTrim(acc);
  if (!C.tabForgive(acc, why, new Date())) { toast(t("tb_cant")); return; }
  saveTabs(); auditLog("tab_forgive", null, (acc.name + " · " + (acc.num || "") + " · perdoado " + tbM(rest) + " · motivo: " + why).slice(0, 200)); tbView = ""; tbModalClose(); tbRender(); toast(t("tb_forgive_done", { v: tbM(rest) }), 6000);
}
async function tbSaldoReceive(acc) { if (C.tabReopenSaldo(acc)) { saveTabs(); tbRender(); tbCloseOpen(acc); } }
async function tbUnpay(acc, p, back) {   // desfaz UM pagamento da conta (errei a forma/valor): a venda é anulada e a conta reabre
  const sale = store.sales.find(x => x.id === p.sale), ch = sale && sale.chargeId ? charges.find(x => x.id === sale.chargeId) : null;
  if (ch && ch.split && ch.split.shares && ch.split.shares.length && !ch.cancelled) { toast(t("tb_unpay_split"), 8000); tbModalClose(); splitViewOpen(ch); return; }
  if (!(await uiConfirm(t("tb_unpay_ask", { m: tbMethod(p.method), v: tbM(p.amount) }), { ok: t("tb_unpay_ok_btn"), cancel: t("cancel") }))) return;
  const why = await tbAskReason(tbMethod(p.method) + " " + tbM(p.amount)); if (!why) return;
  const u = C.tabUnpay(store, acc, p.sale, why); if (!u) { toast(t("tb_cant")); return; }
  if (ch && !ch.cancelled) { ch.cancelled = { at: new Date().toISOString(), reason: ("Conta no final: pagamento desfeito — " + why).slice(0, 120), by: "" }; ch.dirty = true; saveCharges(); if (typeof renderCharges === "function") renderCharges(); }
  saveStore(); saveTabs(); auditLog("tab_unpay", null, (acc.name + " · " + p.method + " · " + tbM(u.amount) + " · motivo: " + why).slice(0, 200));
  if (typeof lojaRender === "function") lojaRender(); toast(t("tb_unpay_ok", { v: tbM(u.amount) }), 5000); tbRender(); if (back === "close") tbCloseOpen(acc); else tbConsumo(acc);
}
async function tbUndoLine(acc, id) {
  const l = acc.lines.find(x => x.id === id); if (!l || !(await uiConfirm(t("tb_undo_q", { q: String(l.qty), p: l.name })))) return;
  const r = C.tabUndo(store, acc, id, new Date()); if (!r) return; if (r.move) { saveStore(); emit("stock_in", { move: r.move }); } saveTabs(); auditLog("tab_undo", null, (acc.name + " · " + l.qty + "× " + l.name).slice(0, 200));
  const msg = tbMsgFix(acc, l); tbConsumo(acc); tbSend(acc, msg);
}
/* Dividir a conta = a MESMA função do Você (dividir.js, até 12 partes, valores iguais ou livres, forma/pagador/QR/comprovante por parte).
 * A conta cria uma cobrança com o que falta; cada parte paga vira um pagamento da conta (tabPay). */
let tbSplitCh = null;   // { id: conta, c: cobrança, done: Set de partes já lançadas }
const tbSplitLive = acc => { const x = tbSplitCh; if (!x || x.id !== acc.id) return null; const c = x.c; if (!c || c.cancelled || c.received || !c.split || !c.split.shares) return null; return c; };
function tbSplitStart(acc) {
  const live = tbSplitLive(acc); if (live) { $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden"); splitViewOpen(live); return; }
  if (tbSplitCh && tbSplitCh.id === acc.id) tbSplitCh = null;
  if (!(typeof pixProfile !== "undefined" && pixProfile) || typeof splitSetupOpen !== "function") { toast(t("tb_split_nopix"), 7000); return; }
  const rest = C.tabRemaining(acc); if (!(rest > 0.009)) return;
  $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden");
  const was = [voceWaDigits, voceWaName]; voceWaDigits = ""; voceWaName = acc.name; let ok = false;   /* sem mensagem automática: o total ainda não foi dividido; cada parte vai pelo botão «Mandar no WhatsApp» dela */
  try { const full = !C.tabPaid(acc); ok = voceCharge({ desc: t("tb_pix_desc", { n: acc.name }), items: full ? C.tabItems(acc).map(i => ({ label: i.name, qty: i.qty, price: i.price })) : [{ label: t("tb_pix_part", { n: acc.name }), qty: 1, price: rest }] }, rest); } finally { if (voceWaName === acc.name) { voceWaDigits = was[0]; voceWaName = was[1]; } }
  if (!ok || !voceCur) { if (window.PEPPE_LITE) $("tbMain").classList.remove("hidden"); tbCloseOpen(acc); return; }
  if (acc.phone && !voceCur.phone) { voceCur.phone = C.phoneMask(acc.phone); voceCur.dirty = true; saveCharges(); }   /* o botão de WhatsApp de cada parte já abre no número da pessoa */
  tbSplitCh = { id: acc.id, c: voceCur, done: new Set() };
  $("voceModal").classList.add("hidden"); splitSetupOpen(voceCur);
}
function tbSplitShare(c, i) {   // uma parte foi paga no Você → entra como pagamento da conta (uma vez só)
  const x = tbSplitCh; if (!x || x.c !== c || x.done.has(i)) return;
  const sh = c.split && c.split.shares[i]; if (!sh || sh.state !== "paid") return;
  const acc = tabs.find(a => a.id === x.id); if (!acc) return; x.done.add(i);
  const r = C.tabPay(store, acc, sh.method, sh.amount, new Date(), c.id); if (!r) { toast(t("tb_amt_bad")); return; }
  saveStore(); emit("sale", { sale: r.sale, moves: [] }); saveTabs();
  auditLog("tab_pay", null, (acc.name + " · " + sh.method + " · " + tbM(sh.amount) + " · parte " + (i + 1) + "/" + c.split.n + (sh.payer ? " · " + sh.payer : "") + (r.closed ? " · fechada" : "")).slice(0, 200));
  if (typeof lojaRender === "function") lojaRender(); if (r.closed) tbView = "";
}
function tbSplitLeft() {   // saiu das telas de dividir: sem nenhuma parte paga → cancela a cobrança; com partes pagas → fica para continuar
  const x = tbSplitCh; if (!x) return; const c = x.c, acc = tabs.find(a => a.id === x.id);
  if (c && !c.received && !c.cancelled && !(c.split && c.split.shares.some(s => s.state === "paid"))) { c.cancelled = { at: new Date().toISOString(), reason: "Conta no final: divisão não concluída", by: "" }; c.dirty = true; saveCharges(); auditLog("tab_recv_cancel", c, String(c.client || "").slice(0, 60)); if (typeof renderCharges === "function") renderCharges(); tbSplitCh = null; }
  else if (c && (c.received || c.cancelled)) tbSplitCh = null;
  if (window.PEPPE_LITE) $("tbMain").classList.remove("hidden"); tbRender(); if (acc && acc.status === "open") tbCloseOpen(acc);
}
function tbCloseOpen(acc) {
  tbModal(b => {
    const rest = C.tabRemaining(acc);
    b.append(el("h2", { text: "🏁 " + t("tb_close") + " — " + acc.name }));
    C.tabItems(acc).forEach(i => b.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: i.qty + "× " + i.name }), el("span", { text: tbM(i.qty * i.price) }))));
    b.append(el("p", {}, el("b", { text: t("tb_msg_total", { v: tbM(C.tabTotal(acc)) }) }), el("span", { class: "hint", text: C.tabPaid(acc) ? " · " + t("tb_paid_so_far", { p: tbM(C.tabPaid(acc)), r: tbM(rest) }) : "" })));
    (acc.pays || []).forEach(p => b.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: "✔ " + tbHm(p.ts) + " · " + tbMethod(p.method) }), el("b", { text: tbM(p.amount) }), el("button", { type: "button", class: "small", text: "↩ " + t("tb_unpay"), onclick: () => tbUnpay(acc, p, "close") }))));   /* errou a forma/valor? desfaz aqui mesmo, sem dar voltas */
    b.append(el("div", { class: "actions" }, el("button", { type: "button", text: "📲 " + t("tb_send_final"), onclick: () => tbSendReceipt(acc) })));
    if (rest > 0.009) { const lv = tbSplitLive(acc), inf = lv ? C.splitInfo(lv) : null; b.append(el("div", { class: "actions" }, el("button", { type: "button", text: lv ? t("tb_split_resume", { p: String(inf.paid), n: String(inf.n) }) : "✂️ " + t("tb_split_btn"), onclick: () => tbSplitStart(acc) }))); }
    if (rest > 0.009) b.append(el("p", { class: "hint", text: t("tb_leave_hint") }), el("div", { class: "actions" }, el("button", { type: "button", text: "📌 " + t("tb_leave_btn", { v: tbM(rest) }), onclick: () => tbLeave(acc) }), el("button", { type: "button", text: "🎁 " + t("tb_forgive_btn", { v: tbM(rest) }), onclick: () => tbForgive(acc) })));
    const lvv = tbSplitLive(acc); if (lvv && C.splitInfo(lvv).open > 0) { b.append(el("p", { class: "hint", text: t("tb_split_live") }), el("div", { class: "actions" }, el("button", { type: "button", text: t("tb_done"), onclick: tbModalClose }))); return; }   /* dividida: só pelas partes */
    b.append(el("div", { class: "field" }, el("label", { for: "tbAmt", text: t("tb_part_amt") }), el("input", { id: "tbAmt", type: "text", inputmode: "decimal", autocomplete: "off", value: C.moneyMask(String(Math.round(rest * 100))) })));
    $("tbAmt") ; const amt = () => { const v = Number(C.moneyParse(($("tbAmt") || {}).value || "") || 0); return v > 0 ? v : 0; };
    b.append(el("div", { class: "actions cx-actions" }, ...[["dinheiro", "💵 " + t("cx_cash")], ["cartao", "💳 " + t("cx_card")], ["pix", "📲 " + t("cx_pix")]].map(([m, label]) => el("button", { type: "button", class: "primary cx-pay", text: label, onclick: () => tbPayPart(acc, m, amt()) }))));
    b.append(el("p", { class: "hint", text: t("tb_split_hint") }), el("div", { class: "actions" }, el("button", { type: "button", text: t("tb_done"), onclick: tbModalClose })));
    const inp = b.querySelector("#tbAmt"); if (inp) inp.oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); };
  });
}
let tbWait = null, tbReopen = "";   // recebimento em andamento (dinheiro/cartão pelo Você) e conta a reabrir depois
function tbReceiveViaVoce(acc, method, amount) {
  if (!(typeof pixProfile !== "undefined" && pixProfile) || typeof rcCashOpen !== "function" || typeof rcCardOpen !== "function") return false;
  $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden");
  const was = [voceWaDigits, voceWaName]; voceWaDigits = ""; voceWaName = acc.name;
  let ok = false;
  try { ok = voceCharge({ desc: t("tb_pix_desc", { n: acc.name }), items: [{ label: t("tb_pix_part", { n: acc.name }), qty: 1, price: amount }] }, amount); } finally { if (voceWaName === acc.name) { voceWaDigits = was[0]; voceWaName = was[1]; } }
  if (!ok || !voceCur) { if (window.PEPPE_LITE) $("tbMain").classList.remove("hidden"); tbCloseOpen(acc); return false; }
  tbWait = { id: acc.id, method, amount, c: voceCur }; tbReopen = acc.id; rcCtx = null;
  $("voceModal").classList.add("hidden");   // a tela do QR Pix não faz sentido aqui: fica só a janela de dinheiro/cartão
  if (method === "dinheiro") rcCashOpen(); else rcCardOpen();
  return true;
}
function tbRegisterWait(c) {   // o Você confirmou o recebimento (troco/foto/forma): agora a parte entra como paga na conta
  const w = tbWait; tbWait = null; if (!w || w.c !== c) return;
  const acc = tabs.find(a => a.id === w.id); if (!acc) return;
  const r = C.tabPay(store, acc, w.method, w.amount, new Date(), c.id); if (!r) { toast(t("tb_amt_bad")); return; }
  const extra = c.cash && c.cash.change > 0 ? " · troco " + tbM(c.cash.change) : c.card ? " · " + c.card.mode : "";
  saveStore(); emit("sale", { sale: r.sale, moves: [] }); saveTabs(); auditLog("tab_pay", null, (acc.name + " · " + w.method + " · " + tbM(w.amount) + extra + (r.closed ? " · fechada" : "")).slice(0, 200));
  if (typeof lojaRender === "function") lojaRender();
  toast(r.closed ? t("tb_closed_ok", { n: acc.name }) : t("tb_part_ok", { v: tbM(r.remaining) }), 5000);
  if (r.closed) tbView = "";
}
function tbAfterQrClose() {   // fechou a tela do Você: recebimento não concluído é cancelado; a conta volta para a tela
  if (tbWait && tbWait.c && !tbWait.c.received) { const c = tbWait.c; c.cancelled = { at: new Date().toISOString(), reason: "Conta no final: recebimento não concluído", by: "" }; c.dirty = true; saveCharges(); auditLog("tab_recv_cancel", c, String(c.client || "").slice(0, 60)); if (typeof renderCharges === "function") renderCharges(); }
  tbWait = null;
  if (tbReopen) { const a = tbAcc(tbReopen); tbReopen = ""; if (window.PEPPE_LITE) $("tbMain").classList.remove("hidden"); tbRender(); if (a && a.status === "open") tbCloseOpen(a); }
}
async function tbPayPart(acc, method, amount) {
  { const lv = tbSplitLive(acc); if (lv && C.splitInfo(lv).open > 0) { toast(t("tb_split_live"), 7000); tbSplitStart(acc); return; } }   /* conta dividida: recebe-se pelas partes, não pelo valor solto */
  if (!(amount > 0)) { toast(t("tb_amt_bad")); return; }
  const rest = C.tabRemaining(acc); if (amount > rest + 0.004) { toast(t("tb_amt_high", { v: tbM(rest) })); return; }
  let chargeId = "";
  if (method === "pix") {
    if (!(typeof pixProfile !== "undefined" && pixProfile)) { pixSetupOpen(); return; }
    $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden");
    const full = !C.tabPaid(acc) && Math.abs(amount - C.tabTotal(acc)) < 0.005;   // pagamento inteiro: a cobrança leva os itens de verdade; parte: uma linha só
    const was = [voceWaDigits, voceWaName]; voceWaDigits = acc.phone; voceWaName = acc.name;   // a mensagem do Pix abre para o WhatsApp DA PESSOA (não o número padrão)
    try { voceCharge({ desc: t("tb_pix_desc", { n: acc.name }), items: full ? C.tabItems(acc).map(i => ({ label: i.name, qty: i.qty, price: i.price })) : [{ label: t("tb_pix_part", { n: acc.name }), qty: 1, price: amount }] }, amount); } finally { if (voceWaDigits === acc.phone) { voceWaDigits = was[0]; voceWaName = was[1]; } } if (!voceCur) { $("tbModal").classList.remove("hidden"); if (window.PEPPE_LITE) $("tbMain").classList.remove("hidden"); return; } chargeId = voceCur.id;
  }
  if ((method === "dinheiro" || method === "cartao") && tbReceiveViaVoce(acc, method, amount)) return;   // mesmo recebimento do Você: notas + troco; cartão débito/crédito/parcelado + foto
  let recv = 0;   // sem chave Pix cadastrada: recebimento simples (abaixo)
  if (method === "dinheiro") {   // etapa de receber: quanto o cliente deu → troco (só então a parte entra como paga)
    const v = await uiPrompt(t("cx_recv", { v: tbM(amount) }), "", { inputmode: "decimal", mask: C.moneyMask }); if (v === null || v === undefined) return;
    recv = Number(C.moneyParse(v || "") || 0); if (recv > 0 && recv + 0.0001 < amount) { toast(t("cx_recv_low")); return; }
  } else if (method === "cartao" && !(await uiConfirm(t("tb_card_q", { v: tbM(amount) }), { ok: t("tb_card_ok"), cancel: t("cancel") }))) return;   // só confirma depois da maquininha aprovar
  const r = C.tabPay(store, acc, method, amount, new Date(), chargeId); if (!r) { toast(t("tb_amt_bad")); return; }
  saveStore(); emit("sale", { sale: r.sale, moves: [] }); saveTabs(); auditLog("tab_pay", null, (acc.name + " · " + method + " · " + tbM(amount) + (recv > amount ? " · troco " + tbM(Math.round((recv - amount) * 100) / 100) : "") + (r.closed ? " · fechada" : "")).slice(0, 200));
  if (typeof lojaRender === "function") lojaRender();
  if (r.closed) { toast(t("tb_closed_ok", { n: acc.name }), 5000); tbView = ""; tbModalClose(); }
  else { toast(t("tb_part_ok", { v: tbM(r.remaining) }), 5000); if (method === "pix") tbRender(); else tbCloseOpen(acc); }
  if (recv > amount + 0.004) toast(t("cx_change", { v: tbM(Math.round((recv - amount) * 100) / 100) }), 12000);   // o troco fica por último (é o que o vendedor precisa ver)
}
function tbRender() {
  const lite = !!window.PEPPE_LITE, box = $(lite ? "lojaTabLite" : "lojaTab"); if (!box) return; box.replaceChildren();
  const btn = lite ? null : document.querySelector('[data-vtab="tab"]'), ob = $("tbOpenBtn"); if (btn) btn.classList.toggle("hidden", !tbOn()); if (ob) ob.classList.toggle("hidden", !(lite && tbOn()));
  if (!tbOn()) { if (lite) $("tbMain").classList.add("hidden"); return; }
  const open = tabs.filter(a => a.status === "open").length; if (ob) ob.textContent = "🧾 " + t("tb_tab") + (open ? " (" + open + ")" : ""); if (btn) btn.textContent = "🧾 " + t("tb_tab") + (open ? " (" + open + ")" : "");
  const acc = tbView ? tbAcc(tbView) : null; if (tbView && !acc) tbView = "";
  box.append(el("p", { class: "hint", text: t("tb_hint") }));
  if (acc) tbAccount(box, acc); else tbList(box);
}
function tbOpenLine() {   // aviso no resumo do fechamento: conta aberta é dinheiro ainda por receber
  if (!tbOn()) return ""; const o = tabs.filter(a => a.status === "open" && C.tabTotal(a) > 0); if (!o.length) return "";
  return "🧾 " + t("tb_closing_line", { n: String(o.length), v: tbM(Math.round(o.reduce((s, a) => s + C.tabRemaining(a), 0) * 100) / 100) });
}
function tbSetOn(on) { settings.tabAcc = { on: !!on }; saveSettings(); if (!on && typeof lojaTabNow !== "undefined" && lojaTabNow === "tab") lojaTab("quick"); tbRender(); if (typeof renderVoce === "function") renderVoce(); }
PeppeGuard.step("contafinal#2", () => {
  const _ar = afterReceived; afterReceived = function (c, why) { const r = _ar.apply(this, arguments); if (tbWait && tbWait.c === c) { try { tbRegisterWait(c); } catch (e) { PeppeGuard.log("contafinal:wait", e); } } return r; };
  const tbRcWatch = () => { if ((tbWait || tbReopen) && $("cashModal").classList.contains("hidden") && $("cardModal").classList.contains("hidden")) setTimeout(() => { if ((tbWait || tbReopen) && $("cashModal").classList.contains("hidden") && $("cardModal").classList.contains("hidden")) closeVoceQr(); }, 60); };   // fechou/concluiu o recebimento por qualquer caminho → limpa e volta para a conta
  if (window.MutationObserver) { const ob = new MutationObserver(tbRcWatch); ["cashModal", "cardModal"].forEach(id => ob.observe($(id), { attributes: true, attributeFilter: ["class"] })); }
  const _sp = spAfterPaid; spAfterPaid = function (c, i, how) { const r = _sp.apply(this, arguments); try { tbSplitShare(c, i); } catch (e) { PeppeGuard.log("contafinal:split", e); } return r; };
  const _su = spUndo; spUndo = async function (c, i) {   /* desfazer a parte aqui já desfaz o pagamento dela na conta (ninguém precisa dar voltas) */
    let why = ""; { const s0 = c.split && c.split.shares[i]; if (s0 && s0.state === "paid" && !c.cancelled) { why = await tbAskReason((typeof spMName === "function" ? spMName(s0.method) : s0.method) + " " + tbM(s0.amount) + " · parte " + (i + 1)); if (!why) return; } }
    const r = await _su.apply(this, arguments), sh = c.split && c.split.shares[i];
    if (sh && sh.state !== "paid") { try {
      let acc = null, pay = null;
      for (const a of tabs) { const f = [...(a.pays || [])].reverse().find(p => { const sl = store.sales.find(v => v.id === p.sale); return sl && !sl.void && sl.chargeId === c.id && Math.abs(p.amount - sh.amount) < 0.005; }); if (f) { acc = a; pay = f; break; } }
      const u = pay ? C.tabUnpay(store, acc, pay.sale, why) : null; if (tbSplitCh && tbSplitCh.c === c) tbSplitCh.done.delete(i);
      if (u) { saveStore(); saveTabs(); auditLog("tab_unpay", null, (acc.name + " · " + tbM(u.amount) + " · parte " + (i + 1) + (why ? " · motivo: " + why : "")).slice(0, 200)); if (typeof lojaRender === "function") lojaRender(); toast(t("tb_unpay_ok", { v: tbM(u.amount) }), 5000); }
    } catch (e) { PeppeGuard.log("contafinal:unpay", e); } }
    return r;
  };
  const tbSpWatch = () => { if (tbSplitCh && $("spSetup").classList.contains("hidden") && $("spView").classList.contains("hidden") && $("spQr").classList.contains("hidden")) setTimeout(() => { if (tbSplitCh && $("spSetup").classList.contains("hidden") && $("spView").classList.contains("hidden") && $("spQr").classList.contains("hidden") && $("tbModal").classList.contains("hidden") && !tbWait) tbSplitLeft(); }, 80); };
  if (window.MutationObserver) { const ob2 = new MutationObserver(tbSpWatch); ["spSetup", "spView", "spQr"].forEach(id => ob2.observe($(id), { attributes: true, attributeFilter: ["class"] })); }
  const _cl = closeVoceQr; closeVoceQr = function () { const r = _cl.apply(this, arguments); try { tbAfterQrClose(); } catch (e) { PeppeGuard.log("contafinal:qrclose", e); } return r; };
});
PeppeGuard.step("contafinal#1", () => {
  $("tbModalClose").onclick = tbModalClose; $("tbMainClose").onclick = () => $("tbMain").classList.add("hidden");
  const ob = $("tbOpenBtn"); if (ob) ob.onclick = () => { tbView = ""; tbDraft.clear(); $("tbMain").classList.remove("hidden"); tbRender(); };
  tbRender();
  const t1 = $("advTab"); if (t1) t1.onchange = e => tbSetOn(e.target.checked);
});
