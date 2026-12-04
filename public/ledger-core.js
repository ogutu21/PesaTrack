// Balance check: every M-Pesa message reports your balance after it, so the messages form a chain.
// If a message's balance is not (previous balance + its own change), something happened that no message accounts for.
// Pure functions only (no DOM, no Firebase).

const round2 = n => Math.round(n * 100) / 100;

// One message becomes "at|balance|change|kind" (kind x = payment or receipt, t = move to or from savings / Fuliza).
// `change` is how much the M-Pesa balance moved: +amount when money came in, -(amount + transaction cost) when it went out.
export function pointString(b) {
    const delta = round2(b.dir === "in" ? Number(b.amount) : -(Number(b.amount) + Number(b.fee || 0)));
    return `${b.asOf}|${round2(Number(b.balance))}|${delta}|${b.kind === "t" ? "t" : "x"}`;
}

// Month documents ({ "2026-11": { points: { CODE: "at|bal|delta|kind" } } }) -> one flat list.
export function parsePoints(months) {
    const out = [];
    for (const [month, doc] of Object.entries(months || {})) {
        for (const [code, s] of Object.entries((doc && doc.points) || {})) {
            const [at, bal, delta, kind] = String(s).split("|");
            if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at || "") || !isFinite(Number(bal)) || !isFinite(Number(delta))) continue;
            out.push({ code, at, bal: Number(bal), delta: Number(delta), kind: kind === "t" ? "t" : "x", month: at.slice(0, 7) });
        }
    }
    return out;
}

// Oldest first. Messages in the same minute have no known order, so the order that makes the balances add up is used.
export function ordered(points) {
    const sorted = [...points].sort((a, b) => a.at.localeCompare(b.at) || a.code.localeCompare(b.code));
    const out = []; let prev = null;
    for (let i = 0; i < sorted.length;) {
        let j = i; while (j < sorted.length && sorted[j].at === sorted[i].at) j++;
        const group = sorted.slice(i, j);
        while (group.length) {
            let k = prev == null ? 0 : group.findIndex(p => Math.abs(round2(prev + p.delta) - p.bal) < 0.01);
            if (k < 0) k = 0;
            const [p] = group.splice(k, 1); out.push(p); prev = p.bal;
        }
        i = j;
    }
    return out;
}

// Returns { months: [newest first], first } where each month has:
//   open, close, in, out, moved, count, gaps: [{ at, prevAt, amount, code }], gapNet,
//   recordedOut, recordedIn (what the app has saved for that month from M-Pesa messages, to compare), ok
export function reconcile(points, transactions = []) {
    const list = ordered(points);
    if (!list.length) return { months: [], first: null };
    const byMonth = new Map();
    let prev = null;
    for (const p of list) {
        let m = byMonth.get(p.month);
        if (!m) { m = { month: p.month, open: prev ? prev.bal : round2(p.bal - p.delta), close: p.bal, in: 0, out: 0, moved: 0, count: 0, gaps: [], gapNet: 0, recordedOut: 0, recordedIn: 0 }; byMonth.set(p.month, m); }
        m.count++; m.close = p.bal;
        if (p.kind === "t") m.moved = round2(m.moved + p.delta);
        else if (p.delta >= 0) m.in = round2(m.in + p.delta); else m.out = round2(m.out - p.delta);
        if (prev) {
            const diff = round2(p.bal - (prev.bal + p.delta));
            if (Math.abs(diff) >= 0.01) { m.gaps.push({ at: p.at, prevAt: prev.at, amount: diff, code: p.code }); m.gapNet = round2(m.gapNet + diff); }
        }
        prev = p;
    }
    for (const t of transactions || []) {
        const id = String(t && t.id || "");
        if (!/^mpesa-/.test(id) || /-fzfee$/.test(id)) continue;   // Loop entries and Fuliza fees do not touch your M-Pesa balance
        const m = byMonth.get(String(t.date || "").slice(0, 7)); if (!m) continue;
        if (t.type === "income") m.recordedIn = round2(m.recordedIn + Number(t.amount)); else m.recordedOut = round2(m.recordedOut + Number(t.amount));
    }
    // a gap you already added from "Data health" (transaction id gap-CODE) counts as accounted for
    const settled = new Set((transactions || []).map(t => String(t && t.id || "")).filter(id => id.startsWith("gap-")));
    for (const m of byMonth.values()) if (m.gaps.some(g => settled.has("gap-" + g.code))) {
        m.gaps = m.gaps.filter(g => !settled.has("gap-" + g.code));
        m.gapNet = round2(m.gaps.reduce((s, g) => s + g.amount, 0));
    }
    const months = [...byMonth.values()].map(m => ({ ...m, ok: m.gaps.length === 0 })).sort((a, b) => b.month.localeCompare(a.month));
    return { months, first: list[0].at };
}
