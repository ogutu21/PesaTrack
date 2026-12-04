// "Balance check" card: month by month, the opening and closing M-Pesa balance from your messages, how much came in and went out,
// and whether every message adds up. Anything that doesn't is shown as "unaccounted" so it can be found.
import { db } from "./firebase-config.js";
import { collection, onSnapshot, doc, setDoc } from "https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js";
import { pointString, parsePoints, reconcile } from "./ledger-core.js";

// Stores one point per message in users/{uid}/ledger/{YYYY-MM}.points.{CODE}; saving the same message again changes nothing.
export async function saveLedgerPoints(uid, balances) {
    const byMonth = {};
    for (const b of balances || []) {
        if (!b || !b.code || !b.asOf) continue;
        (byMonth[b.asOf.slice(0, 7)] ||= {})[b.code] = pointString(b);
    }
    for (const [month, points] of Object.entries(byMonth)) await setDoc(doc(db, "users", uid, "ledger", month), { points, updatedAt: new Date().toISOString() }, { merge: true });
}

export function initBalanceCheck({ $, escapeHTML: esc, formatCurrency: money, monthLabel, getAll }) {
    let unsub = null, card = null, months = {}, showAll = false, scanTimer = null, scanLine = "";
    const inApp = () => !!(window.PesaTrackApp && typeof window.PesaTrackApp.scanSms === "function");

    function ensureCard() {
        const anchor = $("savingsCard") || $("quickActions");
        if (!anchor) return null;
        if (!card || !card.isConnected) {
            card = document.createElement("section");
            card.className = "xcard bc-card"; card.id = "balanceCheck";
            card.addEventListener("click", onClick);
            anchor.after(card);
        } else if ($("savingsCard") && card.previousElementSibling !== $("savingsCard")) $("savingsCard").after(card);
        return card;
    }

    const clock = at => {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(at || ""); if (!m) return "";
        const d = new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-KE", { day: "numeric", month: "short" }), h = +m[4];
        return `${d}, ${h % 12 || 12}:${m[5]} ${h < 12 ? "AM" : "PM"}`;
    };

    function monthHTML(m) {
        const unacc = m.gaps.reduce((s, g) => s + Math.abs(g.amount), 0);
        const state = m.ok ? `<span class="bc-state ok">All accounted for</span>` : `<span class="bc-state bad">${esc(money(unacc))} unaccounted</span>`;
        const row = (label, value, cls = "") => `<div class="bc-row ${cls}"><span>${esc(label)}</span><span class="bc-amt">${esc(value)}</span></div>`;
        const moved = m.moved ? row(m.moved > 0 ? "Came in from savings / Fuliza" : "Moved to savings / Fuliza", money(Math.abs(m.moved))) : "";
        const compare = m.recordedOut || m.out
            ? `<p class="xnote">${Math.abs(m.recordedOut - m.out) < 0.01 ? "Matches the spending PesaTrack has recorded." : `PesaTrack has recorded ${esc(money(m.recordedOut))} of the ${esc(money(m.out))} that left M-Pesa.`}</p>` : "";
        const gaps = m.gaps.map(g => `<li>Between ${esc(clock(g.prevAt))} and ${esc(clock(g.at))}: <strong class="bc-amt">${esc(money(Math.abs(g.amount)))}</strong> ${g.amount < 0 ? "more left M-Pesa" : "more came in"} than your messages show.</li>`).join("");
        return `<details class="bc-month"><summary><span class="bc-name">${esc(monthLabel(m.month))}</span>${state}<strong class="bc-amt">${esc(money(m.close))}</strong></summary>
            <div class="bc-body">${row("Opening balance", money(m.open))}${row("Money in", money(m.in))}${row("Money out", money(m.out))}${moved}${row("Closing balance", money(m.close), "bc-close")}
            ${compare}
            ${gaps ? `<p class="xnote">A message may be missing, or Fuliza may have covered a payment:</p><ul class="bc-gaps">${gaps}</ul>` : ""}</div></details>`;
    }

    function render() {
        const el = ensureCard(); if (!el) return;
        const r = reconcile(parsePoints(months), getAll());
        const open = new Set([...el.querySelectorAll("details[open]")].map(d => d.dataset.month));   // keep opened months open when the card redraws
        const shown = showAll ? r.months : r.months.slice(0, 3);
        const bad = r.months.filter(m => !m.ok).length;
        const status = !r.months.length ? "" : bad ? `${bad} of ${r.months.length} month${r.months.length === 1 ? "" : "s"} need a look` : `${r.months.length} month${r.months.length === 1 ? "" : "s"} checked`;
        const scan = inApp() ? `<div class="xactions"><button type="button" class="secondary-button" data-scan>Scan past messages</button><small class="xnote bc-scan" aria-live="polite">${esc(scanLine)}</small></div>` : "";
        const intro = !r.months.length
            ? `<p class="xnote">${inApp() ? "Scan the M-Pesa messages on your phone to check your balance month by month." : "This fills in as M-Pesa messages arrive. In the Android app you can also scan the messages already on your phone."}</p>`
            : `<p class="xnote">Worked out from the balance in each M-Pesa message, starting ${esc(clock(r.first))}.</p>`;
        el.innerHTML = `<div class="xhead"><h3>Balance check</h3><small>${esc(status)}</small></div>${intro}
            <div class="bc-months">${shown.map(monthHTML).join("")}</div>
            ${r.months.length > 3 ? `<button type="button" class="secondary-button bc-more" data-more>${showAll ? "Show fewer months" : `Show all ${r.months.length} months`}</button>` : ""}${scan}`;
        el.querySelectorAll("details.bc-month").forEach((d, i) => { d.dataset.month = shown[i].month; if (open.has(shown[i].month)) d.open = true; });
        el.hidden = !r.months.length && !inApp();
    }

    // ---- scanning the phone's messages (Android app only) ----
    function poll() {
        let s = {};
        try { s = JSON.parse(PesaTrackApp.scanStatus()); } catch {}
        scanLine = s.running && s.stage === "saving" ? `Saving ${s.pending || 0} new transactions…` : s.running && s.stage === "balances" ? "Saving your monthly balances…" : s.running ? `Read ${s.done || 0} of ${s.total || 0} messages · ${s.added || 0} new transactions` : s.finished ? `Done: read ${s.total || 0} messages, added ${s.added || 0} new transactions.` : s.error || "";
        const line = card && card.querySelector(".bc-scan"); if (line) line.textContent = scanLine;
        if (!s.running) { clearInterval(scanTimer); scanTimer = null; render(); }
    }
    function onClick(e) {
        if (e.target.closest("[data-more]")) { showAll = !showAll; return render(); }
        if (!e.target.closest("[data-scan]")) return;
        let r = "unavailable"; try { r = PesaTrackApp.scanSms(); } catch {}
        if (r === "permission") scanLine = "Allow reading messages, then tap Scan again.";
        else if (r === "started" || r === "busy") { if (!scanTimer) scanTimer = setInterval(poll, 1000); scanLine = "Starting…"; }
        else scanLine = "Scanning isn't available in this version.";
        const line = card.querySelector(".bc-scan"); if (line) line.textContent = scanLine;
    }

    return {
        render,
        gaps() { try { return reconcile(parsePoints(months), getAll()).months.flatMap(m => m.gaps); } catch { return []; } },
        onUser(user) {
            if (unsub) unsub(); unsub = null; months = {};
            if (!user) { if (card) card.hidden = true; return; }
            unsub = onSnapshot(collection(db, "users", user.uid, "ledger"),
                snap => { months = {}; snap.docs.forEach(d => { months[d.id] = d.data(); }); render(); },
                e => console.warn("Balance check:", e));
        }
    };
}
