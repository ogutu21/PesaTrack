// Run from the project root: node tests/loop.test.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url"; import { resolve } from "node:path";
const { parseMpesa } = await import(pathToFileURL(resolve("public/mpesa.js")).href);
const today = (() => { const d = new Date(), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();
const one = t => { const r = parseMpesa(t); assert.equal(r.items.length, 1, t); return r.items[0]; };

assert.deepEqual(one("KES.5,000.00 received on M-PESA from STANLEY KIMEU NICHOLAS-254113678439. LOOP Ref NHE3A6BC9LKN, M-Pesa Ref UKMNE35OHP on 22/11/2026 20:02:45. Join LOOP at https://loop.co.ke/"),
    { id: "loop-NHE3A6BC9LKN", code: "NHE3A6BC9LKN", kind: "received", type: "income", amount: 5000, fee: 0, date: "2026-11-22", description: "Received from STANLEY KIMEU NICHOLAS", category: "Money Received" });
assert.deepEqual(one("You have successfully credited your Payment account with KES 500.00 via M-Pesa from 254705462626 on 26/11/2026 15:28:38. Fee charged is KES.0.00. LOOP Ref NHE3SABMBE8F,M-Pesa Ref UKQNE3MCNA."),
    { id: "loop-NHE3SABMBE8F", code: "NHE3SABMBE8F", kind: "received", type: "income", amount: 500, fee: 0, date: "2026-11-26", description: "Loop top-up from M-Pesa", category: "Own transfers" });
assert.deepEqual(one("MOVAY, your M-Pesa transfer of KES 140.00 to 254705462626 has been successfully processed. Fee charged is KES.5.75. LOOP Ref NHE36Z3E65DN, M-Pesa Ref UKRNE3QWRB on 27/11/2026 13:58:05."),
    { id: "loop-NHE36Z3E65DN", code: "NHE36Z3E65DN", kind: "sent", type: "expense", amount: 140, fee: 5.75, date: "2026-11-27", description: "Sent to 254705462626", category: "Send Money" });
assert.deepEqual(one("You have successfully sent KES.20.00 to NEXA PHARMACY-363441. LOOP Ref NHL9UBQDNI"),
    { id: "loop-NHL9UBQDNI", code: "NHL9UBQDNI", kind: "paid", type: "expense", amount: 20, fee: 0, date: today, description: "Paid to NEXA PHARMACY", category: "Health" });

// a friend sent to your Loop (phone first, then name; "LOOP ref" in lower case)
assert.deepEqual(one("You have received KES.350.00 from 254113678439, STANLEY KIMEU NICHOLAS, LOOP ref NHE369EZSLTN on 28/11/2026 16:22:47."),
    { id: "loop-NHE369EZSLTN", code: "NHE369EZSLTN", kind: "received", type: "income", amount: 350, fee: 0, date: "2026-11-28", description: "Received from STANLEY KIMEU NICHOLAS", category: "Money Received" });

// a payment to a number, and a till with no name rule: filed by type
assert.equal(one("You have successfully sent KES.1,200.00 to 254712345678. LOOP Ref ABCDEFGH12").description, "Sent to 254712345678");
assert.equal(one("You have successfully sent KES.1,200.00 to JOHN DOE. LOOP Ref ABCDEFGH13").category, "Send Money");
assert.equal(one("You have successfully sent KES.90.00 to ZAWADI WANJIKU-12345. LOOP Ref ABCDEFGH14").category, "Buy Goods");

// the four WhatsApp lines pasted together, plus the same message twice, plus an M-Pesa message in the same paste
const paste = `[10:35, 28/11/2026] Yhwach: KES.5,000.00 received on M-PESA from STANLEY KIMEU NICHOLAS-254113678439. LOOP Ref NHE3A6BC9LKN, M-Pesa Ref UKMNE35OHP on 22/11/2026 20:02:45. Join LOOP at https://loop.co.ke/
[10:35, 28/11/2026] Yhwach: You have successfully credited your Payment account with KES 500.00 via M-Pesa from 254705462626 on 26/11/2026 15:28:38. Fee charged is KES.0.00. LOOP Ref NHE3SABMBE8F,M-Pesa Ref UKQNE3MCNA.
[10:35, 28/11/2026] Yhwach: MOVAY, your M-Pesa transfer of KES 140.00 to 254705462626 has been successfully processed. Fee charged is KES.5.75. LOOP Ref NHE36Z3E65DN, M-Pesa Ref UKRNE3QWRB on 27/11/2026 13:58:05.
[10:36, 28/11/2026] Yhwach: You have successfully sent KES.20.00 to NEXA PHARMACY-363441. LOOP Ref NHL9UBQDNI
You have successfully sent KES.20.00 to NEXA PHARMACY-363441. LOOP Ref NHL9UBQDNI
QKE1AAA112 Confirmed. Ksh100.00 sent to MARY W 0711111111 on 9/11/26 at 8:00 AM. New M-PESA balance is Ksh900.00. Transaction cost, Ksh7.00.`;
const r = parseMpesa(paste);
assert.deepEqual(r.items.map(i => i.id).sort(), ["loop-NHE36Z3E65DN", "loop-NHE3A6BC9LKN", "loop-NHE3SABMBE8F", "loop-NHL9UBQDNI", "mpesa-QKE1AAA112"]);
assert.equal(r.skipped.length, 0, "no 'unrecognised' noise left over from the chat timestamps");

// not Loop, not M-Pesa: still ignored
assert.equal(parseMpesa("Hi, your parcel is ready. Ref ABCDEFGH12").items.length, 0);
console.log("loop: all checks passed");
