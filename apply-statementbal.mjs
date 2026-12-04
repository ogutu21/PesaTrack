// PesaTrack: months with no messages left on the phone can be filled in from the M-Pesa PDF statement (it shows your balance after every transaction).
// In "Import M-Pesa statement" there is now an "Add to Balance check" button, and importing adds the balances too.
// Run from the project root: node apply-statementbal.mjs   (apply-all.mjs runs it for you)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {"public/statement-ui.js": {"marker": "statement-balance.js", "edits": [
 [
  "import { readPdf } from \"./statement-pdf.js\";\n\n",
  "import { readPdf } from \"./statement-pdf.js\";\nimport { statementPoints } from \"./statement-balance.js\";\nimport { saveLedgerPoints } from \"./balance-check.js\";\n\n"
 ],
 [
  "    const state = { items: [], check: null, from: \"\", fees: true, transfers: false, showAll: false, cats: new Map() };\n",
  "    const state = { items: [], check: null, points: [], savedPoints: false, from: \"\", fees: true, transfers: false, showAll: false, cats: new Map() };\n"
 ],
 [
  "            ${badge}\n            <div class=\"mp-controls\">\n",
  "            ${badge}\n            ${balanceBlock()}\n            <div class=\"mp-controls\">\n"
 ],
 [
  "\n    async function readFile(file) {\n",
  "\n    // The statement shows your balance after every transaction: it can fill months that have no messages left on the phone in the Balance check.\n    function balanceBlock() {\n        const pts = state.points; if (!pts.length) return \"\";\n        const days = pts.map(p => p.asOf.slice(0, 10)).sort();\n        return `<p class=\"mp-note\">Balance check: this statement has your balance after ${pts.length} transactions (${escapeHTML(formatDate(days[0]))} to ${escapeHTML(formatDate(days[days.length - 1]))}).\n            <button type=\"button\" class=\"secondary-button\" id=\"stBal\" ${state.savedPoints ? \"disabled\" : \"\"}>${state.savedPoints ? \"Added to Balance check ✓\" : \"Add to Balance check\"}</button></p>`;\n    }\n    async function addPoints(quiet) {\n        if (!state.points.length || state.savedPoints) return;\n        try { await saveLedgerPoints(ctx.uid(), state.points); state.savedPoints = true; if (!quiet) toast(\"Added to the Balance check\", \"success\"); }\n        catch (err) { console.error(err); if (!quiet) toast(\"Couldn't add the balances. Try again.\", \"error\"); }\n        render();\n    }\n\n    async function readFile(file) {\n"
 ],
 [
  "        state.items = [];\n",
  "        state.items = []; state.points = []; state.savedPoints = false;\n"
 ],
 [
  "            state.items = r.items; state.check = r.check;\n",
  "            state.items = r.items; state.check = r.check; state.points = statementPoints(pages);\n"
 ],
 [
  "        if (e.target.id === \"stMore\") { state.showAll = !state.showAll; render(); return; }\n        if (e.target.id !== \"stImport\") return;\n",
  "        if (e.target.id === \"stMore\") { state.showAll = !state.showAll; render(); return; }\n        if (e.target.id === \"stBal\") { await addPoints(false); return; }\n        if (e.target.id !== \"stImport\") return;\n"
 ],
 [
  "        if (e.target.id !== \"stImport\") return;\n        const now = new Date().toISOString(), txs = [], ids = new Set();\n",
  "        if (e.target.id !== \"stImport\") return;\n        addPoints(true);   // the balances go to the Balance check with the import\n        const now = new Date().toISOString(), txs = [], ids = new Set();\n"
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
    if (text.includes("/statement-balance.js")) console.log(`• ${file}: already patched, skipped`);
    else if (text.split('"/statement-ui.js", ').length !== 2 || !/const VERSION = "pesatrack-v(\d+)";/.test(text)) { console.log(`✗ ${file}: expected lines not found, left unchanged`); failed++; }
    else {
        text = text.replace('"/statement-ui.js", ', '"/statement-ui.js", "/statement-balance.js", ').replace(/const VERSION = "pesatrack-v(\d+)";/, (m, n) => `const VERSION = "pesatrack-v${+n + 1}";`);
        writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text); console.log(`✓ ${file}: patched`);
    }
}
for (const f of ["public/statement-balance.js"]) if (!existsSync(f)) { console.log(`✗ ${f} is missing: unzip the package into the project root first`); failed++; }
process.exit(failed ? 1 : 0);
