// PesaTrack: your M-Pesa balance (from each M-Pesa message) and a net worth card: M-Pesa + M-Shwari + KCB M-PESA - Fuliza owed.
// Run from the project root: node apply-balance.mjs   (apply-all.mjs runs it for you)
// This changes the Firestore rules, so afterwards also run:  firebase deploy --only firestore:rules
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {
 "public/mpesa.js": {
  "marker": "MPESA_BAL",
  "edits": [
   [
    "\n// transfers = moves to/from your own M-Shwari or KCB M-PESA savings (balances, not income or spending)",
    "\n// \"New M-PESA balance is Ksh315.69\": the M-Pesa balance after this message (not the KCB M-PESA savings balance).\nconst MPESA_BAL = /(?<!KCB\\s)M-?PESA\\s+balance\\s+is\\s+(?:Ksh\\.?\\s*)?([\\d,]+(?:\\.\\d{1,2})?)/i;\nfunction mpesaBalance(msg, r) {\n    const b = MPESA_BAL.exec(msg.body);\n    if (!b || r.skip) return null;\n    const t = r.transfer, base = t || r.item;\n    if (!base || !base.date) return null;\n    const tm = msg.body.match(/\\bat\\s+(\\d{1,2}):(\\d{2})\\s*(AM|PM)/i);\n    let hh = 0, mm = 0;\n    if (tm) { hh = Number(tm[1]) % 12 + (/pm/i.test(tm[3]) ? 12 : 0); mm = Number(tm[2]); }\n    const dir = t ? (t.dir === \"in\" ? \"out\" : \"in\") : (base.type === \"income\" ? \"in\" : \"out\");   // money in to / out of M-Pesa\n    return { code: msg.code || null, account: \"mpesa\", dir, amount: base.amount, balance: toNumber(b[1]), date: base.date, asOf: `${base.date}T${String(hh).padStart(2, \"0\")}:${String(mm).padStart(2, \"0\")}` };\n}\n\n// transfers = moves to/from your own M-Shwari or KCB M-PESA savings (balances, not income or spending)"
   ],
   [
    "// transfers = moves to/from your own M-Shwari or KCB M-PESA savings (balances, not income or spending)\nexport function parseMpesa(text) {",
    "// transfers = moves to/from your own M-Shwari or KCB M-PESA savings (balances, not income or spending)\n// balances = your M-Pesa balance as each message reports it; only the newest one is kept when saved\nexport function parseMpesa(text) {"
   ],
   [
    "export function parseMpesa(text) {\n    const items = [], transfers = [], skipped = [], seen = new Set();\n    const loop = parseLoop(String(text || \"\"));",
    "export function parseMpesa(text) {\n    const items = [], transfers = [], balances = [], skipped = [], seen = new Set();\n    const loop = parseLoop(String(text || \"\"));"
   ],
   [
    "        const r = parseOne(msg);\n        if (r.skip) skipped.push({ reason: r.skip, text: msg.body.slice(0, 80) });",
    "        const r = parseOne(msg);\n        const bal = mpesaBalance(msg, r);\n        if (bal && !seen.has(\"B\" + (bal.code || msg.body))) { seen.add(\"B\" + (bal.code || msg.body)); balances.push(bal); }\n        if (r.skip) skipped.push({ reason: r.skip, text: msg.body.slice(0, 80) });"
   ],
   [
    "    }\n    return { items, transfers, skipped };\n}",
    "    }\n    return { items, transfers, balances, skipped };\n}"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/MpesaParser.java": {
  "marker": "MPESA_BAL",
  "edits": [
   [
    "    static final class Transfer {\n        String code, account, dir, date, asOf;   // account: \"mshwari\" | \"kcb\" | \"fuliza\"; dir: \"in\" (into savings, or Fuliza repaid) | \"out\" (or Fuliza borrowed)\n        double amount, balance;   // for Fuliza, balance = what you still owe",
    "    static final class Transfer {\n        String code, account, dir, date, asOf;   // account: \"mshwari\" | \"kcb\" | \"fuliza\" | \"mpesa\"; dir: \"in\" (into savings, or Fuliza repaid) | \"out\" (or Fuliza borrowed)\n        double amount, balance;   // for Fuliza, balance = what you still owe"
   ],
   [
    "\n    static List<Transfer> parseTransfers(String text) {",
    "\n    // Your M-Pesa balance as each message reports it (\"New M-PESA balance is Ksh315.69\"). Same rules as mpesaBalance() in public/mpesa.js.\n    // Returned as Transfer objects with account \"mpesa\": dir \"in\" = money came into M-Pesa, \"out\" = money left it; amount = that transaction.\n    private static final Pattern MPESA_BAL = Pattern.compile(\"(?<!KCB\\\\s)M-?PESA\\\\s+balance\\\\s+is\\\\s+(?:Ksh\\\\.?\\\\s*)?([\\\\d,]+(?:\\\\.\\\\d{1,2})?)\", CI);\n\n    static List<Transfer> parseBalances(String text) {\n        List<Transfer> out = new ArrayList<>();\n        Set<String> seen = new LinkedHashSet<>();\n        LoopResult loop = parseLoop(text == null ? \"\" : text);\n        String rest = !loop.items.isEmpty() && !find(\"confirmed|fuliza\", loop.rest) ? \"\" : loop.rest;\n        for (String[] msg : splitMessages(rest)) {\n            Matcher b = MPESA_BAL.matcher(msg[1]);\n            if (!b.find()) continue;\n            Transfer tr = parseTransfer(msg[0], msg[1]);\n            if (tr == null) tr = parseFuliza(msg[0], msg[1]);\n            Item it = tr == null ? parseOne(msg[0], msg[1]) : null;\n            String date = tr != null ? tr.date : it != null ? it.date : null;\n            if (date == null) continue;\n            int hh = 0, mm = 0;\n            Matcher tm = Pattern.compile(\"\\\\bat\\\\s+(\\\\d{1,2}):(\\\\d{2})\\\\s*(AM|PM)\", CI).matcher(msg[1]);\n            if (tm.find()) { hh = Integer.parseInt(tm.group(1)) % 12 + (tm.group(3).equalsIgnoreCase(\"pm\") ? 12 : 0); mm = Integer.parseInt(tm.group(2)); }\n            Transfer t = new Transfer();\n            t.code = msg[0]; t.account = \"mpesa\"; t.date = date;\n            t.amount = tr != null ? tr.amount : it.amount;\n            t.dir = tr != null ? (tr.dir.equals(\"in\") ? \"out\" : \"in\") : (it.type.equals(\"income\") ? \"in\" : \"out\");\n            t.balance = toNumber(b.group(1));\n            t.asOf = String.format(Locale.ROOT, \"%sT%02d:%02d\", date, hh, mm);\n            if (seen.add(\"B\" + (msg[0] != null ? msg[0] : msg[1]))) out.add(t);\n        }\n        return out;\n    }\n\n    static List<Transfer> parseTransfers(String text) {"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/Sender.java": {
  "marker": "parseBalances",
  "edits": [
   [
    "            List<MpesaParser.Transfer> transfers = MpesaParser.parseTransfers(text);\n            if (items.isEmpty() && transfers.isEmpty()) { note(c, \"nothing to add from that message\"); return true; }   // not a message we understand (Fuliza notice, reversal, other text)\n            boolean allDone = true;",
    "            List<MpesaParser.Transfer> transfers = MpesaParser.parseTransfers(text);\n            if (items.isEmpty() && transfers.isEmpty() && MpesaParser.parseBalances(text).isEmpty()) { note(c, \"nothing to add from that message\"); return true; }   // not a message we understand (Fuliza notice, reversal, other text)\n            boolean allDone = true;"
   ],
   [
    "                if (sc != 200 && sc != 400) allDone = false;\n            }",
    "                if (sc != 200 && sc != 400) allDone = false;\n            }\n            for (MpesaParser.Transfer bal : MpesaParser.parseBalances(text)) {\n                int bc = saveSavings(c, bal);   // your M-Pesa balance: no notification; only a lost connection is worth retrying\n                if (bc == -1 || bc >= 500) allDone = false;\n            }"
   ]
  ]
 },
 "public/inbox-core.js": {
  "marker": "saveBalance",
  "edits": [
   [
    "        try {\n            const { items, transfers } = parseMpesa(String(d.text || \"\"));\n            if (!items.length && !transfers.length) { out.unreadable++; await deps.remove(d.id); continue; }",
    "        try {\n            const { items, transfers, balances = [] } = parseMpesa(String(d.text || \"\"));\n            if (!items.length && !transfers.length) { out.unreadable++; await deps.remove(d.id); continue; }"
   ],
   [
    "            for (const t of transfers) { if (deps.saveTransfer) await deps.saveTransfer(t); out.transfers++; }\n            for (const it of items) {",
    "            for (const t of transfers) { if (deps.saveTransfer) await deps.saveTransfer(t); out.transfers++; }\n            for (const b of balances) { try { if (deps.saveBalance) await deps.saveBalance(b); } catch (e) { console.warn(\"M-Pesa balance not saved:\", e); } }   // never blocks the transaction itself\n            for (const it of items) {"
   ]
  ]
 },
 "public/inbox.js": {
  "marker": "saveBalance",
  "edits": [
   [
    "                    await setDoc(ref, { balance: t.balance, asOf: t.asOf, lastAmount: t.amount, lastDir: t.dir, lastDate: t.date, ...(t.due ? { due: t.due } : {}), ...(t.limit != null ? { limit: t.limit } : {}), updatedAt: new Date().toISOString() });\n                },",
    "                    await setDoc(ref, { balance: t.balance, asOf: t.asOf, lastAmount: t.amount, lastDir: t.dir, lastDate: t.date, ...(t.due ? { due: t.due } : {}), ...(t.limit != null ? { limit: t.limit } : {}), updatedAt: new Date().toISOString() });\n                },\n                saveBalance: async t => {   // M-Pesa balance: keep whichever message is newest\n                    const ref = doc(db, \"users\", uid, \"savings\", \"mpesa\");\n                    const cur = await getDoc(ref);\n                    if (cur.exists() && String(cur.data().asOf || \"\") > t.asOf) return;\n                    await setDoc(ref, { balance: t.balance, asOf: t.asOf, lastAmount: t.amount, lastDir: t.dir, lastDate: t.date, updatedAt: new Date().toISOString() });\n                },"
   ]
  ]
 },
 "firestore.rules": {
  "marker": "'fuliza', 'mpesa'",
  "edits": [
   [
    "\n    // savings-v1: balances held in your own M-Shwari / KCB M-PESA, read from your M-Pesa messages. Only you can read or write them.\n    match /users/{userId}/savings/{acct} {",
    "\n    // savings-v1: balances held in your own M-Shwari / KCB M-PESA, and your M-Pesa balance (acct mpesa), read from your M-Pesa messages. Only you can read or write them.\n    match /users/{userId}/savings/{acct} {"
   ],
   [
    "      allow create, update: if request.auth != null && request.auth.uid == userId\n        && acct in ['mshwari', 'kcb', 'fuliza']\n        && request.resource.data.keys().hasOnly(['balance', 'asOf', 'lastAmount', 'lastDir', 'lastDate', 'due', 'limit', 'updatedAt'])",
    "      allow create, update: if request.auth != null && request.auth.uid == userId\n        && acct in ['mshwari', 'kcb', 'fuliza', 'mpesa']\n        && request.resource.data.keys().hasOnly(['balance', 'asOf', 'lastAmount', 'lastDir', 'lastDate', 'due', 'limit', 'updatedAt'])"
   ]
  ]
 }
};
let failed = 0;
for (const [file, { marker, edits }] of Object.entries(EDITS)) {
    if (!existsSync(file)) { console.log(`✗ ${file}: not found (run from the project root)`); failed++; continue; }
    let text = readFileSync(file, "utf8"); const crlf = text.includes("\r\n"); if (crlf) text = text.replace(/\r\n/g, "\n");
    if (text.includes(marker)) { console.log(`• ${file}: already patched, skipped`); continue; }
    let ok = true;
    for (const [find, replace] of edits) {
        const n = text.split(find).length - 1;
        if (n !== 1) { console.log(`✗ ${file}: ${n ? "anchor matches " + n + " places" : "anchor not found"}, left unchanged:\n    ${find.slice(0, 90)}`); failed++; ok = false; break; }
        text = text.replace(find, () => replace);
    }
    if (ok) { writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text); console.log(`✓ ${file}: patched`); }
}
process.exit(failed ? 1 : 0);
