// PesaTrack: moves between your own accounts (M-Pesa <-> Loop) are filed as "Own transfers": listed, but not counted as income or spending.
// Run from the project root: node apply-owntransfers.mjs   (apply the Loop package first)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {
 "public/categories.js": [
  [
   "    // ---- both ----\n    { name: \"Other\", icon: \"💰\", color: \"#6b7280\", type: \"both\" }",
   "    // ---- both ----\n    { name: \"Own transfers\", icon: \"🔁\", color: \"#64748b\", type: \"both\" },   // moves between your own accounts: listed, but not counted as income or spending\n    { name: \"Other\", icon: \"💰\", color: \"#6b7280\", type: \"both\" }"
  ]
 ],
 "public/script.js": [
  [
   "function renderRecentTransactions() {\n    const recent = [...visible()].sort(byNewest).slice(0, 5);\n    $(\"recentTransactions\").innerHTML = recent.length",
   "function renderRecentTransactions() {\n    const recent = [...listVisible()].sort(byNewest).slice(0, 5);\n    $(\"recentTransactions\").innerHTML = recent.length"
  ],
  [
   "\n    let list = visible().filter(t =>\n        (!search || [t.description, t.category, t.note || \"\", ...(t.tags || []).flatMap(x => [x, \"#\" + x])].join(\" \").toLowerCase().includes(search)) &&",
   "\n    let list = listVisible().filter(t =>\n        (!search || [t.description, t.category, t.note || \"\", ...(t.tags || []).flatMap(x => [x, \"#\" + x])].join(\" \").toLowerCase().includes(search)) &&"
  ],
  [
   "}\nconst inMonth = key => transactions.filter(t => monthKey(t.date) === key);\nfunction visible() { return selectedMonth === \"all\" ? transactions : inMonth(selectedMonth); }\n",
   "}\n// Moves between your own accounts (\"Own transfers\") are listed but not counted as income or spending.\nconst counted = t => t.category !== \"Own transfers\";\nconst inMonth = key => transactions.filter(t => monthKey(t.date) === key && counted(t));\nfunction visible() { return selectedMonth === \"all\" ? transactions.filter(counted) : inMonth(selectedMonth); }\nfunction listVisible() { return selectedMonth === \"all\" ? transactions : transactions.filter(t => monthKey(t.date) === selectedMonth); }\n"
  ]
 ],
 "public/mpesa.js": [
  [
   "    [new RegExp(\"credited your\\\\s+(.+?)\\\\s+account with\\\\s+\" + L_AMT + \"\\\\s+via M-?Pesa from\\\\s+\\\\d{9,12}(?:\\\\s+on\\\\s+\" + L_DT + \")?\\\\.?\\\\s*Fee charged is\\\\s+\" + L_AMT + \"\\\\.?\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, \"gi\"),\n        a => loopItem(a[7], \"received\", \"income\", a[2], a[6], a[3] ? [a[3], a[4], a[5]] : [a[8], a[9], a[10]], \"Loop top-up from M-Pesa\", \"Money Received\")],\n    // you sent money from Loop to an M-Pesa number",
   "    [new RegExp(\"credited your\\\\s+(.+?)\\\\s+account with\\\\s+\" + L_AMT + \"\\\\s+via M-?Pesa from\\\\s+\\\\d{9,12}(?:\\\\s+on\\\\s+\" + L_DT + \")?\\\\.?\\\\s*Fee charged is\\\\s+\" + L_AMT + \"\\\\.?\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, \"gi\"),\n        a => loopItem(a[7], \"received\", \"income\", a[2], a[6], a[3] ? [a[3], a[4], a[5]] : [a[8], a[9], a[10]], \"Loop top-up from M-Pesa\", \"Own transfers\")],\n    // you sent money from Loop to an M-Pesa number"
  ]
 ],
 "android/app/src/main/java/app/pesatrack/MpesaParser.java": [
  [
   "            boolean first = m.group(3) != null;\n            return loopItem(m.group(7), \"received\", \"income\", m.group(2), m.group(6), first ? m.group(3) : m.group(8), first ? m.group(4) : m.group(9), first ? m.group(5) : m.group(10), \"Loop top-up from M-Pesa\", \"Money Received\");\n        }",
   "            boolean first = m.group(3) != null;\n            return loopItem(m.group(7), \"received\", \"income\", m.group(2), m.group(6), first ? m.group(3) : m.group(8), first ? m.group(4) : m.group(9), first ? m.group(5) : m.group(10), \"Loop top-up from M-Pesa\", \"Own transfers\");\n        }"
  ]
 ],
 "android/app/src/main/java/app/pesatrack/SummaryMath.java": [
  [
   "    void add(String type, String category, double amount) {\n        if (!(amount > 0)) return;\n        count++;",
   "    void add(String type, String category, double amount) {\n        if (!(amount > 0) || \"Own transfers\".equals(category)) return;   // moves between your own accounts are not income or spending\n        count++;"
  ]
 ]
};
let failed = 0;
function patch(file, edits) {
    if (!existsSync(file)) { console.log(`✗ ${file}: not found (run from the project root)`); failed++; return; }
    let text = readFileSync(file, "utf8"); const crlf = text.includes("\r\n"); if (crlf) text = text.replace(/\r\n/g, "\n");
    if (text.includes("Own transfers")) { console.log(`• ${file}: already patched, skipped`); return; }
    for (const [find, replace] of edits) {
        const n = text.split(find).length - 1;
        if (n !== 1) { console.log(`✗ ${file}: ${n ? "anchor matches " + n + " places" : "anchor not found"}, left unchanged:\n    ${find.slice(0, 90)}`); failed++; return; }
        text = text.replace(find, () => replace);
    }
    writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text); console.log(`✓ ${file}: patched`);
}
if (!existsSync("public/mpesa.js") || !readFileSync("public/mpesa.js", "utf8").includes("LOOP_RULES")) { console.log("✗ Apply the Loop package first (node apply-loop.mjs), then run this."); process.exit(1); }
for (const [file, edits] of Object.entries(EDITS)) patch(file, edits);
console.log(failed ? `\n${failed} problem(s), see above.` : "\nDone. Next: node tests/loop.test.mjs ; node tests/extras.test.mjs ; node tests/parity.mjs ; git add . ; git commit -m \"Own transfers\" ; git push origin main ; firebase deploy --only hosting");
process.exit(failed ? 1 : 0);
