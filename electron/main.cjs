const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  ipcMain,
  nativeImage,
  protocol,
  session,
  clipboard,
  shell,
  screen,
} = require('electron');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

// Баланс 120 FPS плавности и низкой RAM: GPU включён для шёлковых анимаций, но кэш и V8 heap ограничены,
// а при сворачивании в трей окно полностью выгружается из памяти.
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=64');
app.commandLine.appendSwitch('disk-cache-size', '5242880');
app.commandLine.appendSwitch('disable-features', 'Spellcheck,Translate,BackForwardCache,MediaRouter,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-background-timer-throttling', 'false');

function resolvePythonExecutable() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(localAppData, 'Python', 'pythoncore-3.14-64', 'python.exe'),
    path.join(localAppData, 'Programs', 'Python', 'Python314', 'python.exe'),
    path.join(localAppData, 'Programs', 'Python', 'Python313', 'python.exe'),
    path.join(localAppData, 'Programs', 'Python', 'Python312', 'python.exe'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return 'python';
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let popupWindow = null;
let taskbarWindow = null;
let tray = null;
const deviceTrays = new Map(); // deviceId -> { tray, sig }
let daemonProc = null;
let isQuitting = false;
let latestState = null;
let micMonitoringActive = false;
let pendingOpenDeviceId = null;
let popupHideTimer = null;
let popupWatchTimer = null;
let popupAnchorBounds = null;
let popupHoveringInside = false;

const ROOT_DIR = path.resolve(__dirname, '..');
const APP_DIR = app.isPackaged ? app.getAppPath() : ROOT_DIR;
const DIST_DIR = path.join(APP_DIR, 'dist');
const ASSETS_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'assets')
  : path.join(ROOT_DIR, 'public', 'assets');

// В собранной версии (.exe) или при первом чистом запуске пишем конфиг и user-assets в %APPDATA%\DeviceHub,
// а локальная папка проекта используется, только если в ней уже лежит сохранённый конфиг.
const HAS_PORTABLE_CONFIG = !app.isPackaged && fs.existsSync(path.join(ROOT_DIR, 'devicehub-config.json'));
const DATA_DIR = HAS_PORTABLE_CONFIG ? ROOT_DIR : app.getPath('userData');
fs.mkdirSync(DATA_DIR, { recursive: true });

const USER_ASSETS_DIR = path.join(DATA_DIR, 'user-assets');
const DAEMON_SCRIPT = path.join(ROOT_DIR, 'backend', 'daemon.py');
const PACKAGED_DAEMON_EXE = path.join(process.resourcesPath || ROOT_DIR, 'backend', 'devicehub-daemon.exe');
const APP_SETTINGS_PATH = path.join(DATA_DIR, 'devicehub-app.json');
const APP_ICO_PATH = path.join(ASSETS_DIR, 'app_icon.ico');
const APP_PNG_PATH = path.join(ASSETS_DIR, 'app_icon.png');

app.setAppUserModelId('com.fozzi.devicehub');

function loadAppSettings() {
  const defaults = { autoLaunch: false, startMinimized: false };
  try {
    if (fs.existsSync(APP_SETTINGS_PATH)) {
      return { ...defaults, ...JSON.parse(fs.readFileSync(APP_SETTINGS_PATH, 'utf-8')) };
    }
  } catch {}
  return defaults;
}

let appSettings = loadAppSettings();

function saveAppSettings(patch) {
  appSettings = { ...appSettings, ...patch };
  try {
    fs.writeFileSync(APP_SETTINGS_PATH, JSON.stringify(appSettings, null, 2), 'utf-8');
  } catch {}

  try {
    const args = app.isPackaged ? [] : [ROOT_DIR];
    if (appSettings.startMinimized) args.push('--minimized');
    app.setLoginItemSettings({
      openAtLogin: Boolean(appSettings.autoLaunch),
      path: process.execPath,
      args,
    });
  } catch {}

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:settings', appSettings);
  }
}

function showWindow(deviceId = null) {
  hideTrayPopup();
  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingOpenDeviceId = deviceId;
    createWindow(false);
    sendDaemonCommand({ action: 'set_ui_visible', visible: true });
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  sendDaemonCommand({ action: 'set_ui_visible', visible: true });
  if (deviceId) {
    mainWindow.webContents.send('ui:open-device', deviceId);
  }
}

function hideWindowToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  sendDaemonCommand({ action: 'set_ui_visible', visible: false });
  if (micMonitoringActive) {
    // Если включён живой мониторинг микрофона — просто прячем окно, чтобы звук не прерывался
    mainWindow.hide();
    return;
  }
  // Иначе полностью выгружаем renderer из памяти (в трее остаётся минимум ОЗУ!)
  const win = mainWindow;
  mainWindow = null;
  win.destroy();
}

function getViewUrl(hashName) {
  const devUrl = process.env.VITE_DEV_URL;
  return devUrl ? `${devUrl}#${hashName}` : `app://devicehub/index.html#${hashName}`;
}

function broadcastStateToRenderers(state) {
  for (const win of [mainWindow, popupWindow, taskbarWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('daemon:state', state);
    }
  }
}

function stopPopupWatchers() {
  if (popupHideTimer) {
    clearTimeout(popupHideTimer);
    popupHideTimer = null;
  }
  if (popupWatchTimer) {
    clearInterval(popupWatchTimer);
    popupWatchTimer = null;
  }
}

function hideTrayPopup() {
  stopPopupWatchers();
  popupHoveringInside = false;
  popupAnchorBounds = null;
  if (popupWindow && !popupWindow.isDestroyed() && popupWindow.isVisible()) {
    popupWindow.hide();
  }
}

function startPopupWatchLoop() {
  if (popupWatchTimer) return;
  let missTicks = 0;
  popupWatchTimer = setInterval(() => {
    if (!popupWindow || popupWindow.isDestroyed() || !popupWindow.isVisible()) {
      stopPopupWatchers();
      return;
    }
    if (popupHoveringInside) {
      missTicks = 0;
      return;
    }
    try {
      const pt = screen.getCursorScreenPoint();
      const pb = popupWindow.getBounds();
      const inPopup = pt.x >= pb.x - 10 && pt.x <= pb.x + pb.width + 10 && pt.y >= pb.y - 10 && pt.y <= pb.y + pb.height + 36;
      const ab = popupAnchorBounds;
      const inAnchor = ab && pt.x >= ab.x - 12 && pt.x <= ab.x + ab.width + 12 && pt.y >= ab.y - 12 && pt.y <= ab.y + ab.height + 12;
      if (inPopup || inAnchor) {
        missTicks = 0;
      } else {
        missTicks += 1;
        if (missTicks >= 4) {
          hideTrayPopup();
        }
      }
    } catch {}
  }, 130);
}

function ensurePopupWindow() {
  if (popupWindow && !popupWindow.isDestroyed()) return popupWindow;
  popupWindow = new BrowserWindow({
    width: 404,
    height: 320,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  popupWindow.setAlwaysOnTop(true, 'pop-up-menu');
  popupWindow.loadURL(getViewUrl('popup'));
  popupWindow.on('closed', () => {
    popupWindow = null;
    stopPopupWatchers();
  });
  return popupWindow;
}

function showTrayPopup(deviceId, anchorRect = null) {
  const win = ensurePopupWindow();
  const POP_W = 404;
  const POP_H = 320;
  const cursorPt = screen.getCursorScreenPoint();
  const pt = anchorRect ? { x: anchorRect.x, y: anchorRect.y } : cursorPt;
  const disp = screen.getDisplayNearestPoint(pt);
  const wa = disp.workArea;

  const targetCenterX = anchorRect ? anchorRect.x + anchorRect.width / 2 : cursorPt.x;
  const x = Math.max(wa.x + 8, Math.min(wa.x + wa.width - POP_W - 8, Math.round(targetCenterX - POP_W / 2)));

  // Если иконка находится в скрытом окне переполнения трея (^), она выше панели задач:
  // ставим карточку аккуратно прямо над системным окном ^ (~6-10px выше его верхней грани).
  const isOverflowTray = Boolean(anchorRect && anchorRect.width > 0 && anchorRect.y < wa.y + wa.height - 8);
  const y = isOverflowTray
    ? Math.max(wa.y + 8, Math.min(anchorRect.y - POP_H - 14, wa.y + wa.height - POP_H - 122))
    : wa.y + wa.height - POP_H - 10;

  popupAnchorBounds = anchorRect || { x: cursorPt.x - 14, y: cursorPt.y - 14, width: 28, height: 28 };
  win.setBounds({ x, y, width: POP_W, height: POP_H });

  const pushData = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('popup:show-device', { deviceId, devices: latestState?.devices || [] });
      if (!win.isVisible()) win.showInactive();
      startPopupWatchLoop();
    }
  };

  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', pushData);
  } else {
    pushData();
  }
}

function syncTaskbarStrip(state) {
  const cfg = state?.config || {};
  const devices = state?.devices || [];
  const inGameHide = cfg.taskbarHideInGame !== false && Boolean(state?.input?.cs2Running);
  const wantStrip = Boolean(cfg.taskbarStripEnabled) && devices.length > 0 && !inGameHide;

  if (!wantStrip) {
    if (taskbarWindow && !taskbarWindow.isDestroyed()) {
      const tw = taskbarWindow;
      taskbarWindow = null;
      tw.destroy();
    }
    return;
  }

  const width = Math.max(88, Math.min(440, devices.length * 76 + 18));
  const height = 34;
  const primary = screen.getPrimaryDisplay();
  const bounds = primary.bounds;
  const wa = primary.workArea;
  const x = bounds.x + bounds.width - width - 220;
  const y = wa.y + wa.height + Math.max(2, Math.round((bounds.y + bounds.height - (wa.y + wa.height) - height) / 2));

  if (!taskbarWindow || taskbarWindow.isDestroyed()) {
    taskbarWindow = new BrowserWindow({
      width,
      height,
      x,
      y,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    taskbarWindow.setAlwaysOnTop(true, 'screen-saver');
    taskbarWindow.loadURL(getViewUrl('taskbar'));
    taskbarWindow.webContents.once('did-finish-load', () => {
      if (taskbarWindow && !taskbarWindow.isDestroyed()) {
        if (latestState) taskbarWindow.webContents.send('daemon:state', latestState);
        taskbarWindow.showInactive();
      }
    });
    taskbarWindow.on('closed', () => {
      taskbarWindow = null;
    });
  } else {
    taskbarWindow.setBounds({ x, y, width, height });
  }
}

function sendDaemonCommand(cmd) {
  if (!daemonProc || !daemonProc.stdin || daemonProc.killed) return;
  try {
    daemonProc.stdin.write(JSON.stringify(cmd) + '\n');
  } catch {}
}

function formatDeviceTrayLine(dev) {
  const pct = dev.percent !== null && dev.percent !== undefined ? `${dev.percent}%` : '—';
  const suffix = dev.charging ? ' (зарядка)' : !dev.connected && dev.sleeping ? ' (сон)' : '';
  return `${dev.name}: ${pct}${suffix}`;
}

function destroyDeviceTrays() {
  for (const entry of deviceTrays.values()) {
    try { entry.tray.destroy(); } catch {}
  }
  deviceTrays.clear();
}

function destroyMainTray() {
  if (tray) {
    try { tray.destroy(); } catch {}
    tray = null;
  }
}

function updateTrayFromState(state) {
  if (!state) return;
  const devices = state.devices || [];
  const snapActive = Boolean(state.input?.snapTapActive);
  const snapManual = Boolean(state.config?.snapTapEnabled);

  try {
    const deviceItems = devices.map((dev) => ({
      label: formatDeviceTrayLine(dev),
      click: () => showWindow(dev.id),
    }));

    const menu = Menu.buildFromTemplate([
      { label: 'Открыть DeviceHub', click: () => showWindow() },
      ...(devices.length > 0 ? [{ label: 'Карточка заряда и прогноз', click: () => showTrayPopup(devices[0].id) }] : []),
      { type: 'separator' },
      ...deviceItems,
      ...(deviceItems.length > 0 ? [{ type: 'separator' }] : []),
      {
        label: 'Snap Tap (SOCD)',
        type: 'checkbox',
        checked: snapManual,
        click: (item) => {
          sendDaemonCommand({ action: 'set_config', config: { snapTapEnabled: item.checked } });
        },
      },
      {
        label: 'Обновить заряд',
        click: () => sendDaemonCommand({ action: 'poll_now' }),
      },
      { type: 'separator' },
      {
        label: 'Выход',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);

    // Если есть добавленные устройства — показываем в трее отдельный живой стикер+процент по каждому устройству!
    if (devices.length > 0) {
      destroyMainTray();
      const activeIds = new Set(devices.map((d) => d.id));
      for (const [id, entry] of deviceTrays.entries()) {
        if (!activeIds.has(id)) {
          try { entry.tray.destroy(); } catch {}
          deviceTrays.delete(id);
        }
      }

      const globalThresh = state?.config?.lowBatteryThreshold ?? 20;
      const colorMode = state?.config?.trayColorByLevel !== false;
      for (const dev of devices) {
        const effThresh = dev.lowThreshold || globalThresh;
        const popupEnabled = state?.config?.trayPopupOnHover !== false;
        const sig = `${dev.kind}:${dev.percent}:${dev.charging}:${dev.connected}:${effThresh}:${colorMode}:${popupEnabled}`;
        const tooltip = popupEnabled ? '' : (formatDeviceTrayLine(dev) + (snapActive ? '\nSnap Tap: ВКЛ' : ''));
        let entry = deviceTrays.get(dev.id);
        const img = dev.trayIcon
          ? nativeImage.createFromDataURL(dev.trayIcon)
          : nativeImage.createFromPath(fs.existsSync(APP_ICO_PATH) ? APP_ICO_PATH : APP_PNG_PATH);

        if (!entry) {
          const dt = new Tray(img);
          dt.on('click', () => {
            if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
              hideWindowToTray();
            } else {
              showWindow(dev.id);
            }
          });
          dt.on('mouse-move', () => {
            if (latestState?.config?.trayPopupOnHover === false) return;
            try {
              const b = dt.getBounds();
              showTrayPopup(dev.id, b);
            } catch {
              showTrayPopup(dev.id, null);
            }
          });
          entry = { tray: dt, sig };
          deviceTrays.set(dev.id, entry);
        } else if (entry.sig !== sig) {
          entry.tray.setImage(img);
          entry.sig = sig;
        }
        entry.tray.setToolTip(tooltip);
        entry.tray.setContextMenu(menu);
      }
      return;
    }

    // Если список устройств пуст (чистый старт) — держим основную иконку DeviceHub
    destroyDeviceTrays();
    if (!tray) {
      createTray();
    }
    if (!tray) return;

    const tooltipLines = ['DeviceHub', 'Нет добавленных устройств'];
    if (snapActive) tooltipLines.push('Snap Tap: ВКЛ');
    tray.setToolTip(tooltipLines.join('\n'));
    tray.setContextMenu(menu);
  } catch {}
}

function startPythonDaemon() {
  const usePackagedExe = app.isPackaged && fs.existsSync(PACKAGED_DAEMON_EXE);
  const bin = usePackagedExe ? PACKAGED_DAEMON_EXE : resolvePythonExecutable();
  const spawnArgs = usePackagedExe ? [] : [DAEMON_SCRIPT];
  const cwd = usePackagedExe ? path.dirname(PACKAGED_DAEMON_EXE) : ROOT_DIR;

  daemonProc = spawn(bin, spawnArgs, {
    cwd,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      DEVICEHUB_DATA_DIR: DATA_DIR,
    },
  });

  daemonProc.on('error', (err) => {
    console.error('[DeviceHub] Failed to spawn Python daemon:', err.message);
  });

  daemonProc.stderr.setEncoding('utf-8');
  daemonProc.stderr.on('data', (errChunk) => {
    console.error('[DeviceHub daemon stderr]', errChunk.trim());
  });

  let stdoutBuffer = '';
  daemonProc.stdout.setEncoding('utf-8');
  daemonProc.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop() || '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.type === 'state') {
          latestState = msg;
          broadcastStateToRenderers(msg);
          updateTrayFromState(msg);
          syncTaskbarStrip(msg);
        } else if (msg.type === 'input_live') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('daemon:input-live', msg.input || {});
          }
        } else if (msg.type === 'scan_result') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('daemon:scan-result', msg.devices || []);
          }
        } else if (msg.type === 'diagnostics') {
          if (msg.text) clipboard.writeText(String(msg.text));
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('daemon:toast', {
              title: 'DeviceHub',
              body: 'HID-диагностика скопирована в буфер обмена',
            });
          }
        } else if (msg.type === 'low_battery') {
          if (Notification.isSupported()) {
            new Notification({
              title: `Низкий заряд · ${msg.name}`,
              body: `Осталось ${msg.percent}%`,
              icon: APP_PNG_PATH,
            }).show();
          }
        } else if (msg.type === 'evening_reminder') {
          if (Notification.isSupported() && Array.isArray(msg.devices) && msg.devices.length > 0) {
            const listTxt = msg.devices.map((d) => `${d.name} (${d.percent}%)`).join(', ');
            new Notification({
              title: 'Пора поставить на зарядку перед сном',
              body: listTxt,
              icon: APP_PNG_PATH,
            }).show();
          }
        } else if (msg.type === 'toast') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('daemon:toast', msg);
          }
          if (Notification.isSupported() && (!mainWindow || !mainWindow.isFocused())) {
            new Notification({
              title: msg.title || 'DeviceHub',
              body: msg.body || '',
              icon: APP_PNG_PATH,
            }).show();
          }
        }
      } catch {}
    }
  });

  daemonProc.on('exit', () => {
    if (!isQuitting) {
      setTimeout(startPythonDaemon, 2000);
    }
  });
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(fs.existsSync(APP_ICO_PATH) ? APP_ICO_PATH : APP_PNG_PATH);
    tray = new Tray(icon);
    tray.setToolTip('DeviceHub');
    tray.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
        hideWindowToTray();
      } else {
        showWindow();
      }
    });
    updateTrayFromState({ devices: [], input: {}, config: {} });
  } catch {}
}

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!relPath) relPath = 'index.html';

    if (relPath.endsWith('input-switch-polyfill.css')) {
      return new Response('/* bundled in main stylesheet */', {
        status: 200,
        headers: { 'content-type': 'text/css; charset=utf-8' },
      });
    }

    // Пользовательские загруженные фото устройств из user-assets/
    let fullPath;
    if (relPath.startsWith('user-assets/')) {
      const sub = relPath.slice('user-assets/'.length);
      fullPath = path.normalize(path.join(USER_ASSETS_DIR, sub));
      if (!fullPath.startsWith(USER_ASSETS_DIR) || !fs.existsSync(fullPath)) {
        return new Response('Not Found', { status: 404 });
      }
    } else {
      fullPath = path.normalize(path.join(DIST_DIR, relPath));
      if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath)) {
        return new Response('Not Found', { status: 404 });
      }
    }

    const ext = path.extname(fullPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(fullPath);
    return new Response(data, {
      status: 200,
      headers: { 'content-type': mime },
    });
  });
}

function createWindow(startHiddenOverride = null) {
  const startHidden = startHiddenOverride !== null ? startHiddenOverride : process.argv.includes('--minimized');
  if (startHidden) {
    // Если запускаемся свёрнутыми в трей — вообще не создаём renderer до первого клика!
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 720,
    minWidth: 940,
    minHeight: 620,
    title: 'DeviceHub',
    frame: false,
    transparent: false,
    backgroundColor: '#e9edf5',
    center: true,
    resizable: true,
    maximizable: true,
    show: true,
    icon: fs.existsSync(APP_ICO_PATH) ? APP_ICO_PATH : APP_PNG_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.VITE_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL('app://devicehub/index.html');
  }

  mainWindow.webContents.once('did-finish-load', () => {
    if (latestState && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('daemon:state', latestState);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:settings', appSettings);
      if (pendingOpenDeviceId) {
        mainWindow.webContents.send('ui:open-device', pendingOpenDeviceId);
        pendingOpenDeviceId = null;
      }
      mainWindow.webContents.send('window:maximized', mainWindow.isMaximized());
      mainWindow.focus();
    }
  });

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', true);
    }
  });
  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', false);
    }
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      hideWindowToTray();
    }
  });
}

ipcMain.on('daemon:command', (event, cmd) => {
  if (cmd?.action === 'get_state' && latestState && !event.sender.isDestroyed()) {
    event.sender.send('daemon:state', latestState);
  }
  sendDaemonCommand(cmd);
});

ipcMain.on('popup:hovering', (_, hovering) => {
  popupHoveringInside = Boolean(hovering);
});

ipcMain.on('popup:open-main', (_, deviceId) => {
  showWindow(deviceId || null);
});

ipcMain.on('taskbar:hover-device', (_, payload) => {
  if (!taskbarWindow || taskbarWindow.isDestroyed() || !payload?.deviceId) return;
  const wb = taskbarWindow.getBounds();
  const r = payload.rect || {};
  const anchor = {
    x: wb.x + (r.left || 0),
    y: wb.y + (r.top || 0),
    width: r.width || 60,
    height: r.height || 26,
  };
  showTrayPopup(payload.deviceId, anchor);
});

ipcMain.on('app:get-settings', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:settings', appSettings);
  }
});

ipcMain.on('app:set-settings', (_, patch) => {
  if (patch && typeof patch === 'object') {
    saveAppSettings(patch);
  }
});

let webHidWindow = null;

function openWebHidWindow(targetUrl = 'https://ajazz.driveall.cn/') {
  let parsed;
  try {
    parsed = new URL(String(targetUrl));
    if (parsed.protocol !== 'https:') return;
  } catch {
    return;
  }

  if (webHidWindow && !webHidWindow.isDestroyed()) {
    webHidWindow.loadURL(parsed.href);
    webHidWindow.focus();
    return;
  }

  webHidWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 920,
    minHeight: 620,
    title: 'AJAZZ WebHID · Rapid Trigger Конфигуратор',
    autoHideMenuBar: true,
    backgroundColor: '#0a0d14',
    icon: fs.existsSync(APP_ICO_PATH) ? APP_ICO_PATH : APP_PNG_PATH,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Автоматически разрешаем WebHID-доступ внутри официального окна конфигуратора AJAZZ
  webHidWindow.webContents.session.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const list = details.deviceList || [];
    const ajazzDev = list.find((d) => d.vendorId === 0x0c45) || list[0];
    callback(ajazzDev ? ajazzDev.deviceId : '');
  });

  webHidWindow.on('closed', () => {
    webHidWindow = null;
  });

  webHidWindow.loadURL(parsed.href);
}

ipcMain.on('keyboard:open-webhid', (_, url) => {
  openWebHidWindow(url || 'https://ajazz.driveall.cn/');
});

ipcMain.on('app:open-external', (_, url) => {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol === 'https:') shell.openExternal(parsed.href);
  } catch {}
});

ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:toggle-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});
ipcMain.on('window:hide', () => hideWindowToTray());
ipcMain.on('mic:monitoring-state', (_, active) => {
  micMonitoringActive = Boolean(active);
});

app.on('second-instance', () => showWindow());

app.whenReady().then(() => {
  // Разрешаем доступ к микрофону и WebHID внутри DeviceHub (для голоса и магнитной клавиатуры)
  session.defaultSession.setPermissionRequestHandler((_, permission, callback) => {
    callback(permission === 'media' || permission === 'audioCapture' || permission === 'notifications' || permission === 'hid');
  });
  session.defaultSession.setDevicePermissionHandler((details) => details.deviceType === 'hid');

  registerAppProtocol();
  startPythonDaemon();
  createTray();
  createWindow();
});

app.on('before-quit', () => {
  isQuitting = true;
  hideTrayPopup();
  if (taskbarWindow && !taskbarWindow.isDestroyed()) {
    try { taskbarWindow.destroy(); } catch {}
  }
  destroyDeviceTrays();
  destroyMainTray();
  sendDaemonCommand({ action: 'quit' });
  if (daemonProc && !daemonProc.killed) {
    try {
      daemonProc.kill();
    } catch {}
  }
});

app.on('window-all-closed', () => {});
