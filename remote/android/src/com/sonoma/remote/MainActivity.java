package com.sonoma.remote;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.provider.Settings;
import android.speech.RecognitionService;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    static final String TV_IP = "192.168.1.50";
    static final String TV_MAC = "00:00:00:00:00:00";
    static final String URL = "http://" + TV_IP + "/?app=1";
    static final int REQ_MIC = 7;

    WebView web;
    SpeechRecognizer sr;
    ComponentName srComp;
    final Handler ui = new Handler(Looper.getMainLooper());
    boolean pendingStart = false;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(Color.parseColor("#171512"));
        getWindow().setNavigationBarColor(Color.parseColor("#171512"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#171512"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " SonomaRemoteApp/1");
        web.addJavascriptInterface(new Bridge(), "SonomaApp");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline();
            }
            @Override
            public void onPageFinished(WebView v, String url) { ui.removeCallbacks(loadTimeout); }
        });
        setContentView(web);
        showOffline();
    }

    final Runnable loadTimeout = new Runnable() { public void run() { if (web.getProgress() < 100) showOffline(); } };

    void showOffline() { ui.removeCallbacks(loadTimeout); web.stopLoading(); web.loadUrl("file:///android_asset/offline.html"); }

    void loadRemote() { ui.removeCallbacks(loadTimeout); web.loadUrl(URL); ui.postDelayed(loadTimeout, 6000); }

    static boolean tvUp(int ms) {
        Socket s = new Socket();
        try { s.connect(new InetSocketAddress(TV_IP, 80), ms); return true; }
        catch (Exception e) { return false; }
        finally { try { s.close(); } catch (Exception ignored) {} }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null && web.getUrl() != null && web.getUrl().startsWith("file:")) web.reload();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (sr != null) sr.destroy();
        super.onDestroy();
    }

    void js(final String type, final String text) {
        ui.post(new Runnable() {
            public void run() {
                web.evaluateJavascript("window.__appVoice && window.__appVoice(" + JSONObject.quote(type) + "," + JSONObject.quote(text == null ? "" : text) + ")", null);
            }
        });
    }

    void startListening() {
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingStart = true;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        ComponentName rec = pickRecognizer();
        if (rec == null) { js("error", "Máy chưa có bộ nhận giọng nói dùng được (cần app Google)"); js("end", ""); return; }
        if (sr != null && !rec.equals(srComp)) { try { sr.destroy(); } catch (Exception e) {} sr = null; }
        if (sr == null) {
            sr = SpeechRecognizer.createSpeechRecognizer(this, rec);
            srComp = rec;
            sr.setRecognitionListener(new RecognitionListener() {
                public void onReadyForSpeech(Bundle p) { js("start", ""); }
                public void onBeginningOfSpeech() {}
                public void onRmsChanged(float v) {}
                public void onBufferReceived(byte[] buf) {}
                public void onEndOfSpeech() {}
                public void onError(int e) { js("error", String.valueOf(e)); js("end", ""); }
                public void onResults(Bundle r) { js("final", first(r)); js("end", ""); }
                public void onPartialResults(Bundle r) { String t = first(r); if (t.length() > 0) js("partial", t); }
                public void onEvent(int t, Bundle p) {}
            });
        }
        Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "vi-VN");
        it.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        it.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        it.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        try {
            sr.startListening(it);
        } catch (RuntimeException e) {
            try { sr.destroy(); } catch (Exception x) {}
            sr = null; srComp = null;
            js("error", "Bộ nhận giọng nói từ chối: " + rec.getPackageName()); js("end", "");
        }
    }

    ComponentName pickRecognizer() {
        List<ResolveInfo> l = getPackageManager().queryIntentServices(new Intent(RecognitionService.SERVICE_INTERFACE), 0);
        ComponentName google = null, def = null, any = null;
        String defStr = null;
        try { defStr = Settings.Secure.getString(getContentResolver(), "voice_recognition_service"); } catch (Exception e) {}
        for (ResolveInfo r : l) {
            ServiceInfo s = r.serviceInfo;
            if (s == null || !s.exported) continue;
            if (s.permission != null && checkSelfPermission(s.permission) != PackageManager.PERMISSION_GRANTED) continue;
            ComponentName c = new ComponentName(s.packageName, s.name);
            if (s.packageName.startsWith("com.google.android.")) { if (google == null || s.packageName.equals("com.google.android.googlequicksearchbox")) google = c; }
            if (defStr != null && c.flattenToString().equals(ComponentName.unflattenFromString(defStr) == null ? "" : ComponentName.unflattenFromString(defStr).flattenToString())) def = c;
            if (any == null) any = c;
        }
        return google != null ? google : def != null ? def : any;
    }

    static String first(Bundle r) {
        ArrayList<String> l = r == null ? null : r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return (l == null || l.isEmpty() || l.get(0) == null) ? "" : l.get(0);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == REQ_MIC) {
            if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) {
                if (pendingStart) { pendingStart = false; js("info", "Đã cho phép mic, giữ nút để nói"); }
            } else { pendingStart = false; js("error", "Chưa cho phép micrô"); js("end", ""); }
        }
    }

    void sendWol() {
        new Thread(new Runnable() {
            public void run() {
                WifiManager.MulticastLock lock = null;
                try {
                    WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                    if (wm != null) { lock = wm.createMulticastLock("wol"); lock.acquire(); }
                    String[] hex = TV_MAC.split(":");
                    byte[] mac = new byte[6];
                    for (int i = 0; i < 6; i++) mac[i] = (byte) Integer.parseInt(hex[i], 16);
                    byte[] p = new byte[6 + 16 * 6];
                    for (int i = 0; i < 6; i++) p[i] = (byte) 0xff;
                    for (int i = 6; i < p.length; i += 6) System.arraycopy(mac, 0, p, i, 6);
                    DatagramSocket sock = new DatagramSocket();
                    sock.setBroadcast(true);
                    String[] targets = {"255.255.255.255", "192.168.1.255", TV_IP};
                    for (int k = 0; k < 4; k++) {
                        for (String t : targets) {
                            for (int port : new int[]{9, 7}) {
                                try { sock.send(new DatagramPacket(p, p.length, InetAddress.getByName(t), port)); } catch (Exception ignored) {}
                            }
                        }
                        Thread.sleep(250);
                    }
                    sock.close();
                } catch (Exception e) {
                } finally {
                    if (lock != null) try { lock.release(); } catch (Exception ignored) {}
                }
            }
        }).start();
    }

    class Bridge {
        @JavascriptInterface public boolean isApp() { return true; }
        @JavascriptInterface public void startVoice() { ui.post(new Runnable() { public void run() { startListening(); } }); }
        @JavascriptInterface public void stopVoice() { ui.post(new Runnable() { public void run() { if (sr != null) sr.stopListening(); } }); }
        @JavascriptInterface public void cancelVoice() { ui.post(new Runnable() { public void run() { if (sr != null) sr.cancel(); } }); }
        @JavascriptInterface public void wakeTv() { sendWol(); }
        @JavascriptInterface public void reload() { ui.post(new Runnable() { public void run() { loadRemote(); } }); }
        @JavascriptInterface public boolean tvUp() { return MainActivity.tvUp(1500); }
        @JavascriptInterface public void vibrate(int ms) {
            try {
                android.os.Vibrator v = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null) v.vibrate(ms);
            } catch (Exception ignored) {}
        }
    }
}
