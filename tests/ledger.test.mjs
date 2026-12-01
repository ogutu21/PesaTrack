// Run from the project root: node tests/ledger.test.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url"; import { resolve } from "node:path";
const { pointString, parsePoints, ordered, reconcile } = await import(pathToFileURL(resolve("public/ledger-core.js")).href);

// the string stored for one message: money out includes the transaction cost
assert.equal(pointString({ asOf: "2026-11-26T15:28", balance: 217.69, dir: "out", amount: 500, fee: 5, kind: "x" }), "2026-11-26T15:28|217.69|-505|x");
assert.equal(pointString({ asOf: "2026-11-27T13:57", balance: 315.69, dir: "in", amount: 140, fee: 0, kind: "x" }), "2026-11-27T13:57|315.69|140|x");
assert.equal(pointString({ asOf: "2026-11-27T13:57", balance: 1, dir: "out", amount: 10, kind: "t" }), "2026-11-27T13:57|1|-10|t");

const doc = pts => Object.fromEntries(pts.map(([code, at, bal, delta, kind = "x"]) => [code, `${at}|${bal}|${delta}|${kind}`]));
const months = {
    "2026-10": { points: doc([["A1", "2026-10-30T09:00", 1000, 1000], ["A2", "2026-10-31T18:00", 900, -100]]) },
    "2026-11": { points: doc([
        ["B1", "2026-11-02T10:00", 850, -50],                 // 900 - 50: fine (across the month boundary)
        ["B2", "2026-11-05T12:00", 1850, 1000],               // fine
        ["B3", "2026-11-09T08:00", 1350, -300],               // 1850 - 300 = 1550, but 1350: 200 left that no message shows
        ["B4", "2026-11-10T08:00", 1300, -50, "t"],           // moved to savings: fine
        ["B5", "2026-11-12T08:00", 1500, 200]                 // fine
    ]) }
};
const pts = parsePoints(months);
assert.equal(pts.length, 7);
const r = reconcile(pts, [
    { id: "mpesa-B1", type: "expense", amount: 50, date: "2026-11-02" },
    { id: "mpesa-B1-fee", type: "expense", amount: 5, date: "2026-11-02" },
    { id: "mpesa-X-fzfee", type: "expense", amount: 9, date: "2026-11-03" },     // Fuliza fee: not M-Pesa money
    { id: "loop-L1", type: "expense", amount: 700, date: "2026-11-04" },          // Loop: not M-Pesa money
    { id: "mpesa-B2", type: "income", amount: 1000, date: "2026-11-05" }
]);
assert.deepEqual(r.months.map(m => m.month), ["2026-11", "2026-10"]);
const nov = r.months[0], oct = r.months[1];
assert.equal(oct.open, 0); assert.equal(oct.close, 900); assert.equal(oct.in, 1000); assert.equal(oct.out, 100); assert.equal(oct.ok, true);
assert.equal(nov.open, 900); assert.equal(nov.close, 1500);
assert.equal(nov.in, 1000 + 200 + 0); assert.equal(nov.out, 50 + 300); assert.equal(nov.moved, -50);
assert.equal(nov.ok, false); assert.equal(nov.gaps.length, 1); assert.equal(nov.gaps[0].amount, -200); assert.equal(nov.gaps[0].code, "B3"); assert.equal(nov.gapNet, -200);
assert.equal(nov.recordedOut, 55); assert.equal(nov.recordedIn, 1000);

// same minute: the order that adds up is used (no false gap)
const tie = reconcile(parsePoints({ "2026-11": { points: doc([["Z1", "2026-11-01T09:00", 500, 500], ["Z9", "2026-11-01T09:05", 450, -50], ["Z2", "2026-11-01T09:05", 350, -100]]) } }));
assert.equal(tie.months[0].gaps.length, 0);
assert.deepEqual(ordered(parsePoints({ "2026-11": { points: doc([["Z1", "2026-11-01T09:00", 500, 500], ["Z9", "2026-11-01T09:05", 450, -50], ["Z2", "2026-11-01T09:05", 350, -100]]) } })).map(p => p.code), ["Z1", "Z9", "Z2"]);

// junk in the store is ignored; an empty store is fine
assert.equal(parsePoints({ "2026-11": { points: { Q1: "garbage", Q2: "2026-11-01T09:00|x|1|x" } } }).length, 0);
assert.deepEqual(reconcile([]), { months: [], first: null });
console.log("ledger: all checks passed");
