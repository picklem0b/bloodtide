/*
 * BLOODTIDE desktop launcher for Windows.
 *
 * This .exe contains the whole browser game. It starts a small local HTTP
 * server on 127.0.0.1 with a random free port and opens the game in its own
 * app window using Microsoft Edge or Google Chrome. If neither is found, the
 * default browser is used. A small status window stays open so the server
 * keeps running; closing it stops the game.
 */

#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "embedded_assets.h"

#define APP_NAME "BLOODTIDE"
#define ID_BUTTON_OPEN 101
#define WINDOW_W 490
#define WINDOW_H 236

typedef struct {
    const char *path;
    const char *type;
    const unsigned char *data;
    unsigned int len;
} Asset;

static const Asset g_assets[] = {
    { "/", "text/html; charset=utf-8", ASSET_INDEX_HTML, ASSET_INDEX_HTML_LEN },
    { "/index.html", "text/html; charset=utf-8", ASSET_INDEX_HTML, ASSET_INDEX_HTML_LEN },
    { "/style.css", "text/css; charset=utf-8", ASSET_STYLE_CSS, ASSET_STYLE_CSS_LEN },
    { "/host.js", "text/javascript; charset=utf-8", ASSET_HOST_JS, ASSET_HOST_JS_LEN },
    { "/audio.js", "text/javascript; charset=utf-8", ASSET_AUDIO_JS, ASSET_AUDIO_JS_LEN },
    { "/game.wasm", "application/wasm", ASSET_GAME_WASM, ASSET_GAME_WASM_LEN },
};

static SOCKET g_listen = INVALID_SOCKET;
static volatile LONG g_running = 1;
static char g_url[96] = "http://127.0.0.1:8080/";

static const Asset *find_asset(const char *path) {
    size_t i;
    for (i = 0; i < sizeof(g_assets) / sizeof(g_assets[0]); i++) {
        if (strcmp(g_assets[i].path, path) == 0) return &g_assets[i];
    }
    return NULL;
}

static int send_all(SOCKET s, const char *data, int len) {
    int sent = 0;
    while (sent < len) {
        int n = send(s, data + sent, len - sent, 0);
        if (n <= 0) return 0;
        sent += n;
    }
    return 1;
}

static void send_error(SOCKET c, const char *status, const char *body) {
    char hdr[256];
    int blen = (int)strlen(body);
    int hlen = snprintf(hdr, sizeof(hdr),
        "HTTP/1.1 %s\r\nContent-Type: text/plain; charset=utf-8\r\n"
        "Content-Length: %d\r\nConnection: close\r\n\r\n",
        status, blen);
    send_all(c, hdr, hlen);
    send_all(c, body, blen);
}

static DWORD WINAPI server_thread(LPVOID arg) {
    (void)arg;
    while (g_running) {
        SOCKET c = accept(g_listen, NULL, NULL);
        if (c == INVALID_SOCKET) break;

        DWORD timeout_ms = 3000;
        setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout_ms, sizeof(timeout_ms));

        char req[8192];
        int n = 0;
        while (n < (int)sizeof(req) - 1) {
            int r = recv(c, req + n, (int)sizeof(req) - 1 - n, 0);
            if (r <= 0) break;
            n += r;
            req[n] = '\0';
            if (strstr(req, "\r\n\r\n")) break;
        }
        req[sizeof(req) - 1] = '\0';

        char method[8] = {0};
        char path[512] = {0};
        if (n > 0 && sscanf(req, "%7s %511s", method, path) == 2) {
            char *query = strchr(path, '?');
            if (query) *query = '\0';
            int is_get = strcmp(method, "GET") == 0;
            int is_head = strcmp(method, "HEAD") == 0;
            if (!is_get && !is_head) {
                send_error(c, "405 Method Not Allowed", "Method not allowed");
            } else {
                const Asset *a = find_asset(path);
                if (!a) {
                    send_error(c, "404 Not Found", "Not found");
                } else {
                    char hdr[512];
                    int hlen = snprintf(hdr, sizeof(hdr),
                        "HTTP/1.1 200 OK\r\nContent-Type: %s\r\nContent-Length: %u\r\n"
                        "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
                        "Connection: close\r\n\r\n",
                        a->type, a->len);
                    send_all(c, hdr, hlen);
                    if (is_get) send_all(c, (const char *)a->data, (int)a->len);
                }
            }
        } else {
            send_error(c, "400 Bad Request", "Bad request");
        }

        shutdown(c, SD_BOTH);
        closesocket(c);
    }
    return 0;
}

static int file_exists(const char *path) {
    DWORD a = GetFileAttributesA(path);
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static int find_browser(char *out, size_t out_size) {
    static const char *bases[] = { "ProgramFiles(x86)", "ProgramFiles", "LocalAppData" };
    static const char *rels[] = {
        "\\Microsoft\\Edge\\Application\\msedge.exe",
        "\\Google\\Chrome\\Application\\chrome.exe",
    };
    char base[MAX_PATH];
    int b, r;
    for (r = 0; r < 2; r++) {
        for (b = 0; b < 3; b++) {
            DWORD n = GetEnvironmentVariableA(bases[b], base, (DWORD)sizeof(base));
            if (n == 0 || n >= sizeof(base)) continue;
            int written = snprintf(out, out_size, "%s%s", base, rels[r]);
            if (written < 0 || written >= (int)out_size) continue;
            if (file_exists(out)) return 1;
        }
    }
    return 0;
}

static void launch_game(void) {
    char browser[MAX_PATH];
    if (find_browser(browser, sizeof(browser))) {
        char local[MAX_PATH] = {0};
        DWORD n = GetEnvironmentVariableA("LocalAppData", local, (DWORD)sizeof(local));
        if (n > 0 && n < sizeof(local)) {
            char dir1[MAX_PATH];
            char dir2[MAX_PATH];
            snprintf(dir1, sizeof(dir1), "%s\\Bloodtide", local);
            snprintf(dir2, sizeof(dir2), "%s\\Bloodtide\\BrowserProfile", local);
            CreateDirectoryA(dir1, NULL);
            CreateDirectoryA(dir2, NULL);

            char args[MAX_PATH * 2 + 512];
            snprintf(args, sizeof(args),
                "\"%s\" --app=%s --window-size=1400,920 --user-data-dir=\"%s\" "
                "--no-first-run --no-default-browser-check --disable-features=msEdgeFirstRunExperience",
                browser, g_url, dir2);

            STARTUPINFOA si;
            PROCESS_INFORMATION pi;
            ZeroMemory(&si, sizeof(si));
            si.cb = sizeof(si);
            ZeroMemory(&pi, sizeof(pi));
            if (CreateProcessA(NULL, args, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
                CloseHandle(pi.hThread);
                CloseHandle(pi.hProcess);
                return;
            }
        }
    }
    /* Fallback: open the URL in the user's default browser. */
    ShellExecuteA(NULL, "open", g_url, NULL, NULL, SW_SHOWNORMAL);
}

static LRESULT CALLBACK wnd_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
    case WM_CREATE: {
        HFONT font = (HFONT)GetStockObject(DEFAULT_GUI_FONT);
        HWND text = CreateWindowExA(0, "STATIC",
            "BLOODTIDE is running.\n\n"
            "The game opens in its own window. If you close it, press OPEN GAME WINDOW.\n"
            "Keep this launcher open while you play. Close it to stop the game.",
            WS_CHILD | WS_VISIBLE | SS_LEFT,
            22, 16, WINDOW_W - 44, 108, hwnd, NULL, NULL, NULL);
        HWND button = CreateWindowExA(0, "BUTTON", "OPEN GAME WINDOW",
            WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_DEFPUSHBUTTON,
            (WINDOW_W - 200) / 2, 140, 200, 32, hwnd,
            (HMENU)(INT_PTR)ID_BUTTON_OPEN, NULL, NULL);
        SendMessageA(text, WM_SETFONT, (WPARAM)font, TRUE);
        SendMessageA(button, WM_SETFONT, (WPARAM)font, TRUE);
        return 0;
    }
    case WM_COMMAND:
        if (LOWORD(wp) == ID_BUTTON_OPEN) {
            launch_game();
            return 0;
        }
        break;
    case WM_DESTROY:
        InterlockedExchange(&g_running, 0);
        if (g_listen != INVALID_SOCKET) {
            closesocket(g_listen);
            g_listen = INVALID_SOCKET;
        }
        PostQuitMessage(0);
        return 0;
    default:
        break;
    }
    return DefWindowProcA(hwnd, msg, wp, lp);
}

int WINAPI WinMain(HINSTANCE hInst, HINSTANCE hPrev, LPSTR cmd, int show) {
    (void)hPrev;
    (void)cmd;
    (void)show;

    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
        MessageBoxA(NULL, "Could not start Winsock.", APP_NAME, MB_ICONERROR);
        return 1;
    }

    g_listen = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (g_listen == INVALID_SOCKET) {
        MessageBoxA(NULL, "Could not create the local server socket.", APP_NAME, MB_ICONERROR);
        WSACleanup();
        return 1;
    }

    struct sockaddr_in addr;
    ZeroMemory(&addr, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = 0;
    if (bind(g_listen, (struct sockaddr *)&addr, sizeof(addr)) != 0 || listen(g_listen, 16) != 0) {
        MessageBoxA(NULL, "Could not open a local port for the game server.", APP_NAME, MB_ICONERROR);
        closesocket(g_listen);
        WSACleanup();
        return 1;
    }

    int alen = (int)sizeof(addr);
    if (getsockname(g_listen, (struct sockaddr *)&addr, &alen) == 0) {
        snprintf(g_url, sizeof(g_url), "http://127.0.0.1:%u/", (unsigned)ntohs(addr.sin_port));
    }

    WNDCLASSA wc;
    ZeroMemory(&wc, sizeof(wc));
    wc.lpfnWndProc = wnd_proc;
    wc.hInstance = hInst;
    wc.hCursor = LoadCursor(NULL, IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1);
    wc.lpszClassName = "BloodtideLauncher";
    if (!RegisterClassA(&wc)) {
        MessageBoxA(NULL, "Could not register the launcher window.", APP_NAME, MB_ICONERROR);
        return 1;
    }

    int screen_w = GetSystemMetrics(SM_CXSCREEN);
    int screen_h = GetSystemMetrics(SM_CYSCREEN);
    HWND hwnd = CreateWindowExA(0, wc.lpszClassName, "BLOODTIDE - Launcher",
        WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX,
        (screen_w - WINDOW_W) / 2, (screen_h - WINDOW_H) / 2, WINDOW_W, WINDOW_H,
        NULL, NULL, hInst, NULL);
    if (!hwnd) {
        MessageBoxA(NULL, "Could not create the launcher window.", APP_NAME, MB_ICONERROR);
        return 1;
    }
    ShowWindow(hwnd, SW_SHOW);
    UpdateWindow(hwnd);

    HANDLE server = CreateThread(NULL, 0, server_thread, NULL, 0, NULL);
    if (!server) {
        MessageBoxA(NULL, "Could not start the local game server.", APP_NAME, MB_ICONERROR);
        DestroyWindow(hwnd);
        return 1;
    }

    launch_game();

    MSG msg;
    while (GetMessageA(&msg, NULL, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageA(&msg);
    }

    InterlockedExchange(&g_running, 0);
    if (g_listen != INVALID_SOCKET) {
        closesocket(g_listen);
        g_listen = INVALID_SOCKET;
    }
    WaitForSingleObject(server, 1500);
    CloseHandle(server);
    WSACleanup();
    return 0;
}
