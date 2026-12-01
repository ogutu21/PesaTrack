// Run from the project root: node tests/balance.test.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url"; import { resolve } from "node:path";
const { parseMpesa } = await import(pathToFileURL(resolve("public/mpesa.js")).href);
const bal = t => parseMpesa(t).balances;

// the sent-to-Loop message: M-Pesa balance after paying 500
assert.deepEqual(bal("UKQNE3MCNA Confirmed. Ksh500.00 sent to LOOP C2B for account 420201383667 on 26/11/26 at 3:28 PM New M-PESA balance is Ksh217.69. Transaction cost, Ksh5.00.Amount you can transact within the day is 499,450.00. See all your balances now https://saf.cx/kWQpy"),
    [{ code: "UKQNE3MCNA", account: "mpesa", dir: "out", amount: 500, fee: 5, kind: "x", balance: 217.69, date: "2026-11-26", asOf: "2026-11-26T15:28" }]);
// money received: dir in, time after noon/midnight handled
assert.deepEqual(bal("Congratulations! UKRNE3QWRB confirmed.You have received Ksh140.00 from LOOP B2C. on 27/11/26 at 1:57 PM.New M-PESA balance is Ksh315.69. See all your balances now https://saf.cx/kWQpy."),
    [{ code: "UKRNE3QWRB", account: "mpesa", dir: "in", amount: 140, fee: 0, kind: "x", balance: 315.69, date: "2026-11-27", asOf: "2026-11-27T13:57" }]);
assert.equal(bal("QKE1AAA112 Confirmed. Ksh100.00 sent to MARY W 0711111111 on 9/11/26 at 12:05 AM. New M-PESA balance is Ksh1,900.50. Transaction cost, Ksh0.00.")[0].asOf, "2026-11-09T00:05");
assert.equal(bal("QKE1AAA112 Confirmed. Ksh100.00 sent to MARY W 0711111111 on 9/11/26 at 12:05 AM. New M-PESA balance is Ksh1,900.50. Transaction cost, Ksh0.00.")[0].balance, 1900.5);

// Fuliza fully repaid: "Your M-PESA balance is 6016.28" (no Ksh), money left M-Pesa
const fz = bal("UK86V13RZD Confirmed. Ksh 393.72 from your M-PESA has been used to fully pay your outstanding Fuliza M-PESA. Available Fuliza M-PESA limit is Ksh 600.00. Your M-PESA balance is 6016.28.");
assert.equal(fz.length, 1); assert.equal(fz[0].kind, "t"); assert.equal(fz[0].balance, 6016.28); assert.equal(fz[0].dir, "out");

// the KCB M-PESA savings balance is not your M-Pesa balance
const kcb = bal("QAB1CDE234 Confirmed. Ksh500.00 transferred to your KCB M-PESA account on 10/11/26 at 9:00 AM. KCB M-PESA balance is Ksh2,500.00. New M-PESA balance is Ksh100.00.");
assert.equal(kcb.length, 1); assert.equal(kcb[0].balance, 100);
const kcbOnly = bal("QAB1CDE234 Confirmed. Ksh500.00 transferred to your KCB M-PESA account on 10/11/26 at 9:00 AM. KCB M-PESA balance is Ksh2,500.00.");
assert.equal(kcbOnly.length, 0);

// Loop messages and other text carry no M-Pesa balance
assert.equal(bal("You have successfully sent KES.20.00 to NEXA PHARMACY-363441. LOOP Ref NHL9UBQDNI").length, 0);
assert.equal(bal("hello there, nothing to see").length, 0);
// several messages pasted together: one balance each, in order
const two = bal("QKE1AAA112 Confirmed. Ksh100.00 sent to MARY W 0711111111 on 9/11/26 at 8:00 AM. New M-PESA balance is Ksh900.00. Transaction cost, Ksh0.00. QKE1AAA113 Confirmed. Ksh50.00 paid to NAIVAS. on 9/11/26 at 9:30 AM. New M-PESA balance is Ksh850.00. Transaction cost, Ksh0.00.");
assert.deepEqual(two.map(b => [b.code, b.balance, b.asOf]), [["QKE1AAA112", 900, "2026-11-09T08:00"], ["QKE1AAA113", 850, "2026-11-09T09:30"]]);

// inbox: balances are saved, newest-wins is up to the saver; a failing balance write never blocks the transaction
const { processInbox } = await import(pathToFileURL(resolve("public/inbox-core.js")).href);
const saved = [], bals = [];
let r = await processInbox([{ id: "d1", text: "QKE1AAA112 Confirmed. Ksh100.00 sent to MARY W 0711111111 on 9/11/26 at 8:00 AM. New M-PESA balance is Ksh900.00. Transaction cost, Ksh0.00." }],
    { exists: async () => false, save: async t => saved.push(t.id), remove: async () => {}, saveBalance: async b => { bals.push(b.balance); throw new Error("permission-denied"); } });
assert.equal(r.added, 1); assert.equal(r.failed, 0); assert.deepEqual(bals, [900]); assert.deepEqual(saved, ["mpesa-QKE1AAA112", "mpesa-QKE1AAA112-fee"].slice(0, saved.length)); assert.equal(r.transfers, 0);
console.log("balance: all checks passed");
