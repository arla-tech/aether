const { app, BrowserWindow, globalShortcut, Tray, Menu, screen, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const http = require('node:http');

const portableExe = process.env.PORTABLE_EXECUTABLE_FILE || '';
const portableName = path.basename(portableExe).toLowerCase();
const hasInstallerArg = process.argv.includes('--installer');
const hasAppArg = process.argv.includes('--app');
const isInstallerMode =
  !hasAppArg &&
  (hasInstallerArg || portableName.includes('installer') || portableName.includes('setup'));

const PORT = Number(process.env.PORT || (isInstallerMode ? 3457 : 3456));
let mainWindow = null;
let overlayWindow = null;
let installerWindow = null;
let serverProc = null;
let tray = null;
let pollTimer = null;
let hoverTimer = null;
let overlayExpanded = false;
let overlayLeaveAt = 0;
let lastOverlayX = null;
let lastOverlayY = null;
let lastKnownUnfoldNonce = 0;
let lastKnownWindowNonce = 0;
let lastAlwaysWaiting = false;
let lastLanguage = 'en';

const OVERLAY_IDLE_W = 356;
const OVERLAY_IDLE_H = 74;
const OVERLAY_EXPANDED_W = 448;
const OVERLAY_EXPANDED_H = 212;

function resolveBundleDir() {
  const packagedAppDir = path.join(process.resourcesPath || __dirname, 'app');
  const localAppDir = path.join(__dirname, 'app');
  if (fs.existsSync(path.join(packagedAppDir, 'server.cjs'))) return packagedAppDir;
  if (fs.existsSync(path.join(localAppDir, 'server.cjs'))) return localAppDir;
  return null;
}

function resolveAssetPath(fileName) {
  const bundleDir = resolveBundleDir();
  if (bundleDir) {
    const candidate = path.join(bundleDir, fileName);
    if (fs.existsSync(candidate)) return candidate;
  }
  const buildCandidate = path.join(__dirname, 'build', fileName);
  if (fs.existsSync(buildCandidate)) return buildCandidate;
  const localCandidate = path.join(__dirname, fileName);
  if (fs.existsSync(localCandidate)) return localCandidate;
  return '';
}

function fetchLocalJson(urlPath, method = 'GET', bodyObj = null) {
  return new Promise((resolve) => {
    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: urlPath,
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on('error', () => resolve(null));
    if (payload) req.write(payload);
    req.end();
  });
}

function waitForServer(url, retries = 40) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const check = () => {
      attempts += 1;
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (attempts >= retries) {
          reject(new Error('Timed out waiting for Aether local server.'));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

function startLocalServer() {
  const bundleDir = resolveBundleDir();
  const iconIco = resolveAssetPath('icon.ico');

  if (bundleDir) {
    const serverEntry = path.join(bundleDir, 'server.cjs');
    const distDir = path.join(bundleDir, 'dist');
    const env = {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: 'production',
      RELAYPC_LOCAL_PC: 'true',
      AETHER_LOCALHOST_ONLY: 'true',
      AETHER_DIST_DIR: distDir,
      AETHER_PORTABLE_EXE: portableExe,
      AETHER_ICON_PATH: iconIco,
      ELECTRON_RUN_AS_NODE: '1',
    };

    serverProc = spawn(process.execPath, [serverEntry], {
      cwd: bundleDir,
      env,
      stdio: 'ignore',
    });
    return;
  }

  const rootDir = path.resolve(__dirname, '..');
  const env = {
    ...process.env,
    PORT: String(PORT),
    NODE_ENV: 'production',
    RELAYPC_LOCAL_PC: 'true',
    AETHER_LOCALHOST_ONLY: 'true',
    AETHER_PORTABLE_EXE: portableExe,
    AETHER_ICON_PATH: iconIco,
    ELECTRON_RUN_AS_NODE: '1',
  };

  serverProc = spawn(process.execPath, ['--experimental-strip-types', 'server.ts'], {
    cwd: rootDir,
    env,
    stdio: 'ignore',
  });
}

function createInstallerWindow() {
  const iconPng = resolveAssetPath('icon.png');
  installerWindow = new BrowserWindow({
    width: 640,
    height: 490,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#000000',
    icon: iconPng || undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  installerWindow.loadURL(`http://127.0.0.1:${PORT}/?installer=1`);
  installerWindow.on('closed', () => {
    installerWindow = null;
    quitAppCleanly();
  });
}

function setOverlayExpanded(expanded, syncServer = true) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  if (overlayExpanded === expanded) return;
  overlayExpanded = expanded;

  const bounds = overlayWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const workArea = display.workArea;
  const targetW = expanded ? OVERLAY_EXPANDED_W : OVERLAY_IDLE_W;
  const targetH = expanded ? OVERLAY_EXPANDED_H : OVERLAY_IDLE_H;
  const centerX = bounds.x + Math.round(bounds.width / 2);
  const nextX = Math.max(
    workArea.x,
    Math.min(workArea.x + workArea.width - targetW, centerX - Math.round(targetW / 2))
  );
  const nextY = Math.max(workArea.y, Math.min(workArea.y + workArea.height - targetH, bounds.y));

  lastOverlayX = nextX + Math.round(targetW / 2);
  lastOverlayY = nextY;
  overlayWindow.setBounds({ x: nextX, y: nextY, width: targetW, height: targetH });
  if (syncServer) {
    void fetchLocalJson('/api/overlay/action', 'POST', { action: 'set_expanded', expanded });
  }
}

function startOverlayHoverWatcher() {
  if (hoverTimer) return;
  hoverTimer = setInterval(() => {
    if (!overlayWindow || overlayWindow.isDestroyed() || !overlayWindow.isVisible()) return;
    const cursor = screen.getCursorScreenPoint();
    const b = overlayWindow.getBounds();
    const pad = 4;
    const inside =
      cursor.x >= b.x - pad &&
      cursor.x <= b.x + b.width + pad &&
      cursor.y >= b.y - pad &&
      cursor.y <= b.y + b.height + pad;

    if (inside) {
      overlayLeaveAt = 0;
      if (!overlayExpanded) {
        setOverlayExpanded(true, true);
      }
    } else if (overlayExpanded && !overlayWindow.isFocused()) {
      if (!overlayLeaveAt) {
        overlayLeaveAt = Date.now();
      } else if (Date.now() - overlayLeaveAt > 240) {
        overlayLeaveAt = 0;
        setOverlayExpanded(false, true);
      }
    } else {
      overlayLeaveAt = 0;
    }
  }, 60);
}

function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;

  const display = screen.getPrimaryDisplay();
  const workArea = display.workArea;
  const width = OVERLAY_IDLE_W;
  const height = OVERLAY_IDLE_H;
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = workArea.y + 12;

  lastOverlayX = x + Math.round(width / 2);
  lastOverlayY = y;

  overlayWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.loadURL(`http://127.0.0.1:${PORT}/?overlay=1`);
  overlayWindow.on('moved', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const b = overlayWindow.getBounds();
    lastOverlayX = b.x + Math.round(b.width / 2);
    lastOverlayY = b.y;
  });
  overlayWindow.on('blur', () => {
    overlayLeaveAt = 0;
  });
  return overlayWindow;
}

function showTopOverlayIfNeeded() {
  const win = createOverlayWindow();
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!win.isVisible()) {
    overlayExpanded = false;
    const display = screen.getPrimaryDisplay();
    const workArea = display.workArea;
    const desiredX =
      typeof lastOverlayX === 'number'
        ? lastOverlayX - Math.round(OVERLAY_IDLE_W / 2)
        : Math.round(workArea.x + (workArea.width - OVERLAY_IDLE_W) / 2);
    const desiredY = typeof lastOverlayY === 'number' ? lastOverlayY : workArea.y + 12;
    const x = Math.max(workArea.x, Math.min(workArea.x + workArea.width - OVERLAY_IDLE_W, desiredX));
    const y = Math.max(workArea.y, Math.min(workArea.y + workArea.height - OVERLAY_IDLE_H, desiredY));
    win.setBounds({ x, y, width: OVERLAY_IDLE_W, height: OVERLAY_IDLE_H });
    win.showInactive();
  }
  win.moveTop();
  startOverlayHoverWatcher();
}

function hideTopOverlay() {
  overlayLeaveAt = 0;
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    setOverlayExpanded(false, true);
    overlayWindow.hide();
  }
}

function restoreMainWindow() {
  hideTopOverlay();
  void fetchLocalJson('/api/overlay/action', 'POST', { action: 'unfold' });
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function syncWindowStateToServer() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  void fetchLocalJson('/api/window/sync', 'POST', {
    maximized: mainWindow.isMaximized(),
    fullscreen: mainWindow.isFullScreen(),
  });
}

function quitAppCleanly() {
  if (app.isQuiting) return;
  app.isQuiting = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (hoverTimer) {
    clearInterval(hoverTimer);
    hoverTimer = null;
  }
  try {
    globalShortcut.unregisterAll();
  } catch {
    // Ignore
  }
  try {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.destroy();
    }
    overlayWindow = null;
  } catch {
    // Ignore
  }
  try {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  } catch {
    // Ignore
  }
  try {
    if (serverProc) {
      serverProc.kill();
      serverProc = null;
    }
  } catch {
    // Ignore
  }
  app.exit(0);
}

function createWindow() {
  const iconPng = resolveAssetPath('icon.png');
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 720,
    minHeight: 540,
    frame: false,
    backgroundColor: '#000000',
    icon: iconPng || undefined,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${PORT}`);

  mainWindow.on('maximize', syncWindowStateToServer);
  mainWindow.on('unmaximize', syncWindowStateToServer);
  mainWindow.on('enter-full-screen', syncWindowStateToServer);
  mainWindow.on('leave-full-screen', syncWindowStateToServer);

  mainWindow.on('minimize', () => {
    if (lastAlwaysWaiting) {
      showTopOverlayIfNeeded();
    }
  });

  mainWindow.on('restore', () => {
    hideTopOverlay();
    syncWindowStateToServer();
  });

  mainWindow.on('show', () => {
    hideTopOverlay();
    syncWindowStateToServer();
  });

  mainWindow.on('close', () => {
    quitAppCleanly();
  });
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      callback(true);
    } else {
      callback(false);
    }
  });

  startLocalServer();
  try {
    await waitForServer(`http://127.0.0.1:${PORT}/api/health`);
  } catch {
    // Window will still attempt load
  }

  if (isInstallerMode) {
    createInstallerWindow();
    let handledNonce = 0;
    pollTimer = setInterval(async () => {
      const st = await fetchLocalJson('/api/installer/state');
      if (!st || st.nonce <= handledNonce) return;
      handledNonce = st.nonce;

      if (st.action === 'close') {
        quitAppCleanly();
      } else if (st.action === 'launch' && st.exePath) {
        try {
          spawn(st.exePath, ['--app'], { detached: true, stdio: 'ignore' }).unref();
        } catch {
          // Ignore spawn failure
        }
        quitAppCleanly();
      }
    }, 250);
    return;
  }

  createWindow();
  createOverlayWindow();

  pollTimer = setInterval(async () => {
    const winSt = await fetchLocalJson('/api/window/state');
    if (winSt && typeof winSt.nonce === 'number' && winSt.nonce > lastKnownWindowNonce) {
      lastKnownWindowNonce = winSt.nonce;
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (winSt.action === 'minimize') {
          mainWindow.minimize();
        } else if (winSt.action === 'toggle_maximize') {
          if (mainWindow.isFullScreen()) {
            mainWindow.setFullScreen(false);
          } else if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
          } else {
            mainWindow.maximize();
          }
          syncWindowStateToServer();
        } else if (winSt.action === 'toggle_fullscreen') {
          mainWindow.setFullScreen(!mainWindow.isFullScreen());
          syncWindowStateToServer();
        } else if (winSt.action === 'close') {
          quitAppCleanly();
          return;
        }
      }
    }

    const st = await fetchLocalJson('/api/overlay/state');
    if (!st) return;

    lastAlwaysWaiting = Boolean(st.alwaysWaiting);

    if ((st.language === 'ru' || st.language === 'en') && st.language !== lastLanguage) {
      lastLanguage = st.language;
      rebuildTrayMenu();
    }

    if (typeof st.unfoldNonce === 'number' && st.unfoldNonce > lastKnownUnfoldNonce) {
      lastKnownUnfoldNonce = st.unfoldNonce;
      restoreMainWindow();
      return;
    }

    if (st.folded && mainWindow && mainWindow.isVisible()) {
      mainWindow.hide();
    }

    const foldedOnDesktop =
      Boolean(st.folded) ||
      !mainWindow ||
      mainWindow.isMinimized() ||
      !mainWindow.isVisible();

    if (foldedOnDesktop && (st.alwaysWaiting || st.folded)) {
      showTopOverlayIfNeeded();
    } else if (mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized() && !st.folded) {
      hideTopOverlay();
    }
  }, 150);

  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
      mainWindow.hide();
      if (lastAlwaysWaiting) {
        showTopOverlayIfNeeded();
      }
    } else {
      restoreMainWindow();
    }
  });

  globalShortcut.register('F11', () => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isFocused()) return;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
    syncWindowStateToServer();
  });

  try {
    const trayPath = resolveAssetPath('tray-icon.png');
    if (trayPath) {
      tray = new Tray(trayPath);
      rebuildTrayMenu();
    }
  } catch {
    // Tray icon file is optional
  }
});

function rebuildTrayMenu() {
  if (!tray) return;
  const isRu = lastLanguage === 'ru';
  const contextMenu = Menu.buildFromTemplate([
    {
      label: isRu ? 'Показать Aether' : 'Show Aether',
      click: () => {
        restoreMainWindow();
      },
    },
    { type: 'separator' },
    {
      label: isRu ? 'Выход' : 'Quit',
      click: () => {
        quitAppCleanly();
      },
    },
  ]);
  tray.setToolTip(isRu ? 'Aether ИИ-ассистент' : 'Aether AI Assistant');
  tray.setContextMenu(contextMenu);
}

app.on('before-quit', () => {
  app.isQuiting = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (hoverTimer) {
    clearInterval(hoverTimer);
    hoverTimer = null;
  }
  globalShortcut.unregisterAll();
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
});

app.on('activate', () => {
  if (!isInstallerMode) {
    restoreMainWindow();
  }
});
