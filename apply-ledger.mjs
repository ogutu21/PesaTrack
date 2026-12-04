// PesaTrack: month-by-month balance check. Every M-Pesa message carries your balance, so each month is checked from its opening to its closing balance
// and anything that left M-Pesa without a message shows up as "unaccounted". The Android app can also scan the messages already on the phone.
// Run from the project root: node apply-ledger.mjs   (apply-all.mjs runs it for you)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {
 "public/script.js": {
  "marker": "initBalanceCheck",
  "edits": [
   [
    "import { initSavings } from \"./savings.js\";\nimport { initPayees } from \"./payees.js\";\n",
    "import { initSavings } from \"./savings.js\";\nimport { initBalanceCheck, saveLedgerPoints } from \"./balance-check.js\";\nimport { initPayees } from \"./payees.js\";\n"
   ],
   [
    "            skipped: result.skipped, fees: true,\n",
    "            skipped: result.skipped, fees: true, balances: result.balances,\n"
   ],
   [
    "        importTransactions(currentUser.uid, txs).catch(reportWriteError);\n\n",
    "        importTransactions(currentUser.uid, txs).catch(reportWriteError);\n        saveLedgerPoints(currentUser.uid, parsed.balances).catch(e => console.warn(\"Balance check points not saved:\", e));\n\n"
   ],
   [
    "liveMpesa = () => savings.mpesa();\nconst payees = initPayees();\n",
    "liveMpesa = () => savings.mpesa();\nconst balanceCheck = initBalanceCheck({ $, escapeHTML, formatCurrency, monthLabel, getAll: () => transactions });\nconst payees = initPayees();\n"
   ],
   [
    "    extras.render();\n}\n",
    "    extras.render();\n    balanceCheck.render();\n}\n"
   ],
   [
    "    savings.onUser(user);\n    payees.onUser(user);\n",
    "    savings.onUser(user);\n    balanceCheck.onUser(user);\n    payees.onUser(user);\n"
   ]
  ]
 },
 "public/inbox-core.js": {
  "marker": "saveLedger",
  "edits": [
   [
    "            for (const b of balances) { try { if (deps.saveBalance) await deps.saveBalance(b); } catch (e) { console.warn(\"M-Pesa balance not saved:\", e); } }   // never blocks the transaction itself\n",
    "            for (const b of balances) { try { if (deps.saveBalance) await deps.saveBalance(b); } catch (e) { console.warn(\"M-Pesa balance not saved:\", e); }\n                try { if (deps.saveLedger) await deps.saveLedger(b); } catch (e) { console.warn(\"Balance check point not saved:\", e); } }   // never blocks the transaction itself\n"
   ]
  ]
 },
 "public/inbox.js": {
  "marker": "saveLedgerPoints",
  "edits": [
   [
    "import { processInbox, addedMessage } from \"./inbox-core.js\";\n\n",
    "import { processInbox, addedMessage } from \"./inbox-core.js\";\nimport { saveLedgerPoints } from \"./balance-check.js\";\n\n"
   ],
   [
    "                },\n                saveBalance: async t => {   // M-Pesa balance: keep whichever message is newest\n",
    "                },\n                saveLedger: b => saveLedgerPoints(uid, [b]),   // one point per message for the month-by-month balance check\n                saveBalance: async t => {   // M-Pesa balance: keep whichever message is newest\n"
   ]
  ]
 },
 "public/mpesa.js": {
  "marker": "kind: t ? \"t\"",
  "edits": [
   [
    "    return { code: msg.code || null, account: \"mpesa\", dir, amount: base.amount, balance: toNumber(b[1]), date: base.date, asOf: `${base.date}T${String(hh).padStart(2, \"0\")}:${String(mm).padStart(2, \"0\")}` };\n",
    "    return { code: msg.code || null, account: \"mpesa\", dir, amount: base.amount, fee: t ? 0 : (base.fee || 0), kind: t ? \"t\" : \"x\", balance: toNumber(b[1]), date: base.date, asOf: `${base.date}T${String(hh).padStart(2, \"0\")}:${String(mm).padStart(2, \"0\")}` };\n"
   ]
  ]
 },
 "firestore.rules": {
  "marker": "ledger-v1",
  "edits": [
   [
    "      allow update: if false;\n    }\n",
    "      allow update: if false;\n    }\n\n    // ledger-v1: one entry per M-Pesa message (time, balance after it, change), kept per month, for the month-by-month balance check.\n    match /users/{userId}/ledger/{month} {\n      allow read, delete: if request.auth != null && request.auth.uid == userId;\n      allow create, update: if request.auth != null && request.auth.uid == userId\n        && month.matches('^[0-9]{4}-[0-9]{2}$')\n        && request.resource.data.keys().hasOnly(['points', 'updatedAt'])\n        && request.resource.data.points is map\n        && request.resource.data.points.size() <= 4000\n        && request.resource.data.updatedAt is string && request.resource.data.updatedAt.size() <= 40;\n    }\n"
   ]
  ]
 },
 "android/app/src/main/AndroidManifest.xml": {
  "marker": "READ_SMS",
  "edits": [
   [
    "    <uses-permission android:name=\"android.permission.RECEIVE_SMS\" />\n    <uses-permission android:name=\"android.permission.POST_NOTIFICATIONS\" />\n",
    "    <uses-permission android:name=\"android.permission.RECEIVE_SMS\" />\n    <uses-permission android:name=\"android.permission.READ_SMS\" />   <!-- only for \"Scan past messages\" in the balance check -->\n    <uses-permission android:name=\"android.permission.POST_NOTIFICATIONS\" />\n"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/MainActivity.java": {
  "marker": "scanSms",
  "edits": [
   [
    "        }\n        @JavascriptInterface public void openAppSettings() { if (trusted) runOnUiThread(() -> openSettingsScreen(false)); }\n",
    "        }\n        // \"Scan past messages\" (balance check): needs permission to read messages. Returns \"permission\" (asked: tap again), \"started\", \"busy\" or \"unavailable\".\n        @JavascriptInterface public String scanSms() {\n            if (!trusted) return \"unavailable\";\n            if (checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {\n                runOnUiThread(() -> requestPermissions(new String[] { Manifest.permission.READ_SMS }, 2));\n                return \"permission\";\n            }\n            return SmsScan.start(getApplicationContext()) ? \"started\" : \"busy\";\n        }\n        @JavascriptInterface public String scanStatus() { return trusted ? SmsScan.status() : \"{}\"; }\n        @JavascriptInterface public void openAppSettings() { if (trusted) runOnUiThread(() -> openSettingsScreen(false)); }\n"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/Sender.java": {
  "marker": "saveLedger",
  "edits": [
   [
    "    private static boolean hasAuth(Context c) { return prefs(c).getString(\"refresh\", null) != null; }\n",
    "    static boolean hasAuth(Context c) { return prefs(c).getString(\"refresh\", null) != null; }\n"
   ],
   [
    "            }\n            JSONObject learned = items.isEmpty() ? new JSONObject() : payeeMap(c);   // categories you chose before for the same payee\n",
    "            }\n            int lc = saveLedger(c, MpesaParser.parseBalances(text));   // one entry per message for the month-by-month balance check\n            if (lc == -1 || lc >= 500) allDone = false;\n            JSONObject learned = items.isEmpty() ? new JSONObject() : payeeMap(c);   // categories you chose before for the same payee\n"
   ],
   [
    "    private static JSONObject payeeMap(Context c) {\n",
    "    static JSONObject payeeMap(Context c) {\n"
   ],
   [
    "    private static int saveSavings(Context c, MpesaParser.Transfer t) {\n",
    "    static int saveSavings(Context c, MpesaParser.Transfer t) {\n"
   ],
   [
    "\n    // ---------- direct write to the user's transactions ----------\n",
    "\n    // ---------- balance check: users/{uid}/ledger/{YYYY-MM}.points.{CODE} = \"at|balance|change|kind\" (same as pointString() in public/ledger-core.js) ----------\n    private static String num(double v) { return new java.math.BigDecimal(v).setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString(); }\n\n    static String pointString(MpesaParser.Transfer b) {\n        double delta = b.dir.equals(\"in\") ? b.amount : -(b.amount + b.fee);\n        return b.asOf + \"|\" + num(b.balance) + \"|\" + num(delta) + \"|\" + (\"t\".equals(b.kind) ? \"t\" : \"x\");\n    }\n\n    // Returns 200 when saved (or nothing to save), 403/400 when it can't be (e.g. rules not updated yet: not worth retrying), -1 when offline.\n    static int saveLedger(Context c, List<MpesaParser.Transfer> pts) {\n        if (pts == null || pts.isEmpty()) return 200;\n        java.util.Map<String, List<MpesaParser.Transfer>> byMonth = new java.util.LinkedHashMap<>();\n        for (MpesaParser.Transfer t : pts) {\n            if (t.code == null || !t.code.matches(\"[A-Za-z0-9]{6,20}\") || t.asOf == null || t.asOf.length() < 7) continue;\n            List<MpesaParser.Transfer> l = byMonth.get(t.asOf.substring(0, 7));\n            if (l == null) { l = new java.util.ArrayList<>(); byMonth.put(t.asOf.substring(0, 7), l); }\n            l.add(t);\n        }\n        int result = 200;\n        for (java.util.Map.Entry<String, List<MpesaParser.Transfer>> e : byMonth.entrySet()) {\n            List<MpesaParser.Transfer> l = e.getValue();\n            for (int from = 0; from < l.size(); from += 150) {   // a few hundred messages per request at most\n                int code = commitLedger(c, e.getKey(), l.subList(from, Math.min(l.size(), from + 150)));\n                if (code == -1) return -1;\n                if (code != 200) result = code;\n            }\n        }\n        return result;\n    }\n\n    private static int commitLedger(Context c, String month, List<MpesaParser.Transfer> pts) {\n        SharedPreferences p = prefs(c);\n        String project = PROJECT;\n        for (int attempt = 0; attempt < 2; attempt++) {\n            String token = token(c, attempt == 1);\n            if (token == null) return -1;\n            try {\n                SimpleDateFormat f = new SimpleDateFormat(\"yyyy-MM-dd'T'HH:mm:ss.SSS'Z'\", Locale.US);\n                f.setTimeZone(TimeZone.getTimeZone(\"UTC\"));\n                JSONObject entries = new JSONObject();\n                JSONArray mask = new JSONArray();\n                for (MpesaParser.Transfer t : pts) { entries.put(t.code, sv(pointString(t))); mask.put(\"points.`\" + t.code + \"`\"); }\n                mask.put(\"updatedAt\");\n                JSONObject fields = new JSONObject()\n                        .put(\"points\", new JSONObject().put(\"mapValue\", new JSONObject().put(\"fields\", entries)))\n                        .put(\"updatedAt\", sv(f.format(new Date())));\n                String docPath = \"projects/\" + project + \"/databases/(default)/documents/users/\" + p.getString(\"uid\", \"\") + \"/ledger/\" + month;\n                JSONObject write = new JSONObject().put(\"update\", new JSONObject().put(\"name\", docPath).put(\"fields\", fields)).put(\"updateMask\", new JSONObject().put(\"fieldPaths\", mask));\n                String body = new JSONObject().put(\"writes\", new JSONArray().put(write)).toString();\n                int code = send(\"https://firestore.googleapis.com/v1/projects/\" + project + \"/databases/(default)/documents:commit\", body, \"Bearer \" + token, project);\n                if (code == 401 && attempt == 0) continue;\n                return code;\n            } catch (Exception e) { return -1; }\n        }\n        return -1;\n    }\n\n    // ---------- direct write to the user's transactions ----------\n"
   ],
   [
    "    private static JSONObject txFields(String id, String description, double amount, String type, String category, String date) {\n",
    "    static JSONObject txFields(String id, String description, double amount, String type, String category, String date) {\n"
   ],
   [
    "    private static int create(Context c, String docId, JSONObject body) {\n",
    "    static int create(Context c, String docId, JSONObject body) {\n"
   ],
   [
    "                if (code == 401 && attempt == 0) continue;   // token went stale, get a new one and retry once\n                return code;\n",
    "                if (code == 401 && attempt == 0) continue;   // token went stale, get a new one and retry once\n                return code;\n            } catch (Exception e) { return -1; }\n        }\n        return -1;\n    }\n\n    // Ids of every transaction already saved (one request), so a scan only sends what is missing. null when it couldn't be fetched.\n    static java.util.Set<String> existingTxIds(Context c) {\n        SharedPreferences p = prefs(c);\n        String project = PROJECT;\n        for (int attempt = 0; attempt < 2; attempt++) {\n            String token = token(c, attempt == 1);\n            if (token == null) return null;\n            try {\n                String q = \"{\\\"structuredQuery\\\":{\\\"from\\\":[{\\\"collectionId\\\":\\\"transactions\\\"}],\\\"select\\\":{\\\"fields\\\":[{\\\"fieldPath\\\":\\\"__name__\\\"}]}}}\";\n                URL url = new URL(\"https://firestore.googleapis.com/v1/projects/\" + project + \"/databases/(default)/documents/users/\" + p.getString(\"uid\", \"\") + \":runQuery\");\n                HttpURLConnection h = open(url, \"application/json; charset=utf-8\", project);\n                h.setRequestProperty(\"Authorization\", \"Bearer \" + token);\n                try (OutputStream o = h.getOutputStream()) { o.write(q.getBytes(StandardCharsets.UTF_8)); }\n                int code = h.getResponseCode();\n                if (code == 401 && attempt == 0) { h.disconnect(); continue; }\n                if (code != 200) { h.disconnect(); return null; }\n                JSONArray rows = new JSONArray(read(h.getInputStream()));\n                h.disconnect();\n                java.util.Set<String> ids = new java.util.HashSet<>();\n                for (int i = 0; i < rows.length(); i++) {\n                    JSONObject d = rows.getJSONObject(i).optJSONObject(\"document\");\n                    if (d == null) continue;\n                    String n = d.optString(\"name\", \"\");\n                    ids.add(n.substring(n.lastIndexOf('/') + 1));\n                }\n                return ids;\n            } catch (Exception e) { return null; }\n        }\n        return null;\n    }\n\n    // Creates many transactions in one request (all or nothing; each must be new). `ids` and `bodies` line up. Returns the HTTP status, or -1 when it could not be sent.\n    static int createMany(Context c, List<String> ids, List<JSONObject> bodies) {\n        if (ids.isEmpty()) return 200;\n        SharedPreferences p = prefs(c);\n        String project = PROJECT;\n        for (int attempt = 0; attempt < 2; attempt++) {\n            String token = token(c, attempt == 1);\n            if (token == null) return -1;\n            try {\n                String base = \"projects/\" + project + \"/databases/(default)/documents/users/\" + p.getString(\"uid\", \"\") + \"/transactions/\";\n                JSONArray writes = new JSONArray();\n                for (int i = 0; i < ids.size(); i++) {\n                    JSONObject u = new JSONObject(bodies.get(i).toString()).put(\"name\", base + ids.get(i));\n                    writes.put(new JSONObject().put(\"update\", u).put(\"currentDocument\", new JSONObject().put(\"exists\", false)));\n                }\n                int code = send(\"https://firestore.googleapis.com/v1/projects/\" + project + \"/databases/(default)/documents:commit\", new JSONObject().put(\"writes\", writes).toString(), \"Bearer \" + token, project);\n                if (code == 401 && attempt == 0) continue;\n                return code;\n"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/MpesaParser.java": {
  "marker": "t.kind = tr != null",
  "edits": [
   [
    "        double fee;               // Fuliza only: access fee\n",
    "        double fee;               // Fuliza only: access fee (for an \"mpesa\" balance: the transaction cost taken with it)\n        String kind;              // \"mpesa\" balance only: \"x\" = an ordinary payment or receipt, \"t\" = a move to or from savings / Fuliza\n"
   ],
   [
    "            t.balance = toNumber(b.group(1));\n            t.asOf = String.format(Locale.ROOT, \"%sT%02d:%02d\", date, hh, mm);\n",
    "            t.balance = toNumber(b.group(1));\n            t.fee = tr != null ? 0 : it.fee; t.kind = tr != null ? \"t\" : \"x\";\n            t.asOf = String.format(Locale.ROOT, \"%sT%02d:%02d\", date, hh, mm);\n"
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

// service worker: cache the two new files and move to a new version so phones fetch them (not a diff: the version number depends on your copy)
{
    const file = "public/service-worker.js";
    if (!existsSync(file)) { console.log(`✗ ${file}: not found (run from the project root)`); process.exit(1); }
    let text = readFileSync(file, "utf8"); const crlf = text.includes("\r\n"); if (crlf) text = text.replace(/\r\n/g, "\n");
    if (text.includes("/balance-check.js")) console.log(`• ${file}: already patched, skipped`);
    else if (text.split('"/extras.js", ').length !== 2 || !/const VERSION = "pesatrack-v(\d+)";/.test(text)) { console.log(`✗ ${file}: expected lines not found, left unchanged`); failed++; }
    else {
        text = text.replace('"/extras.js", ', '"/extras.js", "/ledger-core.js", "/balance-check.js", ').replace(/const VERSION = "pesatrack-v(\d+)";/, (m, n) => `const VERSION = "pesatrack-v${+n + 1}";`);
        writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text); console.log(`✓ ${file}: patched`);
    }
}
// new files that come in the zip
for (const f of ["public/ledger-core.js", "public/balance-check.js", "android/app/src/main/java/app/pesatrack/SmsScan.java"]) if (!existsSync(f)) { console.log(`✗ ${f} is missing: unzip the package into the project root first`); failed++; }
process.exit(failed ? 1 : 0);
