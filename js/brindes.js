/* Leitor QR - Peppe · js/brindes.js
 * Brindes por faixa de compra: «a cada R$ 100 em compras, 1 brinde». A base é o total da conta JÁ com os descontos.
 * Ao cobrar, se a conta dá direito, pergunta se o cliente aceita; aceitando, o brinde fica registrado na venda (R$ 0,00, sem mexer no valor
 * do Pix) e, se o brinde estiver ligado a um item do estoque, baixa o estoque. Recusa fica na auditoria.
 * Dados em peppe-gifts (entra no backup). Depende de: base.js, voce.js, promocoes.js, estoque.js
 */
"use strict";
PeppeGuard.mod("brindes");

const GIFT_MAX = 20;
const GIFT_DATE = /^\d{4}-\d{2}-\d{2}$/;
function giftClean(list) {
  return (Array.isArray(list) ? list : []).slice(0, GIFT_MAX).map(g => {
    if (!g || typeof g !== "object") return null;
    return { id: String(g.id || newId()).slice(0, 40), label: String(g.label || "").trim().slice(0, 40), step: Math.max(1, Math.min(99999, Math.round((Number(g.step) || 100) * 100) / 100)), mode: g.mode === "once" ? "once" : "each",
      item: String(g.item || "").slice(0, 40), max: Math.max(0, Math.min(99999, Math.round(Number(g.max) || 0))), release: g.release === true, asked: g.asked === true, ack: g.ack === true,
      d1: GIFT_DATE.test(g.d1 || "") ? g.d1 : "", d2: GIFT_DATE.test(g.d2 || "") ? g.d2 : "", h1: hhmm(g.h1), h2: hhmm(g.h2), on: g.on !== false };
  }).filter(Boolean);   // brinde sem nome fica guardado, mas só vale depois de nomeado
}
let gifts = giftClean(jget("peppe-gifts", []));
const saveGifts = () => jset("peppe-gifts", gifts);
const giftKey = g => "gift:" + g.id;   // o brinde tem estoque próprio (mesmo mecanismo do estoque dos itens)

/* Vale agora? (ligado + prazo de início/fim + faixa de horário) */
function giftActive(g, now) {
  if (!g || g.on === false || !g.label) return false; now = now || new Date();
  const day = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0"), hm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  if (g.d1 && day < g.d1) return false; if (g.d2 && day > g.d2) return false;
  if (g.h1 && g.h2) return g.h1 <= g.h2 ? (hm >= g.h1 && hm <= g.h2) : (hm >= g.h1 || hm <= g.h2);
  if (g.h1) return hm >= g.h1; if (g.h2) return hm <= g.h2; return true;
}
const giftGiven = g => charges.filter(c => c && !c.cancelled).reduce((a, c) => a + (c.gifts || []).reduce((b, x) => b + (x.id === g.id ? Number(x.n) || 0 : 0), 0), 0);
const giftQty = g => g.max > 0 ? g.max : (stockCtl(giftKey(g)) && stockBase(giftKey(g)) > 0 ? stockBase(giftKey(g)) : 0);   // limite em branco + estoque cadastrado = o próprio estoque
const giftCap = g => { const q = giftQty(g); return !(q > 0) ? Infinity : (g.release ? q : Math.floor(q * promoReserve() / 100)); };   // 80% até você liberar
const giftHardCap = g => { const q = giftQty(g); return q > 0 ? q : Infinity; };
/* Valor que conta para a regra: a conta toda, ou só o item escolhido (já com os descontos dele) */
function giftBase(g, total) {
  if (!g.item) return Number(total) || 0;
  let c = 0; voceCart.forEach(i => { if (i.promo ? i.of === g.item : (!i.adj && i.key === g.item)) c += Math.round(i.price * 100) * (i.promo ? 1 : i.qty); });
  return Math.max(0, c) / 100;
}
const giftN = (g, base) => { const c = Math.round(base * 100), s = Math.round(g.step * 100); return c >= s ? (g.mode === "once" ? 1 : Math.floor(c / s)) : 0; };
/* O que a conta de «total» reais dá direito (cada regra ligada e dentro do prazo): [{g, n}] */
function giftsDue(total) { return gifts.filter(g => giftActive(g)).map(g => ({ g, n: giftN(g, giftBase(g, total)) })).filter(x => x.n > 0); }
function giftNext(total) {
  let best = null;
  gifts.filter(g => giftActive(g)).forEach(g => {
    const c = Math.round(giftBase(g, total) * 100), s = Math.round(g.step * 100); if (g.item && c <= 0) return;   // regra de um item: só mostra quando ele está na conta
    const need = g.mode === "once" ? (c >= s ? Infinity : s - c) : s - (c % s);
    if (need !== Infinity && (!best || need < best.need)) best = { g, need: need / 100 };
  });
  return best;
}

/* Aviso discreto na própria conta: já tem direito / quanto falta */
function giftHint() {
  const box = $("voceCartBox"); if (!box) return; const old = box.querySelector(".gift-hint"); if (old) old.remove();
  if (!gifts.some(g => giftActive(g)) || !voceCart.length) return;
  const tot = typeof voceCartSum === "function" ? voceCartSum() : 0; if (!(tot > 0)) return;
  const due = giftsDue(tot), nx = giftNext(tot);
  const msg = due.length ? t("gf_hint_has", { x: due.map(x => x.n + "× " + x.g.label).join(", ") }) + (nx ? " · " + t("gf_hint_next", { v: fmtMoney(nx.need), n: nx.g.label }) : "") : nx ? t("gf_hint_next", { v: fmtMoney(nx.need), n: nx.g.label }) : "";
  if (!msg) return;
  const h = el("div", { class: "hint gift-hint", text: "🎁 " + msg }), tot_ = box.querySelector(".cart-total"); if (tot_) tot_.after(h); else box.append(h);
}

/* Na hora de cobrar */
let giftBusy = false;
async function giftPay(orig) {
  if (giftBusy) return; giftBusy = true;
  try {
    const tot = voceCartSum(), taken = [];
    if (voceCart.length && tot > 0 && !voceEditing) {
      for (const { g, n } of giftsDue(tot)) {
        const hard = () => Math.min(giftHardCap(g) - giftGiven(g), stockCtl(giftKey(g)) ? stockBal(giftKey(g)) : Infinity);   // o que ainda pode sair (limite e estoque)
        let room = Math.min(giftCap(g) - giftGiven(g), hard());
        if (room < n && !g.release && giftCap(g) < giftHardCap(g) && hard() > Math.max(0, room)) {   // bateu nos 80%: você decide liberar o resto
          const q = giftQty(g);
          if (await uiConfirm(t("gf_reserve_ask", { n: g.label, u: String(giftGiven(g)), q: String(q), r: String(q - giftCap(g)), p: String(promoReserve()) }), { ok: t("stk_reserve_ok"), cancel: t("stk_reserve_no") })) { g.release = true; saveGifts(); if (typeof auditLog === "function") auditLog("gift_release", { id: g.id }, g.label.slice(0, 40)); room = Math.min(giftCap(g) - giftGiven(g), hard()); }
        }
        const q = Math.max(0, Math.min(n, room));
        if (q < 1) { toast(t("gf_out", { n: g.label }), 6000); continue; }
        const ok = await uiConfirm(t("gf_ask", { t: fmtMoney(tot), q: String(q), n: g.label }) + (q < n ? t("gf_stock_lim", { b: String(q) }) : ""), { ok: t("gf_yes"), cancel: t("gf_no") });
        if (ok) taken.push({ id: g.id, label: g.label, n: q, k: giftKey(g) });
        else if (typeof auditLog === "function") auditLog("gift_decline", { id: g.id }, (q + "× " + g.label + " · " + fmtMoney(tot)).slice(0, 100));
      }
    }
    const before = voceCur, nCh = charges.length;
    orig();
    if (taken.length && voceCur && voceCur !== before && charges.length >= nCh && !voceCur.gifts) giftAttach(voceCur, taken);
  } catch (e) { PeppeGuard.log("brindes", e); } finally { giftBusy = false; }
}
function giftAttach(c, taken) {
  c.gifts = taken.map(x => ({ id: x.id, label: x.label, n: x.n, k: x.k || undefined }));
  const stk = Array.isArray(c.stk) ? c.stk : (c.stk = []);
  taken.filter(x => x.k && stockCtl(x.k)).forEach(x => { const b = stockBal(x.k); stk.push({ k: x.k, q: x.n, g: 1 }); if (typeof stockAlert === "function") stockAlert(x.k, b, b - x.n); });
  c.dirty = true; saveCharges();
  if (typeof auditLog === "function") taken.forEach(x => auditLog("gift_give", c, (x.n + "× " + x.label).slice(0, 100)));
}

/* ---------- janela de configuração ---------- */
function giftRender() {
  const body = $("giftBody"); body.replaceChildren();
  if (!gifts.length) body.append(el("p", { class: "hint", text: t("gf_none") }));
  const items = voceBtns.filter(b => b.amount > 0);
  const hmIn = (val, lab) => {
    const i = el("input", { type: "text", inputmode: "numeric", maxlength: "5", placeholder: "hh:mm", autocomplete: "off", value: val, "aria-label": lab });
    i.oninput = () => { const d = i.value.replace(/\D/g, "").slice(0, 4); i.value = d.length > 2 ? d.slice(0, 2) + ":" + d.slice(2) : d; };
    i.addEventListener("change", () => { const d = i.value.replace(/\D/g, ""); let v = ""; if (d.length >= 3) v = d.slice(0, d.length - 2).padStart(2, "0") + ":" + d.slice(-2); else if (d.length) v = d.padStart(2, "0") + ":00"; if (v && !hhmm(v)) { toast(t("pm_bad_time")); v = ""; } i.value = v; });
    return i;
  };
  gifts.forEach(g => {
    const lab = (txt, ctl, cls) => el("label", { class: cls || "" }, el("span", { text: txt }), ctl);
    const name = el("input", { type: "text", value: g.label, maxlength: "40", placeholder: t("gf_ph_name"), "aria-label": t("gf_name") });
    const step = el("input", { type: "text", inputmode: "decimal", value: String(g.step).replace(".", ","), placeholder: t("gf_ph_step"), "aria-label": t("gf_step") });
    const mode = el("select", { "aria-label": t("gf_mode") }, el("option", { value: "each", text: t("gf_each") }), el("option", { value: "once", text: t("gf_once") })); mode.value = g.mode;
    const item = el("select", { "aria-label": t("gf_item") }, el("option", { value: "", text: t("gf_anyitem") }), ...items.map(b => el("option", { value: b.id, text: b.label })), ...(g.item && !items.some(b => b.id === g.item) ? [el("option", { value: g.item, text: t("pm_gone") })] : [])); item.value = g.item;
    const max = el("input", { type: "number", min: "0", step: "1", inputmode: "numeric", value: g.max > 0 ? String(g.max) : "", placeholder: stockCtl(giftKey(g)) ? t("gf_ph_max_stk") : t("gf_ph_max"), "aria-label": t("gf_max") });
    const minfo = el("div", { class: "hint" }); const mtxt = () => { const q = giftQty(g); minfo.textContent = q > 0 ? t("gf_max_info", { u: String(giftGiven(g)), c: String(giftCap(g)), q: String(q) }) : t("lim_nudge"); }; mtxt();
    const d1 = el("input", { type: "date", value: g.d1, "aria-label": t("gf_d1") }), d2 = el("input", { type: "date", value: g.d2, "aria-label": t("gf_d2") }), h1 = hmIn(g.h1, t("gf_h1")), h2 = hmIn(g.h2, t("gf_h2"));
    const on = el("input", { type: "checkbox", class: "sw", role: "switch", "aria-label": t("pm_c_on") }); on.checked = g.on !== false;
    const stk = el("div", { class: "promo-stk" }), gl = g.label || t("gf_ph_name");
    if (stockCtl(giftKey(g))) { const bal = stockBal(giftKey(g)); stk.append(el("span", { class: bal < 0 ? "promo-neg" : "", text: t("stk_c_bal") + ": " + bal }), el("button", { type: "button", class: "small", text: "➕", title: t("stk_in"), "aria-label": t("stk_in") + ": " + gl, onclick: () => stockEntry(giftKey(g), gl) }), el("button", { type: "button", class: "small", text: "✏️", title: t("stk_count"), "aria-label": t("stk_count") + ": " + gl, onclick: () => stockCount(giftKey(g), gl) })); }
    else stk.append(el("button", { type: "button", class: "small", text: t("stk_enable"), onclick: () => stockEnable(giftKey(g), gl) }));
    const upd = () => { g.label = name.value.trim().slice(0, 40); const s = Number(String(step.value).replace(",", ".")); if (s >= 1) g.step = Math.round(s * 100) / 100; g.mode = mode.value; g.item = item.value; g.on = on.checked; g.d1 = d1.value; g.d2 = d2.value; g.h1 = hhmm(h1.value); g.h2 = hhmm(h2.value); saveGifts(); giftHint(); mtxt(); };
    [name, step, d1, d2].forEach(i => i.addEventListener("change", () => { upd(); if (i === step) step.value = String(g.step).replace(".", ","); }));
    h1.addEventListener("change", upd); h2.addEventListener("change", upd); [mode, item, on].forEach(i => i.addEventListener("change", upd));
    max.oninput = () => { g.max = Math.max(0, Math.round(Number(max.value) || 0)); g.release = false; g.asked = false; saveGifts(); mtxt(); };
    body.append(el("div", { class: "gift-card" },
      el("div", { class: "gift-row" }, lab(t("gf_name"), name), lab(t("gf_item"), item), lab(t("gf_step"), step), lab(t("gf_mode"), mode)),
      el("div", { class: "gift-row" }, lab(t("gf_d1"), d1), lab(t("gf_d2"), d2), lab(t("gf_h1"), h1), lab(t("gf_h2"), h2)),
      el("div", { class: "gift-row" }, lab(t("gf_max"), max), lab(t("stk_c_stock"), stk), el("label", { class: "gift-on" }, on, el("span", { text: t("pm_c_on") })),
        el("button", { type: "button", class: "small", text: "🗑", "aria-label": t("gf_del") + ": " + g.label, onclick: async () => { if (!(await uiConfirm(t("pm_del_ask"), { danger: true }))) return; gifts = gifts.filter(x => x !== g); saveGifts(); giftRender(); giftHint(); } })),
      el("div", { class: "hint" }, minfo)));
  });
}
function giftAdd() { if (gifts.length >= GIFT_MAX) return; gifts.push({ id: newId(), label: "", step: 100, mode: "each", item: "", max: 0, release: false, asked: false, d1: "", d2: "", h1: "", h2: "", on: true }); saveGifts(); giftRender(); giftHint(); }
const giftRisk = () => gifts.filter(g => g.on !== false && !g.ack && ((!g.d1 && !g.d2 && !g.h1 && !g.h2) || giftQty(g) === 0)).map(g => ({ g, name: g.label || t("gf_ph_name"), nowin: !g.d1 && !g.d2 && !g.h1 && !g.h2, nolim: giftQty(g) === 0 }));
async function giftTryClose() {
  const r = giftRisk();
  if (r.length) { if (await ruleGuardAsk(r)) return; r.forEach(x => { x.g.ack = true; }); saveGifts(); }
  $("giftModal").classList.add("hidden");
}
function giftOpen() { giftRender(); $("giftModal").classList.remove("hidden"); }

PeppeGuard.step("brindes#1", () => {
  const _pay = voceCartPay; voceCartPay = function () { return giftPay(_pay); };
  const _rv = renderVoce; renderVoce = function () { const r = _rv.apply(this, arguments); try { giftHint(); } catch (e) { PeppeGuard.log("brindes:aviso", e); } return r; };
  $("voceMenuGift").onclick = () => { $("voceMenu").classList.add("hidden"); giftOpen(); };
  $("giftClose").onclick = $("giftDone").onclick = () => giftTryClose();
  $("giftAdd").onclick = giftAdd;
  $("giftModal").addEventListener("click", e => { if (e.target === $("giftModal")) giftTryClose(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("giftModal").classList.contains("hidden") && $("dlgModal").classList.contains("hidden")) giftTryClose(); });
  renderVoce();
});
