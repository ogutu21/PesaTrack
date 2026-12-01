// M-Pesa SMS parser: turns pasted confirmation messages into transactions.
// Pure functions only (no DOM, no Firebase), so it is easy to test.

const AMOUNT = "Ksh\\.?\\s?([\\d,]+(?:\\.\\d{1,2})?)";
const DATE = "(\\d{1,2})\\/(\\d{1,2})\\/(\\d{2,4})";

const RULES = [
    ["Rent", /\brent\b|landlord|apartments?|estates?|property|housing|caretaker/i],
    ["Utilities", /kplc|kenya power|token|water|sewer|garbage|electric/i],
    ["Airtime & Data", /safaricom|airtel|telkom|airtime|bundles/i],
    ["Subscriptions", /netflix|showmax|spotify|dstv|gotv|startimes|youtube|apple|google play|prime video|zuku/i],
    ["Bills", /wifi|internet|faiba|starlink|nhif|\bsha\b|nssf|kra|county|permit|licen[cs]e/i],
    ["Insurance", /insurance|assurance|jubilee|britam|madison|old mutual|heritage/i],
    ["Loans & Debt", /fuliza|m-?shwari|loan|tala|branch|zenka|okolea|saccos?|chama|credit/i],
    ["Fuel", /petrol|fuel|shell|rubis|vivo energy|total ?energies|kenol|oilibya|ola energy/i],
    ["Travel", /airbnb|booking|jambojet|kenya airways|\bsgr\b|easy ?coach|modern coast|flight|safari|lodge|resort/i],
    ["Transport", /uber|bolt|little cab|matatu|swvl|parking|taxi|cab\b|boda|toll/i],
    ["Groceries", /naivas|quickmart|carrefour|chandarana|supermarket|mboga|grocer|tuskys|cleanshelf|butchery|wholesale|market/i],
    ["Food", /kfc|java|pizza|restaurant|cafe|coffee|hotel|glovo|chicken|burger|bakery|eatery|kitchen|foods?\b|\bbar\b|grill|chips|nyama/i],
    ["Education", /school|university|college|academy|tuition|helb|campus|institute|nursery|kindergarten/i],
    ["Health", /hospital|pharmacy|chemist|clinic|medical|dental|laborator|optical|health|doctor/i],
    ["Personal Care", /salon|barber|kinyozi|beauty|\bspa\b|cosmetic|nails/i],
    ["Clothing", /fashion|boutique|clothes|clothing|shoes|apparel|tailor|mitumba|textile/i],
    ["Entertainment", /cinema|sportpesa|betika|odibets|betway|casino|\bbet\b|gaming|club\b|lounge|movie|concert|ticket/i],
    ["Gifts & Donations", /church|tithe|harambee|donation|charity|mosque|offering|wedding|fundrais/i],
    ["Home & Household", /hardware|furniture|plumb|electrician|repair|paint|household|\bgas\b|lpg/i],
    ["Shopping", /jumia|kilimall|mall|store|shop|electronics|mart\b|traders|collection|enterprises?/i]
];

export function guessCategory(name, type) {
    const n = name || "";
    if (type === "income") {
        if (/salary|payroll|wages/i.test(n)) return "Salary";
        if (/refund|reversal/i.test(n)) return "Refunds";
        if (/bonus/i.test(n)) return "Bonus";
        if (/\bltd\b|limited|enterprises|investments|company|\bco\b/i.test(n)) return "Business";
        return "Other";
    }
    for (const [category, pattern] of RULES) if (pattern.test(n)) return category;
    return "Other";
}

// When no name rule matches, file the payment under what kind of M-Pesa payment it was (like the M-Pesa statement does).
export function fallbackCategory(kind, type, party) {
    if (kind === "withdraw") return "Withdrawals";
    if (type === "income") return kind === "reversal" ? "Refunds" : "Money Received";
    if (kind === "paybill" || /\bfor account\b/i.test(party || "")) return "Pay Bill";
    if (kind === "paid") return "Buy Goods";
    if (kind === "sent") return "Send Money";
    return "Other";
}

function toNumber(s) { return Number(String(s).replace(/,/g, "")); }

function toISODate(d, m, y) {
    let year = Number(y); if (year < 100) year += 2000;
    const month = Number(m), day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function cleanName(s) {
    return String(s || "")
        .replace(/\s+\d{9,12}\s*$/, "")          // trailing phone number
        .replace(/\s+0\d{2}\*+\d{2,3}\s*$/, "")  // masked phone, e.g. 07**123
        .replace(/[.\s]+$/, "")
        .replace(/\s{2,}/g, " ")
        .trim()
        .slice(0, 60);
}

function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
}

function splitMessages(text) {
    const flat = text.replace(/\s+/g, " ").trim();
    const marks = [...flat.matchAll(/\b([A-Z0-9]{10})\s+[Cc]onfirmed/g)];
    if (!marks.length) return flat ? [{ code: null, body: flat }] : [];
    return marks.map((m, i) => ({
        code: m[1],
        body: flat.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : undefined)
    }));
}

// Moves between your M-Pesa and your own M-Shwari / KCB M-PESA savings. Not income or spending: they update a savings balance.
function parseTransfer(body, code) {
    const ACCT = "(M-?Shwari|KCB\\s+M-?PESA)";
    const tail = "\\s+account\\s+on\\s+" + DATE;
    const m = body.match(new RegExp(AMOUNT + "\\s+transfer{1,2}ed\\s+(to|from)\\s+(?:your\\s+)?" + ACCT + tail, "i"))
        || body.match(new RegExp("transfer{1,2}ed\\s+" + AMOUNT + "\\s+(to|from)\\s+(?:your\\s+)?" + ACCT + tail, "i"));
    if (!m) return null;
    const account = /shwari/i.test(m[3]) ? "mshwari" : "kcb";
    const date = toISODate(m[4], m[5], m[6]);
    const balRe = account === "mshwari"
        ? "M-?Shwari(?:\\s+saving)?(?:\\s+account)?\\s+balance\\s+is\\s+" + AMOUNT
        : "KCB\\s+M-?PESA(?:\\s+Saving)?(?:\\s+account)?\\s+balance\\s+is\\s+" + AMOUNT;
    const b = body.match(new RegExp(balRe, "i"));
    if (!date) return { skip: "No date found" };
    if (!b) return { skip: "No savings balance found" };
    const tm = body.match(/\bat\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    let hh = 0, mm = 0;
    if (tm) { hh = Number(tm[1]) % 12 + (/pm/i.test(tm[3]) ? 12 : 0); mm = Number(tm[2]); }
    const asOf = `${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    return { transfer: { code, account, dir: /^to$/i.test(m[2]) ? "in" : "out", amount: toNumber(m[1]), balance: toNumber(b[1]), date, asOf } };
}

// Fuliza (M-Pesa overdraft). Borrowing is not new spending (the purchase has its own message) but the access fee is, and what you owe is tracked.
// Repaying is not spending either (the money was spent when you borrowed it). These messages carry no date, so today's date is used.
const pad2 = n => String(n).padStart(2, "0");
function nowStamp() {
    const d = new Date(), date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    return { date, asOf: `${date}T${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}

function parseFuliza(body, code) {
    if (!/fuliza/i.test(body) || /(sent to|paid to|received)/i.test(body)) return null;
    const { date, asOf } = nowStamp();
    const lim = body.match(new RegExp("Available Fuliza M-?PESA limit is\\s+" + AMOUNT, "i"));
    const dm = body.match(new RegExp("due on\\s+" + DATE, "i"));
    const base = { code, account: "fuliza", date, asOf, due: dm ? toISODate(dm[1], dm[2], dm[3]) : null, limit: lim ? toNumber(lim[1]) : null, fee: 0 };
    const rp = body.match(new RegExp(AMOUNT + "\\s+from your M-?PESA has been used to\\s+(?:(fully|partially)\\s+)?pay your outstanding Fuliza", "i"));
    if (rp) {
        let balance = 0;
        if (!/^fully$/i.test(rp[2] || "")) {
            const o = body.slice(rp.index + rp[0].length).match(new RegExp("outstanding[^.]*?\\bis\\s+" + AMOUNT, "i"));
            if (!o) return null;
            balance = toNumber(o[1]);
        }
        return { transfer: { ...base, dir: "in", amount: toNumber(rp[1]), balance } };
    }
    const dr = body.match(new RegExp("Fuliza M-?PESA amount is\\s+" + AMOUNT, "i"));
    const out = body.match(new RegExp("Total Fuliza M-?PESA outstanding amount is\\s+" + AMOUNT, "i"));
    if (!dr || !out) return null;
    const fm = body.match(new RegExp("Access Fee charged\\s+" + AMOUNT, "i"));
    const fee = fm ? toNumber(fm[1]) : 0;
    const res = { transfer: { ...base, dir: "out", amount: toNumber(dr[1]), balance: toNumber(out[1]), fee } };
    if (fee > 0) res.item = { id: `mpesa-${code}-fzfee`, code, kind: "fuliza-fee", type: "expense", amount: fee, fee: 0, date, description: `Fuliza access fee (${code})`, category: "Fees & Charges" };
    return res;
}

function parseOne({ code, body }) {
    const tr = parseTransfer(body, code);
    if (tr) return tr.skip ? { skip: tr.skip } : { transfer: tr.transfer };
    const fz = parseFuliza(body, code);
    if (fz) return fz;

    const when = body.match(new RegExp(DATE));
    const date = when ? toISODate(when[1], when[2], when[3]) : null;
    const feeMatch = body.match(new RegExp("Transaction cost,?\\s*" + AMOUNT, "i"));
    const fee = feeMatch ? toNumber(feeMatch[1]) : 0;

    let kind, type = "expense", amount, party;
    let m;

    if (/reversed|reversal/i.test(body)) return { skip: "Reversal" };
    if (/fuliza/i.test(body) && !/(sent to|paid to|received)/i.test(body)) return { skip: "Fuliza notice" };

    if ((m = body.match(new RegExp("you have received\\s+" + AMOUNT + "\\s+from\\s+(.+?)\\s+on\\s+" + DATE, "i")))) {
        kind = "received"; type = "income"; amount = m[1]; party = cleanName(m[2]);
    } else if ((m = body.match(new RegExp(AMOUNT + "\\s+sent to\\s+(.+?)\\s+on\\s+" + DATE, "i")))) {
        kind = "sent"; amount = m[1]; party = cleanName(m[2]);
    } else if ((m = body.match(new RegExp(AMOUNT + "\\s+paid to\\s+(.+?)\\.?\\s+on\\s+" + DATE, "i")))) {
        kind = "paid"; amount = m[1]; party = cleanName(m[2]);
    } else if ((m = body.match(new RegExp("Withdraw\\s+" + AMOUNT + "\\s+from\\s+(.+?)\\s+New", "i")))) {
        kind = "withdraw"; amount = m[1]; party = cleanName(m[2]);
    } else if ((m = body.match(new RegExp("you bought\\s+" + AMOUNT + "\\s+of airtime", "i")))) {
        kind = "airtime"; amount = m[1]; party = "Airtime";
    } else if ((m = body.match(new RegExp("Give\\s+" + AMOUNT + "\\s+cash to\\s+(.+?)\\s+New", "i")))) {
        kind = "deposit"; type = "income"; amount = m[1]; party = cleanName(m[2]);
    } else {
        return { skip: "Unrecognised format" };
    }

    amount = toNumber(amount);
    if (!(amount > 0) || !date) return { skip: !date ? "No date found" : "No amount found" };

    const description = {
        received: `Received from ${party}`,
        sent: `Sent to ${party}`,
        paid: `Paid to ${party}`,
        withdraw: `M-Pesa withdrawal${party ? ` (${party})` : ""}`,
        airtime: "Airtime purchase",
        deposit: "M-Pesa cash deposit"
    }[kind].slice(0, 100);

    let category = kind === "airtime" ? "Airtime & Data" : kind === "withdraw" ? "Other" : guessCategory(party, type);
    if (category === "Other") category = fallbackCategory(kind, type, party);
    const id = code ? `mpesa-${code}` : `mpesa-h${hash(body)}`;

    return { item: { id, code, kind, type, amount, fee, date, description, category } };
}

// Returns { items: [...], transfers: [...], skipped: [{ reason, text }] }
// ---------- Loop (loop.co.ke) ----------
// Loop texts carry a "LOOP Ref" instead of an M-Pesa code, and may arrive several in one paste. Each kind is matched on its own.
const L_AMT = "KES\\.?\\s*([\\d,]+(?:\\.\\d{1,2})?)";
const L_DT = "(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)?";
const L_REF = "([A-Z0-9]{8,})";
const L_TAIL = "(?:,?\\s*M-?Pesa Ref\\s+[A-Z0-9]+)?(?:\\s+on\\s+" + L_DT + ")?";
const LOOP_RULES = [
    // you topped up Loop from your own M-Pesa
    [new RegExp("credited your\\s+(.+?)\\s+account with\\s+" + L_AMT + "\\s+via M-?Pesa from\\s+\\d{9,12}(?:\\s+on\\s+" + L_DT + ")?\\.?\\s*Fee charged is\\s+" + L_AMT + "\\.?\\s*LOOP Ref\\s+" + L_REF + L_TAIL, "gi"),
        a => loopItem(a[7], "received", "income", a[2], a[6], a[3] ? [a[3], a[4], a[5]] : [a[8], a[9], a[10]], "Loop top-up from M-Pesa", "Own transfers")],
    // you sent money from Loop to an M-Pesa number
    [new RegExp("your M-?Pesa transfer of\\s+" + L_AMT + "\\s+to\\s+(\\d{9,12})\\s+has been successfully processed\\.?\\s*Fee charged is\\s+" + L_AMT + "\\.?\\s*LOOP Ref\\s+" + L_REF + L_TAIL, "gi"),
        a => loopItem(a[4], "sent", "expense", a[1], a[3], [a[5], a[6], a[7]], "Sent to " + a[2], "Send Money")],
    // someone paid your Loop through M-Pesa
    [new RegExp(L_AMT + "\\s+received on M-?PESA from\\s+(.+?)\\s*-\\s*\\d{9,12}\\.?\\s*LOOP Ref\\s+" + L_REF + L_TAIL, "gi"),
        a => { const name = cleanName(a[2]); return loopItem(a[3], "received", "income", a[1], 0, [a[4], a[5], a[6]], "Received from " + name, guessCategory(name, "income")); }],
    // a payment from Loop to a till (NAME-123456) or a number
    [new RegExp("successfully sent\\s+" + L_AMT + "\\s+to\\s+(.+?)\\.?\\s*LOOP Ref\\s+" + L_REF + L_TAIL, "gi"),
        a => {
            const till = /^(.+?)\s*-\s*\d{3,}$/.exec(a[2].trim()), name = cleanName(till ? till[1] : a[2]);
            return loopItem(a[3], till ? "paid" : "sent", "expense", a[1], 0, [a[4], a[5], a[6]], (till ? "Paid to " : "Sent to ") + name, guessCategory(name, "expense"));
        }],
    // "You have received KES.350.00 from 254113678439, JANE DOE, LOOP ref ..." (a friend sent to your Loop)
    [new RegExp("received\\s+" + L_AMT + "\\s+from\\s+\\d{9,12},\\s*(.+?),\\s*LOOP Ref\\s+" + L_REF + L_TAIL, "gi"),
        a => { const name = cleanName(a[2]); return loopItem(a[3], "received", "income", a[1], 0, [a[4], a[5], a[6]], "Received from " + name, guessCategory(name, "income")); }]
];

function loopItem(ref, kind, type, amount, fee, dmy, description, guessed) {
    const amt = toNumber(amount);
    if (!(amt > 0)) return null;
    const date = dmy && dmy[0] ? toISODate(dmy[0], dmy[1], dmy[2]) : nowStamp().date;   // some Loop texts carry no date: today's is used
    if (!date) return null;
    const category = guessed === "Other" ? fallbackCategory(kind, type, description) : guessed;
    return { id: `loop-${ref}`, code: ref, kind, type, amount: amt, fee: toNumber(fee || 0), date, description: description.slice(0, 100), category };
}

// Pulls the Loop messages out of the text. Returns the items and what is left over for the M-Pesa reader.
function parseLoop(text) {
    const items = [];
    let rest = text.replace(/\s+/g, " ").trim();
    for (const [re, build] of LOOP_RULES) rest = rest.replace(re, (...a) => { const it = build(a); if (it) items.push(it); return " "; });
    return { items, rest: rest.trim() };
}

// "New M-PESA balance is Ksh315.69": the M-Pesa balance after this message (not the KCB M-PESA savings balance).
const MPESA_BAL = /(?<!KCB\s)M-?PESA\s+balance\s+is\s+(?:Ksh\.?\s*)?([\d,]+(?:\.\d{1,2})?)/i;
function mpesaBalance(msg, r) {
    const b = MPESA_BAL.exec(msg.body);
    if (!b || r.skip) return null;
    const t = r.transfer, base = t || r.item;
    if (!base || !base.date) return null;
    const tm = msg.body.match(/\bat\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    let hh = 0, mm = 0;
    if (tm) { hh = Number(tm[1]) % 12 + (/pm/i.test(tm[3]) ? 12 : 0); mm = Number(tm[2]); }
    const dir = t ? (t.dir === "in" ? "out" : "in") : (base.type === "income" ? "in" : "out");   // money in to / out of M-Pesa
    return { code: msg.code || null, account: "mpesa", dir, amount: base.amount, fee: t ? 0 : (base.fee || 0), kind: t ? "t" : "x", balance: toNumber(b[1]), date: base.date, asOf: `${base.date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` };
}

// transfers = moves to/from your own M-Shwari or KCB M-PESA savings (balances, not income or spending)
// balances = your M-Pesa balance as each message reports it; only the newest one is kept when saved
export function parseMpesa(text) {
    const items = [], transfers = [], balances = [], skipped = [], seen = new Set();
    const loop = parseLoop(String(text || ""));
    for (const it of loop.items) if (!seen.has(it.id)) { seen.add(it.id); items.push(it); }
    const mpesaText = loop.items.length && !/confirmed|fuliza/i.test(loop.rest) ? "" : loop.rest;   // only Loop messages in this text: nothing left to read
    for (const msg of splitMessages(mpesaText)) {
        const r = parseOne(msg);
        const bal = mpesaBalance(msg, r);
        if (bal && !seen.has("B" + (bal.code || msg.body))) { seen.add("B" + (bal.code || msg.body)); balances.push(bal); }
        if (r.skip) skipped.push({ reason: r.skip, text: msg.body.slice(0, 80) });
        else if (r.transfer) {
            const key = "T" + (r.transfer.code || msg.body);
            if (!seen.has(key)) {
                seen.add(key); transfers.push(r.transfer);
                skipped.push({ reason: r.transfer.account === "fuliza" ? "Fuliza balance (not counted as spending)" : "Savings transfer (not counted as spending)", text: msg.body.slice(0, 80) });
                if (r.item && !seen.has(r.item.id)) { seen.add(r.item.id); items.push(r.item); }
            }
        }
        else if (!seen.has(r.item.id)) { seen.add(r.item.id); items.push(r.item); }
    }
    return { items, transfers, balances, skipped };
}
