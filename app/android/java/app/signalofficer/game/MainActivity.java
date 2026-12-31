package app.signalofficer.game;

import android.app.Activity;
import android.content.ContentValues;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.DisplayMetrics;
import android.webkit.JavascriptInterface;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Signal Officer as an app. The game is a web page; this shell shows it full screen in the system web view
 * and hands it its files from inside the app, so it needs no connection and has no browser round it.
 *
 * The page is addressed as https://appassets.androidplatform.net/ (a name kept for exactly this use, which
 * never leads to a real site). Every request the page makes comes through shouldInterceptRequest: one for
 * that name is answered from the app's own files, anything else is refused. The app holds no network
 * permission, so the web view could not reach the internet even if the page asked it to.
 */
public class MainActivity extends Activity {
    private static final String TAG = "SignalOfficer";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final String JS_SLEEP = "(function(){try{var g=window.__G;if(g){g.pause();g.audio.sleep();}}catch(e){}})()";
    private static final String JS_WAKE = "(function(){try{var g=window.__G;if(g)g.audio.wake();}catch(e){}})()";
    private static final String JS_PAUSE = "(function(){try{var g=window.__G;if(g)g.pause();}catch(e){}})()";

    private static long lastGone;
    private static final long LOG_LIMIT = 1500000; // bytes: the log stops growing here
    private File logFile, prevLog;

    /** Adds a line to the diagnostic log kept in the app's own storage. */
    synchronized void note(String line) {
        if (logFile == null || logFile.length() > LOG_LIMIT) return;
        try {
            FileOutputStream out = new FileOutputStream(logFile, true);
            out.write((line + "\n").getBytes("UTF-8"));
            out.close();
        } catch (IOException e) {
            Log.w(TAG, "the log could not be written", e);
        }
    }

    /** Starts a new log for this run; the last run's log is kept beside it, so a crash can still be read. */
    private void openLog() {
        logFile = new File(getFilesDir(), "diag.log");
        prevLog = new File(getFilesDir(), "diag-prev.log");
        if (logFile.exists()) {
            prevLog.delete();
            logFile.renameTo(prevLog);
        }
        String webview = "unknown";
        try {
            PackageInfo p = WebView.getCurrentWebViewPackage();
            if (p != null) webview = p.packageName + " " + p.versionName;
        } catch (RuntimeException e) {
            webview = "unknown (" + e + ")";
        }
        DisplayMetrics m = getResources().getDisplayMetrics();
        note("# Signal Officer diagnostic log");
        note("# app " + appVersion() + "  started " + new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()));
        note("# device " + Build.MANUFACTURER + " " + Build.MODEL + "  Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
        note("# web view " + webview);
        note("# display " + m.widthPixels + "x" + m.heightPixels + " density " + m.density + " refresh " + getWindowManager().getDefaultDisplay().getRefreshRate());
    }

    private String appVersion() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    /** Copies the log (last run, then this run) into the phone's Downloads folder. Returns the file's name, or "". */
    synchronized String exportLog() {
        if (Build.VERSION.SDK_INT < 29) return "";
        String name = "SignalOfficer-log-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".txt";
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return "";
            OutputStream out = getContentResolver().openOutputStream(uri);
            if (out == null) return "";
            if (prevLog.exists()) {
                out.write("##### the run before this one #####\n".getBytes("UTF-8"));
                copy(prevLog, out);
                out.write("\n##### this run #####\n".getBytes("UTF-8"));
            }
            copy(logFile, out);
            out.close();
            return name;
        } catch (Exception e) {
            Log.w(TAG, "the log could not be saved", e);
            note("# export failed: " + e);
            return "";
        }
    }

    private static void copy(File from, OutputStream out) throws IOException {
        FileInputStream in = new FileInputStream(from);
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
    }

    /** What the page may ask of the app: add a line to the log, and save the log to Downloads. Nothing else. */
    public static final class Shell {
        private final MainActivity activity;

        Shell(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void log(String line) {
            if (line != null && line.length() < 4000) activity.note(line);
        }

        @JavascriptInterface
        public String exportLog() {
            return activity.exportLog();
        }
    }
    private WebView web;
    private long lastBack;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        openLog();

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 8, 6));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        // holding a finger down is how a dash is keyed: it must never count as a long press
        web.setLongClickable(false);
        web.setHapticFeedbackEnabled(false);
        web.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                return true;
            }
        });
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);

        web.setWebViewClient(new Files(this, getAssets()));
        web.addJavascriptInterface(new Shell(this), "Shell");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                String src = m.sourceId() == null ? "" : m.sourceId().substring(m.sourceId().lastIndexOf('/') + 1);
                note("# console " + m.messageLevel() + ": " + m.message() + " (" + src + ":" + m.lineNumber() + ")");
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(ORIGIN + "/index.html");
        web.requestFocus();
        immersive();
    }

    /** Status and navigation bars stay away; a swipe from an edge shows them for a moment. */
    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        note("# focus " + hasFocus);
        if (hasFocus) immersive(); else web.evaluateJavascript(JS_PAUSE, null);
    }

    @Override
    protected void onPause() {
        note("# app paused");
        web.evaluateJavascript(JS_SLEEP, null);
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        note("# app resumed");
        web.onResume();
        web.evaluateJavascript(JS_WAKE, null);
        immersive();
    }

    @Override
    protected void onDestroy() {
        web.stopLoading();
        if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /** Back pauses the game; a second press soon after puts the app away. */
    @Override
    public void onBackPressed() {
        long now = System.currentTimeMillis();
        if (now - lastBack < 2500) {
            moveTaskToBack(true);
            return;
        }
        lastBack = now;
        web.evaluateJavascript(JS_PAUSE, null);
        Toast.makeText(this, R.string.back_again, Toast.LENGTH_SHORT).show();
    }

    /** The page's process was taken back or crashed: start the screen again, but do not loop. */
    void pageLost() {
        long now = System.currentTimeMillis();
        boolean again = now - lastGone < 15000;
        lastGone = now;
        if (again) finish(); else recreate();
    }

    /** Answers the page's requests from the files packed into the app. */
    private static final class Files extends WebViewClient {
        private final MainActivity activity;
        private final AssetManager assets;

        Files(MainActivity activity, AssetManager assets) {
            this.activity = activity;
            this.assets = assets;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.w(TAG, "the page's process is gone");
            activity.note("# the page's process is gone (crashed: " + detail.didCrash() + ")");
            activity.pageLost();
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost())) return open(u.getPath());
            return answer(403, "Refused");
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return url == null || !url.startsWith(ORIGIN + "/");
        }

        private WebResourceResponse open(String path) {
            if (path == null || path.length() < 2) path = "/index.html";
            String name = path.substring(1);
            if (name.contains("..") || name.startsWith("/")) return answer(404, "Not Found");
            try {
                InputStream in = assets.open(name, AssetManager.ACCESS_STREAMING);
                String type = type(name);
                boolean text = type.startsWith("text/") || type.equals("application/json");
                Map<String, String> head = new HashMap<String, String>();
                head.put("Cache-Control", "no-cache");
                return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK", head, in);
            } catch (IOException e) {
                Log.w(TAG, "no such file in the app: " + name);
                activity.note("# missing file: " + name);
                return answer(404, "Not Found");
            }
        }

        private static WebResourceResponse answer(int code, String reason) {
            return new WebResourceResponse("text/plain", "utf-8", code, reason, new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }

        private static String type(String name) {
            int dot = name.lastIndexOf('.');
            String ext = dot < 0 ? "" : name.substring(dot + 1).toLowerCase();
            if (ext.equals("html")) return "text/html";
            if (ext.equals("js") || ext.equals("mjs")) return "text/javascript";
            if (ext.equals("css")) return "text/css";
            if (ext.equals("json")) return "application/json";
            if (ext.equals("png")) return "image/png";
            if (ext.equals("txt")) return "text/plain";
            return "application/octet-stream";
        }
    }
}
