#include "../native-common/win_host_util.hpp"
#include "WebView2.h"

#include <atomic>
#include <mutex>
#include <random>

static const int APP_PORT = 3456;
static const int PAIR_PORT = 47821;
static const char* APP_VERSION = "1.0.000";
static const wchar_t* MAIN_CLASS = L"AetherNativeMainWindow";
static const wchar_t* OVERLAY_CLASS = L"AetherNativeOverlayBar";
static const wchar_t* APP_TITLE = L"Aether";

static const UINT WM_TRAY = WM_APP + 20;
static const int HOTKEY_TOGGLE_BAR = 101;
static const int HOTKEY_TOGGLE_MIC = 102;
static const UINT MENU_OPEN = 2001;
static const UINT MENU_FOLD = 2002;
static const UINT MENU_MIC = 2003;
static const UINT MENU_QUIT = 2004;

static std::atomic<bool> g_running{true};
static HWND g_hwnd = nullptr;
static HWND g_overlayHwnd = nullptr;
static ICoreWebView2Controller* g_controller = nullptr;
static ICoreWebView2* g_webview = nullptr;
static std::wstring g_wwwDir;
static NOTIFYICONDATAW g_nid{};

struct WindowState {
    std::string action = "idle";
    int nonce = 0;
    bool maximized = false;
    bool fullscreen = false;
};
static std::mutex g_winMtx;
static WindowState g_winState;

struct OverlayState {
    bool alwaysWaiting = false;
    bool listening = false;
    bool transcribing = false;
    bool sending = false;
    double audioLevel = 0.0;
    std::string liveTranscript;
    std::string lastUserPrompt;
    std::string lastAiAnswer;
    std::string actionSummary;
    std::string voiceError;
    bool hasVoiceError = false;
    std::string activeModel;
    bool folded = false;
    bool darkMode = true;
    std::string language = "en";
    bool overlayExpanded = false;
    std::string pendingPrompt;
    int promptNonce = 0;
    int unfoldNonce = 0;
    int toggleMicNonce = 0;
    long long updatedAt = 0;
};
static std::mutex g_ovMtx;
static OverlayState g_ov;

struct PairApp {
    std::string id;
    std::string name;
    std::string target;
    std::vector<std::string> aliases;
    bool enabled = true;
};
static std::mutex g_pairMtx;
static std::string g_pairToken;
static std::vector<PairApp> g_pairApps;
static std::atomic<bool> g_pairListening{false};

static std::string random_token() {
    static const char chars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    std::random_device rd;
    std::mt19937_64 gen(rd());
    std::uniform_int_distribution<size_t> dist(0, sizeof(chars) - 2);
    std::string t;
    for (int i = 0; i < 32; i++) t += chars[dist(gen)];
    return t;
}

static std::wstring pair_config_path() {
    return whu::get_local_app_data(L"Aether") + L"\\pair-config.json";
}

static void save_pair_config() {
    whu::JsonVal obj; obj.type = whu::JsonVal::Obj;
    whu::JsonVal tv; tv.type = whu::JsonVal::Str; tv.str = g_pairToken;
    obj.obj["token"] = tv;
    whu::JsonVal apps; apps.type = whu::JsonVal::Arr;
    for (const auto& a : g_pairApps) {
        whu::JsonVal ao; ao.type = whu::JsonVal::Obj;
        whu::JsonVal idv; idv.type = whu::JsonVal::Str; idv.str = a.id;
        whu::JsonVal nv; nv.type = whu::JsonVal::Str; nv.str = a.name;
        whu::JsonVal gv; gv.type = whu::JsonVal::Str; gv.str = a.target;
        whu::JsonVal ev; ev.type = whu::JsonVal::Bool; ev.b = a.enabled;
        whu::JsonVal al; al.type = whu::JsonVal::Arr;
        for (const auto& s : a.aliases) { whu::JsonVal sv; sv.type = whu::JsonVal::Str; sv.str = s; al.arr.push_back(sv); }
        ao.obj["id"] = idv; ao.obj["name"] = nv; ao.obj["target"] = gv; ao.obj["enabled"] = ev; ao.obj["aliases"] = al;
        apps.arr.push_back(ao);
    }
    obj.obj["apps"] = apps;
    std::string data = obj.dump();
    FILE* f = _wfopen(pair_config_path().c_str(), L"wb");
    if (f) {
        std::fwrite(data.data(), 1, data.size(), f);
        std::fclose(f);
    }
}

static void load_pair_config() {
    std::lock_guard<std::mutex> lk(g_pairMtx);
    std::string raw;
    if (whu::read_file_bytes(pair_config_path(), raw)) {
        auto j = whu::parse_json(raw);
        std::string tok = j.get_str("token");
        if (tok.size() >= 16) {
            g_pairToken = tok;
            g_pairApps.clear();
            for (const auto& a : j.get("apps").arr) {
                PairApp pa;
                pa.id = a.get_str("id");
                pa.name = a.get_str("name");
                pa.target = a.get_str("target");
                pa.enabled = !a.has("enabled") || a.get_bool("enabled", true);
                for (const auto& al : a.get("aliases").arr) {
                    if (al.is_str() && !al.str.empty()) pa.aliases.push_back(al.str);
                }
                if (!pa.name.empty() && !pa.target.empty()) g_pairApps.push_back(pa);
            }
            return;
        }
    }
    g_pairToken = random_token();
    save_pair_config();
}

static std::vector<std::string> get_lan_ips() {
    std::vector<std::string> out;
    char host[256] = {};
    if (gethostname(host, sizeof(host)) != 0) return out;
    addrinfo hints{};
    hints.ai_family = AF_INET;
    hints.ai_socktype = SOCK_STREAM;
    addrinfo* res = nullptr;
    if (getaddrinfo(host, nullptr, &hints, &res) == 0) {
        for (addrinfo* p = res; p; p = p->ai_next) {
            sockaddr_in* sa = (sockaddr_in*)p->ai_addr;
            char ip[64] = {};
            inet_ntop(AF_INET, &sa->sin_addr, ip, sizeof(ip));
            std::string s(ip);
            if (s != "127.0.0.1" && s.rfind("169.254.", 0) != 0) {
                out.push_back(s);
            }
        }
        freeaddrinfo(res);
    }
    return out;
}

static std::string get_pc_name() {
    wchar_t buf[128] = {};
    DWORD sz = 128;
    if (GetComputerNameW(buf, &sz)) return whu::wide_to_utf8(buf);
    return "Windows PC";
}

static std::string build_pair_info_json() {
    std::lock_guard<std::mutex> lk(g_pairMtx);
    auto ips = get_lan_ips();
    std::string primary = ips.empty() ? "127.0.0.1" : ips[0];
    std::string host = "http://" + primary + ":" + std::to_string(PAIR_PORT);
    std::string pcName = get_pc_name();
    int enabledCount = 0;
    for (const auto& a : g_pairApps) if (a.enabled) enabledCount++;

    std::string qr = "{\"type\":\"aether_pair\",\"host\":" + whu::json_quote(host) +
        ",\"token\":" + whu::json_quote(g_pairToken) +
        ",\"pcName\":" + whu::json_quote(pcName) +
        ",\"version\":" + whu::json_quote(APP_VERSION) + "}";

    std::string ipsArr = "[";
    for (size_t i = 0; i < ips.size(); i++) {
        if (i) ipsArr += ",";
        ipsArr += whu::json_quote(ips[i]);
    }
    ipsArr += "]";

    return "{\"ok\":true,\"pcName\":" + whu::json_quote(pcName) +
        ",\"version\":" + whu::json_quote(APP_VERSION) +
        ",\"port\":" + std::to_string(PAIR_PORT) +
        ",\"host\":" + whu::json_quote(host) +
        ",\"lanIps\":" + ipsArr +
        ",\"token\":" + whu::json_quote(g_pairToken) +
        ",\"appsCount\":" + std::to_string(enabledCount) +
        ",\"bridgeListening\":" + (g_pairListening.load() ? "true" : "false") +
        ",\"qrPayload\":" + whu::json_quote(qr) + "}";
}

// ── Native PC Control helpers ──
static bool run_open_app(const std::string& target, std::string& msgOut) {
    std::string t = whu::trim(target);
    if (t.empty()) { msgOut = "Missing application target."; return false; }
    std::wstring wt = whu::utf8_to_wide(t);
    HINSTANCE r = ShellExecuteW(nullptr, L"open", wt.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    if ((INT_PTR)r > 32) {
        msgOut = "Opened " + t;
        return true;
    }
    msgOut = "Could not open " + t;
    return false;
}

static void toggle_media_key() {
    keybd_event(VK_MEDIA_PLAY_PAUSE, 0, 0, 0);
    keybd_event(VK_MEDIA_PLAY_PAUSE, 0, KEYEVENTF_KEYUP, 0);
}

static bool control_vpn(bool turnOn, const std::string& backend, const std::string& profile, const std::string& appPath, std::string& msgOut) {
    if (!appPath.empty()) {
        std::wstring wa = whu::utf8_to_wide(appPath);
        HINSTANCE r = ShellExecuteW(nullptr, L"open", wa.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
        msgOut = ((INT_PTR)r > 32) ? (turnOn ? "Launched VPN app." : "Opened VPN app to disconnect.") : "Could not launch VPN app.";
        return (INT_PTR)r > 32;
    }
    if (backend == "wireguard" && !profile.empty()) {
        std::wstring cmd = turnOn
            ? (L"/installtunnelservice \"" + whu::utf8_to_wide(profile) + L"\"")
            : (L"/uninstalltunnelservice \"" + whu::utf8_to_wide(profile) + L"\"");
        ShellExecuteW(nullptr, L"open", L"wireguard.exe", cmd.c_str(), nullptr, SW_HIDE);
        msgOut = turnOn ? "Starting WireGuard tunnel." : "Stopping WireGuard tunnel.";
        return true;
    }
    msgOut = turnOn ? "VPN connect command sent." : "VPN disconnect command sent.";
    return true;
}

static std::string overlay_json() {
    std::lock_guard<std::mutex> lk(g_ovMtx);
    return "{\"alwaysWaiting\":" + std::string(g_ov.alwaysWaiting ? "true" : "false") +
        ",\"listening\":" + (g_ov.listening ? "true" : "false") +
        ",\"transcribing\":" + (g_ov.transcribing ? "true" : "false") +
        ",\"sending\":" + (g_ov.sending ? "true" : "false") +
        ",\"audioLevel\":" + std::to_string(g_ov.audioLevel) +
        ",\"liveTranscript\":" + whu::json_quote(g_ov.liveTranscript) +
        ",\"lastUserPrompt\":" + whu::json_quote(g_ov.lastUserPrompt) +
        ",\"lastAiAnswer\":" + whu::json_quote(g_ov.lastAiAnswer) +
        ",\"actionSummary\":" + whu::json_quote(g_ov.actionSummary) +
        ",\"voiceError\":" + (g_ov.hasVoiceError ? whu::json_quote(g_ov.voiceError) : "null") +
        ",\"activeModel\":" + whu::json_quote(g_ov.activeModel) +
        ",\"folded\":" + (g_ov.folded ? "true" : "false") +
        ",\"darkMode\":" + (g_ov.darkMode ? "true" : "false") +
        ",\"language\":" + whu::json_quote(g_ov.language) +
        ",\"overlayExpanded\":" + (g_ov.overlayExpanded ? "true" : "false") +
        ",\"pendingPrompt\":" + whu::json_quote(g_ov.pendingPrompt) +
        ",\"promptNonce\":" + std::to_string(g_ov.promptNonce) +
        ",\"unfoldNonce\":" + std::to_string(g_ov.unfoldNonce) +
        ",\"toggleMicNonce\":" + std::to_string(g_ov.toggleMicNonce) +
        ",\"updatedAt\":" + std::to_string(g_ov.updatedAt) + "}";
}

static void sync_overlay_visibility() {
    bool folded = false;
    {
        std::lock_guard<std::mutex> lk(g_ovMtx);
        folded = g_ov.folded;
    }
    if (g_hwnd) ShowWindow(g_hwnd, folded ? SW_HIDE : SW_SHOW);
    if (g_overlayHwnd) {
        ShowWindow(g_overlayHwnd, folded ? SW_SHOWNOACTIVATE : SW_HIDE);
        if (folded) InvalidateRect(g_overlayHwnd, nullptr, TRUE);
    }
}

static void trigger_unfold() {
    {
        std::lock_guard<std::mutex> lk(g_ovMtx);
        g_ov.folded = false;
        g_ov.overlayExpanded = false;
        g_ov.unfoldNonce++;
        g_ov.updatedAt = (long long)GetTickCount64();
    }
    if (g_hwnd) PostMessageW(g_hwnd, WM_APP + 12, 0, 0);
}

static void trigger_fold() {
    {
        std::lock_guard<std::mutex> lk(g_ovMtx);
        g_ov.folded = true;
        g_ov.updatedAt = (long long)GetTickCount64();
    }
    if (g_hwnd) PostMessageW(g_hwnd, WM_APP + 12, 0, 0);
}

static void trigger_toggle_mic() {
    std::lock_guard<std::mutex> lk(g_ovMtx);
    g_ov.toggleMicNonce++;
    g_ov.updatedAt = (long long)GetTickCount64();
    if (g_overlayHwnd) InvalidateRect(g_overlayHwnd, nullptr, TRUE);
}

static void resize_webview() {
    if (!g_controller || !g_hwnd) return;
    RECT rc{};
    GetClientRect(g_hwnd, &rc);
    g_controller->put_Bounds(rc);
}

// ── Minimal WebView2 COM handlers ──
class PermHandler : public ICoreWebView2PermissionRequestedEventHandler {
    std::atomic<LONG> ref_{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, void** ppv) override {
        *ppv = static_cast<ICoreWebView2PermissionRequestedEventHandler*>(this);
        AddRef(); return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++ref_; }
    ULONG STDMETHODCALLTYPE Release() override { ULONG r = (ULONG)--ref_; if (!r) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) override {
        COREWEBVIEW2_PERMISSION_KIND kind;
        if (args && SUCCEEDED(args->get_PermissionKind(&kind))) {
            if (kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE || kind == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ) {
                args->put_State(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
            }
        }
        return S_OK;
    }
};

class ControllerHandler : public ICoreWebView2CreateCoreWebView2ControllerCompletedHandler {
    std::atomic<LONG> ref_{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, void** ppv) override {
        *ppv = static_cast<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler*>(this);
        AddRef(); return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++ref_; }
    ULONG STDMETHODCALLTYPE Release() override { ULONG r = (ULONG)--ref_; if (!r) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT result, ICoreWebView2Controller* ctrl) override {
        if (SUCCEEDED(result) && ctrl) {
            g_controller = ctrl;
            g_controller->AddRef();
            g_controller->get_CoreWebView2(&g_webview);
            ICoreWebView2Settings* settings = nullptr;
            if (g_webview && SUCCEEDED(g_webview->get_Settings(&settings)) && settings) {
                settings->put_IsStatusBarEnabled(FALSE);
                settings->Release();
            }
            if (g_webview) {
                EventRegistrationToken tok{};
                g_webview->add_PermissionRequested(new PermHandler(), &tok);
            }
            resize_webview();
            if (g_webview) g_webview->Navigate(L"http://127.0.0.1:3456/");
        }
        return S_OK;
    }
};

class EnvHandler : public ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler {
    std::atomic<LONG> ref_{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, void** ppv) override {
        *ppv = static_cast<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*>(this);
        AddRef(); return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++ref_; }
    ULONG STDMETHODCALLTYPE Release() override { ULONG r = (ULONG)--ref_; if (!r) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT result, ICoreWebView2Environment* env) override {
        if (SUCCEEDED(result) && env && g_hwnd) {
            env->CreateCoreWebView2Controller(g_hwnd, new ControllerHandler());
        } else {
            MessageBoxW(g_hwnd,
                L"Microsoft Edge WebView2 Runtime is required to run Aether.",
                APP_TITLE, MB_ICONERROR | MB_OK);
        }
        return S_OK;
    }
};

// ── Native Floating Translucent Overlay Bar (always-on-top, draggable) ──
static LRESULT CALLBACK OverlayProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
        case WM_NCHITTEST: {
            POINT pt{(short)LOWORD(lp), (short)HIWORD(lp)};
            ScreenToClient(hwnd, &pt);
            RECT rc{}; GetClientRect(hwnd, &rc);
            if (pt.x < rc.right - 92) return HTCAPTION;
            return HTCLIENT;
        }
        case WM_LBUTTONUP: {
            POINT pt{(short)LOWORD(lp), (short)HIWORD(lp)};
            RECT rc{}; GetClientRect(hwnd, &rc);
            if (pt.x >= rc.right - 46) {
                trigger_unfold();
            } else if (pt.x >= rc.right - 92) {
                trigger_toggle_mic();
            }
            return 0;
        }
        case WM_PAINT: {
            PAINTSTRUCT ps{};
            HDC hdc = BeginPaint(hwnd, &ps);
            RECT rc{}; GetClientRect(hwnd, &rc);

            HBRUSH bg = CreateSolidBrush(RGB(10, 12, 16));
            FillRect(hdc, &rc, bg);
            DeleteObject(bg);

            HPEN border = CreatePen(PS_SOLID, 1, RGB(65, 72, 86));
            HGDIOBJ oldPen = SelectObject(hdc, border);
            HGDIOBJ oldBrush = SelectObject(hdc, GetStockObject(NULL_BRUSH));
            Rectangle(hdc, 0, 0, rc.right, rc.bottom);
            SelectObject(hdc, oldBrush);
            SelectObject(hdc, oldPen);
            DeleteObject(border);

            bool listening = false, sending = false, ru = false;
            std::string statusText;
            {
                std::lock_guard<std::mutex> lk(g_ovMtx);
                listening = g_ov.listening;
                sending = g_ov.sending;
                ru = (g_ov.language == "ru");
                if (listening) statusText = ru ? "Слушаю..." : "Listening...";
                else if (sending) statusText = ru ? "Думаю..." : "Thinking...";
                else if (!g_ov.actionSummary.empty()) statusText = g_ov.actionSummary;
                else statusText = ru ? "Aether · Готов" : "Aether · Ready";
            }

            // Status dot
            HBRUSH dot = CreateSolidBrush(listening ? RGB(52, 211, 153) : sending ? RGB(56, 189, 248) : RGB(220, 224, 232));
            HGDIOBJ ob2 = SelectObject(hdc, dot);
            SelectObject(hdc, GetStockObject(NULL_PEN));
            Ellipse(hdc, 14, 18, 24, 28);
            SelectObject(hdc, ob2);
            DeleteObject(dot);

            SetBkMode(hdc, TRANSPARENT);
            SetTextColor(hdc, RGB(245, 247, 250));
            HFONT f = CreateFontW(15, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
            HGDIOBJ of = SelectObject(hdc, f);
            RECT tr{34, 0, rc.right - 98, rc.bottom};
            std::wstring ws = whu::utf8_to_wide(statusText);
            DrawTextW(hdc, ws.c_str(), -1, &tr, DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);

            // Mic & Open buttons
            RECT mr{rc.right - 90, 8, rc.right - 48, rc.bottom - 8};
            HBRUSH mb = CreateSolidBrush(listening ? RGB(16, 185, 129) : RGB(32, 36, 44));
            FillRect(hdc, &mr, mb); DeleteObject(mb);
            DrawTextW(hdc, L"MIC", -1, &mr, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

            RECT ur{rc.right - 44, 8, rc.right - 8, rc.bottom - 8};
            HBRUSH ub = CreateSolidBrush(RGB(255, 255, 255));
            FillRect(hdc, &ur, ub); DeleteObject(ub);
            SetTextColor(hdc, RGB(0, 0, 0));
            DrawTextW(hdc, L"↗", -1, &ur, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

            SelectObject(hdc, of);
            DeleteObject(f);
            EndPaint(hwnd, &ps);
            return 0;
        }
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

static void show_tray_menu(HWND hwnd) {
    bool ru = false, folded = false;
    {
        std::lock_guard<std::mutex> lk(g_ovMtx);
        ru = (g_ov.language == "ru");
        folded = g_ov.folded;
    }
    HMENU menu = CreatePopupMenu();
    AppendMenuW(menu, MF_STRING, MENU_OPEN, ru ? L"Открыть Aether" : L"Open Aether");
    AppendMenuW(menu, MF_STRING, MENU_FOLD, folded ? (ru ? L"Развернуть окно" : L"Expand Window") : (ru ? L"Свернуть в панель" : L"Fold to Floating Bar"));
    AppendMenuW(menu, MF_STRING, MENU_MIC, ru ? L"Вкл/Выкл микрофон" : L"Toggle Microphone");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, MENU_QUIT, ru ? L"Выход" : L"Quit");

    POINT pt{}; GetCursorPos(&pt);
    SetForegroundWindow(hwnd);
    UINT cmd = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON, pt.x, pt.y, 0, hwnd, nullptr);
    DestroyMenu(menu);
    if (cmd == MENU_OPEN) trigger_unfold();
    else if (cmd == MENU_FOLD) { if (folded) trigger_unfold(); else trigger_fold(); }
    else if (cmd == MENU_MIC) trigger_toggle_mic();
    else if (cmd == MENU_QUIT) PostMessageW(hwnd, WM_CLOSE, 0, 0);
}

static whu::HttpRes route_main(const whu::HttpReq& req) {
    if (req.method == "OPTIONS") {
        return {204, "text/plain", "", {
            {"Access-Control-Allow-Origin", "*"},
            {"Access-Control-Allow-Methods", "GET, POST, OPTIONS"},
            {"Access-Control-Allow-Headers", "Content-Type"},
        }};
    }
    if (req.path == "/api/health") {
        return {200, "application/json; charset=utf-8", "{\"ok\":true,\"native\":true,\"version\":\"1.0.000\"}", {}};
    }
    if (req.path == "/api/desktop/exe-info") {
        return {200, "application/json; charset=utf-8",
            "{\"available\":false,\"pcVersion\":\"1.0.000\",\"androidVersion\":\"1.0.000\",\"webVersion\":\"1.0.000\"}", {}};
    }
    if (req.path == "/api/ai/detect" && req.method == "POST") {
        auto r = whu::handle_ai_detect(req.body);
        return {r.first, "application/json; charset=utf-8", r.second, {}};
    }
    if (req.path == "/api/ai/models" && req.method == "POST") {
        auto r = whu::handle_ai_detect(req.body);
        return {r.first, "application/json; charset=utf-8", r.second, {}};
    }
    if (req.path == "/api/ai/chat" && req.method == "POST") {
        auto r = whu::handle_ai_chat(req.body, "Aether");
        return {r.first, "application/json; charset=utf-8", r.second, {}};
    }
    if (req.path == "/api/ai/transcribe" && req.method == "POST") {
        auto r = whu::handle_ai_transcribe(req.body);
        return {r.first, "application/json; charset=utf-8", r.second, {}};
    }
    if (req.path == "/api/pc/status") {
        return {200, "application/json; charset=utf-8",
            "{\"nativePcAvailable\":true,\"platform\":\"win32\"}", {}};
    }
    if (req.path == "/api/pc/execute" && req.method == "POST") {
        auto j = whu::parse_json(req.body);
        std::string kind = j.get_str("kind");
        std::string msg;
        if (kind == "open_app") {
            bool ok = run_open_app(j.get_str("target"), msg);
            return {ok ? 200 : 400, "application/json; charset=utf-8",
                "{\"ok\":" + std::string(ok ? "true" : "false") + ",\"message\":" + whu::json_quote(msg) + "}", {}};
        }
        if (kind == "pause_music" || kind == "unpause_music" || kind == "toggle_music") {
            toggle_media_key();
            return {200, "application/json; charset=utf-8", "{\"ok\":true,\"message\":\"Toggled media playback.\"}", {}};
        }
        if (kind == "vpn_on" || kind == "vpn_off") {
            bool ok = control_vpn(kind == "vpn_on", j.get_str("vpnBackend", "happ"), j.get_str("vpnProfileName"), j.get_str("vpnAppPath"), msg);
            return {ok ? 200 : 400, "application/json; charset=utf-8",
                "{\"ok\":" + std::string(ok ? "true" : "false") + ",\"message\":" + whu::json_quote(msg) + "}", {}};
        }
        return {400, "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Unsupported command.\"}", {}};
    }
    if (req.path == "/api/overlay/state" && req.method == "GET") {
        return {200, "application/json; charset=utf-8", overlay_json(), {}};
    }
    if (req.path == "/api/overlay/state" && req.method == "POST") {
        auto j = whu::parse_json(req.body);
        bool foldChanged = false;
        std::string respJson;
        {
            std::lock_guard<std::mutex> lk(g_ovMtx);
            if (j.has("alwaysWaiting")) g_ov.alwaysWaiting = j.get_bool("alwaysWaiting");
            if (j.has("listening")) g_ov.listening = j.get_bool("listening");
            if (j.has("transcribing")) g_ov.transcribing = j.get_bool("transcribing");
            if (j.has("sending")) g_ov.sending = j.get_bool("sending");
            if (j.has("audioLevel")) g_ov.audioLevel = j.get_num("audioLevel");
            if (j.has("liveTranscript")) g_ov.liveTranscript = j.get_str("liveTranscript");
            if (j.has("lastUserPrompt")) g_ov.lastUserPrompt = j.get_str("lastUserPrompt");
            if (j.has("lastAiAnswer")) g_ov.lastAiAnswer = j.get_str("lastAiAnswer");
            if (j.has("actionSummary")) g_ov.actionSummary = j.get_str("actionSummary");
            if (j.has("activeModel")) g_ov.activeModel = j.get_str("activeModel");
            if (j.has("darkMode")) g_ov.darkMode = j.get_bool("darkMode");
            if (j.has("language")) {
                std::string l = j.get_str("language");
                if (l == "en" || l == "ru") g_ov.language = l;
            }
            if (j.has("folded")) {
                bool nf = j.get_bool("folded");
                if (nf != g_ov.folded) { g_ov.folded = nf; foldChanged = true; }
            }
            g_ov.updatedAt = (long long)GetTickCount64();
            respJson = "{\"ok\":true,\"unfoldNonce\":" + std::to_string(g_ov.unfoldNonce) +
                ",\"toggleMicNonce\":" + std::to_string(g_ov.toggleMicNonce) +
                ",\"promptNonce\":" + std::to_string(g_ov.promptNonce) +
                ",\"pendingPrompt\":" + whu::json_quote(g_ov.pendingPrompt) + "}";
        }
        if (foldChanged && g_hwnd) PostMessageW(g_hwnd, WM_APP + 12, 0, 0);
        else if (g_overlayHwnd) InvalidateRect(g_overlayHwnd, nullptr, TRUE);
        return {200, "application/json; charset=utf-8", respJson, {}};
    }
    if (req.path == "/api/overlay/action" && req.method == "POST") {
        auto j = whu::parse_json(req.body);
        std::string act = j.get_str("action");
        if (act == "unfold") trigger_unfold();
        else if (act == "toggle_mic") trigger_toggle_mic();
        else if (act == "submit_prompt") {
            std::string p = whu::trim(j.get_str("prompt"));
            if (!p.empty()) {
                std::lock_guard<std::mutex> lk(g_ovMtx);
                g_ov.pendingPrompt = p;
                g_ov.lastUserPrompt = p;
                g_ov.sending = true;
                g_ov.promptNonce++;
            }
        }
        return {200, "application/json; charset=utf-8", "{\"ok\":true,\"state\":" + overlay_json() + "}", {}};
    }
    if (req.path == "/api/pair/info") {
        return {200, "application/json; charset=utf-8", build_pair_info_json(), {}};
    }
    if (req.path == "/api/pair/rotate" && req.method == "POST") {
        {
            std::lock_guard<std::mutex> lk(g_pairMtx);
            g_pairToken = random_token();
            save_pair_config();
        }
        return {200, "application/json; charset=utf-8", build_pair_info_json(), {}};
    }
    if (req.path == "/api/pair/sync-apps" && req.method == "POST") {
        auto j = whu::parse_json(req.body);
        int cnt = 0;
        {
            std::lock_guard<std::mutex> lk(g_pairMtx);
            g_pairApps.clear();
            for (const auto& a : j.get("apps").arr) {
                PairApp pa;
                pa.id = a.get_str("id");
                pa.name = a.get_str("name");
                pa.target = a.get_str("target");
                pa.enabled = !a.has("enabled") || a.get_bool("enabled", true);
                for (const auto& al : a.get("aliases").arr) {
                    if (al.is_str() && !al.str.empty()) pa.aliases.push_back(al.str);
                }
                if (!pa.name.empty() && !pa.target.empty()) {
                    if (pa.enabled) cnt++;
                    g_pairApps.push_back(pa);
                }
            }
            save_pair_config();
        }
        return {200, "application/json; charset=utf-8", "{\"ok\":true,\"appsCount\":" + std::to_string(cnt) + "}", {}};
    }
    if (req.path == "/api/window/state") {
        std::lock_guard<std::mutex> lk(g_winMtx);
        return {200, "application/json; charset=utf-8",
            "{\"action\":" + whu::json_quote(g_winState.action) +
            ",\"nonce\":" + std::to_string(g_winState.nonce) +
            ",\"maximized\":" + (g_winState.maximized ? "true" : "false") +
            ",\"fullscreen\":" + (g_winState.fullscreen ? "true" : "false") + "}", {}};
    }
    if (req.path == "/api/window/action" && req.method == "POST") {
        auto j = whu::parse_json(req.body);
        std::string act = j.get_str("action");
        int code = act == "minimize" ? 1 : act == "toggle_maximize" ? 2 : act == "toggle_fullscreen" ? 3 : act == "close" ? 4 : 0;
        if (code > 0) {
            { std::lock_guard<std::mutex> lk(g_winMtx); g_winState.action = act; g_winState.nonce++; }
            if (g_hwnd) PostMessageW(g_hwnd, WM_APP + 10, (WPARAM)code, 0);
            return {200, "application/json; charset=utf-8", "{\"ok\":true}", {}};
        }
        return {400, "application/json; charset=utf-8", "{\"ok\":false}", {}};
    }
    if (req.path == "/api/window/sync" && req.method == "POST") {
        return {200, "application/json; charset=utf-8", "{\"ok\":true}", {}};
    }
    return whu::serve_static_file(g_wwwDir, req.path);
}

static whu::HttpRes route_pair_bridge(const whu::HttpReq& req) {
    std::vector<std::pair<std::string, std::string>> cors = {
        {"Access-Control-Allow-Origin", "*"},
        {"Access-Control-Allow-Methods", "GET, POST, OPTIONS"},
        {"Access-Control-Allow-Headers", "Content-Type, X-Bridge-Token"},
    };
    if (req.method == "OPTIONS") return {204, "text/plain", "", cors};

    auto it = req.headers.find("x-bridge-token");
    std::string provided = it == req.headers.end() ? "" : it->second;
    bool okTok = false;
    {
        std::lock_guard<std::mutex> lk(g_pairMtx);
        okTok = !g_pairToken.empty() && provided == g_pairToken;
    }
    if (!okTok) {
        return {401, "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Invalid pairing token.\"}", cors};
    }

    auto apps_json = []() {
        std::lock_guard<std::mutex> lk(g_pairMtx);
        std::string s = "[";
        bool first = true;
        for (const auto& a : g_pairApps) {
            if (!a.enabled) continue;
            if (!first) s += ",";
            first = false;
            s += "{\"id\":" + whu::json_quote(a.id) + ",\"name\":" + whu::json_quote(a.name) + ",\"target\":" + whu::json_quote(a.target) + "}";
        }
        return s + "]";
    };

    if (req.path == "/health") {
        return {200, "application/json; charset=utf-8",
            "{\"ok\":true,\"pcName\":" + whu::json_quote(get_pc_name()) +
            ",\"platform\":\"win32\",\"version\":" + whu::json_quote(APP_VERSION) +
            ",\"apps\":" + apps_json() + "}", cors};
    }
    if (req.path == "/apps") {
        return {200, "application/json; charset=utf-8", "{\"ok\":true,\"apps\":" + apps_json() + "}", cors};
    }
    if (req.path == "/execute" && req.method == "POST") {
        auto j = whu::parse_json(req.body);
        std::string kind = j.get_str("kind");
        if (kind == "pause_music" || kind == "unpause_music" || kind == "toggle_music") {
            toggle_media_key();
            return {200, "application/json; charset=utf-8", "{\"ok\":true,\"message\":\"Toggled media playback.\"}", cors};
        }
        if (kind == "open_app") {
            std::string lookup = whu::to_lower(whu::trim(j.get_str("appName", j.get_str("target"))));
            std::string target;
            {
                std::lock_guard<std::mutex> lk(g_pairMtx);
                for (const auto& a : g_pairApps) {
                    if (!a.enabled) continue;
                    if (whu::to_lower(a.name) == lookup || whu::to_lower(a.target) == lookup) { target = a.target; break; }
                    for (const auto& al : a.aliases) {
                        if (whu::to_lower(al) == lookup) { target = a.target; break; }
                    }
                    if (!target.empty()) break;
                }
            }
            if (target.empty()) {
                return {403, "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"App is not in the enabled Approved Apps list.\"}", cors};
            }
            std::string msg;
            bool ok = run_open_app(target, msg);
            return {ok ? 200 : 400, "application/json; charset=utf-8",
                "{\"ok\":" + std::string(ok ? "true" : "false") + ",\"message\":" + whu::json_quote(msg) + "}", cors};
        }
        return {400, "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Unsupported command.\"}", cors};
    }
    return {404, "application/json; charset=utf-8", "{\"ok\":false}", cors};
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
        case WM_SIZE:
            resize_webview();
            if (wp == SIZE_MAXIMIZED || wp == SIZE_RESTORED) {
                std::lock_guard<std::mutex> lk(g_winMtx);
                g_winState.maximized = (wp == SIZE_MAXIMIZED);
            }
            return 0;
        case WM_NCHITTEST: {
            LRESULT hit = DefWindowProcW(hwnd, msg, wp, lp);
            if (hit == HTCLIENT && !IsZoomed(hwnd)) {
                POINT pt{(short)LOWORD(lp), (short)HIWORD(lp)};
                ScreenToClient(hwnd, &pt);
                RECT rc{}; GetClientRect(hwnd, &rc);
                const int b = 6;
                bool l = pt.x < b, r = pt.x >= rc.right - b;
                bool t = pt.y < b, bot = pt.y >= rc.bottom - b;
                if (t && l) return HTTOPLEFT;
                if (t && r) return HTTOPRIGHT;
                if (bot && l) return HTBOTTOMLEFT;
                if (bot && r) return HTBOTTOMRIGHT;
                if (l) return HTLEFT;
                if (r) return HTRIGHT;
                if (t) return HTTOP;
                if (bot) return HTBOTTOM;
                if (pt.y < 42 && pt.x < rc.right - 260) return HTCAPTION;
            }
            return hit;
        }
        case WM_HOTKEY:
            if (wp == HOTKEY_TOGGLE_BAR) {
                bool folded = false;
                { std::lock_guard<std::mutex> lk(g_ovMtx); folded = g_ov.folded; }
                if (folded) trigger_unfold(); else trigger_fold();
            } else if (wp == HOTKEY_TOGGLE_MIC) {
                trigger_toggle_mic();
            }
            return 0;
        case WM_TRAY:
            if (lp == WM_RBUTTONUP) show_tray_menu(hwnd);
            else if (lp == WM_LBUTTONDBLCLK) trigger_unfold();
            return 0;
        case WM_APP + 10:
            if (wp == 1) ShowWindow(hwnd, SW_MINIMIZE);
            else if (wp == 2) ShowWindow(hwnd, IsZoomed(hwnd) ? SW_RESTORE : SW_MAXIMIZE);
            else if (wp == 3) ShowWindow(hwnd, IsZoomed(hwnd) ? SW_RESTORE : SW_MAXIMIZE);
            else if (wp == 4) PostMessageW(hwnd, WM_CLOSE, 0, 0);
            return 0;
        case WM_APP + 12:
            sync_overlay_visibility();
            return 0;
        case WM_DESTROY:
            UnregisterHotKey(hwnd, HOTKEY_TOGGLE_BAR);
            UnregisterHotKey(hwnd, HOTKEY_TOGGLE_MIC);
            Shell_NotifyIconW(NIM_DELETE, &g_nid);
            g_running.store(false);
            if (g_webview) { g_webview->Release(); g_webview = nullptr; }
            if (g_controller) { g_controller->Close(); g_controller->Release(); g_controller = nullptr; }
            PostQuitMessage(0);
            return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

typedef HRESULT(STDAPICALLTYPE* PFN_CreateWv2Env)(PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions*, ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE, LPWSTR, int nCmdShow) {
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    WSADATA wsa{};
    WSAStartup(MAKEWORD(2, 2), &wsa);

    std::wstring exeDir = whu::get_exe_dir();
    g_wwwDir = exeDir + L"\\www";
    load_pair_config();

    SOCKET mainSrv = whu::start_http_server("127.0.0.1", APP_PORT, g_running, route_main);
    SOCKET pairSrv = whu::start_http_server("0.0.0.0", PAIR_PORT, g_running, route_pair_bridge);
    g_pairListening.store(pairSrv != INVALID_SOCKET);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));
    wc.hbrBackground = CreateSolidBrush(RGB(0, 0, 0));
    wc.lpszClassName = MAIN_CLASS;
    wc.hIcon = LoadIconW(hInst, MAKEINTRESOURCEW(1));
    wc.hIconSm = wc.hIcon;
    RegisterClassExW(&wc);

    WNDCLASSEXW oc{};
    oc.cbSize = sizeof(oc);
    oc.lpfnWndProc = OverlayProc;
    oc.hInstance = hInst;
    oc.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));
    oc.lpszClassName = OVERLAY_CLASS;
    RegisterClassExW(&oc);

    int sw = GetSystemMetrics(SM_CXSCREEN), sh = GetSystemMetrics(SM_CYSCREEN);
    int w = 1180, h = 760;
    g_hwnd = CreateWindowExW(
        0, MAIN_CLASS, APP_TITLE,
        WS_POPUP | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU,
        (sw - w) / 2, (sh - h) / 2, w, h,
        nullptr, nullptr, hInst, nullptr
    );

    g_overlayHwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TOOLWINDOW,
        OVERLAY_CLASS, L"Aether Bar",
        WS_POPUP,
        (sw - 380) / 2, 18, 380, 46,
        nullptr, nullptr, hInst, nullptr
    );
    SetLayeredWindowAttributes(g_overlayHwnd, 0, 232, LWA_ALPHA);

    // Global hotkeys: Ctrl+Shift+Space (fold/unfold) & Ctrl+Shift+M (toggle mic)
    RegisterHotKey(g_hwnd, HOTKEY_TOGGLE_BAR, MOD_CONTROL | MOD_SHIFT, VK_SPACE);
    RegisterHotKey(g_hwnd, HOTKEY_TOGGLE_MIC, MOD_CONTROL | MOD_SHIFT, 'M');

    // System tray icon
    g_nid.cbSize = sizeof(g_nid);
    g_nid.hWnd = g_hwnd;
    g_nid.uID = 1;
    g_nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    g_nid.uCallbackMessage = WM_TRAY;
    g_nid.hIcon = wc.hIcon;
    wcscpy(g_nid.szTip, L"Aether v1.0.000");
    Shell_NotifyIconW(NIM_ADD, &g_nid);

    ShowWindow(g_hwnd, nCmdShow);
    UpdateWindow(g_hwnd);

    std::wstring loaderPath = exeDir + L"\\WebView2Loader.dll";
    HMODULE hLoader = LoadLibraryW(loaderPath.c_str());
    if (!hLoader) hLoader = LoadLibraryW(L"WebView2Loader.dll");
    PFN_CreateWv2Env pfnCreate = hLoader
        ? (PFN_CreateWv2Env)GetProcAddress(hLoader, "CreateCoreWebView2EnvironmentWithOptions")
        : nullptr;
    if (pfnCreate) {
        std::wstring dataDir = whu::get_local_app_data(L"Aether") + L"\\WebView2";
        pfnCreate(nullptr, dataDir.c_str(), nullptr, new EnvHandler());
    } else {
        MessageBoxW(g_hwnd, L"WebView2Loader.dll not found next to Aether.exe.", APP_TITLE, MB_ICONERROR | MB_OK);
    }

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    g_running.store(false);
    if (mainSrv != INVALID_SOCKET) closesocket(mainSrv);
    if (pairSrv != INVALID_SOCKET) closesocket(pairSrv);
    WSACleanup();
    CoUninitialize();
    return 0;
}
