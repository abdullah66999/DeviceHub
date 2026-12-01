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
let tray = null;
const deviceTrays = new Map(); // deviceId -> { tray, sig }
let daemonProc = null;
let isQuitting = false;
let latestState = null;
let micMonitoringActive = false;
let pendingOpenDeviceId = null;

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
  if (!mainWindow || mainWindow.isDestroyed()) {
    pendingOpenDeviceId = deviceId;
    createWindow(false);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (deviceId) {
    mainWindow.webContents.send('ui:open-device', deviceId);
  }
}

function hideWindowToTray() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (micMonitoringActive) {
    // Если включён живой мониторинг микрофона — просто прячем окно, чтобы звук не прерывался
    mainWindow.hide();
    return;
  }
  // Иначе полностью выгружаем renderer из памяти (в трее остаётся < 70 МБ RAM!)
  const win = mainWindow;
  mainWindow = null;
  win.destroy();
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

      for (const dev of devices) {
        const sig = `${dev.kind}:${dev.percent}:${dev.charging}:${dev.connected}`;
        const tooltip = formatDeviceTrayLine(dev) + (snapActive ? '\nSnap Tap: ВКЛ' : '');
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
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('daemon:state', msg);
          }
          updateTrayFromState(msg);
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
      mainWindow.focus();
    }
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      hideWindowToTray();
    }
  });
}

ipcMain.on('daemon:command', (_, cmd) => {
  if (cmd?.action === 'get_state' && latestState && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('daemon:state', latestState);
  }
  sendDaemonCommand(cmd);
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
