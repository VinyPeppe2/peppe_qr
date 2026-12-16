/* Leitor QR - Peppe · js/promocoes.js
 * Promoções cadastradas (tabela: item, desconto, dia, horário, ativa) e desconto livre por item (botão % na linha da conta).
 * A promoção vale sozinha na conta enquanto estiver ativa e dentro do dia/horário; vira uma linha «Desc. 10% Pastel» logo abaixo do item.
 * O desconto no total (🏷) continua existindo e é calculado por cima, já sobre o valor com as promoções.
 * Dados em peppe-promos (entra no backup). Depende de: base.js, voce.js
 */
"use strict";
PeppeGuard.mod("promocoes");

const PROMO_MAX = 100;
const hhmm = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || "")) ? String(s) : "";
function promoClean(list) {
  return (Array.isArray(list) ? list : []).slice(0, PROMO_MAX).map(p => {
    if (!p || typeof p !== "object") return null;
    const pct = Math.max(0, Math.min(100, Number(p.pct) || 0)), off = Math.max(0, Math.min(9999, Math.round((Number(p.off) || 0) * 100) / 100));
    return { id: String(p.id || newId()).slice(0, 40), key: String(p.key || "").slice(0, 40), pct: off > 0 ? 0 : Math.round(pct * 100) / 100, off: off > 0 ? off : 0, day: /^\d{4}-\d{2}-\d{2}$/.test(p.day || "") ? p.day : "", from: hhmm(p.from), to: hhmm(p.to), on: p.on !== false, qty: Math.max(0, Math.min(99999, Math.round(Number(p.qty) || 0))), release: p.release === true, asked: p.asked === true, ack: p.ack === true };
  }).filter(p => p && p.key);
}
let promos = promoClean(jget("peppe-promos", []));
const savePromos = () => jset("peppe-promos", promos);
let voceNoPromo = new Set();   // itens em que a promoção automática foi tirada só nesta venda

function promoActive(p, now) {   // vale agora? (ativa + dia + janela de horário; janela que vira a meia-noite também funciona)
  if (!p || p.on === false || !(p.pct > 0 || p.off > 0)) return false;
  now = now || new Date();
  const day = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0"), hm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  if (p.day && p.day !== day) return false;
  if (p.from && p.to) return p.from <= p.to ? (hm >= p.from && hm <= p.to) : (hm >= p.from || hm <= p.to);
  if (p.from) return hm >= p.from; if (p.to) return hm <= p.to; return true;
}
const promoFor = (key, now) => promos.filter(p => p.key === key && promoActive(p, now)).sort((a, b) => (b.pct || 0) - (a.pct || 0) || (b.off || 0) - (a.off || 0))[0] || null;
const pctTxt = n => String(Math.round(n * 100) / 100).replace(".", ",");

/* Recalcula as linhas de desconto por item (promoção automática ou manual). Roda a cada total/render da conta. */
let promoPartial = [];   // itens em que a promoção cobre menos unidades do que o pedido (limite/reserva)
function vocePromoFix() {
  promoPartial = [];
  if (!voceCart.length) { voceNoPromo = new Set(); return; }
  const base = voceCart.filter(i => !i.adj && !i.promo), adjs = voceCart.filter(i => i.adj);
  if (!base.length) { voceCart = []; return; }
  const manual = new Map(voceCart.filter(i => i.promo && i.man).map(i => [i.of, i.rule])), now = new Date(), out = [];
  base.forEach(i => {
    out.push(i);
    let rule = manual.get(i.key), man = !!rule;
    let pid = "", units = i.qty;
    if (!rule && !voceNoPromo.has(i.key)) {
      const p = promoFor(i.key, now);
      if (p) { const av = typeof promoAvail === "function" ? promoAvail(p) : Infinity; units = Math.min(i.qty, av); if (units < i.qty) promoPartial.push({ p, want: i.qty, units: Math.max(0, units), label: i.label }); if (units > 0) { rule = { pct: p.pct, off: p.off }; pid = p.id; } }   // limite da promoção (com reserva): só as unidades que ainda cabem
    }
    if (!rule) return;
    const unit = Math.round(i.price * 100), d = rule.pct > 0 ? Math.round(unit * rule.pct / 100) : Math.min(unit, Math.round(rule.off * 100));
    if (!(d > 0)) return;
    out.push({ key: "promo:" + i.key, label: ("Desc. " + (rule.pct > 0 ? pctTxt(rule.pct) + "%" : fmtMoney(rule.off)) + " " + i.label).slice(0, 24), price: -(d * units) / 100, qty: 1, promo: true, man, of: i.key, pid: pid || undefined, units: pid ? units : undefined, rule: { pct: rule.pct || 0, off: rule.off || 0 } });
  });
  voceCart = out.concat(adjs);
}

/* Avisa na hora, ao montar a conta, que a promoção não cobre tudo o que foi pedido (e deixa liberar a reserva ali mesmo) */
const promoNoticed = new Set();
async function promoCartNotice() {
  if (!voceCart.length) { promoNoticed.clear(); return; }
  for (const x of promoPartial) {
    const tag = x.p.id + "|" + x.units + "|" + x.want; if (promoNoticed.has(tag)) continue; promoNoticed.add(tag);
    const left = promoQty(x.p) - promoCap(x.p), rest = x.want - x.units;
    if (!x.p.release && left > 0) {
      const ok = await uiConfirm(t("pm_cap_ask", { n: x.label, a: String(x.units), w: String(x.want), r: String(rest), l: String(left), p: String(promoReserve()) }), { ok: t("stk_reserve_ok"), cancel: t("stk_reserve_no") });
      if (ok) { x.p.release = true; savePromos(); if (typeof auditLog === "function") auditLog("promo_release", { id: x.p.id }, String(x.label).slice(0, 40)); renderVoce(); } else toast(t("pm_cap_toast", { n: x.label, a: String(x.units), r: String(rest) }), 7000);
    } else toast(t("pm_cap_toast", { n: x.label, a: String(x.units), r: String(rest) }), 7000);
  }
}

/* ---------- tabela de promoções ---------- */
function promoItems() { return voceBtns.filter(b => b.amount > 0).map(b => ({ key: b.id, label: b.label + " · " + fmtMoney(b.amount) })).concat(typeof store !== "undefined" && store ? store.products.filter(x => x.price > 0).map(x => ({ key: "lj:" + x.id, label: "🛍 " + x.name + " · " + fmtMoney(x.price) })) : []); }
function promoStatus(p) { return p.on === false ? t("pm_st_off") : promoActive(p) ? t("pm_st_now") : t("pm_st_wait"); }
function promoRender() {
  const body = $("promoBody"), items = promoItems();
  if (!promos.length) { body.replaceChildren(el("p", { class: "hint", text: t("pm_none") })); return; }
  const upd = () => { promos.forEach(x => { const c = promoClean([x])[0]; if (c) Object.assign(x, c); }); savePromos(); renderVoce(); };   // normaliza no próprio objeto (as linhas da tabela guardam referência a ele)
  body.replaceChildren(el("div", { class: "promo-wrap" }, el("table", { class: "promo-tb" },
    el("thead", {}, el("tr", {}, ...["pm_c_item", "pm_c_disc", "pm_c_day", "pm_c_from", "pm_c_to", "pm_c_qty", "stk_c_stock", "pm_c_on", ""].map(k => el("th", { text: k ? t(k) : "" })))),
    el("tbody", {}, ...promos.map(p => {
      const sel = el("select", { "aria-label": t("pm_c_item") }, ...(items.some(x => x.key === p.key) ? [] : [el("option", { value: p.key, text: t("pm_gone") })]), ...items.map(x => el("option", { value: x.key, text: x.label })));
      sel.value = p.key; sel.onchange = () => { p.key = sel.value; upd(); promoRender(); };
      const val = el("input", { type: "number", min: "0", step: "0.01", inputmode: "decimal", value: String(p.off > 0 ? p.off : p.pct || ""), placeholder: t("pm_ph_disc"), "aria-label": t("pm_c_disc") });
      const unit = el("select", { "aria-label": t("pm_unit") }, el("option", { value: "p", text: "%" }), el("option", { value: "r", text: "R$" })); unit.value = p.off > 0 ? "r" : "p";
      const apply = () => { const v = Math.max(0, Number(String(val.value).replace(",", ".")) || 0); if (unit.value === "r") { p.off = v; p.pct = 0; } else { p.pct = Math.min(100, v); p.off = 0; } upd(); st.textContent = promoStatus(p); };
      val.oninput = apply; unit.onchange = apply;
      const day = el("input", { type: "date", value: p.day, "aria-label": t("pm_c_day") });
      const hm = (val, lab) => {   // horário digitado (hh:mm) ou só os números: nada de relógio de ponteiros
        const i = el("input", { type: "text", inputmode: "numeric", maxlength: "5", placeholder: "hh:mm", autocomplete: "off", value: val, "aria-label": lab });
        i.oninput = () => { const d = i.value.replace(/\D/g, "").slice(0, 4); i.value = d.length > 2 ? d.slice(0, 2) + ":" + d.slice(2) : d; };
        i.addEventListener("change", () => { const d = i.value.replace(/\D/g, ""); let v = ""; if (d.length >= 3) v = d.slice(0, d.length - 2).padStart(2, "0") + ":" + d.slice(-2); else if (d.length) v = d.padStart(2, "0") + ":00"; if (v && !hhmm(v)) { toast(t("pm_bad_time")); v = ""; } i.value = v; });   // roda ANTES de gravar (mesmo evento, registrado primeiro)
        return i;
      };
      const from = hm(p.from, t("pm_c_from")), to = hm(p.to, t("pm_c_to"));
      const on = el("input", { type: "checkbox", class: "sw", role: "switch", "aria-label": t("pm_c_on") }); on.checked = p.on !== false;
      const st = el("span", { class: "hint", text: promoStatus(p) });
      const qty = el("input", { type: "number", min: "0", step: "1", inputmode: "numeric", value: p.qty > 0 ? String(p.qty) : "", placeholder: (typeof stockCtl === "function" && stockCtl(p.key)) ? t("pm_qty_auto") : t("pm_ph_qty"), "aria-label": t("pm_c_qty") }), qinfo = el("div", { class: "hint", text: "" });
      const qtxt = () => { const q = typeof promoQty === "function" ? promoQty(p) : p.qty; qinfo.textContent = q > 0 && typeof promoUsed === "function" ? t("pm_qty_info", { u: String(promoUsed(p.id)), c: String(promoCap(p)), q: String(q) }) : t("lim_nudge"); };
      qtxt(); qty.oninput = () => { p.qty = Math.max(0, Math.round(Number(qty.value) || 0)); p.release = false; p.asked = false; upd(); qtxt(); };
      const stk = el("div", { class: "promo-stk" });   // estoque do item aqui mesmo (é o mesmo estoque da janela 📦: mexe no mesmo lugar)
      if (String(p.key).startsWith("lj:")) { const b = (C.storeBalances(store) || {})[p.key.slice(3)]; stk.append(el("span", { class: b < 0 ? "promo-neg" : "", text: t("pm_loja_stock", { n: String(b === undefined ? 0 : b) }) })); }   // produto da Loja: o estoque já é da Loja (aba Loja › Estoque)
      else if (typeof stockCtl === "function") {
        const lab = (items.find(x => x.key === p.key) || { label: p.key }).label.split(" · ")[0], ctl = stock.on[p.key] === true;
        if (ctl) { const bal = stockBal(p.key); stk.append(el("span", { class: bal < 0 ? "promo-neg" : "", text: t("stk_c_bal") + ": " + bal }), el("button", { type: "button", class: "small", text: "➕", title: t("stk_in"), "aria-label": t("stk_in") + ": " + lab, onclick: () => stockEntry(p.key, lab) }), el("button", { type: "button", class: "small", text: "✏️", title: t("stk_count"), "aria-label": t("stk_count") + ": " + lab, onclick: () => stockCount(p.key, lab) })); }
        else stk.append(el("button", { type: "button", class: "small", text: t("stk_enable"), onclick: () => stockEnable(p.key, lab) }));
      }
      const chg = () => { p.day = day.value; p.from = hhmm(from.value); p.to = hhmm(to.value); p.on = on.checked; upd(); st.textContent = promoStatus(p); };
      [day, from, to, on].forEach(x => x.addEventListener("change", chg));
      return el("tr", {}, el("td", { "data-label": t("pm_c_item") }, sel), el("td", { class: "promo-d", "data-label": t("pm_c_disc") }, val, unit), el("td", { "data-label": t("pm_c_day") }, day), el("td", { "data-label": t("pm_c_from") }, from), el("td", { "data-label": t("pm_c_to") }, to), el("td", { "data-label": t("pm_c_qty") }, qty, qinfo), el("td", { "data-label": t("stk_c_stock") }, stk), el("td", { "data-label": t("pm_c_on") }, on, st),
        el("td", { "data-label": "" }, el("button", { type: "button", class: "small", text: "🗑", title: t("pm_del"), "aria-label": t("pm_del"), onclick: async () => { if (!(await uiConfirm(t("pm_del_ask"), { danger: true }))) return; promos = promos.filter(x => x !== p); upd(); promoRender(); if (typeof auditLog === "function") auditLog("promo_del", { id: p.id }, p.key.slice(0, 40)); } })));
    })))));
}
/* regras ligadas sem dia/hora (sempre abertas) ou sem limite → avisa ao fechar; «deixar assim» (ack) não pergunta de novo */
const promoRisk = () => promos.filter(p => p.on !== false && !p.ack && ((!p.day && !p.from && !p.to) || promoQty(p) === 0)).map(p => ({ p, name: ((promoItems().find(x => x.key === p.key) || { label: p.key }).label.split(" · ")[0]), nowin: !p.day && !p.from && !p.to, nolim: promoQty(p) === 0 }));
async function promoTryClose(saved) {
  const r = promoRisk();
  if (r.length) { if (await ruleGuardAsk(r)) return; r.forEach(x => { x.p.ack = true; }); savePromos(); }
  $("promoModal").classList.add("hidden"); if (saved) toast(t("pm_saved"));
}
function promoOpen() { promoRender(); $("promoModal").classList.remove("hidden"); }
function promoAdd() {
  const it = promoItems(); if (!it.length) { toast(t("pm_noitems")); return; }
  if (promos.length >= PROMO_MAX) { toast(t("batch_full")); return; }
  promos.push({ id: newId(), key: it[0].key, pct: 10, off: 0, day: "", from: "", to: "", on: true }); savePromos(); renderVoce(); promoRender();
  if (typeof auditLog === "function") auditLog("promo_add", { id: promos[promos.length - 1].id }, it[0].key.slice(0, 40));
}

/* ---------- desconto livre em UM item (botão % na linha da conta) ---------- */
let mdKey = "";
function mdOpen(item) {
  mdKey = item.key; $("mdItem").textContent = item.label + " · " + fmtMoney(item.price); $("mdVal").value = ""; $("mdUnit").value = "p";
  const cur = voceCart.find(x => x.promo && x.of === item.key); $("mdRemove").classList.toggle("hidden", !cur); $("mdModal").classList.remove("hidden"); $("mdVal").focus();
}
function mdApply(pct) {
  const it = voceCart.find(x => !x.adj && !x.promo && x.key === mdKey); if (!it) { $("mdModal").classList.add("hidden"); return; }
  const raw = pct != null ? pct : Number(String($("mdVal").value).replace(",", ".")), isR = pct == null && $("mdUnit").value === "r";
  if (!(raw > 0)) { toast(t("pm_md_bad")); return; }
  if (!isR && raw > 100) { toast("Percentual acima de 100%."); return; }
  if (isR && raw * 100 > Math.round(it.price * 100)) { toast(t("pm_md_big")); return; }
  voceCart = voceCart.filter(x => !(x.promo && x.of === mdKey)); voceNoPromo.delete(mdKey);
  voceCart.push({ key: "promo:" + mdKey, label: "", price: 0, qty: 1, promo: true, man: true, of: mdKey, rule: isR ? { pct: 0, off: raw } : { pct: raw, off: 0 } });
  $("mdModal").classList.add("hidden"); if (typeof auditLog === "function") auditLog("disc_item", { id: "" }, (it.label + " " + (isR ? fmtMoney(raw) : pctTxt(raw) + "%")).slice(0, 60)); renderVoce();
}
function mdRemove() {
  voceCart = voceCart.filter(x => !(x.promo && x.of === mdKey)); voceNoPromo.add(mdKey); $("mdModal").classList.add("hidden"); renderVoce();   // tira também a promoção automática só nesta venda
}

PeppeGuard.step("promocoes#1", () => {
  const _cartAdjFix = voceAdjFix; voceAdjFix = function () { vocePromoFix(); return _cartAdjFix.apply(this, arguments); };
  $("voceMenuPromo").onclick = () => { $("voceMenu").classList.add("hidden"); promoOpen(); };
  $("promoClose").onclick = () => promoTryClose(false); $("promoAdd").onclick = promoAdd;
  $("promoDone").onclick = () => promoTryClose(true);   // já salva sozinho; o botão é só o gesto conhecido
  const _rv = renderVoce; renderVoce = function () { const r = _rv.apply(this, arguments); try { promoCartNotice(); if (typeof stockCartNotice === "function") stockCartNotice(); } catch (e) { PeppeGuard.log("promo:aviso", e); } return r; };
  $("promoModal").addEventListener("click", e => { if (e.target === $("promoModal")) promoTryClose(false); });
  $("mdClose").onclick = () => $("mdModal").classList.add("hidden"); $("mdOk").onclick = () => mdApply(); $("mdRemove").onclick = mdRemove;
  $("mdModal").addEventListener("click", e => { if (e.target === $("mdModal")) $("mdModal").classList.add("hidden"); });
  document.querySelectorAll("[data-mdp]").forEach(b => b.onclick = () => mdApply(Number(b.dataset.mdp)));
  $("mdVal").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); mdApply(); } };
  document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if (!$("mdModal").classList.contains("hidden")) $("mdModal").classList.add("hidden"); if (!$("promoModal").classList.contains("hidden") && $("dlgModal").classList.contains("hidden")) promoTryClose(false); });
  renderVoce();
});
