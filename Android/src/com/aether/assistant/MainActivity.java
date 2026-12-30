package com.aether.assistant;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String APP_HOST = "aether.local";
    private static final String START_URL = "https://" + APP_HOST + "/";
    private static final String APP_VERSION = "0.4.500";
    private static final String PREFS_NAME = "aether_prefs";
    private static final String PREF_LANG = "lang";
    private static final int CAMERA_PERMISSION_REQUEST = 4021;

    public static volatile String currentLanguage = "en";
    public static volatile String latestPrompt = "";
    public static volatile String latestAnswer = "";
    public static volatile String latestModel = "";
    public static volatile boolean latestSending = false;

    public static boolean isRussian() {
        return "ru".equals(currentLanguage);
    }

    private static volatile MainActivity activeInstance;

    private WebView webView;
    private PermissionRequest pendingPermissionRequest;

    public static void submitPromptFromOverlay(final String prompt) {
        final String clean = prompt == null ? "" : prompt.trim();
        if (clean.isEmpty()) {
            return;
        }
        latestPrompt = clean;
        latestAnswer = isRussian() ? "Думаю..." : "Thinking...";
        latestSending = true;
        FloatingOverlayService.refreshIfRunning();

        final MainActivity activity = activeInstance;
        if (activity == null) {
            latestAnswer = isRussian()
                    ? "Откройте Aether один раз, чтобы подключить API-ключ."
                    : "Open Aether once to connect your API key.";
            latestSending = false;
            FloatingOverlayService.refreshIfRunning();
            return;
        }

        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (activity.webView == null) {
                    latestAnswer = isRussian()
                            ? "Откройте Aether один раз, чтобы подключить API-ключ."
                            : "Open Aether once to connect your API key.";
                    latestSending = false;
                    FloatingOverlayService.refreshIfRunning();
                    return;
                }
                activity.webView.resumeTimers();
                String js = "window.__aetherSubmitFromOverlay && window.__aetherSubmitFromOverlay(" + toJsString(clean) + ");";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                    activity.webView.evaluateJavascript(js, null);
                } else {
                    activity.webView.loadUrl("javascript:" + js);
                }
            }
        });
    }

    private static String toJsString(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 16);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\':
                    sb.append("\\\\");
                    break;
                case '"':
                    sb.append("\\\"");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                case '\u2028':
                    sb.append("\\u2028");
                    break;
                case '\u2029':
                    sb.append("\\u2029");
                    break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                    break;
            }
        }
        sb.append('"');
        return sb.toString();
    }

    private class AndroidBridge {
        @JavascriptInterface
        public String getVersion() {
            return APP_VERSION;
        }

        @JavascriptInterface
        public String getPlatform() {
            return "android";
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            return canDrawOverlaysInternal();
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openOverlayPermissionSettings();
                }
            });
        }

        @JavascriptInterface
        public void minimizeToOverlay() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!canDrawOverlaysInternal()) {
                        openOverlayPermissionSettings();
                        return;
                    }
                    startFloatingOverlay();
                    moveTaskToBack(true);
                }
            });
        }

        @JavascriptInterface
        public void updateOverlayState(String prompt, String answer, String model, boolean sending) {
            latestPrompt = prompt == null ? "" : prompt;
            latestAnswer = answer == null ? "" : answer;
            latestModel = model == null ? "" : model;
            latestSending = sending;
            FloatingOverlayService.refreshIfRunning();
        }

        @JavascriptInterface
        public void openMainApp() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    stopFloatingOverlay();
                    Intent intent = new Intent(MainActivity.this, MainActivity.class);
                    intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                    startActivity(intent);
                }
            });
        }

        @JavascriptInterface
        public void sendToNotes(final String title, final String content) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    shareToNotes(MainActivity.this, title, content);
                }
            });
        }

        @JavascriptInterface
        public boolean copyToClipboard(final String text) {
            final String safeText = text == null ? "" : text;
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Aether Code", safeText));
                    return true;
                }
            } catch (Exception ignored) {
            }
            return false;
        }

        @JavascriptInterface
        public void setLanguage(final String lang) {
            final String normalized = "ru".equals(lang) ? "ru" : "en";
            currentLanguage = normalized;
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(PREF_LANG, normalized)
                    .apply();
            FloatingOverlayService.refreshIfRunning();
        }
    }

    public static boolean shareToNotes(Context context, String title, String content) {
        if (context == null) {
            return false;
        }
        String safeTitle = title == null ? "" : title.trim();
        String safeContent = content == null ? "" : content.trim();
        if (safeContent.isEmpty() && safeTitle.isEmpty()) {
            return false;
        }
        if (safeContent.isEmpty()) {
            safeContent = safeTitle;
        }
        try {
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            if (!safeTitle.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeTitle);
                sendIntent.putExtra(Intent.EXTRA_TITLE, safeTitle);
            }
            sendIntent.putExtra(Intent.EXTRA_TEXT, safeContent);
            sendIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            Intent chooser = Intent.createChooser(sendIntent, isRussian() ? "Отправить в Заметки" : "Send to Notes");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(chooser);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;
        currentLanguage = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .getString(PREF_LANG, "en");

        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(settings.getUserAgentString() + " AetherAndroid/" + APP_VERSION);

        webView.addJavascriptInterface(new AndroidBridge(), "AetherAndroid");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (request == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) {
                            return;
                        }
                        String[] resources = request.getResources();
                        boolean needsCamera = false;
                        if (resources != null) {
                            for (int i = 0; i < resources.length; i++) {
                                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[i])) {
                                    needsCamera = true;
                                    break;
                                }
                            }
                        }
                        if (needsCamera && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                            pendingPermissionRequest = request;
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION_REQUEST);
                        } else {
                            request.grant(request.getResources());
                        }
                    }
                });
            }
        });

        final AssetManager assets = getAssets();
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_HOST.equalsIgnoreCase(uri.getHost())) {
                    String path = uri.getPath();
                    if (path == null || path.isEmpty() || "/".equals(path)) {
                        path = "/index.html";
                    }

                    // Stub local health & desktop info endpoints cleanly in offline APK mode
                    if ("/api/health".equals(path)) {
                        return jsonResponse("{\"ok\":true,\"hasServerGeminiKey\":false,\"platform\":\"android\",\"version\":\"" + APP_VERSION + "\"}");
                    }
                    if ("/api/pc/status".equals(path)) {
                        return jsonResponse("{\"nativePcAvailable\":false,\"platform\":\"android\"}");
                    }
                    if ("/api/desktop/exe-info".equals(path)) {
                        return jsonResponse("{\"available\":false,\"pcVersion\":\"0.5.500\",\"androidVersion\":\"" + APP_VERSION + "\",\"webVersion\":\"0.2.150\"}");
                    }

                    String assetPath = "www" + path;
                    try {
                        InputStream is = assets.open(assetPath);
                        return new WebResourceResponse(guessMime(assetPath), "UTF-8", 200, "OK", corsHeaders(), is);
                    } catch (IOException ignored) {
                        if (!path.contains(".")) {
                            try {
                                InputStream fallback = assets.open("www/index.html");
                                return new WebResourceResponse("text/html", "UTF-8", 200, "OK", corsHeaders(), fallback);
                            } catch (IOException e) {
                                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", corsHeaders(),
                                        new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
                            }
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && !APP_HOST.equalsIgnoreCase(uri.getHost())) {
                    Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                    startActivity(intent);
                    return true;
                }
                return false;
            }
        });

        root.addView(webView);
        setContentView(root);
        webView.loadUrl(START_URL);
    }

    @Override
    protected void onResume() {
        super.onResume();
        activeInstance = this;
        stopFloatingOverlay();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!isChangingConfigurations() && !isFinishing() && canDrawOverlaysInternal()) {
            startFloatingOverlay();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == CAMERA_PERMISSION_REQUEST) {
            PermissionRequest req = pendingPermissionRequest;
            pendingPermissionRequest = null;
            if (req != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                if (grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    req.grant(req.getResources());
                } else {
                    req.deny();
                }
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    protected void onDestroy() {
        if (pendingPermissionRequest != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                pendingPermissionRequest.deny();
            } catch (Exception ignored) {
            }
            pendingPermissionRequest = null;
        }
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else if (canDrawOverlaysInternal()) {
            startFloatingOverlay();
            moveTaskToBack(true);
        } else {
            super.onBackPressed();
        }
    }

    private boolean canDrawOverlaysInternal() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this);
    }

    private void openOverlayPermissionSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName())
            );
            startActivity(intent);
        }
    }

    private void startFloatingOverlay() {
        if (!canDrawOverlaysInternal()) {
            return;
        }
        try {
            Intent intent = new Intent(this, FloatingOverlayService.class);
            intent.setAction(FloatingOverlayService.ACTION_SHOW_EXPANDED);
            startService(intent);
        } catch (Exception ignored) {
        }
    }

    private void stopFloatingOverlay() {
        try {
            stopService(new Intent(this, FloatingOverlayService.class));
        } catch (Exception ignored) {
        }
    }

    private static Map<String, String> corsHeaders() {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "no-store");
        return h;
    }

    private static WebResourceResponse jsonResponse(String json) {
        return new WebResourceResponse(
                "application/json",
                "UTF-8",
                200,
                "OK",
                corsHeaders(),
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8))
        );
    }

    private static String guessMime(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }
}
