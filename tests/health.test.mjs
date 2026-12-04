import assert from "node:assert/strict";
import { pathToFileURL } from "node:url"; import { resolve } from "node:path";
const { findFaults, readable } = await import(pathToFileURL(resolve("public/health-core.js")).href);
const { reconcile } = await import(pathToFileURL(resolve("public/ledger-core.js")).href);
const tx = (id, o = {}) => ({ id, description: "Naivas", amount: 500, type: "expense", category: "Food", date: "2026-11-10", ...o });
const kinds = l => l.map(i => i.key).sort();
const today = "2026-12-04";

// clean data has no faults; legitimately repeated M-Pesa payments are not duplicates
assert.deepEqual(findFaults([tx("mpesa-A1"), tx("mpesa-A2"), tx("mpesa-A1-fee", { amount: 5, category: "Fees & Charges" })], { today }), []);

// duplicates
let r = findFaults([tx("a"), tx("b"), tx("mpesa-C1", { description: "Paid to NAIVAS", amount: 80, date: "2026-11-11" }), tx("m1", { amount: 80, description: "naivas", date: "2026-11-11" })], { today });
assert.deepEqual(kinds(r), ["dup-b", "dupm-m1"]);
assert.equal(r.find(i => i.key === "dup-b").safe, true);
assert.equal(r.find(i => i.key === "dupm-m1").safe, false);

// odd entries
r = findFaults([tx("z", { amount: 0 }), tx("f", { date: "2027-01-01" }), tx("d", { date: "11/10/2026" }), tx("c", { category: "" }), tx("t", { type: "x" })], { today });
assert.deepEqual(kinds(r), ["amt-z", "cat-c", "date-d", "fut-f", "type-t"]);
assert.deepEqual(r.find(i => i.key === "cat-c").fix.patch, { category: "Other" });
assert.equal(r.find(i => i.key === "fut-f").fix.patch.date, today);
// tomorrow is fine (time zones)
assert.deepEqual(findFaults([tx("k", { date: "2026-12-05" })], { today }), []);
// unusually large: only with enough history
const hist = Array.from({ length: 9 }, (_, i) => tx("h" + i, { amount: 300, date: "2026-10-0" + (i + 1) }));
assert.deepEqual(kinds(findFaults([...hist, tx("big", { amount: 90000 })], { today })), ["big-big"]);
assert.deepEqual(findFaults([tx("big", { amount: 90000 })], { today }), []);

// orphan fee
r = findFaults([tx("mpesa-Q-fee", { amount: 5 }), tx("mpesa-R"), tx("mpesa-R-fee", { amount: 5 }), tx("mpesa-S-fzfee", { amount: 5 })], { today });
assert.deepEqual(kinds(r), ["orph-mpesa-Q-fee"]);

// balance gaps -> add a transaction; once added the gap disappears everywhere
const gaps = [{ at: "2026-11-10T08:00", prevAt: "2026-11-05T10:00", amount: -200, code: "CCC" }, { at: "2026-11-12T08:00", prevAt: "2026-11-10T08:00", amount: 300, code: "DDD" }, { at: "x", prevAt: "y", amount: 0.4, code: "E" }];
r = findFaults([], { today, gaps });
assert.deepEqual(kinds(r), ["gap-CCC", "gap-DDD"]);
assert.deepEqual([r[0].fix.tx.type, r[0].fix.tx.amount, r[0].fix.tx.date], ["expense", 200, "2026-11-10"]);
assert.equal(r[1].fix.tx.type, "income");
assert.deepEqual(kinds(findFaults([{ ...r[0].fix.tx }], { today, gaps })), ["gap-DDD"]);
const pts = { A0: "2026-11-01T09:00|1000|1000|x", BBB: "2026-11-02T08:00|1500|500|x", CCC: "2026-11-10T08:00|1100|-200|x" };
const months = { "2026-11": { points: pts } };
const { parsePoints } = await import(pathToFileURL(resolve("public/ledger-core.js")).href);
assert.equal(reconcile(parsePoints(months), []).months[0].ok, false);
const settled = reconcile(parsePoints(months), [{ id: "gap-CCC", type: "expense", amount: 200, date: "2026-11-10" }]).months[0];
assert.equal(settled.ok, true); assert.equal(settled.gapNet, 0);

// fault tolerance: unreadable records are dropped and counted, strings become numbers, nothing throws
const rd = readable([tx("ok"), null, "x", { description: "no id" }, { id: 5, amount: "12.5", type: "expense" }, { id: "n", amount: "abc" }, 7]);
assert.equal(rd.skipped, 4); assert.deepEqual(rd.list.map(t => t.id), ["ok", "5", "n"]); assert.equal(rd.list[1].amount, 12.5); assert.equal(rd.list[2].amount, 0);
assert.deepEqual(readable(undefined), { list: [], skipped: 0 });
assert.doesNotThrow(() => findFaults([null, undefined, {}, { id: 1 }, tx("q")], { today }));
console.log("health tests passed");
