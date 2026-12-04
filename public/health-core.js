// PesaTrack data health: finds faults in your transactions. Pure logic (no page, no network) so it can be tested.
const round2 = n => Math.round(n * 100) / 100;
const isSystem = id => /^(mpesa|loop)-/.test(id);
const isFee = id => /-(fee|fzfee)$/.test(id);

// Fault tolerance: a record that can't be read is left out (and counted) instead of breaking every screen.
export function readable(list) {
    const out = []; let skipped = 0;
    for (const raw of Array.isArray(list) ? list : []) {
        if (!raw || typeof raw !== "object" || !String(raw.id ?? "")) { skipped++; continue; }
        const amount = Number(raw.amount);
        out.push(Number.isFinite(amount) && amount === raw.amount ? raw : { ...raw, id: String(raw.id), amount: Number.isFinite(amount) ? amount : 0 });
    }
    return { list: out, skipped };
}

const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// issue: { key, kind, title, detail, ids:[affected ids], fix: null | { label, action: "delete"|"update"|"add", ids?, patch?, tx? }, safe }
//   safe = obviously right to fix without looking (included in "Fix all safe")
export function findFaults(txs, { today, gaps = [], money = n => String(n) } = {}) {
    const issues = [];
    const all = (txs || []).filter(t => t && typeof t === "object");
    const ids = new Set(all.map(t => String(t.id)));
    const label = t => `${t.description || "(no description)"} · ${money(t.amount)} · ${t.date}`;

    // 1. duplicates: the same payment entered by hand and also captured from M-Pesa, or entered twice by hand
    const groups = new Map();
    for (const t of all) {
        const id = String(t.id); if (isFee(id) || !(Number(t.amount) > 0)) continue;
        const k = `${t.type}|${round2(Number(t.amount))}|${t.date}`;
        (groups.get(k) || groups.set(k, []).get(k)).push(t);
    }
    const doomed = new Set();
    for (const g of groups.values()) {
        if (g.length < 2) continue;
        const sys = g.filter(t => isSystem(String(t.id))), manual = g.filter(t => !isSystem(String(t.id)));
        const seenDesc = new Map();
        for (const m of manual) {
            const d = String(m.description || "").trim().toLowerCase();
            if (seenDesc.has(d)) {   // two identical hand-made entries
                doomed.add(m.id);
                issues.push({ key: "dup-" + m.id, kind: "duplicate", title: "Entered twice", detail: label(m), ids: [m.id], safe: true, fix: { label: "Delete the copy", action: "delete", ids: [m.id] } });
            } else seenDesc.set(d, m);
        }
        for (const m of manual) {
            if (doomed.has(m.id) || !sys.length) continue;
            issues.push({ key: "dupm-" + m.id, kind: "duplicate", title: "Also captured from M-Pesa", detail: `${label(m)} (same amount, day and type as "${sys[0].description}")`, ids: [m.id], safe: false, fix: { label: "Delete my entry", action: "delete", ids: [m.id] } });
        }
    }

    // 2. entries that can't be right
    const amounts = new Map();
    for (const t of all) if (Number(t.amount) > 0 && t.type === "expense") (amounts.get(t.category) || amounts.set(t.category, []).get(t.category)).push(Number(t.amount));
    for (const t of all) {
        const id = String(t.id), amt = Number(t.amount), date = String(t.date || "");
        if (!(amt > 0)) issues.push({ key: "amt-" + id, kind: "odd", title: "Amount isn't valid", detail: label(t), ids: [id], safe: false, fix: { label: "Delete", action: "delete", ids: [id] } });
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) issues.push({ key: "date-" + id, kind: "odd", title: "Date isn't valid", detail: label(t), ids: [id], safe: false, fix: today ? { label: "Set to today", action: "update", ids: [id], patch: { date: today } } : null });
        else if (today && date > addDays(today, 1)) issues.push({ key: "fut-" + id, kind: "odd", title: "Dated in the future", detail: label(t), ids: [id], safe: false, fix: { label: "Set to today", action: "update", ids: [id], patch: { date: today } } });
        if (t.type !== "income" && t.type !== "expense") issues.push({ key: "type-" + id, kind: "odd", title: "Not marked as income or expense", detail: label(t), ids: [id], safe: false, fix: { label: "Delete", action: "delete", ids: [id] } });
        else if (!String(t.category || "").trim()) issues.push({ key: "cat-" + id, kind: "odd", title: "No category", detail: label(t), ids: [id], safe: true, fix: { label: "Put under Other", action: "update", ids: [id], patch: { category: "Other" } } });
        if (t.type === "expense" && amt >= 20000) {
            const list = amounts.get(t.category) || [];
            if (list.length >= 8 && amt > 20 * median(list)) issues.push({ key: "big-" + id, kind: "odd", title: "Unusually large", detail: `${label(t)}: much bigger than your other ${t.category} spending. Check it's right.`, ids: [id], safe: false, fix: null });
        }
    }

    // 3. broken records: a fee whose payment is gone
    for (const t of all) {
        const id = String(t.id);
        if (!/-fee$/.test(id) || /-fzfee$/.test(id)) continue;
        if (!ids.has(id.slice(0, -4))) issues.push({ key: "orph-" + id, kind: "orphan", title: "Fee without its payment", detail: `${label(t)}: the payment it belongs to isn't saved.`, ids: [id], safe: false, fix: { label: "Delete the fee", action: "delete", ids: [id] } });
    }

    // 4. balance gaps (from the balance check): money that moved without a message
    for (const g of gaps) {
        const gid = "gap-" + g.code; if (ids.has(gid) || !(Math.abs(g.amount) >= 1)) continue;
        const out = g.amount < 0, amt = round2(Math.abs(g.amount));
        issues.push({ key: gid, kind: "gap", title: out ? `${money(amt)} left M-Pesa with no message` : `${money(amt)} arrived in M-Pesa with no message`, detail: `Between ${g.prevAt.slice(0, 10)} and ${g.at.slice(0, 10)}. A message may be missing, or Fuliza may have covered a payment.`, ids: [], safe: false,
            fix: { label: out ? "Add as expense" : "Add as income", action: "add", tx: { id: gid, description: out ? "Unrecorded M-Pesa payment (from balance check)" : "Unrecorded M-Pesa money in (from balance check)", amount: amt, type: out ? "expense" : "income", category: "Other", date: g.at.slice(0, 10) } } });
    }
    return issues;
}
