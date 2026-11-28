// Lets release-app.mjs run with only --notes (it reuses the saved Drive link). Run from the project root: node fix-release.mjs
import { readFileSync, writeFileSync } from "node:fs";
const f = "release-app.mjs"; let t = readFileSync(f, "utf8"); const crlf = t.includes("\r\n"); if (crlf) t = t.replace(/\r\n/g, "\n");
const old = 'const arg = process.argv[2] || "";', neu = 'const arg = process.argv.slice(2).find(a => !a.startsWith("--")) || "";';
if (t.includes(neu)) { console.log("• already fixed"); process.exit(0); }
if (t.split(old).length !== 2) { console.log("✗ anchor not found, left unchanged"); process.exit(1); }
writeFileSync(f, (crlf ? t.replace(old, neu).replace(/\n/g, "\r\n") : t.replace(old, neu))); console.log("✓ release-app.mjs fixed. Now: node release-app.mjs --notes=\"...\"");
