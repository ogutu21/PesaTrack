// "Net worth" card on the home screen: your M-Pesa balance and the savings held in M-Shwari and KCB M-PESA, less what you owe on Fuliza. All from your M-Pesa messages.
import { db } from "./firebase-config.js";
import { collection, onSnapshot } from "https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js";

const NAMES = { mpesa: "M-Pesa", mshwari: "M-Shwari", kcb: "KCB M-PESA" };
const ORDER = ["mpesa", "mshwari", "kcb"];

export function initSavings({ $, escapeHTML: esc, formatCurrency: money, onChange }) {
    let unsub = null, card = null, docs = {};

    function ensureCard() {
        if (card && card.isConnected) return card;
        const anchor = $("quickActions") || document.querySelector("#dashboard .dashboard-grid");
        if (!anchor) return null;
        card = document.createElement("section");
        card.className = "savings"; card.id = "savingsCard"; card.hidden = true;
        anchor.after(card);
        return card;
    }

    const day = iso => { const d = new Date(String(iso || "") + "T00:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("en-KE", { day: "numeric", month: "short" }); };

    // "2026-11-28T16:22" -> "28 Nov, 4:22 PM"
    const stamp = asOf => {
        const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(String(asOf || "")); if (!m) return "";
        const h = Number(m[2]), t = m[2] === "00" && m[3] === "00" ? "" : `, ${h % 12 || 12}:${m[3]} ${h < 12 ? "AM" : "PM"}`;
        return day(m[1]) + t;
    };

    function rowNote(k, d) {
        if (k === "mpesa") return d.asOf ? "As of " + stamp(d.asOf) : "";
        return d.lastAmount ? `${d.lastDir === "in" ? "Saved" : "Withdrew"} ${money(d.lastAmount)}${d.lastDate ? " · " + day(d.lastDate) : ""}` : "";
    }

    function render() {
        const el = ensureCard(); if (!el) return;
        const rows = ORDER.filter(k => docs[k] && typeof docs[k].balance === "number");
        const fz = docs.fuliza, owed = fz && typeof fz.balance === "number" && fz.balance > 0 ? fz : null;   // Fuliza is money you owe, so it is not part of the savings total
        el.hidden = !rows.length && !owed;
        if (!rows.length && !owed) return;
        const total = rows.reduce((s, k) => s + docs[k].balance, 0) - (owed ? owed.balance : 0);
        const single = rows.length === 1 && !owed ? rows[0] : null;
        const title = single ? NAMES[single] + " balance" : "Net worth";
        const saved = rows.length ? `<div class="savings-head"><h3>${esc(title)}</h3><strong>${esc(money(total))}</strong></div>
            ${single ? `<small class="savings-asof">${esc(rowNote(single, docs[single]))}</small>` : `<div class="savings-rows">${rows.map(k => { const d = docs[k];
                return `<div class="savings-row"><div><span class="savings-name">${esc(NAMES[k])}</span><small>${esc(rowNote(k, d))}</small></div><strong>${esc(money(d.balance))}</strong></div>`; }).join("")}</div>`}` : "";
        const parts = owed ? [owed.due ? "Due " + day(owed.due) : "", typeof owed.limit === "number" ? money(owed.limit) + " still available" : ""].filter(Boolean) : [];
        const debt = owed ? `<div class="savings-debt"><div><span class="savings-name">Fuliza owed</span><small>${esc(parts.join(" · "))}</small></div><strong>${esc(money(owed.balance))}</strong></div>` : "";
        el.innerHTML = saved + debt;
    }

    function stop() { if (unsub) unsub(); unsub = null; docs = {}; if (card) { card.hidden = true; } if (onChange) onChange(); }

    return {
        // The M-Pesa balance as the newest M-Pesa message reported it, or null if none yet.
        mpesa() { const d = docs.mpesa; return d && typeof d.balance === "number" ? { balance: d.balance, when: stamp(d.asOf) } : null; },
        onUser(user) {
            stop();
            if (!user) return;
            unsub = onSnapshot(collection(db, "users", user.uid, "savings"),
                snap => { docs = {}; snap.docs.forEach(d => { docs[d.id] = d.data(); }); render(); if (onChange) onChange(); },
                e => console.warn("Savings:", e));
        }
    };
}
