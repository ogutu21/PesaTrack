// PesaTrack: "Data health" card (finds duplicates, odd entries, broken records and balance gaps; each has a fix button) and fault tolerance
// (one failing part of the screen no longer takes the rest down; unreadable records are left out; problems are listed under Data health).
// Run from the project root: node apply-health.mjs   (apply-all.mjs runs it for you)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {"public/script.js": {"marker": "initHealth", "edits": [
 [
  "import { initBalanceCheck, saveLedgerPoints } from \"./balance-check.js\";\nimport { initPayees } from \"./payees.js\";\n",
  "import { initBalanceCheck, saveLedgerPoints } from \"./balance-check.js\";\nimport { initHealth, guard } from \"./health.js\";\nimport { readable } from \"./health-core.js\";\nimport { initPayees } from \"./payees.js\";\n"
 ],
 [
  "const balanceCheck = initBalanceCheck({ $, escapeHTML, formatCurrency, monthLabel, getAll: () => transactions });\nconst payees = initPayees();\n",
  "const balanceCheck = initBalanceCheck({ $, escapeHTML, formatCurrency, monthLabel, getAll: () => transactions });\nconst health = initHealth({ $, escapeHTML, formatCurrency, toast, confirmDialog, getAll: () => transactions, getGaps: () => balanceCheck.gaps(), today: () => localToday(),\n    save: tx => saveTransaction(currentUser.uid, tx).catch(reportWriteError), remove: id => deleteTransaction(currentUser.uid, id).catch(reportWriteError) });\nconst payees = initPayees();\n"
 ],
 [
  "\nfunction renderAll() {\n",
  "\n// Each part is drawn on its own: if one fails, it is noted under \"Data health\" and the rest of the screen still draws.\nfunction renderAll() {\n"
 ],
 [
  "        renderMonthBar();\n    renderTagFilter();\n    renderDashTab();\n    updateDashboard();\n    renderRecentTransactions();\n    renderTransactions();\n    renderReports();\n    renderBanner();\n    renderBudgets();\n    renderComparison();\n    renderCharts();\n    features.render();\n    home.render();\n    extras.render();\n    balanceCheck.render();\n",
  "    guard(\"month bar\", renderMonthBar);\n    guard(\"tag filter\", renderTagFilter);\n    guard(\"tabs\", renderDashTab);\n    guard(\"totals\", updateDashboard);\n    guard(\"recent list\", renderRecentTransactions);\n    guard(\"transaction list\", renderTransactions);\n    guard(\"reports\", renderReports);\n    guard(\"banner\", renderBanner);\n    guard(\"budgets\", renderBudgets);\n    guard(\"comparison\", renderComparison);\n    guard(\"charts\", renderCharts);\n    guard(\"features\", () => features.render());\n    guard(\"home\", () => home.render());\n    guard(\"extras\", () => extras.render());\n    guard(\"balance check\", () => balanceCheck.render());\n    guard(\"data health\", () => health.render());\n"
 ],
 [
  "            transactions = list;\n",
  "            const r = readable(list);   // a record that can't be read is left out instead of breaking the screens\n            transactions = r.list; health.setSkipped(r.skipped); list = r.list;\n"
 ]
]}};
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
{
    const file = "public/service-worker.js";
    let text = readFileSync(file, "utf8"); const crlf = text.includes("\r\n"); if (crlf) text = text.replace(/\r\n/g, "\n");
    if (text.includes("/health.js")) console.log(`• ${file}: already patched, skipped`);
    else if (text.split('"/balance-check.js", ').length !== 2 || !/const VERSION = "pesatrack-v(\d+)";/.test(text)) { console.log(`✗ ${file}: expected lines not found (run apply-ledger.mjs first), left unchanged`); failed++; }
    else {
        text = text.replace('"/balance-check.js", ', '"/balance-check.js", "/health-core.js", "/health.js", ').replace(/const VERSION = "pesatrack-v(\d+)";/, (m, n) => `const VERSION = "pesatrack-v${+n + 1}";`);
        writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text); console.log(`✓ ${file}: patched`);
    }
}
for (const f of ["public/health-core.js", "public/health.js"]) if (!existsSync(f)) { console.log(`✗ ${f} is missing: unzip the package into the project root first`); failed++; }
process.exit(failed ? 1 : 0);
