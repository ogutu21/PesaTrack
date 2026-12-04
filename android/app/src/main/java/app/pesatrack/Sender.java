package app.pesatrack;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

// Handles M-Pesa SMS. When PesaTrack has handed this app your sign-in, each message is read here and saved straight to
// your transactions (no need to open the app). Otherwise it goes to the private inbox, as before.
// Messages that can't be handled yet (no signal) wait in a small queue and are retried.
final class Sender {
    private static final String PREFS = "pesatrack";
    private static final int MAX_QUEUE = 50;
    private static final String PROJECT = "pesatrack-92632";   // fixed: a web page can never point this app at another project
    private Sender() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    // ---------- settings handed over by the PesaTrack page ----------
    // Values come from the web page, so they are checked before they are kept.
    static void saveConfig(Context c, String uid, String apiKey, String secret, String project) {
        if (uid == null || !uid.matches("[A-Za-z0-9]{10,64}")) return;
        if (apiKey == null || !apiKey.matches("AIza[0-9A-Za-z_-]{30,50}")) return;
        if (secret == null || !secret.matches("[0-9a-f]{32,64}")) return;
        prefs(c).edit().putString("uid", uid).putString("key", apiKey).putString("secret", secret).apply();
    }

    static void saveAuth(Context c, String refreshToken) {
        if (refreshToken == null || refreshToken.length() > 4096 || !refreshToken.matches("[A-Za-z0-9._~+/=-]{20,}")) return;
        String old = prefs(c).getString("refresh", null);
        if (refreshToken.equals(old)) return;
        prefs(c).edit().putString("refresh", refreshToken).remove("idtoken").remove("idexp").apply();
    }

    static void clearConfig(Context c) {
        prefs(c).edit().remove("uid").remove("key").remove("secret").remove("refresh").remove("idtoken").remove("idexp").remove("queue").apply();
    }

    static boolean configured(Context c) {
        SharedPreferences p = prefs(c);
        return p.getString("uid", null) != null && p.getString("secret", null) != null;
    }

    static boolean hasAuth(Context c) { return prefs(c).getString("refresh", null) != null; }

    // what the "Automatic M-Pesa capture" screen shows: when the last message arrived and what happened to it
    static void noteSms(Context c) { prefs(c).edit().putLong("last_sms", System.currentTimeMillis()).putString("last_result", "received").apply(); }
    static void note(Context c, String result) { prefs(c).edit().putString("last_result", result).apply(); }
    static long lastSms(Context c) { return prefs(c).getLong("last_sms", 0); }
    static String lastResult(Context c) { return prefs(c).getString("last_result", ""); }

    // ---------- queue ----------
    static synchronized void enqueue(Context c, String text) {
        if (!configured(c)) return;   // automatic capture is off: drop it, nothing is stored
        try {
            JSONArray q = new JSONArray(prefs(c).getString("queue", "[]"));
            q.put(text);
            JSONArray trimmed = new JSONArray();
            for (int i = Math.max(0, q.length() - MAX_QUEUE); i < q.length(); i++) trimmed.put(q.get(i));
            prefs(c).edit().putString("queue", trimmed.toString()).apply();
        } catch (Exception ignored) {}
    }

    static boolean hasQueue(Context c) {
        try { return new JSONArray(prefs(c).getString("queue", "[]")).length() > 0; } catch (Exception e) { return false; }
    }

    // true the first time it is called for this key: stops a second notification when a waiting message is finally sent
    private static boolean firstTime(Context c, String key) {
        SharedPreferences p = prefs(c);
        java.util.Set<String> seen = new java.util.HashSet<>(p.getStringSet("notified", new java.util.HashSet<String>()));
        if (seen.contains(key)) return false;
        if (seen.size() > 300) seen.clear();
        seen.add(key);
        p.edit().putStringSet("notified", seen).apply();
        return true;
    }

    static synchronized void flush(Context c) {
        if (!configured(c)) return;
        try {
            JSONArray q = new JSONArray(prefs(c).getString("queue", "[]"));
            JSONArray keep = new JSONArray();
            for (int i = 0; i < q.length(); i++) {
                String text = q.getString(i);
                if (!handle(c, text)) keep.put(text);
            }
            prefs(c).edit().putString("queue", keep.toString()).apply();
            if (keep.length() > 0) RetryJobService.schedule(c);   // wake up when the internet is back
        } catch (Exception ignored) {}
    }

    // true = finished with this message, false = try again later
    private static boolean handle(Context c, String text) {
        android.util.Log.i("PesaTrack", "handle: signedInForDirectSave=" + hasAuth(c) + ", items=" + MpesaParser.parse(text).size() + ", transfers=" + MpesaParser.parseTransfers(text).size());
        if (hasAuth(c)) {
            List<MpesaParser.Item> items = MpesaParser.parse(text);
            List<MpesaParser.Transfer> transfers = MpesaParser.parseTransfers(text);
            if (items.isEmpty() && transfers.isEmpty() && MpesaParser.parseBalances(text).isEmpty()) { note(c, "nothing to add from that message"); return true; }   // not a message we understand (Fuliza notice, reversal, other text)
            boolean allDone = true;
            for (MpesaParser.Transfer tr : transfers) {
                int sc = saveSavings(c, tr);
                if ((sc == 200 && lastSavingsChanged || sc == -1) && firstTime(c, "sv" + tr.code)) Notifier.savings(c, tr, sc == -1);
                if (sc != 200 && sc != 400) allDone = false;
            }
            for (MpesaParser.Transfer bal : MpesaParser.parseBalances(text)) {
                int bc = saveSavings(c, bal);   // your M-Pesa balance: no notification; only a lost connection is worth retrying
                if (bc == -1 || bc >= 500) allDone = false;
            }
            int lc = saveLedger(c, MpesaParser.parseBalances(text));   // one entry per message for the month-by-month balance check
            if (lc == -1 || lc >= 500) allDone = false;
            JSONObject learned = items.isEmpty() ? new JSONObject() : payeeMap(c);   // categories you chose before for the same payee
            for (MpesaParser.Item it : items) {
                String key = MpesaParser.payeeKey(it.description, it.type);
                if (!key.isEmpty() && learned.has(key)) it.category = learned.optString(key, it.category);
                int code = create(c, it.id, txFields(it.id, it.description, it.amount, it.type, it.category, it.date));
                android.util.Log.i("PesaTrack", "save result=" + code + " (-1 means no connection)");
                if (!"fuliza-fee".equals(it.kind) && (code == 200 || code == -1) && firstTime(c, it.id)) Notifier.captured(c, it, code == -1);   // a Fuliza fee gets the Fuliza notification instead   // offline: told right away, saved when the internet is back
                if (code != 200 && code != 409 && code != 400) { allDone = false; continue; }   // 409 = already added, 400 = can't be saved; both are finished
                if (it.fee > 0 && (code == 200 || code == 409)) {
                    int fc = create(c, it.id + "-fee", txFields(it.id + "-fee", (it.id.startsWith("loop-") ? "Loop fee (" : "M-Pesa fee (") + (it.code == null ? "SMS" : it.code) + ")", it.fee, "expense", "Fees & Charges", it.date));
                    if (fc != 200 && fc != 409 && fc != 400) allDone = false;
                }
            }
            note(c, allDone ? "saved to your account" : "waiting for internet");
            if (allDone) return true;
            if (hasAuth(c)) return false;       // network or temporary problem: retry later
            // the saved sign-in stopped working: fall through to the inbox
        }
        int code = postInbox(c, text);
        android.util.Log.i("PesaTrack", "inbox result=" + code);
        note(c, code == 200 ? "sent to your inbox, it appears when you open the app" : code == 400 ? "couldn't be read" : "couldn't send, will retry");
        return code == 200 || code == 400;
    }

    // ---------- payee memory ----------
    // users/{uid}/settings/payees holds { map: { "out naivas": "Groceries", ... } }, kept up to date by the website.
    // Returns the latest copy, or the last one saved on the phone when offline.
    static JSONObject payeeMap(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject cached = new JSONObject();
        try { cached = new JSONObject(p.getString("payees", "{}")); } catch (Exception ignored) {}
        String project = PROJECT;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return cached;
            try {
                HttpURLConnection g = (HttpURLConnection) new URL("https://firestore.googleapis.com/v1/projects/" + project
                        + "/databases/(default)/documents/users/" + p.getString("uid", "") + "/settings/payees").openConnection();
                g.setConnectTimeout(10000); g.setReadTimeout(10000);
                g.setRequestProperty("Authorization", "Bearer " + token);
                g.setRequestProperty("Referer", "https://" + project + ".web.app/");
                int gc = g.getResponseCode();
                if (gc == 401 && attempt == 0) { g.disconnect(); continue; }
                if (gc == 200) {
                    JSONObject fields = new JSONObject(read(g.getInputStream())).optJSONObject("fields");
                    g.disconnect();
                    JSONObject out = new JSONObject();
                    JSONObject m = fields == null ? null : fields.optJSONObject("map");
                    JSONObject mf = m == null || m.optJSONObject("mapValue") == null ? null : m.getJSONObject("mapValue").optJSONObject("fields");
                    if (mf != null) {
                        java.util.Iterator<String> keys = mf.keys();
                        while (keys.hasNext()) { String k = keys.next(); String v = mf.getJSONObject(k).optString("stringValue", ""); if (!v.isEmpty()) out.put(k, v); }
                    }
                    p.edit().putString("payees", out.toString()).apply();
                    return out;
                }
                g.disconnect();
                if (gc == 404) { p.edit().putString("payees", "{}").apply(); return new JSONObject(); }
                return cached;
            } catch (Exception e) { return cached; }
        }
        return cached;
    }

    // ---------- monthly summary ----------
    static boolean signedIn(Context c) { return hasAuth(c); }

    // All of your transactions dated from `start` (inclusive) to `end` (exclusive), as Firestore's JSON answer; null when it couldn't be fetched.
    static String queryMonth(Context c, String start, String end) {
        SharedPreferences p = prefs(c);
        String project = PROJECT;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return null;
            try {
                String q = "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"transactions\"}],\"where\":{\"compositeFilter\":{\"op\":\"AND\",\"filters\":["
                        + "{\"fieldFilter\":{\"field\":{\"fieldPath\":\"date\"},\"op\":\"GREATER_THAN_OR_EQUAL\",\"value\":{\"stringValue\":\"" + start + "\"}}},"
                        + "{\"fieldFilter\":{\"field\":{\"fieldPath\":\"date\"},\"op\":\"LESS_THAN\",\"value\":{\"stringValue\":\"" + end + "\"}}}]}},\"limit\":5000}}";
                URL url = new URL("https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents/users/" + p.getString("uid", "") + ":runQuery");
                HttpURLConnection h = open(url, "application/json; charset=utf-8", project);
                h.setRequestProperty("Authorization", "Bearer " + token);
                try (OutputStream o = h.getOutputStream()) { o.write(q.getBytes(StandardCharsets.UTF_8)); }
                int code = h.getResponseCode();
                if (code == 401 && attempt == 0) { h.disconnect(); continue; }
                if (code != 200) { h.disconnect(); return null; }
                String body = read(h.getInputStream());
                h.disconnect();
                return body;
            } catch (Exception e) { return null; }
        }
        return null;
    }

    // ---------- savings balances (M-Shwari, KCB M-PESA) ----------
    private static boolean lastSavingsChanged;

    // Saves users/{uid}/savings/{account} unless a newer message already set it. Returns 200 when finished, else a failure code (-1 = offline).
    static int saveSavings(Context c, MpesaParser.Transfer t) {
        lastSavingsChanged = false;
        SharedPreferences p = prefs(c);
        String project = PROJECT;
        String docPath = "projects/" + project + "/databases/(default)/documents/users/" + p.getString("uid", "") + "/savings/" + t.account;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return -1;
            try {
                // is there already a newer balance?
                HttpURLConnection g = (HttpURLConnection) new URL("https://firestore.googleapis.com/v1/" + docPath).openConnection();
                g.setConnectTimeout(15000); g.setReadTimeout(15000);
                g.setRequestProperty("Authorization", "Bearer " + token);
                g.setRequestProperty("Referer", "https://" + project + ".web.app/");
                int gc = g.getResponseCode();
                if (gc == 401 && attempt == 0) { g.disconnect(); continue; }
                if (gc == 200) {
                    String existing = new JSONObject(read(g.getInputStream())).getJSONObject("fields").getJSONObject("asOf").getString("stringValue");
                    g.disconnect();
                    if (existing.compareTo(t.asOf) > 0) return 200;   // a later message already updated it
                } else {
                    g.disconnect();
                    if (gc != 404) return gc;
                }
                SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                f.setTimeZone(TimeZone.getTimeZone("UTC"));
                JSONObject fields = new JSONObject()
                        .put("balance", new JSONObject().put("doubleValue", t.balance))
                        .put("asOf", sv(t.asOf))
                        .put("lastAmount", new JSONObject().put("doubleValue", t.amount))
                        .put("lastDir", sv(t.dir)).put("lastDate", sv(t.date))
                        .put("updatedAt", sv(f.format(new Date())));
                if (t.due != null) fields.put("due", sv(t.due));
                if (t.limit != null) fields.put("limit", new JSONObject().put("doubleValue", t.limit.doubleValue()));
                JSONObject write = new JSONObject().put("update", new JSONObject().put("name", docPath).put("fields", fields));
                String body = new JSONObject().put("writes", new JSONArray().put(write)).toString();
                int code = send("https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents:commit", body, "Bearer " + token, project);
                if (code == 401 && attempt == 0) continue;
                if (code == 200) lastSavingsChanged = true;
                return code;
            } catch (Exception e) { return -1; }
        }
        return -1;
    }

    // ---------- balance check: users/{uid}/ledger/{YYYY-MM}.points.{CODE} = "at|balance|change|kind" (same as pointString() in public/ledger-core.js) ----------
    private static String num(double v) { return new java.math.BigDecimal(v).setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString(); }

    static String pointString(MpesaParser.Transfer b) {
        double delta = b.dir.equals("in") ? b.amount : -(b.amount + b.fee);
        return b.asOf + "|" + num(b.balance) + "|" + num(delta) + "|" + ("t".equals(b.kind) ? "t" : "x");
    }

    // Returns 200 when saved (or nothing to save), 403/400 when it can't be (e.g. rules not updated yet: not worth retrying), -1 when offline.
    static int saveLedger(Context c, List<MpesaParser.Transfer> pts) {
        if (pts == null || pts.isEmpty()) return 200;
        java.util.Map<String, List<MpesaParser.Transfer>> byMonth = new java.util.LinkedHashMap<>();
        for (MpesaParser.Transfer t : pts) {
            if (t.code == null || !t.code.matches("[A-Za-z0-9]{6,20}") || t.asOf == null || t.asOf.length() < 7) continue;
            List<MpesaParser.Transfer> l = byMonth.get(t.asOf.substring(0, 7));
            if (l == null) { l = new java.util.ArrayList<>(); byMonth.put(t.asOf.substring(0, 7), l); }
            l.add(t);
        }
        int result = 200;
        for (java.util.Map.Entry<String, List<MpesaParser.Transfer>> e : byMonth.entrySet()) {
            List<MpesaParser.Transfer> l = e.getValue();
            for (int from = 0; from < l.size(); from += 150) {   // a few hundred messages per request at most
                int code = commitLedger(c, e.getKey(), l.subList(from, Math.min(l.size(), from + 150)));
                if (code == -1) return -1;
                if (code != 200) result = code;
            }
        }
        return result;
    }

    private static int commitLedger(Context c, String month, List<MpesaParser.Transfer> pts) {
        SharedPreferences p = prefs(c);
        String project = PROJECT;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return -1;
            try {
                SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                f.setTimeZone(TimeZone.getTimeZone("UTC"));
                JSONObject entries = new JSONObject();
                JSONArray mask = new JSONArray();
                for (MpesaParser.Transfer t : pts) { entries.put(t.code, sv(pointString(t))); mask.put("points.`" + t.code + "`"); }
                mask.put("updatedAt");
                JSONObject fields = new JSONObject()
                        .put("points", new JSONObject().put("mapValue", new JSONObject().put("fields", entries)))
                        .put("updatedAt", sv(f.format(new Date())));
                String docPath = "projects/" + project + "/databases/(default)/documents/users/" + p.getString("uid", "") + "/ledger/" + month;
                JSONObject write = new JSONObject().put("update", new JSONObject().put("name", docPath).put("fields", fields)).put("updateMask", new JSONObject().put("fieldPaths", mask));
                String body = new JSONObject().put("writes", new JSONArray().put(write)).toString();
                int code = send("https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents:commit", body, "Bearer " + token, project);
                if (code == 401 && attempt == 0) continue;
                return code;
            } catch (Exception e) { return -1; }
        }
        return -1;
    }

    // ---------- direct write to the user's transactions ----------
    static JSONObject txFields(String id, String description, double amount, String type, String category, String date) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            JSONObject fields = new JSONObject()
                    .put("id", sv(id)).put("description", sv(description))
                    .put("amount", new JSONObject().put("doubleValue", amount))
                    .put("type", sv(type)).put("category", sv(category)).put("date", sv(date))
                    .put("createdAt", sv(f.format(new Date())));
            return new JSONObject().put("fields", fields);
        } catch (Exception e) { return null; }
    }

    private static JSONObject sv(String s) throws Exception { return new JSONObject().put("stringValue", s); }

    // creates users/{uid}/transactions/{docId}; never overwrites. Returns the HTTP status, or -1 when it could not be sent.
    static int create(Context c, String docId, JSONObject body) {
        if (body == null) return 400;
        SharedPreferences p = prefs(c);
        String project = PROJECT;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return -1;
            try {
                String url = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents/users/"
                        + p.getString("uid", "") + "/transactions?documentId=" + URLEncoder.encode(docId, "UTF-8");
                int code = send(url, body.toString(), "Bearer " + token, project);
                if (code == 401 && attempt == 0) continue;   // token went stale, get a new one and retry once
                return code;
            } catch (Exception e) { return -1; }
        }
        return -1;
    }

    // Ids of every transaction already saved (one request), so a scan only sends what is missing. null when it couldn't be fetched.
    static java.util.Set<String> existingTxIds(Context c) {
        SharedPreferences p = prefs(c);
        String project = PROJECT;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return null;
            try {
                String q = "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"transactions\"}],\"select\":{\"fields\":[{\"fieldPath\":\"__name__\"}]}}}";
                URL url = new URL("https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents/users/" + p.getString("uid", "") + ":runQuery");
                HttpURLConnection h = open(url, "application/json; charset=utf-8", project);
                h.setRequestProperty("Authorization", "Bearer " + token);
                try (OutputStream o = h.getOutputStream()) { o.write(q.getBytes(StandardCharsets.UTF_8)); }
                int code = h.getResponseCode();
                if (code == 401 && attempt == 0) { h.disconnect(); continue; }
                if (code != 200) { h.disconnect(); return null; }
                JSONArray rows = new JSONArray(read(h.getInputStream()));
                h.disconnect();
                java.util.Set<String> ids = new java.util.HashSet<>();
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject d = rows.getJSONObject(i).optJSONObject("document");
                    if (d == null) continue;
                    String n = d.optString("name", "");
                    ids.add(n.substring(n.lastIndexOf('/') + 1));
                }
                return ids;
            } catch (Exception e) { return null; }
        }
        return null;
    }

    // Creates many transactions in one request (all or nothing; each must be new). `ids` and `bodies` line up. Returns the HTTP status, or -1 when it could not be sent.
    static int createMany(Context c, List<String> ids, List<JSONObject> bodies) {
        if (ids.isEmpty()) return 200;
        SharedPreferences p = prefs(c);
        String project = PROJECT;
        for (int attempt = 0; attempt < 2; attempt++) {
            String token = token(c, attempt == 1);
            if (token == null) return -1;
            try {
                String base = "projects/" + project + "/databases/(default)/documents/users/" + p.getString("uid", "") + "/transactions/";
                JSONArray writes = new JSONArray();
                for (int i = 0; i < ids.size(); i++) {
                    JSONObject u = new JSONObject(bodies.get(i).toString()).put("name", base + ids.get(i));
                    writes.put(new JSONObject().put("update", u).put("currentDocument", new JSONObject().put("exists", false)));
                }
                int code = send("https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents:commit", new JSONObject().put("writes", writes).toString(), "Bearer " + token, project);
                if (code == 401 && attempt == 0) continue;
                return code;
            } catch (Exception e) { return -1; }
        }
        return -1;
    }

    // a current sign-in token, or null (offline, or the saved sign-in no longer works and was dropped)
    private static String token(Context c, boolean force) {
        SharedPreferences p = prefs(c);
        String cached = p.getString("idtoken", null);
        if (!force && cached != null && System.currentTimeMillis() < p.getLong("idexp", 0) - 60000) return cached;
        String refresh = p.getString("refresh", null);
        if (refresh == null) return null;
        try {
            String project = PROJECT;
            URL url = new URL("https://securetoken.googleapis.com/v1/token?key=" + URLEncoder.encode(p.getString("key", ""), "UTF-8"));
            byte[] form = ("grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refresh, "UTF-8")).getBytes(StandardCharsets.UTF_8);
            HttpURLConnection h = open(url, "application/x-www-form-urlencoded", project);
            try (OutputStream o = h.getOutputStream()) { o.write(form); }
            int code = h.getResponseCode();
            if (code == 200) {
                JSONObject j = new JSONObject(read(h.getInputStream()));
                h.disconnect();
                String id = j.getString("id_token");
                long ttl = Long.parseLong(j.optString("expires_in", "3600"));
                p.edit().putString("idtoken", id).putLong("idexp", System.currentTimeMillis() + ttl * 1000)
                        .putString("refresh", j.optString("refresh_token", refresh)).apply();
                return id;
            }
            h.disconnect();
            if (code == 400 || code == 401) p.edit().remove("refresh").remove("idtoken").remove("idexp").apply();   // revoked or invalid
        } catch (Exception ignored) {}
        return null;
    }

    // ---------- fallback: the private inbox (needs no sign-in) ----------
    private static int postInbox(Context c, String text) {
        SharedPreferences p = prefs(c);
        try {
            String project = PROJECT;
            String url = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents/users/"
                    + p.getString("uid", "") + "/inbox?key=" + URLEncoder.encode(p.getString("key", ""), "UTF-8");
            JSONObject fields = new JSONObject().put("text", sv(text)).put("secret", sv(p.getString("secret", "")));
            return send(url, new JSONObject().put("fields", fields).toString(), null, project);
        } catch (Exception e) { return -1; }
    }

    // ---------- http ----------
    private static HttpURLConnection open(URL url, String contentType, String project) throws Exception {
        HttpURLConnection h = (HttpURLConnection) url.openConnection();
        h.setRequestMethod("POST");
        h.setConnectTimeout(15000);
        h.setReadTimeout(15000);
        h.setDoOutput(true);
        h.setRequestProperty("Content-Type", contentType);
        h.setRequestProperty("Referer", "https://" + project + ".web.app/");   // needed if the API key is restricted by website
        return h;
    }

    private static int send(String url, String json, String authorization, String project) throws Exception {
        HttpURLConnection h = open(new URL(url), "application/json; charset=utf-8", project);
        if (authorization != null) h.setRequestProperty("Authorization", authorization);
        try (OutputStream o = h.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
        int code = h.getResponseCode();
        h.disconnect();
        return code;
    }

    private static String read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096]; int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toString("UTF-8");
    }
}
