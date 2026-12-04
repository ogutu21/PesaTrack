// PesaTrack: applies every pending update in the right order. Safe to run more than once.
// Run from the project root:   node apply-all.mjs            (or  node apply-all.mjs 0.16.0   to also raise the app version)
import { spawnSync } from "node:child_process";
const version = process.argv[2];
const steps = [["apply-extras.mjs"], ["apply-groups.mjs"], ["apply-loop.mjs"], ["apply-owntransfers.mjs"], ["apply-loop2.mjs"], ["apply-balance.mjs"], ["apply-livebalance.mjs"], ["apply-ledger.mjs"], ["apply-scanfast.mjs"], ["apply-health.mjs"], ["apply-statementbal.mjs"], ["fix-release.mjs"]];
if (version) steps.push(["bump-version.mjs", version]);
for (const [file, ...args] of steps) {
    console.log(`\n== ${file} ${args.join(" ")}`);
    const r = spawnSync(process.execPath, [file, ...args], { stdio: "inherit" });
    if (r.status !== 0) { console.log(`\n✗ Stopped at ${file}. Nothing after it was applied. Fix the message above (or send it to me), then run this again.`); process.exit(1); }
}
const tests = ["tests/extras.test.mjs", "tests/loop.test.mjs", "tests/balance.test.mjs", "tests/ledger.test.mjs", "tests/health.test.mjs", "tests/statement-balance.test.mjs", "tests/fuliza.test.mjs", "tests/inbox-core.test.mjs", "tests/payee.test.mjs", "tests/parity.mjs"];
console.log("\n== checks");
let bad = 0;
for (const t of tests) { const r = spawnSync(process.execPath, [t], { encoding: "utf8" }); const ok = r.status === 0; if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${t}${ok ? "" : "\n" + (r.stderr || r.stdout).split("\n").filter(l => !/Warning|Reparsing|eliminate|trace-warn/.test(l)).slice(0, 6).join("\n")}`); }
console.log(bad ? `\n${bad} check(s) failed. Don't push yet; send me the lines above.` : `\nAll done. Next:\n  git add . ; git commit -m "Statement balances" ; git push origin main\n  firebase deploy --only firestore:rules\n  firebase deploy --only hosting`);
process.exit(bad ? 1 : 0);
