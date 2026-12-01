package app.pesatrack;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import org.json.JSONObject;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

// PesaTrack in its own app window, plus the link that lets the page hand this app your inbox key.
public class MainActivity extends Activity {
    private static final String HOME = "https://pesatrack-92632.web.app/";
    private WebView web;
    private android.webkit.ValueCallback<Uri[]> chooser;   // the file picker the page asked for
    private volatile boolean trusted = false;   // true only while one of our own pages is showing

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // sign-in and the offline cache live here
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebView.setWebContentsDebuggingEnabled(false);
        web.addJavascriptInterface(new Bridge(), "PesaTrackApp");   // only pages from the allowed hosts below can ever be loaded
        web.setWebChromeClient(new android.webkit.WebChromeClient() {   // "Choose file" buttons (statement import, restore backup)
            @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (!trusted) { cb.onReceiveValue(null); return true; }
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                try { startActivityForResult(p.createIntent(), 77); }
                catch (Exception e) { chooser = null; cb.onReceiveValue(null); }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                trusted = isOurs(Uri.parse(url));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (isOurs(u)) return false;
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (scheme.equals("https") || scheme.equals("http")) {   // other websites open in the browser; nothing else is opened
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                }
                return true;
            }
        });
        if (state != null) web.restoreState(state); else web.loadUrl(HOME);
        if (Build.VERSION.SDK_INT >= 23) {
            java.util.ArrayList<String> need = new java.util.ArrayList<>();
            if (checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECEIVE_SMS);
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) need.add("android.permission.POST_NOTIFICATIONS");
            if (!need.isEmpty()) requestPermissions(need.toArray(new String[0]), 1);
        }
        SummaryJobService.schedule(this);   // checks once a day whether last month's summary is due
        if (getIntent().getBooleanExtra("summary_test", false)) new Thread(() -> MonthSummary.run(getApplicationContext(), true)).start();   // for testing: adb ... --ez summary_test true
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == 77) {
            if (chooser != null) chooser.onReceiveValue(android.webkit.WebChromeClient.FileChooserParams.parseResult(res, data));
            chooser = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    private static boolean isOurs(Uri u) {
        String host = u.getHost() == null ? "" : u.getHost();
        return "https".equals(u.getScheme()) && (host.equals("pesatrack-92632.web.app") || host.equals("pesatrack-92632.firebaseapp.com"));
    }

    @Override protected void onResume() {
        super.onResume();
        new Thread(() -> Sender.flush(getApplicationContext())).start();   // send anything that was waiting for a connection
        tellPage();   // back from phone settings: refresh the capture checklist
    }

    // ---------- capture checklist helpers ----------
    private void openSettingsScreen(boolean battery) {
        try {
            if (battery) {
                try { startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); return; }
                catch (Exception e) { startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); return; }
            }
            startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) {}
    }

    private void tellPage() { if (web != null) web.post(() -> web.evaluateJavascript("window.dispatchEvent(new Event('pesatrack-status'))", null)); }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) { super.onRequestPermissionsResult(req, perms, res); tellPage(); }

    // ---------- fingerprint / face unlock for the app lock ----------
    private void reply(final String id, final boolean ok) {
        final String js = "(function(){var m=window.__pesaBio,f=m&&m[\"" + id + "\"];if(f){delete m[\"" + id + "\"];f(" + ok + ");}})()";
        web.post(() -> web.evaluateJavascript(js, null));
    }

    private void promptBiometric(final String id) {
        if (Build.VERSION.SDK_INT < 28) { reply(id, false); return; }
        try {
            android.hardware.biometrics.BiometricPrompt prompt = new android.hardware.biometrics.BiometricPrompt.Builder(this)
                    .setTitle("Unlock PesaTrack")
                    .setNegativeButton("Use PIN", getMainExecutor(), (d, w) -> reply(id, false))
                    .build();
            prompt.authenticate(new android.os.CancellationSignal(), getMainExecutor(),
                    new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
                        @Override public void onAuthenticationSucceeded(android.hardware.biometrics.BiometricPrompt.AuthenticationResult r) { reply(id, true); }
                        @Override public void onAuthenticationError(int code, CharSequence msg) { reply(id, false); }
                    });
        } catch (Exception e) { reply(id, false); }
    }

    // ---------- Google sign-in with the phone's own account sheet ----------
    private void replyGoogle(final String id, String token, String error) {
        try {
            JSONObject o = new JSONObject().put("token", token == null ? JSONObject.NULL : token).put("error", error == null ? JSONObject.NULL : error);
            final String js = "(function(){var m=window.__pesaGoogle,f=m&&m[\"" + id + "\"];if(f){delete m[\"" + id + "\"];f(" + o + ");}})()";
            web.post(() -> web.evaluateJavascript(js, null));
        } catch (Exception ignored) {}
    }

    private void startGoogleSignIn(final String webClientId, final String id) {
        try {
            CredentialManager manager = CredentialManager.create(this);
            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(new GetSignInWithGoogleOption.Builder(webClientId).build()).build();
            manager.getCredentialAsync(this, request, new CancellationSignal(), command -> runOnUiThread(command),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override public void onResult(GetCredentialResponse result) {
                            try {
                                Credential c = result.getCredential();
                                if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                                    replyGoogle(id, GoogleIdTokenCredential.createFrom(((CustomCredential) c).getData()).getIdToken(), null);
                                    return;
                                }
                            } catch (Exception ignored) {}
                            replyGoogle(id, null, "failed:unexpected result");
                        }
                        @Override public void onError(GetCredentialException e) {
                            android.util.Log.w("PesaTrack", "Google sign-in error: " + e.getType() + " / " + e.getMessage());
                            replyGoogle(id, null, e instanceof GetCredentialCancellationException ? "cancelled"
                                    : e instanceof NoCredentialException ? "no-account" : "failed:" + e.getType() + " " + e.getMessage());
                        }
                    });
        } catch (Exception e) {
            android.util.Log.w("PesaTrack", "Google sign-in start error", e);
            replyGoogle(id, null, "failed:" + e);
        }
    }

    final class Bridge {
        @JavascriptInterface public void googleSignIn(final String webClientId, final String id) {
            if (!trusted || id == null || !id.matches("[a-z0-9]{1,32}") || webClientId == null || !webClientId.matches("[0-9]+-[A-Za-z0-9_-]+\\.apps\\.googleusercontent\\.com")) return;
            runOnUiThread(() -> startGoogleSignIn(webClientId, id));
        }
        @JavascriptInterface public boolean biometricAvailable() {
            if (!trusted || Build.VERSION.SDK_INT < 29) return false;
            android.hardware.biometrics.BiometricManager bm = getSystemService(android.hardware.biometrics.BiometricManager.class);
            return bm != null && bm.canAuthenticate() == android.hardware.biometrics.BiometricManager.BIOMETRIC_SUCCESS;
        }
        @JavascriptInterface public void authenticate(final String id) {
            if (!trusted || id == null || !id.matches("[a-z0-9]{1,32}")) return;
            runOnUiThread(() -> promptBiometric(id));
        }
        @JavascriptInterface public void saveConfig(String uid, String apiKey, String secret, String project) {
            if (!trusted) return;
            Sender.saveConfig(getApplicationContext(), uid, apiKey, secret, project);
        }
        @JavascriptInterface public void saveAuth(String refreshToken) { if (trusted) Sender.saveAuth(getApplicationContext(), refreshToken); }
        @JavascriptInterface public void clearConfig() { if (trusted) Sender.clearConfig(getApplicationContext()); }
        @JavascriptInterface public int versionCode() {   // lets the website tell whether a newer app exists
            if (!trusted) return 0;
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return (int) (Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            } catch (Exception e) { return 0; }
        }
        @JavascriptInterface public void openUrl(String url) {   // opens the app download in the browser; only Google Drive and our own site
            if (!trusted || url == null || url.length() > 300) return;
            final Uri u = Uri.parse(url);
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(java.util.Locale.ROOT);
            if (!"https".equals(u.getScheme()) || !(host.equals("drive.google.com") || host.equals("drive.usercontent.google.com") || host.equals("docs.google.com") || host.equals("pesatrack-92632.web.app"))) return;
            runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {} });
        }
        @JavascriptInterface public String status() {   // what the "Automatic M-Pesa capture" checklist shows
            if (!trusted) return "{}";
            try {
                android.content.Context c = getApplicationContext();
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(android.content.Context.POWER_SERVICE);
                return new org.json.JSONObject()
                        .put("sms", checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED)
                        .put("notify", Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED)
                        .put("signedIn", Sender.signedIn(c)).put("configured", Sender.configured(c))
                        .put("battery", pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()))
                        .put("lastSms", Sender.lastSms(c)).put("lastResult", Sender.lastResult(c)).toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public void requestSms() {
            if (!trusted) return;
            runOnUiThread(() -> {
                java.util.ArrayList<String> need = new java.util.ArrayList<>();
                if (checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECEIVE_SMS);
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) need.add("android.permission.POST_NOTIFICATIONS");
                if (!need.isEmpty()) requestPermissions(need.toArray(new String[0]), 1);
            });
        }
        // "Scan past messages" (balance check): needs permission to read messages. Returns "permission" (asked: tap again), "started", "busy" or "unavailable".
        @JavascriptInterface public String scanSms() {
            if (!trusted) return "unavailable";
            if (checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[] { Manifest.permission.READ_SMS }, 2));
                return "permission";
            }
            return SmsScan.start(getApplicationContext()) ? "started" : "busy";
        }
        @JavascriptInterface public String scanStatus() { return trusted ? SmsScan.status() : "{}"; }
        @JavascriptInterface public void openAppSettings() { if (trusted) runOnUiThread(() -> openSettingsScreen(false)); }
        @JavascriptInterface public void openBatterySettings() { if (trusted) runOnUiThread(() -> openSettingsScreen(true)); }
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
}
