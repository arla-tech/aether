#pragma once

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <winhttp.h>
#include <shlobj.h>
#include <shellapi.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <functional>
#include <iomanip>
#include <map>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

namespace whu {

inline std::wstring utf8_to_wide(const std::string& s) {
    if (s.empty()) return L"";
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
    if (n <= 0) return L"";
    std::wstring out((size_t)n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), &out[0], n);
    return out;
}

inline std::string wide_to_utf8(const std::wstring& w) {
    if (w.empty()) return "";
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    if (n <= 0) return "";
    std::string out((size_t)n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &out[0], n, nullptr, nullptr);
    return out;
}

inline std::string to_lower(std::string s) {
    for (char& c : s) c = (char)std::tolower((unsigned char)c);
    return s;
}

inline std::string trim(const std::string& s) {
    size_t a = 0, b = s.size();
    while (a < b && std::isspace((unsigned char)s[a])) a++;
    while (b > a && std::isspace((unsigned char)s[b - 1])) b--;
    return s.substr(a, b - a);
}

inline std::string json_escape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char c : s) {
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", (unsigned)c);
                    out += buf;
                } else {
                    out += (char)c;
                }
        }
    }
    return out;
}

inline std::string json_quote(const std::string& s) {
    return "\"" + json_escape(s) + "\"";
}

// ── Minimal complete JSON DOM (object / array / string / number / bool / null) ──
struct JsonVal {
    enum Type { Null, Bool, Num, Str, Arr, Obj } type = Null;
    bool b = false;
    double num = 0.0;
    std::string str;
    std::vector<JsonVal> arr;
    std::map<std::string, JsonVal> obj;

    bool is_null() const { return type == Null; }
    bool is_obj() const { return type == Obj; }
    bool is_arr() const { return type == Arr; }
    bool is_str() const { return type == Str; }
    bool is_bool() const { return type == Bool; }
    bool is_num() const { return type == Num; }

    bool has(const std::string& k) const {
        return type == Obj && obj.find(k) != obj.end();
    }
    const JsonVal& get(const std::string& k) const {
        static JsonVal empty;
        if (type != Obj) return empty;
        auto it = obj.find(k);
        return it == obj.end() ? empty : it->second;
    }
    std::string get_str(const std::string& k, const std::string& def = "") const {
        const auto& v = get(k);
        return v.type == Str ? v.str : def;
    }
    bool get_bool(const std::string& k, bool def = false) const {
        const auto& v = get(k);
        return v.type == Bool ? v.b : def;
    }
    double get_num(const std::string& k, double def = 0.0) const {
        const auto& v = get(k);
        return v.type == Num ? v.num : def;
    }
    std::string dump() const {
        switch (type) {
            case Null: return "null";
            case Bool: return b ? "true" : "false";
            case Num: {
                char buf[64];
                if (num == (double)(long long)num) std::snprintf(buf, sizeof(buf), "%lld", (long long)num);
                else std::snprintf(buf, sizeof(buf), "%.6g", num);
                return buf;
            }
            case Str: return json_quote(str);
            case Arr: {
                std::string o = "[";
                for (size_t i = 0; i < arr.size(); i++) {
                    if (i) o += ",";
                    o += arr[i].dump();
                }
                return o + "]";
            }
            case Obj: {
                std::string o = "{";
                bool first = true;
                for (const auto& kv : obj) {
                    if (!first) o += ",";
                    first = false;
                    o += json_quote(kv.first) + ":" + kv.second.dump();
                }
                return o + "}";
            }
        }
        return "null";
    }
};

class JsonParser {
    const std::string& s_;
    size_t p_ = 0;

    void skip() {
        while (p_ < s_.size() && (s_[p_] == ' ' || s_[p_] == '\t' || s_[p_] == '\r' || s_[p_] == '\n')) p_++;
    }
    static void append_utf8(std::string& out, uint32_t cp) {
        if (cp <= 0x7F) out += (char)cp;
        else if (cp <= 0x7FF) {
            out += (char)(0xC0 | (cp >> 6));
            out += (char)(0x80 | (cp & 0x3F));
        } else if (cp <= 0xFFFF) {
            out += (char)(0xE0 | (cp >> 12));
            out += (char)(0x80 | ((cp >> 6) & 0x3F));
            out += (char)(0x80 | (cp & 0x3F));
        } else {
            out += (char)(0xF0 | (cp >> 18));
            out += (char)(0x80 | ((cp >> 12) & 0x3F));
            out += (char)(0x80 | ((cp >> 6) & 0x3F));
            out += (char)(0x80 | (cp & 0x3F));
        }
    }
    uint32_t parse_hex4() {
        uint32_t v = 0;
        for (int i = 0; i < 4 && p_ < s_.size(); i++, p_++) {
            char c = s_[p_];
            v <<= 4;
            if (c >= '0' && c <= '9') v |= (uint32_t)(c - '0');
            else if (c >= 'a' && c <= 'f') v |= (uint32_t)(c - 'a' + 10);
            else if (c >= 'A' && c <= 'F') v |= (uint32_t)(c - 'A' + 10);
        }
        return v;
    }
    std::string parse_string() {
        std::string out;
        if (p_ >= s_.size() || s_[p_] != '"') return out;
        p_++;
        while (p_ < s_.size()) {
            char c = s_[p_++];
            if (c == '"') break;
            if (c == '\\' && p_ < s_.size()) {
                char e = s_[p_++];
                switch (e) {
                    case '"': out += '"'; break;
                    case '\\': out += '\\'; break;
                    case '/': out += '/'; break;
                    case 'b': out += '\b'; break;
                    case 'f': out += '\f'; break;
                    case 'n': out += '\n'; break;
                    case 'r': out += '\r'; break;
                    case 't': out += '\t'; break;
                    case 'u': {
                        uint32_t cp = parse_hex4();
                        if (cp >= 0xD800 && cp <= 0xDBFF && p_ + 6 <= s_.size() && s_[p_] == '\\' && s_[p_ + 1] == 'u') {
                            p_ += 2;
                            uint32_t lo = parse_hex4();
                            if (lo >= 0xDC00 && lo <= 0xDFFF) {
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (lo - 0xDC00));
                            }
                        }
                        append_utf8(out, cp);
                        break;
                    }
                    default: out += e; break;
                }
            } else {
                out += c;
            }
        }
        return out;
    }
    JsonVal parse_val(int depth) {
        skip();
        JsonVal v;
        if (depth > 48 || p_ >= s_.size()) return v;
        char c = s_[p_];
        if (c == '{') {
            v.type = JsonVal::Obj;
            p_++;
            skip();
            if (p_ < s_.size() && s_[p_] == '}') { p_++; return v; }
            while (p_ < s_.size()) {
                skip();
                if (s_[p_] != '"') break;
                std::string k = parse_string();
                skip();
                if (p_ < s_.size() && s_[p_] == ':') p_++;
                v.obj[k] = parse_val(depth + 1);
                skip();
                if (p_ < s_.size() && s_[p_] == ',') { p_++; continue; }
                if (p_ < s_.size() && s_[p_] == '}') { p_++; break; }
                break;
            }
            return v;
        }
        if (c == '[') {
            v.type = JsonVal::Arr;
            p_++;
            skip();
            if (p_ < s_.size() && s_[p_] == ']') { p_++; return v; }
            while (p_ < s_.size()) {
                v.arr.push_back(parse_val(depth + 1));
                skip();
                if (p_ < s_.size() && s_[p_] == ',') { p_++; continue; }
                if (p_ < s_.size() && s_[p_] == ']') { p_++; break; }
                break;
            }
            return v;
        }
        if (c == '"') { v.type = JsonVal::Str; v.str = parse_string(); return v; }
        if (c == 't' && s_.compare(p_, 4, "true") == 0) { v.type = JsonVal::Bool; v.b = true; p_ += 4; return v; }
        if (c == 'f' && s_.compare(p_, 5, "false") == 0) { v.type = JsonVal::Bool; v.b = false; p_ += 5; return v; }
        if (c == 'n' && s_.compare(p_, 4, "null") == 0) { v.type = JsonVal::Null; p_ += 4; return v; }
        if (c == '-' || (c >= '0' && c <= '9')) {
            size_t start = p_;
            while (p_ < s_.size() && (std::isdigit((unsigned char)s_[p_]) || s_[p_] == '-' || s_[p_] == '+' || s_[p_] == '.' || s_[p_] == 'e' || s_[p_] == 'E')) p_++;
            v.type = JsonVal::Num;
            v.num = std::strtod(s_.substr(start, p_ - start).c_str(), nullptr);
            return v;
        }
        return v;
    }
public:
    explicit JsonParser(const std::string& s) : s_(s) {}
    JsonVal parse() { return parse_val(0); }
};

inline JsonVal parse_json(const std::string& s) {
    JsonParser p(s);
    return p.parse();
}

// ── File / Path helpers ──
inline std::wstring get_exe_dir() {
    wchar_t buf[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, buf, MAX_PATH);
    std::wstring p(buf);
    size_t pos = p.find_last_of(L"\\/");
    return pos == std::wstring::npos ? L"." : p.substr(0, pos);
}

inline std::wstring get_local_app_data(const std::wstring& appFolder) {
    wchar_t buf[MAX_PATH] = {};
    if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, buf))) {
        std::wstring d = std::wstring(buf) + L"\\" + appFolder;
        CreateDirectoryW(d.c_str(), nullptr);
        return d;
    }
    return get_exe_dir();
}

inline bool read_file_bytes(const std::wstring& path, std::string& out) {
    FILE* f = _wfopen(path.c_str(), L"rb");
    if (!f) return false;
    out.clear();
    char buf[8192];
    size_t n = 0;
    while ((n = std::fread(buf, 1, sizeof(buf), f)) > 0) {
        out.append(buf, n);
    }
    std::fclose(f);
    return true;
}

inline std::string mime_for_path(const std::string& p) {
    std::string l = to_lower(p);
    auto ends = [&](const char* ext) {
        size_t el = std::strlen(ext);
        return l.size() >= el && l.compare(l.size() - el, el, ext) == 0;
    };
    if (ends(".html") || ends(".htm")) return "text/html; charset=utf-8";
    if (ends(".js") || ends(".mjs")) return "application/javascript; charset=utf-8";
    if (ends(".css")) return "text/css; charset=utf-8";
    if (ends(".json")) return "application/json; charset=utf-8";
    if (ends(".svg")) return "image/svg+xml";
    if (ends(".png")) return "image/png";
    if (ends(".jpg") || ends(".jpeg")) return "image/jpeg";
    if (ends(".ico")) return "image/x-icon";
    if (ends(".woff2")) return "font/woff2";
    if (ends(".woff")) return "font/woff";
    if (ends(".wasm")) return "application/wasm";
    if (ends(".txt") || ends(".md")) return "text/plain; charset=utf-8";
    return "application/octet-stream";
}

// ── WinHTTP client (GET / POST HTTPS & HTTP) ──
struct HttpResp {
    int status = 0;
    std::string body;
    std::string error;
};

inline HttpResp winhttp_request(
    const std::string& method,
    const std::string& url,
    const std::vector<std::pair<std::string, std::string>>& headers,
    const std::string& body
) {
    HttpResp resp;
    std::wstring wurl = utf8_to_wide(url);
    URL_COMPONENTS uc{};
    uc.dwStructSize = sizeof(uc);
    wchar_t host[256] = {}, path[2048] = {};
    uc.lpszHostName = host; uc.dwHostNameLength = 256;
    uc.lpszUrlPath = path; uc.dwUrlPathLength = 2048;
    if (!WinHttpCrackUrl(wurl.c_str(), (DWORD)wurl.size(), 0, &uc)) {
        resp.error = "Invalid URL.";
        return resp;
    }

    HINTERNET hSession = WinHttpOpen(L"AetherNative/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (!hSession) { resp.error = "WinHttpOpen failed."; return resp; }
    WinHttpSetTimeouts(hSession, 10000, 15000, 30000, 60000);

    HINTERNET hConn = WinHttpConnect(hSession, host, uc.nPort, 0);
    if (!hConn) { WinHttpCloseHandle(hSession); resp.error = "Connection failed."; return resp; }

    DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    HINTERNET hReq = WinHttpOpenRequest(hConn, utf8_to_wide(method).c_str(), path[0] ? path : L"/", nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, flags);
    if (!hReq) { WinHttpCloseHandle(hConn); WinHttpCloseHandle(hSession); resp.error = "Request open failed."; return resp; }

    std::wstring hdrs;
    for (const auto& kv : headers) {
        hdrs += utf8_to_wide(kv.first + ": " + kv.second + "\r\n");
    }
    if (!hdrs.empty()) {
        WinHttpAddRequestHeaders(hReq, hdrs.c_str(), (DWORD)hdrs.size(), WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE);
    }

    BOOL ok = WinHttpSendRequest(
        hReq,
        WINHTTP_NO_ADDITIONAL_HEADERS, 0,
        body.empty() ? WINHTTP_NO_REQUEST_DATA : (LPVOID)body.data(),
        (DWORD)body.size(), (DWORD)body.size(), 0
    );
    if (ok) ok = WinHttpReceiveResponse(hReq, nullptr);
    if (!ok) {
        resp.error = "HTTP request failed (code " + std::to_string(GetLastError()) + ").";
        WinHttpCloseHandle(hReq); WinHttpCloseHandle(hConn); WinHttpCloseHandle(hSession);
        return resp;
    }

    DWORD statusCode = 0, statusSize = sizeof(statusCode);
    WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &statusSize, WINHTTP_NO_HEADER_INDEX);
    resp.status = (int)statusCode;

    DWORD avail = 0;
    while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
        std::string chunk(avail, '\0');
        DWORD read = 0;
        if (WinHttpReadData(hReq, &chunk[0], avail, &read) && read > 0) {
            resp.body.append(chunk.data(), read);
        } else break;
    }

    WinHttpCloseHandle(hReq);
    WinHttpCloseHandle(hConn);
    WinHttpCloseHandle(hSession);
    return resp;
}

// ── Shared AI Provider Helpers (works identically for Aether & Aether Notes) ──
inline std::string provider_base_url(const std::string& ptype, const std::string& customUrl) {
    if (ptype == "openai") return "https://api.openai.com/v1";
    if (ptype == "groq") return "https://api.groq.com/openai/v1";
    if (ptype == "openrouter") return "https://openrouter.ai/api/v1";
    if (ptype == "deepseek") return "https://api.deepseek.com/v1";
    if (ptype == "ollama") {
        std::string u = customUrl.empty() ? "http://127.0.0.1:11434/v1" : trim(customUrl);
        while (!u.empty() && u.back() == '/') u.pop_back();
        if (u.size() < 3 || u.compare(u.size() - 3, 3, "/v1") != 0) u += "/v1";
        return u;
    }
    std::string u = trim(customUrl);
    while (!u.empty() && u.back() == '/') u.pop_back();
    return u;
}

inline std::vector<std::string> infer_providers_from_key(const std::string& key) {
    std::string k = trim(key);
    if (k.rfind("AIza", 0) == 0) return {"gemini"};
    if (k.rfind("sk-ant-", 0) == 0) return {"anthropic"};
    if (k.rfind("sk-or-", 0) == 0) return {"openrouter"};
    if (k.rfind("gsk_", 0) == 0) return {"groq"};
    if (k.rfind("sk-proj-", 0) == 0) return {"openai"};
    if (k.rfind("sk-", 0) == 0) return {"openai", "deepseek"};
    return {"openai", "gemini", "anthropic", "groq", "openrouter", "deepseek"};
}

inline std::pair<int, std::string> handle_ai_detect(const std::string& reqBody) {
    JsonVal b = parse_json(reqBody);
    std::string apiKey = trim(b.get_str("apiKey"));
    std::string preferred = trim(b.get_str("preferredProviderType"));
    std::string baseUrl = trim(b.get_str("baseUrl"));

    std::vector<std::string> cands = preferred.empty()
        ? infer_providers_from_key(apiKey)
        : std::vector<std::string>{preferred};

    std::string lastErr = "Could not verify API key.";
    for (const auto& pt : cands) {
        if (pt == "gemini") {
            if (apiKey.empty()) { lastErr = "Gemini API key is required."; continue; }
            auto r = winhttp_request("GET", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", {{"x-goog-api-key", apiKey}}, "");
            if (r.status == 200) {
                JsonVal d = parse_json(r.body);
                JsonVal models; models.type = JsonVal::Arr;
                JsonVal details; details.type = JsonVal::Obj;
                for (const auto& m : d.get("models").arr) {
                    std::string id = m.get_str("name");
                    if (id.rfind("models/", 0) == 0) id = id.substr(7);
                    if (id.empty() || id.find("gemini") == std::string::npos) continue;
                    JsonVal mv; mv.type = JsonVal::Str; mv.str = id;
                    models.arr.push_back(mv);
                    JsonVal det; det.type = JsonVal::Obj;
                    JsonVal idv; idv.type = JsonVal::Str; idv.str = id;
                    JsonVal dnv; dnv.type = JsonVal::Str; dnv.str = m.get_str("displayName", id);
                    det.obj["id"] = idv;
                    det.obj["displayName"] = dnv;
                    details.obj[id] = det;
                    if (models.arr.size() >= 60) break;
                }
                JsonVal out; out.type = JsonVal::Obj;
                JsonVal pv; pv.type = JsonVal::Str; pv.str = "gemini";
                out.obj["providerType"] = pv;
                out.obj["models"] = models;
                out.obj["modelDetails"] = details;
                return {200, out.dump()};
            }
            lastErr = r.error.empty() ? parse_json(r.body).get("error").get_str("message", "Gemini check failed.") : r.error;
        } else if (pt == "anthropic") {
            if (apiKey.empty()) { lastErr = "Anthropic API key is required."; continue; }
            auto r = winhttp_request("GET", "https://api.anthropic.com/v1/models", {{"x-api-key", apiKey}, {"anthropic-version", "2023-06-01"}}, "");
            if (r.status == 200) {
                JsonVal d = parse_json(r.body);
                JsonVal models; models.type = JsonVal::Arr;
                for (const auto& m : d.get("data").arr) {
                    std::string id = m.get_str("id");
                    if (id.empty()) continue;
                    JsonVal mv; mv.type = JsonVal::Str; mv.str = id;
                    models.arr.push_back(mv);
                    if (models.arr.size() >= 40) break;
                }
                JsonVal out; out.type = JsonVal::Obj;
                JsonVal pv; pv.type = JsonVal::Str; pv.str = "anthropic";
                out.obj["providerType"] = pv;
                out.obj["models"] = models;
                return {200, out.dump()};
            }
            lastErr = r.error.empty() ? parse_json(r.body).get("error").get_str("message", "Anthropic check failed.") : r.error;
        } else {
            std::string base = provider_base_url(pt, baseUrl);
            if (base.empty()) { lastErr = "Base URL required."; continue; }
            std::vector<std::pair<std::string, std::string>> hdrs;
            if (!apiKey.empty()) hdrs.push_back({"Authorization", "Bearer " + apiKey});
            auto r = winhttp_request("GET", base + "/models", hdrs, "");
            if (r.status == 200) {
                JsonVal d = parse_json(r.body);
                JsonVal models; models.type = JsonVal::Arr;
                for (const auto& m : d.get("data").arr) {
                    std::string id = m.get_str("id");
                    if (id.empty()) continue;
                    JsonVal mv; mv.type = JsonVal::Str; mv.str = id;
                    models.arr.push_back(mv);
                    if (models.arr.size() >= 80) break;
                }
                JsonVal out; out.type = JsonVal::Obj;
                JsonVal pv; pv.type = JsonVal::Str; pv.str = pt;
                out.obj["providerType"] = pv;
                out.obj["models"] = models;
                return {200, out.dump()};
            }
            lastErr = r.error.empty() ? "Model check failed (" + std::to_string(r.status) + ")." : r.error;
        }
    }
    return {400, "{\"error\":" + json_quote(lastErr) + "}"};
}

inline std::pair<int, std::string> handle_ai_chat(const std::string& reqBody, const char* appTitle) {
    JsonVal b = parse_json(reqBody);
    std::string pt = trim(b.get_str("providerType"));
    std::string apiKey = trim(b.get_str("apiKey"));
    std::string baseUrl = trim(b.get_str("baseUrl"));
    std::string model = trim(b.get_str("model"));
    std::string sys = b.get_str("systemInstruction");
    const JsonVal& msgs = b.get("messages");

    if (pt.empty() || model.empty() || !msgs.is_arr() || msgs.arr.empty()) {
        return {400, "{\"error\":\"providerType, model, and messages are required.\"}"};
    }

    if (pt == "gemini") {
        if (apiKey.empty()) return {400, "{\"error\":\"Gemini API key is required.\"}"};
        JsonVal payload; payload.type = JsonVal::Obj;
        if (!sys.empty()) {
            JsonVal si; si.type = JsonVal::Obj;
            JsonVal parts; parts.type = JsonVal::Arr;
            JsonVal p0; p0.type = JsonVal::Obj;
            JsonVal tv; tv.type = JsonVal::Str; tv.str = sys;
            p0.obj["text"] = tv;
            parts.arr.push_back(p0);
            si.obj["parts"] = parts;
            payload.obj["systemInstruction"] = si;
        }
        JsonVal contents; contents.type = JsonVal::Arr;
        for (const auto& m : msgs.arr) {
            JsonVal c; c.type = JsonVal::Obj;
            JsonVal rv; rv.type = JsonVal::Str; rv.str = (m.get_str("role") == "assistant") ? "model" : "user";
            c.obj["role"] = rv;
            JsonVal parts; parts.type = JsonVal::Arr;
            JsonVal p0; p0.type = JsonVal::Obj;
            JsonVal tv; tv.type = JsonVal::Str; tv.str = m.get_str("content");
            p0.obj["text"] = tv;
            parts.arr.push_back(p0);
            c.obj["parts"] = parts;
            contents.arr.push_back(c);
        }
        payload.obj["contents"] = contents;
        std::string url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
        auto r = winhttp_request("POST", url, {{"Content-Type", "application/json"}, {"x-goog-api-key", apiKey}}, payload.dump());
        if (r.status != 200) {
            std::string msg = r.error.empty() ? parse_json(r.body).get("error").get_str("message", "Gemini error (" + std::to_string(r.status) + ").") : r.error;
            return {r.status > 0 ? r.status : 500, "{\"error\":" + json_quote(msg) + "}"};
        }
        JsonVal d = parse_json(r.body);
        std::string text;
        const auto& cands = d.get("candidates");
        if (cands.is_arr() && !cands.arr.empty()) {
            const auto& parts = cands.arr[0].get("content").get("parts");
            for (const auto& p : parts.arr) text += p.get_str("text");
        }
        return {200, "{\"text\":" + json_quote(text) + "}"};
    }

    if (pt == "anthropic") {
        if (apiKey.empty()) return {400, "{\"error\":\"Anthropic API key is required.\"}"};
        JsonVal payload; payload.type = JsonVal::Obj;
        JsonVal mv; mv.type = JsonVal::Str; mv.str = model; payload.obj["model"] = mv;
        JsonVal mt; mt.type = JsonVal::Num; mt.num = 4096; payload.obj["max_tokens"] = mt;
        if (!sys.empty()) { JsonVal sv; sv.type = JsonVal::Str; sv.str = sys; payload.obj["system"] = sv; }
        JsonVal am; am.type = JsonVal::Arr;
        for (const auto& m : msgs.arr) {
            JsonVal item; item.type = JsonVal::Obj;
            JsonVal rv; rv.type = JsonVal::Str; rv.str = m.get_str("role", "user");
            JsonVal cv; cv.type = JsonVal::Str; cv.str = m.get_str("content");
            item.obj["role"] = rv; item.obj["content"] = cv;
            am.arr.push_back(item);
        }
        payload.obj["messages"] = am;
        auto r = winhttp_request("POST", "https://api.anthropic.com/v1/messages",
            {{"Content-Type", "application/json"}, {"x-api-key", apiKey}, {"anthropic-version", "2023-06-01"}}, payload.dump());
        if (r.status != 200) {
            std::string msg = r.error.empty() ? parse_json(r.body).get("error").get_str("message", "Anthropic error.") : r.error;
            return {r.status > 0 ? r.status : 500, "{\"error\":" + json_quote(msg) + "}"};
        }
        JsonVal d = parse_json(r.body);
        std::string text;
        for (const auto& blk : d.get("content").arr) {
            if (blk.get_str("type") == "text") text += blk.get_str("text");
        }
        return {200, "{\"text\":" + json_quote(text) + "}"};
    }

    std::string base = provider_base_url(pt, baseUrl);
    if (base.empty()) return {400, "{\"error\":\"Base URL required.\"}"};
    JsonVal payload; payload.type = JsonVal::Obj;
    JsonVal mv; mv.type = JsonVal::Str; mv.str = model; payload.obj["model"] = mv;
    JsonVal om; om.type = JsonVal::Arr;
    if (!sys.empty()) {
        JsonVal sm; sm.type = JsonVal::Obj;
        JsonVal rv; rv.type = JsonVal::Str; rv.str = "system";
        JsonVal cv; cv.type = JsonVal::Str; cv.str = sys;
        sm.obj["role"] = rv; sm.obj["content"] = cv;
        om.arr.push_back(sm);
    }
    for (const auto& m : msgs.arr) {
        JsonVal item; item.type = JsonVal::Obj;
        JsonVal rv; rv.type = JsonVal::Str; rv.str = m.get_str("role", "user");
        JsonVal cv; cv.type = JsonVal::Str; cv.str = m.get_str("content");
        item.obj["role"] = rv; item.obj["content"] = cv;
        om.arr.push_back(item);
    }
    payload.obj["messages"] = om;
    std::vector<std::pair<std::string, std::string>> hdrs = {{"Content-Type", "application/json"}};
    if (!apiKey.empty()) hdrs.push_back({"Authorization", "Bearer " + apiKey});
    if (pt == "openrouter") hdrs.push_back({"X-Title", appTitle});
    auto r = winhttp_request("POST", base + "/chat/completions", hdrs, payload.dump());
    if (r.status != 200) {
        std::string msg = r.error.empty() ? "Provider error (" + std::to_string(r.status) + ")." : r.error;
        JsonVal errObj = parse_json(r.body);
        if (errObj.get("error").is_str()) msg = errObj.get_str("error");
        else if (errObj.get("error").is_obj()) msg = errObj.get("error").get_str("message", msg);
        return {r.status > 0 ? r.status : 500, "{\"error\":" + json_quote(msg) + "}"};
    }
    JsonVal d = parse_json(r.body);
    std::string text;
    if (d.get("choices").is_arr() && !d.get("choices").arr.empty()) {
        text = d.get("choices").arr[0].get("message").get_str("content");
    }
    return {200, "{\"text\":" + json_quote(text) + "}"};
}

inline std::pair<int, std::string> handle_ai_transcribe(const std::string& reqBody) {
    JsonVal b = parse_json(reqBody);
    std::string audio = b.get_str("audioBase64");
    std::string mime = b.get_str("mimeType", "audio/webm");
    std::string apiKey = trim(b.get_str("apiKey"));
    size_t semi = mime.find(';');
    if (semi != std::string::npos) mime = mime.substr(0, semi);
    if (audio.empty() || apiKey.empty()) {
        return {400, "{\"error\":\"Audio data and Gemini API key are required for fallback transcription.\"}"};
    }
    std::string payload =
        "{\"contents\":[{\"parts\":[{\"inlineData\":{\"mimeType\":" + json_quote(mime) +
        ",\"data\":" + json_quote(audio) + "}},{\"text\":\"Transcribe this audio accurately. Output only the spoken words.\"}]}]}";
    auto r = winhttp_request("POST",
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {{"Content-Type", "application/json"}, {"x-goog-api-key", apiKey}}, payload);
    if (r.status != 200) {
        return {r.status > 0 ? r.status : 500, "{\"error\":\"Transcription failed.\"}"};
    }
    JsonVal d = parse_json(r.body);
    std::string text;
    const auto& cands = d.get("candidates");
    if (cands.is_arr() && !cands.arr.empty()) {
        for (const auto& p : cands.arr[0].get("content").get("parts").arr) text += p.get_str("text");
    }
    return {200, "{\"text\":" + json_quote(trim(text)) + "}"};
}

// ── Tiny threaded Winsock2 HTTP/1.1 Server ──
struct HttpReq {
    std::string method;
    std::string path;
    std::string query;
    std::map<std::string, std::string> headers;
    std::string body;
};

struct HttpRes {
    int status = 200;
    std::string content_type = "application/json; charset=utf-8";
    std::string body;
    std::vector<std::pair<std::string, std::string>> extra_headers;
};

inline std::string query_param(const std::string& q, const std::string& key) {
    size_t pos = 0;
    while (pos < q.size()) {
        size_t amp = q.find('&', pos);
        std::string pair = q.substr(pos, amp == std::string::npos ? q.size() - pos : amp - pos);
        size_t eq = pair.find('=');
        if (eq != std::string::npos && pair.substr(0, eq) == key) return pair.substr(eq + 1);
        if (amp == std::string::npos) break;
        pos = amp + 1;
    }
    return "";
}

inline std::string status_text(int code) {
    switch (code) {
        case 200: return "OK";
        case 204: return "No Content";
        case 400: return "Bad Request";
        case 401: return "Unauthorized";
        case 403: return "Forbidden";
        case 404: return "Not Found";
        default:  return "Error";
    }
}

inline void handle_http_client(SOCKET sock, std::function<HttpRes(const HttpReq&)> handler) {
    std::string raw;
    char buf[8192];
    int headerEnd = -1;
    size_t contentLen = 0;

    DWORD timeoutMs = 15000;
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, (const char*)&timeoutMs, sizeof(timeoutMs));

    while (true) {
        int n = recv(sock, buf, sizeof(buf), 0);
        if (n <= 0) break;
        raw.append(buf, (size_t)n);
        if (headerEnd == -1) {
            size_t idx = raw.find("\r\n\r\n");
            if (idx != std::string::npos) {
                headerEnd = (int)idx + 4;
                std::string hdrPart = to_lower(raw.substr(0, idx));
                size_t cl = hdrPart.find("content-length:");
                if (cl != std::string::npos) {
                    size_t eol = hdrPart.find("\r\n", cl);
                    std::string val = trim(hdrPart.substr(cl + 15, eol == std::string::npos ? hdrPart.size() - (cl + 15) : eol - (cl + 15)));
                    contentLen = (size_t)std::strtoull(val.c_str(), nullptr, 10);
                    if (contentLen > 24 * 1024 * 1024) break;
                }
            }
        }
        if (headerEnd != -1 && raw.size() >= (size_t)headerEnd + contentLen) break;
    }

    if (headerEnd == -1) { closesocket(sock); return; }

    HttpReq req;
    std::string head = raw.substr(0, (size_t)headerEnd - 4);
    req.body = raw.substr((size_t)headerEnd, std::min(contentLen, raw.size() - (size_t)headerEnd));

    std::istringstream iss(head);
    std::string reqLine;
    std::getline(iss, reqLine);
    if (!reqLine.empty() && reqLine.back() == '\r') reqLine.pop_back();
    {
        std::istringstream rl(reqLine);
        std::string target;
        rl >> req.method >> target;
        size_t qpos = target.find('?');
        if (qpos != std::string::npos) {
            req.path = target.substr(0, qpos);
            req.query = target.substr(qpos + 1);
        } else {
            req.path = target;
        }
    }
    std::string line;
    while (std::getline(iss, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        size_t col = line.find(':');
        if (col != std::string::npos) {
            req.headers[to_lower(trim(line.substr(0, col)))] = trim(line.substr(col + 1));
        }
    }

    HttpRes res = handler(req);
    std::ostringstream oss;
    oss << "HTTP/1.1 " << res.status << " " << status_text(res.status) << "\r\n";
    oss << "Content-Type: " << res.content_type << "\r\n";
    oss << "Content-Length: " << res.body.size() << "\r\n";
    oss << "Cache-Control: no-store\r\n";
    oss << "Connection: close\r\n";
    for (const auto& kv : res.extra_headers) {
        oss << kv.first << ": " << kv.second << "\r\n";
    }
    oss << "\r\n";
    std::string out = oss.str();
    out.append(res.body);

    size_t sent = 0;
    while (sent < out.size()) {
        int n = send(sock, out.data() + sent, (int)std::min<size_t>(out.size() - sent, 65536), 0);
        if (n <= 0) break;
        sent += (size_t)n;
    }
    closesocket(sock);
}

inline SOCKET start_http_server(const char* bindIp, int port, std::atomic<bool>& running, std::function<HttpRes(const HttpReq&)> handler) {
    SOCKET srv = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (srv == INVALID_SOCKET) return INVALID_SOCKET;
    int opt = 1;
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, (const char*)&opt, sizeof(opt));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons((u_short)port);
    inet_pton(AF_INET, bindIp, &addr.sin_addr);
    if (bind(srv, (sockaddr*)&addr, sizeof(addr)) != 0 || listen(srv, 32) != 0) {
        closesocket(srv);
        return INVALID_SOCKET;
    }

    std::thread([srv, &running, handler]() {
        while (running.load()) {
            SOCKET cli = accept(srv, nullptr, nullptr);
            if (cli == INVALID_SOCKET) {
                if (!running.load()) break;
                Sleep(10);
                continue;
            }
            std::thread(handle_http_client, cli, handler).detach();
        }
    }).detach();
    return srv;
}

inline HttpRes serve_static_file(const std::wstring& wwwDir, const std::string& urlPath) {
    std::string clean = urlPath;
    if (clean.empty() || clean == "/") clean = "/index.html";
    if (clean.find("..") != std::string::npos) return {403, "text/plain", "Forbidden", {}};
    std::string rel = clean;
    std::replace(rel.begin(), rel.end(), '/', '\\');
    std::wstring fp = wwwDir + utf8_to_wide(rel);
    std::string bytes;
    if (!read_file_bytes(fp, bytes)) {
        // SPA fallback for extensionless paths
        if (clean.find('.') == std::string::npos) {
            if (read_file_bytes(wwwDir + L"\\index.html", bytes)) {
                return {200, "text/html; charset=utf-8", bytes, {}};
            }
        }
        return {404, "text/plain", "Not found", {}};
    }
    return {200, mime_for_path(clean), bytes, {}};
}

} // namespace whu
