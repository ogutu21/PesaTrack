// Balance points from an M-Pesa statement (PDF): the same "balance after each transaction" the SMS messages give, for months with no messages left on the phone.
// Pure functions only. Each receipt becomes ONE point (its payment and its fee rows together), keyed by receipt code like the SMS ones,
// so a month known from both sources just agrees with itself.
import { rowsFromPages } from "./statement.js";

const round2 = n => Math.round(n * 100) / 100;
const INTERNAL = /^(M-Shwari|KCB M-PESA)\b/i;

// -> [{ code, asOf: "YYYY-MM-DDTHH:MM", dir: "in"|"out", amount, fee: 0, balance, kind: "x"|"t" }]  (amount = size of the net change)
export function statementPoints(pages) {
    const groups = new Map();
    for (const r of rowsFromPages(pages)) {
        if (!groups.has(r.receipt)) groups.set(r.receipt, []);
        groups.get(r.receipt).push(r);
    }
    const out = [];
    for (const [code, rows] of groups) {
        // a failed or unreadable line means we can't trust what this receipt did to the balance
        if (rows.some(r => !r.date || !r.time || r.amount == null || r.balance == null || !/^Completed/i.test(r.status))) continue;
        const signed = r => (r.direction === "in" ? r.amount : -r.amount);
        const delta = round2(rows.reduce((s, r) => s + signed(r), 0));
        // The balance after the LAST row (works whichever way the statement is sorted): the balance F for which F - (total change)
        // equals the balance just before some row, i.e. where the rows start.
        let last = rows[rows.length - 1];
        if (rows.length > 1) {
            const fits = rows.filter(f => rows.some(e => Math.abs(round2(f.balance - delta) - round2(e.balance - signed(e))) < 0.01));
            if (fits.length === 1) last = fits[0];
        }
        out.push({ code, asOf: `${rows[0].date}T${rows[0].time.slice(0, 5)}`, dir: delta >= 0 ? "in" : "out", amount: Math.abs(delta), fee: 0,
            balance: last.balance, kind: rows.some(r => INTERNAL.test(r.details)) ? "t" : "x" });
    }
    return out;
}
