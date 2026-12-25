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
function tbSend(acc, text) {   // abre o WhatsApp com o texto pronto; quem vende toca em «enviar»
  const noAstral = typeof pvDesktop === "function" && pvDesktop(); openUrl(C.waLink(acc.phone, text, { noAstral }), "peppe_wa");
}
function tbHead(acc) { return "🧾 " + t("tb_msg_head", { n: acc.name }) + (tbLabel() ? " · " + tbLabel() : ""); }
function tbMsgWithdraw(acc, lines, now) {
  const sub = lines.reduce((s, l) => s + l.qty * l.price, 0), rows = lines.map(l => "• " + l.qty + "× " + l.name + " — " + tbM(l.qty * l.price));
  return [tbHead(acc), t("tb_msg_w", { h: tbHm(now.toISOString()) }), ...rows, t("tb_msg_sub", { v: tbM(Math.round(sub * 100) / 100) }), "*" + t("tb_msg_tot", { v: tbM(C.tabTotal(acc)) }) + "*", t("tb_msg_foot")].join("\n");
}
function tbMsgFix(acc, l) { return [tbHead(acc), t("tb_msg_fix", { q: String(l.qty), p: l.name, v: tbM(l.qty * l.price) }), "*" + t("tb_msg_fix_tot", { v: tbM(C.tabTotal(acc)) }) + "*"].join("\n"); }
function tbMsgFinal(acc) {
  const rows = C.tabItems(acc).map(i => "• " + i.qty + "× " + i.name + " — " + tbM(i.qty * i.price));
  return [tbHead(acc).replace("🧾 ", "✅ "), t("tb_msg_final") + ":", ...rows, "*" + t("tb_msg_total", { v: tbM(C.tabTotal(acc)) }) + "*", t("tb_msg_pay")].join("\n");
}
function tbMsgWelcome(acc) { return [tbHead(acc).replace("🧾 ", "👋 "), t("tb_msg_welcome", { n: acc.name }), t("tb_msg_welcome2"), t("tb_msg_welcome3")].join("\n"); }
function tbNew(after) {
  tbModal(b => {
    b.append(el("h2", { text: "➕ " + t("tb_new") }), el("p", { class: "hint", text: t("tb_new_hint") }),
      el("div", { class: "field" }, el("label", { for: "tbNm", text: t("tb_ask_name") }), el("input", { id: "tbNm", type: "text", maxlength: "40", autocomplete: "off" })),
      el("div", { class: "field" }, el("label", { for: "tbPh", text: t("tb_ask_phone") }), el("input", { id: "tbPh", type: "tel", inputmode: "numeric", autocomplete: "off", maxlength: "15", placeholder: "(14) 99999-9999" })),
      el("p", { id: "tbPhChk", class: "hint" }),
      el("div", { class: "actions" }, el("button", { id: "tbNewGo", type: "button", class: "primary", disabled: true, text: "✅ " + t("tb_create") }), el("button", { type: "button", text: t("cancel"), onclick: tbModalClose })));
    const nm = b.querySelector("#tbNm"), ph = b.querySelector("#tbPh"), chk = b.querySelector("#tbPhChk"), go = b.querySelector("#tbNewGo");
    const upd = () => { const d = C.phoneDigits(ph.value), ok = C.phoneOk(d), name = nm.value.replace(/\s+/g, " ").trim();
      chk.textContent = !d ? "" : ok ? "✔ " + t("tb_confere", { v: C.phoneMask(d) }) : d.length < 11 ? t("tb_phone_short", { n: String(11 - d.length) }) : t("tb_bad_phone"); chk.classList.toggle("warn", !!d && !ok);
      go.disabled = !(name && ok); };
    ph.oninput = () => { ph.value = C.phoneMask(ph.value); upd(); }; nm.oninput = upd;
    go.onclick = () => tbCreate(nm.value, ph.value, after);
    nm.focus();
  });
}
function tbCreate(name, phone, after) {
  const nm = String(name || "").replace(/\s+/g, " ").trim(), d = C.phoneDigits(phone); if (!nm || !C.phoneOk(d)) { toast(t("tb_bad_phone")); return; }
  const dup = tabs.find(a => a.status === "open" && a.phone === d); if (dup) { toast(t("tb_dup", { n: dup.name }), 6000); $("tbModal").classList.add("hidden"); tbView = dup.id; tbDraft.clear(); tbRender(); if (after) after(dup, false); return; }
  const a = C.tabNew(nm, d, new Date()); if (!a) return;
  tabs.push(a); tabs = C.tabClean(tabs); saveTabs(); auditLog("tab_open", null, a.name.slice(0, 60)); tbView = a.id; tbDraft.clear();
  $("tbModal").classList.add("hidden"); tbRender(); { const cur = tabs.find(x => x.id === a.id) || a; if (after) after(cur, true); else tbSend(cur, tbMsgWelcome(cur)); }   // mensagem de boas-vindas/teste: confirma que o número é do cliente
}
function tbList(box) {
  const open = tabs.filter(a => a.status === "open"), closed = tabs.filter(a => a.status === "closed");
  box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "➕ " + t("tb_new"), onclick: tbNew })));
  if (!open.length) box.append(el("p", { class: "hint", text: t("tb_none") }));
  open.forEach(a => box.append(el("div", { class: "loja-row tb-row" }, el("span", { class: "grow" }, el("b", { text: a.name }), el("span", { class: "hint", text: a.phone ? " · " + C.phoneMask(a.phone) : " · " + t("tb_no_phone") })),
    el("b", { text: tbM(C.tabTotal(a)) }), el("button", { type: "button", class: "small primary", text: t("tb_open"), onclick: () => { tbView = a.id; tbDraft.clear(); tbRender(); } }))));
  const sum = open.reduce((s, a) => s + C.tabRemaining(a), 0);
  if (open.length) box.append(el("p", { class: "hint", text: t("tb_open_sum", { n: String(open.length), v: tbM(Math.round(sum * 100) / 100) }) }));
  if (closed.length) {
    box.append(el("button", { type: "button", class: "small", text: (tbShowClosed ? "▾ " : "▸ ") + t("tb_closed", { n: String(closed.length) }), onclick: () => { tbShowClosed = !tbShowClosed; tbRender(); } }));
    if (tbShowClosed) closed.slice().reverse().slice(0, 50).forEach(a => box.append(el("div", { class: "loja-row hint" }, el("span", { class: "grow", text: a.name + " · " + new Date(a.closedAt).toLocaleDateString(LANGTAG[lang]) }), el("span", { text: tbM(C.tabTotal(a)) }))));
  }
}
function tbAccount(box, acc) {
  const paying = (acc.pays || []).length > 0, bal = C.storeBalances(store);
  box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "small", text: "← " + t("tb_back"), onclick: () => { tbView = ""; tbDraft.clear(); tbRender(); } })));
  box.append(el("div", { class: "cx-head" }, el("span", {}, el("b", { text: acc.name }), el("span", { class: "hint", text: acc.phone ? " · " + C.phoneMask(acc.phone) : " · " + t("tb_no_phone") })), el("span", { class: "cx-total", text: tbM(C.tabRemaining(acc)) })));
  if (paying) box.append(el("p", { class: "hint", text: t("tb_paying", { p: tbM(C.tabPaid(acc)) }) }));
  if (!paying) {
    const src = tbSrc || (voceBtns.length ? "btn" : "prod");
    box.append(el("h3", { text: t("tb_pick") }),
      el("div", { class: "voce-seg", role: "tablist" }, ...[["btn", t("tb_src_btn")], ["prod", t("tb_src_prod")]].map(([k, label]) => el("button", { type: "button", "aria-selected": String(src === k), text: label, onclick: () => { tbSrc = k; tbRender(); } }))));
    const grid = el("div", { class: "voce-grid" }); box.append(grid);
    const dq = k => tbDraft.get(k) || 0;
    if (src === "btn") {
      const list = voceBtns.filter(x => x.amount > 0);
      if (!list.length) box.append(el("p", { class: "hint", text: t("tb_no_btn") }));
      list.forEach(x => grid.append(el("button", { class: "voce-btn", type: "button", onclick: () => { tbDraft.set("btn:" + x.id, dq("btn:" + x.id) + 1); tbRender(); } }, el("span", { class: "voce-l", text: x.label }), el("span", { class: "voce-v", text: tbM(x.amount) }), el("span", { class: "hint", text: dq("btn:" + x.id) ? "➕ " + dq("btn:" + x.id) : t("tb_no_stock") }))));
    } else {
      store.products.filter(p => !p.off).forEach(p => grid.append(el("button", { class: "voce-btn", type: "button", onclick: () => { tbDraft.set(p.id, dq(p.id) + 1); tbRender(); } },
        el("span", { class: "voce-l", text: p.name }), el("span", { class: "voce-v", text: tbM(p.price) }), el("span", { class: "hint", text: t("lj_balance") + " " + bal[p.id] + (dq(p.id) ? " · ➕ " + dq(p.id) : "") }))));
      box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "small", text: "➕ " + t("tb_new_prod"), onclick: () => cpOpenManual() })));
    }
    if (tbDraft.size) {
      box.append(el("h3", { text: t("tb_draft") }));
      let sub = 0;
      [...tbDraft.entries()].forEach(([key, q]) => { const it = tbItem(key); if (!it) return; sub += q * it.price;
        box.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: it.name }),
          el("button", { class: "small", type: "button", text: "−", onclick: () => { if (q <= 1) tbDraft.delete(key); else tbDraft.set(key, q - 1); tbRender(); } }), el("b", { text: String(q) }),
          el("button", { class: "small", type: "button", text: "+", onclick: () => { tbDraft.set(key, q + 1); tbRender(); } }), el("span", { text: tbM(q * it.price) }))); });
      box.append(el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "📲 " + t("tb_send", { v: tbM(Math.round(sub * 100) / 100) }), onclick: () => tbCommit(acc) }), el("button", { type: "button", text: t("tb_clear_draft"), onclick: () => { tbDraft.clear(); tbRender(); } })));
    }
  }
  box.append(el("div", { class: "actions" }, el("button", { type: "button", text: "👁 " + t("tb_view"), onclick: () => tbConsumo(acc) }), el("button", { type: "button", class: "primary", text: "🏁 " + t("tb_close"), disabled: !C.tabTotal(acc), onclick: () => tbCloseOpen(acc) })));
}
const tbItem = key => key.startsWith("btn:") ? (() => { const x = voceBtns.find(b => "btn:" + b.id === key); return x ? { name: x.label, price: x.amount } : null; })() : (() => { const p = store.products.find(x => x.id === key); return p ? { name: p.name, price: p.price } : null; })();
function tbCommit(acc) { tbWithdrawItems(acc, [...tbDraft.entries()].map(([pid, qty]) => Object.assign({ pid, qty }, pid.startsWith("btn:") ? tbItem(pid) || {} : {})), ""); }
function tbWithdrawItems(acc, items, pre) {   // pre: texto (boas-vindas) que vai antes da lista na MESMA mensagem
  const now = new Date(), r = C.tabWithdraw(store, acc, items, now); if (!r) { toast(t("tb_cant")); return false; }
  if (r.moves.length) saveStore(); r.moves.forEach(m => emit("stock_in", { move: m })); saveTabs(); auditLog("tab_add", null, (acc.name + " · " + r.lines.length + " item(ns) · " + tbM(r.lines.reduce((s, l) => s + l.qty * l.price, 0))).slice(0, 200));
  tbDraft.clear(); const msg = (pre ? pre + "\n\n" : "") + tbMsgWithdraw(acc, r.lines, now); tbRender(); tbSend(acc, msg);
  const neg = r.lines.filter(l => !l.pid.startsWith("btn:") && C.storeBalances(store)[l.pid] < 0).map(l => l.name); if (neg.length) toast(t("lj_neg", { n: neg.join(", ") }), 6000);
  return true;
}
function tbFromCart() {   // Você → «Somar vários» → 🧾 Conta no final: passa o que está somado para a conta de uma pessoa
  if (!voceCart.length) return;
  if (voceCart.some(i => i.adj || i.promo)) { toast(t("tbc_no_adj"), 6000); return; }
  const items = voceCart.map(i => ({ pid: "btn:" + String(i.key).slice(0, 40), qty: i.qty, name: String(i.label).slice(0, 40), price: i.price })), tot = voceCartSum();
  if (!(tot > 0) || items.some(i => !(i.price > 0))) { toast(t("tbc_bad")); return; }
  const done = (acc, fresh) => { if (tbWithdrawItems(acc, items, fresh ? tbMsgWelcome(acc) : "")) { voceCart = []; voceUndo = []; voceNotes = []; voceNotesWa = false; renderVoce(); $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden"); toast(t("tbc_done", { n: acc.name }), 4000); } };
  tbModal(b => {
    b.append(el("h2", { text: "🧾 " + t("tbc_title", { v: tbM(tot) }) }), el("p", { class: "hint", text: voceCartDesc() }));
    tabs.filter(a => a.status === "open" && !(a.pays || []).length).forEach(a => b.append(el("div", { class: "loja-row tb-row" }, el("span", { class: "grow" }, el("b", { text: a.name }), el("span", { class: "hint", text: a.phone ? " · " + C.phoneMask(a.phone) : " · " + t("tb_no_phone") })),
      el("b", { text: tbM(C.tabTotal(a)) }), el("button", { type: "button", class: "small primary", text: t("tbc_pick"), onclick: () => done(a, false) }))));
    b.append(el("div", { class: "actions" }, el("button", { type: "button", class: "primary", text: "➕ " + t("tb_new"), onclick: () => tbNew(done) }), el("button", { type: "button", text: t("cancel"), onclick: () => $("tbModal").classList.add("hidden") })));
  });
}
function tbModal(build) { const m = $("tbModal"), b = $("tbModalBody"); b.replaceChildren(); build(b); m.classList.remove("hidden"); }
function tbModalClose() { $("tbModal").classList.add("hidden"); tbRender(); }
function tbConsumo(acc) {
  tbModal(b => {
    b.append(el("h2", { text: "👁 " + acc.name }), el("p", { class: "hint", text: t("tb_consumo_hint") }));
    const byW = new Map(); acc.lines.forEach(l => { (byW.get(l.wid) || byW.set(l.wid, []).get(l.wid)).push(l); });
    if (!byW.size) b.append(el("p", { class: "hint", text: t("tb_empty") }));
    [...byW.values()].forEach(ls => {
      b.append(el("p", { class: "hint", text: "🕒 " + tbHm(ls[0].ts) }));
      ls.forEach(l => b.append(el("div", { class: "loja-row" + (l.void ? " hint" : "") }, el("span", { class: "grow", text: (l.void ? "↩ " : "") + l.qty + "× " + l.name }), el("span", { text: l.void ? t("tb_undone") : tbM(l.qty * l.price) }),
        !l.void && !(acc.pays || []).length ? el("button", { type: "button", class: "small", text: "↩ " + t("tb_undo"), onclick: () => tbUndoLine(acc, l.id) }) : el("span"))));
    });
    b.append(el("p", {}, el("b", { text: t("tb_msg_total", { v: tbM(C.tabTotal(acc)) }) })), el("div", { class: "actions" }, el("button", { type: "button", text: "📲 " + t("tb_resend"), disabled: !acc.lines.length, onclick: () => tbSend(acc, tbMsgFinal(acc)) }), el("button", { type: "button", text: t("tb_done"), onclick: tbModalClose })));
  });
}
async function tbUndoLine(acc, id) {
  const l = acc.lines.find(x => x.id === id); if (!l || !(await uiConfirm(t("tb_undo_q", { q: String(l.qty), p: l.name })))) return;
  const r = C.tabUndo(store, acc, id, new Date()); if (!r) return; if (r.move) { saveStore(); emit("stock_in", { move: r.move }); } saveTabs(); auditLog("tab_undo", null, (acc.name + " · " + l.qty + "× " + l.name).slice(0, 200));
  const msg = tbMsgFix(acc, l); tbConsumo(acc); tbSend(acc, msg);
}
function tbCloseOpen(acc) {
  tbModal(b => {
    const rest = C.tabRemaining(acc);
    b.append(el("h2", { text: "🏁 " + t("tb_close") + " — " + acc.name }));
    C.tabItems(acc).forEach(i => b.append(el("div", { class: "loja-row" }, el("span", { class: "grow", text: i.qty + "× " + i.name }), el("span", { text: tbM(i.qty * i.price) }))));
    b.append(el("p", {}, el("b", { text: t("tb_msg_total", { v: tbM(C.tabTotal(acc)) }) }), el("span", { class: "hint", text: C.tabPaid(acc) ? " · " + t("tb_paid_so_far", { p: tbM(C.tabPaid(acc)), r: tbM(rest) }) : "" })));
    b.append(el("div", { class: "actions" }, el("button", { type: "button", text: "📲 " + t("tb_send_final"), onclick: () => tbSend(acc, tbMsgFinal(acc)) })));
    b.append(el("div", { class: "field" }, el("label", { for: "tbAmt", text: t("tb_part_amt") }), el("input", { id: "tbAmt", type: "text", inputmode: "decimal", autocomplete: "off", value: C.moneyMask(String(Math.round(rest * 100))) })));
    $("tbAmt") ; const amt = () => { const v = Number(C.moneyParse(($("tbAmt") || {}).value || "") || 0); return v > 0 ? v : 0; };
    b.append(el("div", { class: "actions cx-actions" }, ...[["dinheiro", "💵 " + t("cx_cash")], ["cartao", "💳 " + t("cx_card")], ["pix", "📲 " + t("cx_pix")]].map(([m, label]) => el("button", { type: "button", class: "primary cx-pay", text: label, onclick: () => tbPayPart(acc, m, amt()) }))));
    b.append(el("p", { class: "hint", text: t("tb_split_hint") }), el("div", { class: "actions" }, el("button", { type: "button", text: t("tb_done"), onclick: tbModalClose })));
    const inp = b.querySelector("#tbAmt"); if (inp) inp.oninput = e => { e.target.value = C.moneyMask(e.target.value.replace(/\D/g, "")); };
  });
}
async function tbPayPart(acc, method, amount) {
  if (!(amount > 0)) { toast(t("tb_amt_bad")); return; }
  const rest = C.tabRemaining(acc); if (amount > rest + 0.004) { toast(t("tb_amt_high", { v: tbM(rest) })); return; }
  let chargeId = "";
  if (method === "pix") {
    if (!(typeof pixProfile !== "undefined" && pixProfile)) { pixSetupOpen(); return; }
    $("tbModal").classList.add("hidden"); $("tbMain").classList.add("hidden"); voceCharge({ desc: t("tb_pix_desc", { n: acc.name }) }, amount); if (!voceCur) { $("tbModal").classList.remove("hidden"); if (window.PEPPE_LITE) $("tbMain").classList.remove("hidden"); return; } chargeId = voceCur.id;
  }
  const r = C.tabPay(store, acc, method, amount, new Date(), chargeId); if (!r) { toast(t("tb_amt_bad")); return; }
  saveStore(); emit("sale", { sale: r.sale, moves: [] }); saveTabs(); auditLog("tab_pay", null, (acc.name + " · " + method + " · " + tbM(amount) + (r.closed ? " · fechada" : "")).slice(0, 200));
  if (typeof lojaRender === "function") lojaRender();
  if (r.closed) { toast(t("tb_closed_ok", { n: acc.name }), 5000); tbView = ""; tbModalClose(); }
  else { toast(t("tb_part_ok", { v: tbM(r.remaining) }), 5000); if (method === "pix") tbRender(); else tbCloseOpen(acc); }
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
PeppeGuard.step("contafinal#1", () => {
  $("tbModalClose").onclick = tbModalClose; $("tbMainClose").onclick = () => $("tbMain").classList.add("hidden");
  const ob = $("tbOpenBtn"); if (ob) ob.onclick = () => { tbView = ""; tbDraft.clear(); $("tbMain").classList.remove("hidden"); tbRender(); };
  tbRender();
  const t1 = $("advTab"); if (t1) t1.onchange = e => tbSetOn(e.target.checked);
});
