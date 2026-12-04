// PesaTrack data health card + fault tolerance (one broken part never takes the rest of the app down).
const LOG_KEY = "pt-problems";
const readLog = () => { try { const a = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
const writeLog = a => { try { localStorage.setItem(LOG_KEY, JSON.stringify(a.slice(-20))); } catch {} };
let onProblem = () => {};

export function logProblem(where, error) {
    const msg = String((error && error.message) || error || "unknown").slice(0, 160);
    const a = readLog(); a.push({ at: new Date().toISOString(), where, msg }); writeLog(a);
    try { console.error(`PesaTrack: ${where}:`, error); } catch {}
    try { onProblem(where); } catch {}
}

// Runs one part of the app; if it throws, notes the problem and carries on.
export function guard(where, fn) { try { return fn(); } catch (e) { logProblem(where, e); } }

import { findFaults } from "./health-core.js";

export function initHealth({ $, escapeHTML: esc, formatCurrency: money, toast, confirmDialog, getAll, getGaps, today, save, remove }) {
    let card = null, skipped = 0, showAll = false, busy = false;
    let lastToast = 0;
    onProblem = () => { if (Date.now() - lastToast > 60000) { lastToast = Date.now(); toast("Something didn't load properly. Your data is safe.", "error"); } };
    window.addEventListener("error", e => { if (e.message && !/ResizeObserver/.test(e.message)) logProblem("page", e.error || e.message); });
    window.addEventListener("unhandledrejection", e => logProblem("background task", e.reason));

    const issues = () => findFaults(getAll(), { today: today(), gaps: getGaps(), money });
    function ensure() {
        const anchor = $("balanceCheck") || $("savingsCard") || $("quickActions");
        if (!anchor) return null;
        if (!card || !card.isConnected) {
            card = document.createElement("section"); card.className = "xcard hc-card"; card.id = "healthCard";
            card.addEventListener("click", onClick); anchor.after(card);
        } else if ($("balanceCheck") && card.previousElementSibling !== $("balanceCheck")) $("balanceCheck").after(card);
        return card;
    }
    function render() {
        const el = ensure(); if (!el) return;
        const list = issues(), safe = list.filter(i => i.safe && i.fix);
        const problems = readLog();
        const shown = showAll ? list : list.slice(0, 5);
        const status = list.length ? `${list.length} to look at` : "No faults found";
        el.innerHTML = `<div class="xhead"><h3>Data health</h3><small class="${list.length ? "hc-bad" : "hc-ok"}">${esc(status)}</small></div>`
            + (list.length ? `<p class="xnote">Nothing changes until you tap a fix.</p>` : `<p class="xnote">No duplicates, odd entries, broken records or balance gaps.</p>`)
            + (safe.length ? `<div class="xactions"><button type="button" class="secondary-button" data-all>Fix ${safe.length} obvious ${safe.length === 1 ? "fault" : "faults"}</button></div>` : "")
            + shown.map(i => `<div class="hc-item"><div class="hc-text"><strong>${esc(i.title)}</strong><small class="hc-amt">${esc(i.detail)}</small></div>${i.fix ? `<button type="button" class="secondary-button hc-fix" data-fix="${esc(i.key)}">${esc(i.fix.label)}</button>` : ""}</div>`).join("")
            + (list.length > 5 ? `<button type="button" class="secondary-button bc-more" data-more>${showAll ? "Show fewer" : `Show all ${list.length}`}</button>` : "")
            + (skipped ? `<p class="xnote">${skipped} saved record${skipped === 1 ? "" : "s"} couldn't be read and ${skipped === 1 ? "was" : "were"} left out.</p>` : "")
            + (problems.length ? `<details class="hc-log"><summary>${problems.length} recent problem${problems.length === 1 ? "" : "s"} in the app</summary><ul>${problems.slice(-8).reverse().map(p => `<li>${esc(p.at.slice(0, 16).replace("T", " "))} · ${esc(p.where)}: ${esc(p.msg)}</li>`).join("")}</ul><button type="button" class="secondary-button" data-clear>Clear</button></details>` : "");
    }
    async function apply(i) {
        const f = i.fix; if (!f) return false;
        const all = getAll();
        if (f.action === "delete") for (const id of f.ids) await remove(id);
        else if (f.action === "update") for (const id of f.ids) { const t = all.find(x => String(x.id) === id); if (t) await save({ ...t, ...f.patch }); }
        else if (f.action === "add") await save({ ...f.tx, createdAt: new Date().toISOString() });
        return true;
    }
    async function run(list, question, done) {
        if (busy || !list.length) return; busy = true;
        try {
            if (!(await confirmDialog(question, "Fix"))) return;
            let n = 0;
            for (const i of list) { try { if (await apply(i)) n++; } catch (e) { logProblem("fixing " + i.kind, e); } }
            toast(done(n), n ? "success" : "error");
        } finally { busy = false; render(); }
    }
    function onClick(e) {
        if (e.target.closest("[data-more]")) { showAll = !showAll; return render(); }
        if (e.target.closest("[data-clear]")) { writeLog([]); return render(); }
        if (e.target.closest("[data-all]")) { const s = issues().filter(i => i.safe && i.fix); return run(s, `Fix ${s.length} obvious ${s.length === 1 ? "fault" : "faults"}? Copies you entered twice are deleted and missing categories become "Other".`, n => `Fixed ${n}`); }
        const b = e.target.closest("[data-fix]"); if (!b) return;
        const i = issues().find(x => x.key === b.dataset.fix); if (!i) return;
        run([i], `${i.fix.label}? ${i.detail}`, n => n ? "Fixed" : "Couldn't fix that");
    }
    return { render, setSkipped(n) { skipped = n; } };
}
