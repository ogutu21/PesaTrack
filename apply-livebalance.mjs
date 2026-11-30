// PesaTrack: the "Current Balance" card shows your real M-Pesa balance (from the newest M-Pesa message) for all time and for this month.
// Run from the project root: node apply-livebalance.mjs   (apply-all.mjs runs it for you)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {
 "public/script.js": {
  "marker": "liveMpesa",
  "edits": [
   [
    "\nfunction updateDashboard() {",
    "\nlet liveMpesa = () => null;   // set once the savings card is up: your M-Pesa balance from the newest M-Pesa message\nfunction updateDashboard() {"
   ],
   [
    "    const t = calculateTotals();\n    setAmount($(\"balanceAmount\"), t.balance, formatCurrency);\n    setAmount($(\"incomeAmount\"), t.income, formatCurrency);",
    "    const t = calculateTotals();\n    // \"Current Balance\" is what is really in M-Pesa right now (from the M-Pesa message) when looking at all time or this month;\n    // for an older month it stays income minus spending for that month.\n    const live = selectedMonth === \"all\" || selectedMonth === currentMonthKey() ? liveMpesa() : null;\n    setAmount($(\"balanceAmount\"), live ? live.balance : t.balance, formatCurrency);\n    let note = $(\"balanceNote\");\n    if (!note) { note = document.createElement(\"small\"); note.id = \"balanceNote\"; note.className = \"balance-note\"; $(\"balanceAmount\").after(note); }\n    note.textContent = live ? `M-Pesa balance${live.when ? \" · as of \" + live.when : \"\"}` : \"\";\n    note.hidden = !live;\n    setAmount($(\"incomeAmount\"), t.income, formatCurrency);"
   ],
   [
    "const inbox = initInbox({ $, toast, confirmDialog, escapeHTML });\nconst savings = initSavings({ $, escapeHTML, formatCurrency });\nconst payees = initPayees();",
    "const inbox = initInbox({ $, toast, confirmDialog, escapeHTML });\nconst savings = initSavings({ $, escapeHTML, formatCurrency, onChange: () => updateDashboard() });\nliveMpesa = () => savings.mpesa();\nconst payees = initPayees();"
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
