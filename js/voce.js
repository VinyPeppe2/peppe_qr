/* Leitor QR - Peppe · js/voce.js
 * Modo Você: botões do que você vende; um toque abre o QR Pix em tela cheia.
 * Depende de: base.js, generate.js (makeQr), pix.js (perfil Pix, sendWa), clients.js (newId)
 * Script clássico: compartilha o escopo global com os demais módulos.
 */
"use strict";
PeppeGuard.mod("voce");

let voceBtns = C.cleanVoce(jget("peppe-voce", []));
const VOCE_MAX = 24;   // botões de valor que o dono pode criar
let voceEdit = false, voceCur = null;
let voceMode = jget("peppe-voce-modo", "direct") === "cart" ? "cart" : "direct";   // «direto»: 1 toque = QR; «somar vários»: caixa de supermercado
let voceCart = [];                                                                        // [{ key, label, price, qty }]
let voceMulti = 1, voceUndo = [], voceFocus = false, voceTool = "", voceEditing = "";   // voceFocus: «modo maquininha» (tela cheia) do Somar vários
                                                        // «×N» do próximo toque (como no caixa) e pilha do «desfazer último»
// Ajuste (desconto/acréscimo em %) acompanha o subtotal dos produtos; em R$ fica fixo. Centavos inteiros: sem erro de arredondamento.
function voceAdjFix() { const sub = voceCart.reduce((a, i) => a + (i.adj ? 0 : Math.round(i.price * 100) * i.qty), 0); voceCart.forEach(i => { if (i.adj && i.pct != null) { i.price = Math.round(sub * i.pct / 100) / 100; i.label = (i.base === "Desconto" || !i.base && i.pct < 0 ? "Desc." : i.base === "Acréscimo" || !i.base ? "Acr." : i.base) + " " + String(Math.abs(i.pct)).replace(".", ",") + "% s/ " + fmtMoney(sub / 100); } }); }   // cabe nas 24 letras do item (senão a mensagem cortava o valor); a linha mostra a base: quando entra produto/valor calculado depois, o % é refeito e o texto acompanha
const voceCartSum = () => { voceAdjFix(); return voceCart.reduce((a, i) => a + Math.round(i.price * 100) * i.qty, 0) / 100; };
function voceCartUndo() { const u = voceUndo.pop(); if (!u) return; const it = voceCart.find(x => x.key === u.key); if (it) it.qty = Math.max(0, it.qty - u.n); voceCart = voceCart.filter(x => x.qty > 0); renderVoce(); }
const voceQtyHidden = () => settings.hideQty !== false;
function voceQtyToggle() { settings.hideQty = !voceQtyHidden(); saveSettings(); if (!voceQtyHidden()) voceMulti = 1; const c = $("setHideQty"); if (c) c.checked = voceQtyHidden(); renderVoce(); }
function voceMultiRender() {
  const box = $("voceMulti"); if (!box) return; if (voceQtyHidden()) voceMulti = 1;
  const items = [];
  if (!voceQtyHidden()) items.push(el("span", { class: "hint", text: "Quantidade do próximo toque:" }), ...[1, 2, 3, 5, 10].map(n => el("button", { type: "button", class: "multi-chip", "aria-pressed": String(voceMulti === n), text: "×" + n, onclick: () => { voceMulti = n; voceMultiRender(); } })));
  if (!voceFocus) { items.push(el("button", { id: "voceQtyToggle", type: "button", class: "multi-chip", text: voceQtyHidden() ? "Mostrar ×N" : "Ocultar ×N", onclick: voceQtyToggle })); items.push(el("button", { id: "voceFocusBtn", type: "button", class: "multi-chip", text: "⛶ Tela cheia", onclick: () => { voceFocus = true; renderVoce(); } })); }
  box.replaceChildren(...items); box.classList.toggle("hidden", voceMode !== "cart" || !items.length);
  const qb = $("voceFocusQty"); qb.textContent = voceQtyHidden() ? "×N" : "×N ✓"; qb.setAttribute("aria-pressed", String(!voceQtyHidden())); qb.title = voceQtyHidden() ? "Mostrar quantidades (×2, ×3…)" : "Ocultar quantidades";
}
// «Modo simples»: só a aba Você (já no Somar vários, em tela cheia) e, opcionalmente, sem o botão «Direto»
function applySimple() {
  const solo = settings.soloVoce === true, only = solo || settings.hideDirect === true;
  document.body.classList.toggle("solo-voce", solo);
  $("voceModeSeg").classList.toggle("hidden", only);
  if (only && voceMode !== "cart") { voceMode = "cart"; jset("peppe-voce-modo", "cart"); }
  if (solo) { const q = document.querySelector('[data-vtab="quick"]'); if (q && q.getAttribute("aria-selected") !== "true") q.click(); }
}
function voceCartAdd(key, label, price, n) {
  const it = voceCart.find(x => x.key === key);
  if (it) it.qty = Math.max(0, Math.min(99, it.qty + (n || 1))); else voceCart.push({ key, label, price, qty: Math.max(1, Math.min(99, n || 1)) });
  voceCart = voceCart.filter(x => x.qty > 0); if (!voceCart.some(x => !x.adj)) voceCart = []; renderVoce();   // ajuste sozinho não existe: sem produto, some
}
// Opções: desconto/acréscimo como linha da conta (uma só por venda), calculadora e WhatsApp direto
function voceAdjSet(sign, mode, val, lab) {
  const v = Math.abs(Number(val)); if (!(v > 0)) { toast("Digite um valor maior que zero."); return false; }
  if (!voceCart.some(x => !x.adj)) { toast("Some algum produto antes de aplicar desconto ou acréscimo."); return false; }
  const s = sign < 0 ? -1 : 1, nome = s < 0 ? "Desconto" : "Acréscimo", num = String(v).replace(".", ",");
  if (mode === "p" && v > 100) { toast("Percentual acima de 100%."); return false; }
  voceCart = voceCart.filter(x => !x.adj);
  const base = lab ? lab : nome, it = { key: "adj", base, label: mode === "p" ? base + " " + num + "%" : base, price: mode === "p" ? 0 : s * v, qty: 1, adj: true, pct: mode === "p" ? s * v : null };
  voceCart.push(it);
  if (voceCartSum() <= 0) { voceCart = voceCart.filter(x => !x.adj); toast("O desconto não pode zerar a conta."); renderVoce(); return false; }
  voceUndo = []; renderVoce(); return true;
}
let voceWaDigits = "", voceWaName = "";
function voceWaRecentRender() {
  const box = $("voceWaRecent"), list = Array.isArray(settings.waRecent) ? settings.waRecent : [];
  box.replaceChildren(...list.map(n => { const who = typeof clientsByNum === "function" ? ((clientsByNum(n)[0] || {}).name || "") : "";   /* voceclientes.js carrega depois */   /* voceclientes.js carrega depois */ return el("span", { class: "voce-chip" }, el("button", { type: "button", class: "small", text: (who ? who : t("pv_ph_noname")) + " · " + C.phoneMask(n), onclick: () => voceWaPick(n, who) }), el("button", { type: "button", class: "small chip-x", text: "✕", title: t("cl_recent_rm"), "aria-label": t("cl_recent_rm") + ": " + C.phoneMask(n), onclick: () => { settings.waRecent = list.filter(x => x !== n); saveSettings(); voceWaRecentRender(); } })); }));
}
function voceWaRemember(n) { if (!C.waPhone(n)) return; const l = (Array.isArray(settings.waRecent) ? settings.waRecent : []).filter(x => x !== n); l.unshift(n); settings.waRecent = l.slice(0, 5); saveSettings(); }
let voceNotes = [], voceNotesWa = false;   // memória de cálculo da venda atual (vira observação da cobrança)
function voceAdjPresetsRender() {
  const list = C.parseAdjPresets(settings.adjPresets) ; const use = list.length ? list : C.ADJ_DEFAULT;
  $("voceAdjPresets").replaceChildren(...use.map(x => el("button", { type: "button", class: "small", text: (x.l ? x.l + " " : "") + (x.p > 0 ? "+" : "−") + String(Math.abs(x.p)).replace(".", ",") + "%", onclick: () => voceAdjSet(x.p, "p", Math.abs(x.p), x.l) })), el("button", { id: "voceAdjOff", type: "button", class: "small", text: "Tirar ajuste", onclick: () => { voceCart = voceCart.filter(i => !i.adj); renderVoce(); } }));
}
// Fileira de ícones (📱 🏷️ 🧮 🧾): cada um abre só a sua ferramenta, uma por vez; as marcas mostram o que está ativo
function voceToolsRender(on) {
  const adj = voceCart.find(i => i.adj), valid = !!C.waPhone(voceWaDigits);
  $("voceTools").classList.toggle("hidden", !on); $("voceOpt").classList.toggle("hidden", !(on && voceTool));
  $("voceOptWa").classList.toggle("hidden", voceTool !== "wa"); $("voceOptAdj").classList.toggle("hidden", voceTool !== "adj");
  $("voceToolWa").setAttribute("aria-expanded", String(voceTool === "wa")); $("voceToolAdj").setAttribute("aria-expanded", String(voceTool === "adj"));
  $("voceToolWa").classList.toggle("on", valid); $("voceToolAdj").classList.toggle("on", !!adj); $("voceToolCalc").classList.toggle("on", voceNotes.length > 0);
  $("voceBadgeWa").textContent = valid ? "●" : ""; $("voceBadgeAdj").textContent = adj ? (adj.pct != null ? (adj.pct > 0 ? "+" : "−") + Math.abs(adj.pct).toString().replace(".", ",") + "%" : (adj.price > 0 ? "+" : "−") + "R$") : ""; $("voceBadgeCalc").textContent = voceNotes.length ? String(voceNotes.length) : "";
}
function calcShow() {
  const raw = $("calcIn").value.trim(), v = raw ? C.calcExpr(raw) : null;
  $("calcOut").textContent = !raw ? "" : v === null ? "…" : "= " + fmtMoney(v); return v;
}
function calcMemRender() {
  $("calcMem").replaceChildren(...voceNotes.map(n => el("div", { class: "hint", text: n })));
}
function calcOpen() {
  $("calcWa").checked = voceNotesWa || settings.waObs === true; calcMemRender(); $("calcModal").classList.remove("hidden"); $("calcIn").focus(); calcShow();
}
function calcClose() { $("calcModal").classList.add("hidden"); }
function calcEnter() {   // Enter: calcula, guarda a linha na memória e deixa o resultado no campo para continuar a conta
  const raw = $("calcIn").value.trim(), v = calcShow(); if (!raw) return null; if (v === null) { toast("Conta inválida."); return null; }
  const line = raw.replace(/\s+/g, " ") + " = " + fmtMoney(v);
  if (voceNotes[voceNotes.length - 1] !== line) { voceNotes.push(line); voceNotes = voceNotes.slice(-8); }
  calcMemRender(); $("calcIn").value = String(v).replace(".", ","); calcShow(); return v;
}
function voceCartTap(key, label, price) { const n = voceMulti; voceMulti = 1; voceUndo.push({ key, n }); if (voceUndo.length > 50) voceUndo.shift(); voceCartAdd(key, label, price, n); }
function voceCartDesc() { const d = voceCart.map(i => i.qty + "× " + i.label).join(", "); return d.length > 60 ? d.slice(0, 59) + "…" : d; }
function voceCartRender() {
  applySimple(); const box = $("voceCartBox"), on = voceMode === "cart"; if (!on) { voceFocus = false; voceTool = ""; } voceMultiRender();
  $("voceFreeAdd").classList.toggle("hidden", !on); voceToolsRender(on);
  $("voceQuick").classList.toggle("voce-focus", voceFocus); document.body.classList.toggle("voce-focus-on", voceFocus); $("voceFocusTot").textContent = fmtMoney(voceCartSum());
  $("voceModeDirect").setAttribute("aria-pressed", String(!on)); $("voceModeCart").setAttribute("aria-pressed", String(on));
  $("voceModeHint").textContent = on ? "Toque nos botões para somar (cada toque = 1). Ajuste as quantidades e cobre tudo de uma vez." : "Um toque no botão já mostra o QR Pix do valor.";
  box.classList.toggle("hidden", !on || !voceCart.length); if (!on || !voceCart.length) { box.replaceChildren(); return; }
  const editBar = voceEditing ? [el("div", { class: "edit-bar" }, el("span", { class: "grow", text: "✏️ Editando uma venda: ao cobrar, gera um novo Pix e marca o antigo como substituído." }), el("button", { type: "button", class: "small", text: "Cancelar edição", onclick: () => { voceEditing = ""; voceCart = []; voceUndo = []; voceNotes = []; voceNotesWa = false; voceWaDigits = ""; $("voceWaNum").value = ""; renderVoce(); } }))] : [];
  box.replaceChildren(...editBar, el("div", { class: "cart-rows" }, ...voceCart.map(i => i.promo ? el("div", { class: "cart-row cart-adj cart-promo" },
    el("span", { class: "grow", text: "↳ " + i.label + (i.man ? " ✋" : " 🏷") }),
    el("button", { type: "button", "aria-label": "Tirar " + i.label, text: "✕", onclick: () => { voceCart = voceCart.filter(x => x !== i); if (!i.man) voceNoPromo.add(i.of); renderVoce(); } }),
    el("b", { text: "−" + fmtMoney(Math.abs(i.price)) })) : i.adj ? el("div", { class: "cart-row cart-adj" },
    el("span", { class: "grow", text: i.label }),
    el("button", { type: "button", "aria-label": "Tirar " + i.label, text: "✕", onclick: () => { voceCart = voceCart.filter(x => !x.adj); renderVoce(); } }),
    el("b", { text: (i.price < 0 ? "−" : "+") + fmtMoney(Math.abs(i.price)) })) : el("div", { class: "cart-row" },
    el("span", { class: "grow", text: i.label + " · " + fmtMoney(i.price) }),
    el("button", { type: "button", "aria-label": "Menos um " + i.label, text: "−", onclick: () => voceCartAdd(i.key, i.label, i.price, -1) }),
    el("b", { text: String(i.qty) }),
    el("button", { type: "button", "aria-label": "Mais um " + i.label, text: "+", onclick: () => voceCartAdd(i.key, i.label, i.price, 1) }),
    el("button", { type: "button", class: "small", title: "Desconto neste item", "aria-label": "Desconto neste item: " + i.label, text: "%", onclick: () => mdOpen(i) }),
    el("b", { text: fmtMoney(i.price * i.qty) })))),
    el("div", { class: "cart-total" }, el("span", { text: "Total" }), el("span", { id: "voceCartTotal", text: fmtMoney(voceCartSum()) })),
    el("div", { class: "actions" }, el("button", { id: "voceCartPay", class: "primary", type: "button", text: "Cobrar " + fmtMoney(voceCartSum()), onclick: voceCartPay }), el("button", { id: "voceCartSplit", type: "button", text: t("sp_btn"), onclick: () => { voceSplitNext = true; try { voceCartPay(); } finally { voceSplitNext = false; } } }), el("button", { id: "voceCartUndo", type: "button", text: "↶ Desfazer último", onclick: voceCartUndo }), el("button", { id: "voceCartClear", type: "button", text: "Limpar", onclick: () => { voceCart = []; voceUndo = []; voceNotes = []; voceNotesWa = false; voceEditing = ""; renderVoce(); } })));
  { const cr = box.querySelector(".cart-rows"); if (cr) cr.scrollTop = cr.scrollHeight; }   // a última linha (ex.: desconto) sempre aparece
}
function voceCartPay() {
  if (!voceCart.length) return;
  if (!(typeof pixProfile !== "undefined" && pixProfile)) { pixSetupOpen(() => voceCartPay()); return; }
  const tot = voceCartSum(); if (!(tot > 0)) { toast("O total precisa ser maior que zero."); return; }
  const snap = voceCart.filter(i => !i.adj && !i.promo).map(i => ({ key: i.key, qty: i.qty })), snapPromo = voceCart.filter(i => i.promo).map(i => ({ of: i.of, man: i.man, pid: i.pid, units: i.units }));   // estoque/promoção: o que saiu nesta venda
  if (voceCharge({ desc: voceCartDesc(), items: voceCart.map(i => ({ label: i.label, qty: i.qty, price: i.price })), obs: voceNotes.slice(), obsWa: voceNotesWa }, tot)) {
    if (typeof stockSale === "function") { try { stockSale(voceCur, snap, snapPromo); } catch (e) { PeppeGuard.log("estoque", e); } }
    if (voceEditing) { const old = charges.find(x => x.id === voceEditing); if (old && !old.received && voceCur && old !== voceCur) { old.cancelled = { at: new Date().toISOString(), reason: "Substituída por nova cobrança", by: voceCur.id }; old.dirty = true; saveCharges(); if (typeof auditLog === "function") auditLog("sale_replace", old, "→ " + voceCur.id); } voceEditing = ""; }
    voceCart = []; voceUndo = []; voceNotes = []; voceNotesWa = false; renderVoce();
  }
}
const saveVoce = () => jset("peppe-voce", voceBtns);

function renderVoce() {
  const grid = $("voceGrid"); grid.replaceChildren();
  const prof = typeof pixProfile !== "undefined" && pixProfile;
  $("voceNeedPix").classList.toggle("hidden", !!prof);
  $("voceBiz").textContent = (settings.biz && settings.biz.name) || "";
  voceBtns.forEach((b, bi) => {
    const card = el("button", { class: "voce-btn", type: "button", title: b.label + " · " + (b.amount ? fmtMoney(b.amount) : t("voce_free")), onclick: () => voceTap(b) },
      el("span", { class: "voce-l", text: b.label }), el("span", { class: "voce-v", text: b.amount ? fmtMoney(b.amount) : t("voce_free") }));
    const inCart = voceCart.find(x => x.key === b.id); if (voceMode === "cart" && inCart) card.append(el("span", { class: "voce-n", text: String(inCart.qty) }));
    if (voceEdit) card.append(el("span", { class: "voce-x", role: "button", "aria-label": t("ch_del"), text: "✕", onclick: e => { e.stopPropagation(); voceBtns = voceBtns.filter(x => x !== b); saveVoce(); renderVoce(); } }));
    if (voceEdit) {   // ◀ ▶ mudam a posição do botão (a ordem é a da grade e do carrinho)
      const mv = (d) => e => { e.stopPropagation(); const j = bi + d; if (j < 0 || j >= voceBtns.length) return; [voceBtns[bi], voceBtns[j]] = [voceBtns[j], voceBtns[bi]]; saveVoce(); renderVoce(); };
      card.append(el("span", { class: "voce-mv" }, el("span", { role: "button", class: "voce-mvb" + (bi === 0 ? " off" : ""), "aria-label": t("voce_mv_l"), text: "◀", onclick: mv(-1) }), el("span", { role: "button", class: "voce-mvb" + (bi === voceBtns.length - 1 ? " off" : ""), "aria-label": t("voce_mv_r"), text: "▶", onclick: mv(1) })));
    }
    grid.append(card);
  });
  if (voceEdit) { const sel = $("voceWhere"), cur = sel.value; sel.replaceChildren(el("option", { value: "end", text: t("voce_where_end") }), ...voceBtns.map(b => el("option", { value: b.id, text: t("voce_where_before", { x: b.label }) }))); sel.value = [...sel.options].some(o => o.value === cur) ? cur : "end"; }
  if (typeof lojaQuickSell === "function") store.products.filter(p => p.quick && !p.off).slice(0, 24).forEach(p => grid.append(el("button", { class: "voce-btn", type: "button", title: p.name + " · " + (p.price ? fmtMoney(p.price) : t("voce_free")), onclick: () => { if (!voceEdit) lojaQuickSell(p); } },
    prodThumb(p), el("span", { class: "voce-l", text: p.name }), el("span", { class: "voce-v", text: p.price ? fmtMoney(p.price) : t("voce_free") }))));
  if (voceBtns.length < VOCE_MAX) grid.append(el("button", { class: "voce-btn voce-add", type: "button", onclick: () => voceTap({ id: "free", label: t("voce_free_btn"), amount: 0, desc: "" }) },
    el("span", { class: "voce-l", text: "＋" }), el("span", { class: "voce-v", text: t("voce_free_btn") })));
  $("voceEditBtn").textContent = voceEdit ? t("voce_done") : t("voce_edit");
  $("voceForm").classList.toggle("hidden", !voceEdit);
  $("voceEmpty").classList.toggle("hidden", voceBtns.length > 0 || voceEdit);
  voceCartRender();
}
function voceAdd() {
  const label = $("voceLabel").value.replace(/\s+/g, " ").trim(), amount = C.moneyParse($("voceAmount").value);
  if (!label) { toast(t("voce_need_label")); return; }
  if (voceBtns.length >= VOCE_MAX) { toast(t("voce_full")); return; }
  const nb = { id: newId(), label: label.slice(0, 24), amount: amount || 0, desc: label.slice(0, 60) }, at = voceBtns.findIndex(b => b.id === $("voceWhere").value);
  if (at >= 0) voceBtns.splice(at, 0, nb); else voceBtns.push(nb);   // «Antes de X» ou no final
  saveVoce(); $("voceLabel").value = ""; $("voceAmount").value = ""; renderVoce();
}
function voceTap(b) {
  if (voceEdit) return;
  if (voceMode !== "cart" && !(typeof pixProfile !== "undefined" && pixProfile)) { pixSetupOpen(() => voceTap(b)); return; }   // no «Somar vários» a chave só é exigida na hora de cobrar
  if (!b.amount) { $("voceFreeBox").classList.remove("hidden"); $("voceFreeAmount").value = ""; $("voceFreeAmount").focus(); voceFreeBtn = b; return; }
  if (voceMode === "cart") { voceCartTap(b.id, b.label, b.amount); return; }
  voceCharge(b, b.amount);
}
let voceFreeBtn = null;
function voceCharge(b, amount) {
  const before = charges.length ? charges[0].id : "";
  $("pixAmount").value = C.moneyMask(String(Math.round(amount * 100))); $("pixDesc").value = b.desc || ""; $("pixPhone").value = voceWaDigits ? C.phoneMask(voceWaDigits) : "";
  $("pixClient").value = ""; $("pixNewClient").classList.add("hidden");
  $("makePix").click();
  const made = charges.length && charges[0].id !== before ? charges[0] : null;
  if (!made) { if (!$("voceModal") || $("voceModal").classList.contains("hidden")) toast(t("voce_fail")); return false; }
  // Venda para o caixa do servidor (bingo/festa): itens × quantidade; o pagamento chega depois (rodada_paga). Só quando o aparelho está ligado ao servidor.
  try {
    made.rodada = (b.items || [{ label: b.label || b.desc || "Venda", qty: 1, price: amount }]).map(i => ({ label: String(i.label || "").slice(0, 24), qty: Math.max(1, i.qty | 0), price: Number(i.price) || 0 })).slice(0, 24);
    if (typeof syncEmit === "function") syncEmit("rodada", { chargeId: made.id, code: made.code || "", total: made.amount, items: made.rodada, seller: (typeof sellerName === "function" ? sellerName() : "") });
  } catch (e) { PeppeGuard.log("voce:rodada", e); }
  if (voceWaName.trim()) { made.client = voceWaName.replace(/\s+/g, " ").trim().slice(0, 40); made.dirty = true; }
  if (b.obs && b.obs.length) { made.obs = b.obs.join("\n").slice(0, 400); made.obsWa = b.obsWa === true; made.dirty = true; }
  saveCharges();
  voceCur = made; $("voceFreeBox").classList.add("hidden");
  openVoceQr(made);
  if (voceWaDigits && C.waPhone(voceWaDigits)) {   // «＋ Opções»: o cliente não está nos contatos → abre a mensagem já para o número digitado
    const num = voceWaDigits, nm = voceWaName; voceWaRemember(num); voceWaPick("", ""); voceWaRecentRender();
    try { showWaPreview(Object.assign(waPreviewOpts(made), { phone: num })); } catch (e) { PeppeGuard.log("voce:wa", e); }
    voceClientAfter(nm, num);
  } else if (voceWaName) voceWaPick("", "");
  return true;
}
function openVoceQr(c) {
  $("voceQrBiz").textContent = (settings.biz && settings.biz.name) || "";
  $("voceQrAmt").textContent = fmtMoney(c.amount);
  $("voceQrDesc").textContent = [c.code, c.desc].filter(Boolean).join(" · ");
  $("voceQrTo").textContent = t("voce_to", { n: c.name || "" });
  $("voceQrValid").textContent = c.expiresAt ? t("pix_valid_until", { u: fmtDateTime(c.expiresAt) }) : "";
  try { makeQr(c.payload, $("voceQr"), 280, "M", "#000000", "#ffffff"); } catch (e) { PeppeGuard.log("voce:qr", e); }
  $("voceQrPaid").textContent = c.received ? t("voce_paid_done") : t("voce_mark_paid");
  $("voceQrPaid").disabled = !!c.received; $("voceQrNote").textContent = ((typeof DEMO !== "undefined" && DEMO) ? t("demo_qr") + " " : "") + (c.received ? "" : t("voce_manual_note"));
  $("voceModal").classList.remove("hidden"); $("voceQrClose").focus();
}
function closeVoceQr() { $("voceModal").classList.add("hidden"); voceCur = null; }
function voceMarkPaid() {
  const c = voceCur; if (!c || c.received) return;
  c.received = true; c.receivedAt = new Date().toISOString(); c.dirty = true; saveCharges(); renderCharges();
  if (typeof renderClosing === "function") renderClosing();
  if (typeof cloudPush === "function") cloudPush(c);
  if (typeof afterReceived === "function") afterReceived(c, "voce");
  say(t("voce_say_paid", { v: fmtMoney(c.amount) })); openVoceQr(c);
}
PeppeGuard.step("voce#1", () => {
  $("voceEditBtn").onclick = () => { voceEdit = !voceEdit; renderVoce(); };
  ["voceAmount", "voceFreeAmount"].forEach(id => { $(id).oninput = () => { const m = C.moneyMask($(id).value); if (m !== $(id).value) $(id).value = m; }; });
  $("voceAddBtn").onclick = voceAdd;
  const setMode = m => { voceMode = m; voceFocus = m === "cart" && settings.cartFocus !== false; jset("peppe-voce-modo", m); renderVoce(); };
  $("voceModeDirect").onclick = () => setMode("direct");
  $("voceFocusQty").onclick = voceQtyToggle;
  /* ⋮ Configurações rápidas: o vendedor liga/desliga o básico sem sair da venda. Reaproveita as caixas da tela de Configurações (mesma lógica, um lugar só). */
  const qm = $("voceMenu"), qClose = () => { qm.classList.add("hidden"); document.querySelectorAll(".voce-menu-btn").forEach(b => b.setAttribute("aria-expanded", "false")); };
  const qOpen = btn => { if (!qm.classList.contains("hidden")) return qClose(); qm.querySelectorAll("input[data-q]").forEach(i => { const src = $(i.dataset.q); i.checked = i.dataset.inv ? !src.checked : src.checked; i.disabled = src.disabled; }); qm.classList.remove("hidden"); btn.setAttribute("aria-expanded", "true"); const f = qm.querySelector("input:not(:disabled)"); if (f) f.focus(); };
  ["voceFocusMenu", "voceToolMenu"].forEach(id => { $(id).onclick = e => { e.stopPropagation(); qOpen($(id)); }; });
  qm.addEventListener("change", e => { const i = e.target.closest("input[data-q]"); if (!i) return; const src = $(i.dataset.q); src.checked = i.dataset.inv ? !i.checked : i.checked; src.dispatchEvent(new Event("change", { bubbles: true })); });
  qm.addEventListener("click", e => e.stopPropagation());
  document.addEventListener("click", qClose); document.addEventListener("keydown", e => { if (e.key === "Escape" && !qm.classList.contains("hidden")) { qClose(); } });
  $("voceMenuOcr").onclick = () => { qClose(); otOpen(); };
  $("voceMenuProofs").onclick = () => { qClose(); painelOpen(); };
  $("voceMenuAll").onclick = () => { qClose(); voceFocus = false; renderVoce(); go("settings"); };
  // atalhos para as outras abas (no modo simples elas ficam escondidas); «Ler QR» já começa a ler. Só aparecem as abas ligadas em Ajustes.
  const goRefresh = () => document.querySelectorAll("#voceMenu [data-go]").forEach(b => b.classList.toggle("hidden", !C.pageEnabled(b.dataset.go, settings.features)));
  ["voceFocusMenu", "voceToolMenu"].forEach(id => $(id).addEventListener("click", goRefresh)); goRefresh();
  document.querySelectorAll("#voceMenu [data-go]").forEach(b => { b.onclick = async () => { qClose(); voceFocus = false; renderVoce(); await go(b.dataset.go); if (b.dataset.go === "read") { try { $("startBtn").click(); } catch (e) { PeppeGuard.log("voce:ler", e); } } }; });
  const toolToggle = k => () => { voceTool = voceTool === k ? "" : k; renderVoce(); if (voceTool === "wa") $("voceWaNum").focus(); if (voceTool === "adj") $("voceAdjVal").focus(); };
  $("voceToolWa").onclick = toolToggle("wa"); $("voceToolAdj").onclick = toolToggle("adj");
  $("voceToolCalc").onclick = () => calcOpen(); $("voceToolSales").onclick = () => { if (typeof salesOpen === "function") salesOpen("list"); };
  $("voceWaNum").oninput = e => { const d = e.target.value.replace(/\D/g, ""); voceWaDigits = d; e.target.value = C.phoneMask(d); };
  document.querySelectorAll("[data-adjc]").forEach(b => b.onclick = () => { const [sg, m] = b.dataset.adjc; const raw = Number(String($("voceAdjVal").value).replace(/[^\d,.]/g, "").replace(",", ".")); if (voceAdjSet(sg === "-" ? -1 : 1, m, raw)) $("voceAdjVal").value = ""; });
  voceAdjPresetsRender();
  $("calcClose").onclick = calcClose;
  $("calcModal").addEventListener("click", e => { if (e.target === $("calcModal")) calcClose(); });
  $("calcIn").oninput = calcShow;
  $("calcIn").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); calcEnter(); } else if (e.key === "Escape") calcClose(); };
  const ops = ["+", "−", "×", "÷", "(", ")", "%"]; $("calcOps").replaceChildren(...ops.map(k => el("button", { type: "button", class: "ck", text: k, "aria-label": "Inserir " + k, onmousedown: e => e.preventDefault(), onclick: () => { const i = $("calcIn"), a = i.selectionStart == null ? i.value.length : i.selectionStart, z = i.selectionEnd == null ? a : i.selectionEnd; i.value = i.value.slice(0, a) + k + i.value.slice(z); i.focus(); try { i.setSelectionRange(a + 1, a + 1); } catch { /* sem seleção */ } calcShow(); } })));
  $("calcClear").onclick = () => { $("calcIn").value = ""; calcShow(); $("calcIn").focus(); };
  $("calcMemClear").onclick = () => { voceNotes = []; calcMemRender(); $("calcIn").focus(); };
  $("calcUse").onclick = () => { const v = calcEnter(); if (v === null) return; if (!(v > 0)) { toast("O resultado precisa ser maior que zero."); return; } voceNotesWa = $("calcWa").checked; const lastN = voceNotes[voceNotes.length - 1] || "", expr = lastN.split(" = ")[0].replace(/\s+/g, ""), lab = expr && !/^[\d.,]+$/.test(expr) ? "Valor calculado (" + expr.slice(0, 30) + ")" : "Valor calculado"; voceCartAdd("calc" + Date.now(), lab, v, 1); $("calcIn").value = ""; calcShow(); calcClose(); };
  voceWaRecentRender();
  $("voceFocusExit").onclick = () => { voceFocus = false; renderVoce(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && voceFocus && $("previewModal").classList.contains("hidden") && !document.querySelector(".modal:not(.hidden)")) { voceFocus = false; renderVoce(); } });
  $("voceModeCart").onclick = () => setMode("cart");
  const freeVal = () => { const a = C.moneyParse($("voceFreeAmount").value); if (!a) toast(t("pix_need_amount")); return a; };
  // «Cobrar Pix agora»: só este valor, sem mexer na conta (carrinho) que está sendo montada
  $("voceFreeGo").onclick = () => { const a = freeVal(); if (a) voceCharge(voceFreeBtn && voceFreeBtn.id !== "free" ? { desc: voceFreeBtn.label } : { desc: "" }, a); };
  $("voceFreeAdd").onclick = () => { const a = freeVal(); if (!a) return; voceCartAdd("free-" + Date.now(), voceFreeBtn && voceFreeBtn.id !== "free" ? voceFreeBtn.label : "Outro valor", a, 1); $("voceFreeBox").classList.add("hidden"); };
  $("voceFreeAmount").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); $("voceFreeGo").click(); } };
  $("voceQrClose").onclick = closeVoceQr;
  $("voceModal").addEventListener("click", e => { if (e.target === $("voceModal")) closeVoceQr(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("voceModal").classList.contains("hidden")) closeVoceQr(); });
  $("voceQrPaid").onclick = voceMarkPaid;
  $("voceQrProof").onclick = () => { if (voceCur && typeof proofPick === "function") proofPick(voceCur, false); };
  $("voceQrCam").onclick = () => { if (voceCur && typeof proofPick === "function") proofPick(voceCur, true); };
  $("voceQrWa").onclick = () => { if (voceCur && typeof sendWa === "function") sendWa(voceCur); };
  $("voceStart").checked = !!settings.voceStart;
  $("voceStart").onchange = () => { settings.voceStart = $("voceStart").checked; saveSettings(); };
  renderVoce();
  if (settings.voceStart) setTimeout(() => { if (typeof go === "function") go("voce"); }, 0);
});
