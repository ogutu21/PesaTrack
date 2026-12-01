package app.pesatrack;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONObject;

// "Scan past messages": reads the M-Pesa, M-Shwari, KCB and Loop texts already in the phone's inbox (oldest first) and feeds them through the
// same reader as new messages, so transactions that were never captured are added and every message adds an entry to the balance check.
// Nothing is deleted or changed in the inbox, other texts are never opened, and nothing is shown as a notification.
final class SmsScan {
    private static volatile boolean running, finished;
    private static volatile int total, done, added;
    private static volatile String error = "";
    private SmsScan() {}

    static synchronized boolean start(final Context app) {
        if (running) return false;
        running = true; finished = false; total = 0; done = 0; added = 0; error = "";
        new Thread(new Runnable() { @Override public void run() { try { scan(app); } catch (Exception e) { error = "Scan stopped: " + e.getClass().getSimpleName(); } finally { running = false; } } }, "pesatrack-scan").start();
        return true;
    }

    static String status() {
        try { return new JSONObject().put("running", running).put("finished", finished).put("total", total).put("done", done).put("added", added).put("error", error).toString(); }
        catch (Exception e) { return "{}"; }
    }

    private static void scan(Context c) throws Exception {
        if (!Sender.hasAuth(c)) { error = "Open PesaTrack and sign in first."; return; }
        List<String> texts = new ArrayList<>();
        Cursor cur = c.getContentResolver().query(Uri.parse("content://sms/inbox"), new String[] { "address", "body" }, null, null, "date ASC");
        if (cur == null) { error = "Couldn't read the messages."; return; }
        try {
            while (cur.moveToNext() && texts.size() < 20000) {
                String from = cur.getString(0) == null ? "" : cur.getString(0).toUpperCase(Locale.ROOT), body = cur.getString(1);
                if (body == null) continue;
                // same rule as the live reader: M-Pesa, M-Shwari, KCB or Loop only
                if (from.contains("MPESA") || from.contains("SHWARI") || from.contains("KCB") || from.contains("LOOP") || body.toUpperCase(Locale.ROOT).contains("LOOP REF")) texts.add(body);
            }
        } finally { cur.close(); }
        total = texts.size();

        JSONObject learned = Sender.payeeMap(c);
        List<MpesaParser.Transfer> points = new ArrayList<>();
        Map<String, MpesaParser.Transfer> newest = new HashMap<>();   // newest savings transfer per account, saved once at the end
        for (String text : texts) {
            for (MpesaParser.Item it : MpesaParser.parse(text)) {
                String key = MpesaParser.payeeKey(it.description, it.type);
                if (!key.isEmpty() && learned.has(key)) it.category = learned.optString(key, it.category);
                int code = Sender.create(c, it.id, Sender.txFields(it.id, it.description, it.amount, it.type, it.category, it.date));
                if (code == -1) { error = "No internet. Try again when you're online."; return; }
                if (code == 200) added++;
                if (it.fee > 0 && (code == 200 || code == 409)) {
                    int fc = Sender.create(c, it.id + "-fee", Sender.txFields(it.id + "-fee", (it.id.startsWith("loop-") ? "Loop fee (" : "M-Pesa fee (") + (it.code == null ? "SMS" : it.code) + ")", it.fee, "expense", "Fees & Charges", it.date));
                    if (fc == 200) added++;
                }
            }
            points.addAll(MpesaParser.parseBalances(text));
            for (MpesaParser.Transfer t : MpesaParser.parseTransfers(text)) {
                MpesaParser.Transfer old = newest.get(t.account);
                if (old == null || t.asOf.compareTo(old.asOf) >= 0) newest.put(t.account, t);
            }
            done++;
        }
        int lc = Sender.saveLedger(c, points);
        if (lc == -1) { error = "No internet. Try again when you're online."; return; }
        if (lc == 403 || lc == 400) { error = "Balance check couldn't be saved. Update the Firestore rules first (firebase deploy --only firestore:rules)."; return; }
        MpesaParser.Transfer last = null;
        for (MpesaParser.Transfer t : points) if (last == null || t.asOf.compareTo(last.asOf) >= 0) last = t;
        for (MpesaParser.Transfer t : newest.values()) Sender.saveSavings(c, t);   // saved only if newer than what is already there
        if (last != null) Sender.saveSavings(c, last);
        finished = true;
    }
}
