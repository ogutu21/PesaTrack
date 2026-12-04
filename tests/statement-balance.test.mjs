// Run: node tests/statement-balance.test.mjs   (from the project root)
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url"; import { resolve } from "node:path";
const imp = f => import(pathToFileURL(resolve(f)).href);
const { statementPoints } = await imp("public/statement-balance.js");
const { pointString, parsePoints, reconcile } = await imp("public/ledger-core.js");

const col = { rec: 38, time: 107.7, det: 177.5, st: 282, paid: 380, out: 450, bal: 520 };
function page(rows) {
    const it = (str, x, y, w = 40) => ({ str, x, y, w });
    const out = [it("Paid In", 360, 650, 40), it("Withdrawn", 430, 650, 40), it("Balance", 505, 650, 30)];
    rows.forEach((r, i) => {
        const y = 600 - i * 20;
        out.push(it(r[0], col.rec, y), it(r[1], col.time, y), ...r[2].split("|").map((p, k) => it(p, col.det, y - k * 8)), it(r[3], col.st, y));
        if (r[4]) out.push(it(r[4], col.paid, y)); if (r[5]) out.push(it(r[5], col.out, y)); out.push(it(r[6], col.bal, y));
    });
    return out;
}
// oldest first: opening balance 10,000
const rows = [
    ["AAAAAAAAA1", "2026-01-02 10:00:00", "Customer Transfer to - 0712***345|JOHN DOE", "Completed", "", "-500.00", "9,500.00"],
    ["AAAAAAAAA1", "2026-01-02 10:00:00", "Customer Transfer of Funds Charge", "Completed", "", "-7.00", "9,493.00"],
    ["BBBBBBBBB2", "2026-01-03 09:00:00", "Funds received from - 0722***111 JANE ROE", "Completed", "1,000.00", "", "10,493.00"],
    ["CCCCCCCCC3", "2026-01-04 09:00:00", "M-Shwari Deposit", "Completed", "", "-200.00", "10,293.00"],
    ["FFFFFFFFF6", "2026-01-04 09:30:00", "Merchant Payment to 1 - X", "Failed", "", "-50.00", ""],
    ["DDDDDDDDD4", "2026-02-05 09:00:00", "Merchant Payment to 123 - NAIVAS SUPERMARKET", "Completed", "", "-300.00", "9,993.00"],
];
const check = pts => reconcile(parsePoints(pts.reduce((m, b) => { const k = b.asOf.slice(0, 7); (m[k] ||= { points: {} }).points[b.code] = pointString(b); return m; }, {})), []);

for (const order of ["oldest first", "newest first"]) {
    const data = order === "oldest first" ? rows : [...rows].reverse();
    const pts = statementPoints([page(data)]);
    const by = c => pts.find(p => p.code === c);
    assert.equal(pts.length, 4, order);                                  // the failed line is left out; payment + fee are one point
    assert.deepEqual([by("AAAAAAAAA1").dir, by("AAAAAAAAA1").amount, by("AAAAAAAAA1").balance], ["out", 507, 9493], order);
    assert.equal(by("BBBBBBBBB2").dir, "in");
    assert.equal(by("CCCCCCCCC3").kind, "t");                            // moved to M-Shwari
    assert.equal(by("AAAAAAAAA1").asOf, "2026-01-02T10:00");
    const r = check(pts);
    const jan = r.months.find(m => m.month === "2026-01");
    assert.equal(jan.ok, true, order); assert.equal(jan.open, 10000); assert.equal(jan.close, 10293);
    assert.equal(r.months[0].month, "2026-02");
    assert.equal(r.months[0].gaps.length, 0, order);                     // 4 Jan -> 5 Feb: nothing missing
}
// same receipt from an SMS gives the identical entry
const sms = { code: "AAAAAAAAA1", asOf: "2026-01-02T10:00", dir: "out", amount: 500, fee: 7, balance: 9493, kind: "x" };
assert.equal(pointString(sms), pointString(statementPoints([page(rows)]).find(p => p.code === "AAAAAAAAA1")));
assert.deepEqual(statementPoints([[]]), []);
console.log("statement balance: all checks passed");
