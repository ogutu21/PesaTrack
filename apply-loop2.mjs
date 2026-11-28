// PesaTrack: also reads the Loop text "You have received KES… from <number>, <name>, LOOP ref …", and recognises "LOOP ref" in any letter case.
// Run from the project root: node apply-loop2.mjs   (apply-all.mjs runs it for you)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const EDITS = {
 "public/mpesa.js": {
  "marker": "a friend sent to your Loop",
  "edits": [
   [
    "            return loopItem(a[3], till ? \"paid\" : \"sent\", \"expense\", a[1], 0, [a[4], a[5], a[6]], (till ? \"Paid to \" : \"Sent to \") + name, guessCategory(name, \"expense\"));\n        }]\n];",
    "            return loopItem(a[3], till ? \"paid\" : \"sent\", \"expense\", a[1], 0, [a[4], a[5], a[6]], (till ? \"Paid to \" : \"Sent to \") + name, guessCategory(name, \"expense\"));\n        }],\n    // \"You have received KES.350.00 from 254113678439, JANE DOE, LOOP ref ...\" (a friend sent to your Loop)\n    [new RegExp(\"received\\\\s+\" + L_AMT + \"\\\\s+from\\\\s+\\\\d{9,12},\\\\s*(.+?),\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, \"gi\"),\n        a => { const name = cleanName(a[2]); return loopItem(a[3], \"received\", \"income\", a[1], 0, [a[4], a[5], a[6]], \"Received from \" + name, guessCategory(name, \"income\")); }]\n];"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/MpesaParser.java": {
  "marker": "a friend sent to your Loop",
  "edits": [
   [
    "        Pattern.compile(L_AMT + \"\\\\s+received on M-?PESA from\\\\s+(.+?)\\\\s*-\\\\s*\\\\d{9,12}\\\\.?\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, CI),\n        Pattern.compile(\"successfully sent\\\\s+\" + L_AMT + \"\\\\s+to\\\\s+(.+?)\\\\.?\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, CI)\n    };",
    "        Pattern.compile(L_AMT + \"\\\\s+received on M-?PESA from\\\\s+(.+?)\\\\s*-\\\\s*\\\\d{9,12}\\\\.?\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, CI),\n        Pattern.compile(\"successfully sent\\\\s+\" + L_AMT + \"\\\\s+to\\\\s+(.+?)\\\\.?\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, CI),\n        Pattern.compile(\"received\\\\s+\" + L_AMT + \"\\\\s+from\\\\s+\\\\d{9,12},\\\\s*(.+?),\\\\s*LOOP Ref\\\\s+\" + L_REF + L_TAIL, CI)   // a friend sent to your Loop\n    };"
   ],
   [
    "            return loopItem(m.group(3), \"received\", \"income\", m.group(1), null, m.group(4), m.group(5), m.group(6), \"Received from \" + name, guessCategory(name, \"income\"));\n        }",
    "            return loopItem(m.group(3), \"received\", \"income\", m.group(1), null, m.group(4), m.group(5), m.group(6), \"Received from \" + name, guessCategory(name, \"income\"));\n        }\n        if (k == 4) {   // \"received KES.350.00 from 254113678439, JANE DOE, LOOP ref ...\"\n            String friend = cleanName(m.group(2));\n            return loopItem(m.group(3), \"received\", \"income\", m.group(1), null, m.group(4), m.group(5), m.group(6), \"Received from \" + friend, guessCategory(friend, \"income\"));\n        }"
   ]
  ]
 },
 "android/app/src/main/java/app/pesatrack/SmsReceiver.java": {
  "marker": "\"LOOP REF\"",
  "edits": [
   [
    "        // Loop texts are recognised by their sender name or, failing that, by the \"LOOP Ref\" every Loop transaction text carries.\n        boolean ours = sender.contains(\"MPESA\") || sender.contains(\"SHWARI\") || sender.contains(\"KCB\") || sender.contains(\"LOOP\") || text.contains(\"LOOP Ref\");\n        android.util.Log.i(\"PesaTrack\", \"SMS received, sender=\" + sender + \", used=\" + ours);",
    "        // Loop texts are recognised by their sender name or, failing that, by the \"LOOP Ref\" every Loop transaction text carries.\n        boolean ours = sender.contains(\"MPESA\") || sender.contains(\"SHWARI\") || sender.contains(\"KCB\") || sender.contains(\"LOOP\") || text.toUpperCase(Locale.ROOT).contains(\"LOOP REF\");\n        android.util.Log.i(\"PesaTrack\", \"SMS received, sender=\" + sender + \", used=\" + ours);"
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
