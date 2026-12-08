package io.github.tackel0.affentrader;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.androidbrowserhelper.trusted.SessionStore;
import com.google.androidbrowserhelper.trusted.SharedPreferencesTokenStore;
import com.google.androidbrowserhelper.trusted.TwaProviderPicker;
import com.google.androidbrowserhelper.trusted.TwaSharedPreferencesManager;

import java.util.List;

public final class StartupActivity extends ComponentActivity {
    private static final String TAG = "AffenTerminalStartup";
    private static final String EMBEDDED = "embedded";
    private static final String WEB_STATE = "webState";
    private static final long LAUNCH_TIMEOUT_MS = 3_000;
    private static final long EARLY_RETURN_MS = 4_000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable browserTimeout = () -> openEmbedded(null);
    private CustomTabsServiceConnection browserConnection;
    private boolean bound;
    private boolean hasReturnedFromBrowser;
    private long browserLaunchTime;
    private Uri workspaceUrl;
    private WebView webView;
    private LinearLayout root;
    private final OnBackPressedCallback webBack = new OnBackPressedCallback(false) {
        @Override public void handleOnBackPressed() {
            if (webView != null && webView.canGoBack()) webView.goBack();
            else showControls(0);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getOnBackPressedDispatcher().addCallback(this, webBack);
        Uri requested = getIntent().getData();
        workspaceUrl = isWorkspace(requested) ? requested : Uri.parse(getString(R.string.launch_url));
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, keyboard.bottom));
            return insets;
        });
        setContentView(root);
        ViewCompat.requestApplyInsets(root);

        Bundle webState = state == null ? null : state.getBundle(WEB_STATE);
        if (webState != null || getPreferences(MODE_PRIVATE).getBoolean(EMBEDDED, false)) {
            openEmbedded(webState);
        } else {
            showControls(state == null ? R.string.starting_workspace : 0);
            if (state == null) handler.post(this::openTrustedBrowser);
        }
    }

    private boolean isWorkspace(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = getString(R.string.launch_host);
        String authority = uri.getEncodedAuthority();
        return host.equalsIgnoreCase(authority) || (host + ":443").equalsIgnoreCase(authority);
    }

    private void openTrustedBrowser() {
        if (isFinishing() || webView != null) return;
        try {
            TwaProviderPicker.Action provider = TwaProviderPicker.pickProvider(getPackageManager());
            if (provider.launchMode != TwaProviderPicker.LaunchMode.TRUSTED_WEB_ACTIVITY || provider.provider == null) {
                openEmbedded(null);
                return;
            }
            browserConnection = new CustomTabsServiceConnection() {
                @Override public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
                    if (browserConnection != this || isFinishing()) return;
                    try {
                        CustomTabsSession session = client.newSession(null, SessionStore.makeSessionId(getTaskId()));
                        if (session == null) {
                            openEmbedded(null);
                            return;
                        }
                        new SharedPreferencesTokenStore(StartupActivity.this).setVerifiedProvider(name.getPackageName(), getPackageManager());
                        new TwaSharedPreferencesManager(StartupActivity.this).writeLastLaunchedProviderPackageName(name.getPackageName());
                        browserLaunchTime = SystemClock.elapsedRealtime();
                        new TrustedWebActivityIntentBuilder(workspaceUrl).build(session).launchTrustedWebActivity(StartupActivity.this);
                    } catch (RuntimeException error) {
                        Log.w(TAG, "Could not open trusted browser", error);
                        openEmbedded(null);
                    }
                }

                @Override public void onServiceDisconnected(ComponentName name) {
                    if (browserConnection == this && browserLaunchTime == 0) openEmbedded(null);
                }
            };
            bound = CustomTabsClient.bindCustomTabsService(this, provider.provider, browserConnection);
            if (bound) handler.postDelayed(browserTimeout, LAUNCH_TIMEOUT_MS);
            else openEmbedded(null);
        } catch (RuntimeException error) {
            Log.w(TAG, "Could not connect to browser", error);
            openEmbedded(null);
        }
    }

    private void stopBrowserAttempt() {
        handler.removeCallbacks(browserTimeout);
        CustomTabsServiceConnection connection = browserConnection;
        boolean wasBound = bound;
        bound = false;
        browserConnection = null;
        browserLaunchTime = 0;
        hasReturnedFromBrowser = false;
        if (wasBound && connection != null) {
            try {
                unbindService(connection);
            } catch (IllegalArgumentException error) {
                Log.w(TAG, "Browser service had already disconnected", error);
            }
        }
    }

    private void openEmbedded(Bundle state) {
        stopBrowserAttempt();
        if (isFinishing() || webView != null) return;
        getPreferences(MODE_PRIVATE).edit().putBoolean(EMBEDDED, true).apply();
        try {
            WebView view = new WebView(this);
            webView = view;
            webBack.setEnabled(true);
            view.getSettings().setJavaScriptEnabled(true);
            view.getSettings().setDomStorageEnabled(true);
            view.getSettings().setAllowFileAccess(false);
            view.getSettings().setAllowContentAccess(false);
            view.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView current, WebResourceRequest request) {
                    Uri url = request.getUrl();
                    if (!request.isForMainFrame()) return false;
                    boolean workspace = isWorkspace(url);
                    boolean googleSignIn = workspace && "/api/account/google/start".equals(url.getPath());
                    if (workspace && !googleSignIn) return false;
                    if ((googleSignIn || request.hasGesture()) && "https".equalsIgnoreCase(url.getScheme())) openBrowser(url);
                    return true;
                }

                @Override public void onReceivedError(WebView current, WebResourceRequest request, WebResourceError error) {
                    if (request.isForMainFrame()) {
                        root.post(() -> { if (webView == current) showControls(R.string.workspace_load_error); });
                    }
                }

                @Override public boolean onRenderProcessGone(WebView current, RenderProcessGoneDetail detail) {
                    if (webView == current) showControls(R.string.workspace_load_error);
                    return true;
                }
            });
            root.removeAllViews();
            root.addView(view, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            if (state == null || view.restoreState(state) == null) view.loadUrl(workspaceUrl.toString());
        } catch (RuntimeException error) {
            Log.w(TAG, "Embedded WebView unavailable", error);
            showControls(R.string.webview_unavailable);
        }
    }

    private void openBrowser(Uri url) {
        Intent common = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/")).addCategory(Intent.CATEGORY_BROWSABLE);
        Intent target = new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
        ResolveInfo preferred = getPackageManager().resolveActivity(common, 0);
        String preferredPackage = preferred == null ? null : preferred.activityInfo.packageName;
        List<ResolveInfo> browsers = getPackageManager().queryIntentActivities(common, 0);
        if (browsers.stream().anyMatch(browser -> browser.activityInfo.packageName.equals(preferredPackage))
                && startBrowser(target, preferredPackage)) return;
        for (ResolveInfo browser : browsers) {
            String provider = browser.activityInfo.packageName;
            if (!provider.equals(preferredPackage) && startBrowser(target, provider)) return;
        }
        Toast.makeText(this, R.string.browser_unavailable, Toast.LENGTH_LONG).show();
    }

    private boolean startBrowser(Intent target, String provider) {
        if (getPackageName().equals(provider)) return false;
        try {
            startActivity(target.setPackage(provider));
            return true;
        } catch (RuntimeException error) {
            Log.w(TAG, "External browser rejected the intent", error);
            return false;
        }
    }

    private void showControls(int message) {
        removeWebView();
        root.removeAllViews();
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        int spacing = Math.round(24 * getResources().getDisplayMetrics().density);
        content.setPadding(spacing, spacing, spacing, spacing);
        root.setGravity(Gravity.CENTER);
        root.addView(content, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextSize(24);
        content.addView(title);
        if (message != 0) {
            TextView detail = new TextView(this);
            detail.setText(message);
            detail.setGravity(Gravity.CENTER);
            content.addView(detail);
        }
        Button embedded = new Button(this);
        embedded.setText(R.string.open_embedded);
        embedded.setOnClickListener(v -> openEmbedded(null));
        content.addView(embedded);
        Button browser = new Button(this);
        browser.setText(R.string.open_browser);
        browser.setOnClickListener(v -> { stopBrowserAttempt(); openBrowser(workspaceUrl); });
        content.addView(browser);
    }

    @Override protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        if (browserLaunchTime == 0 || !hasReturnedFromBrowser) return;
        long elapsed = SystemClock.elapsedRealtime() - browserLaunchTime;
        stopBrowserAttempt();
        if (elapsed < EARLY_RETURN_MS) openEmbedded(null);
        else showControls(0);
    }

    @Override protected void onPause() {
        if (browserLaunchTime != 0) {
            hasReturnedFromBrowser = true;
            handler.removeCallbacks(browserTimeout);
        }
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (webView != null) {
            Bundle saved = new Bundle();
            webView.saveState(saved);
            state.putBundle(WEB_STATE, saved);
        }
    }

    private void removeWebView() {
        if (webView == null) return;
        webBack.setEnabled(false);
        root.removeView(webView);
        webView.destroy();
        webView = null;
    }

    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        stopBrowserAttempt();
        removeWebView();
        super.onDestroy();
    }
}
