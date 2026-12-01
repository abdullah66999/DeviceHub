const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deviceHub', {
  requestState: () => ipcRenderer.send('daemon:command', { action: 'get_state' }),
  pollNow: () => ipcRenderer.send('daemon:command', { action: 'poll_now' }),
  scanDevices: () => ipcRenderer.send('daemon:command', { action: 'scan_devices' }),
  addDevice: (device) => ipcRenderer.send('daemon:command', { action: 'add_device', device }),
  updateDevice: (id, patch) => ipcRenderer.send('daemon:command', { action: 'update_device', id, patch }),
  removeDevice: (id) => ipcRenderer.send('daemon:command', { action: 'remove_device', id }),

  setConfig: (config) => ipcRenderer.send('daemon:command', { action: 'set_config', config }),
  setAudio: (payload) => ipcRenderer.send('daemon:command', { action: 'set_audio', ...payload }),
  setAppAudio: (payload) => ipcRenderer.send('daemon:command', { action: 'set_app_audio', ...payload }),
  setMouseSystem: (payload) => ipcRenderer.send('daemon:command', { action: 'set_mouse_system', ...payload }),
  setKeyboardSystem: (payload) => ipcRenderer.send('daemon:command', { action: 'set_keyboard_system', ...payload }),
  resetCounterStrafe: () => ipcRenderer.send('daemon:command', { action: 'reset_counter_strafe' }),
  setKeyboardTester: (active) => ipcRenderer.send('daemon:command', { action: 'set_live_tester', active: Boolean(active) }),
  openWebHidConfig: (url) => ipcRenderer.send('keyboard:open-webhid', url),
  openExternalUrl: (url) => ipcRenderer.send('app:open-external', url),

  requestAppSettings: () => ipcRenderer.send('app:get-settings'),
  setAppSettings: (patch) => ipcRenderer.send('app:set-settings', patch),
  copyDiagnostics: () => ipcRenderer.send('daemon:command', { action: 'get_diagnostics' }),

  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  hideToTray: () => ipcRenderer.send('window:hide'),
  setMicMonitoringActive: (active) => ipcRenderer.send('mic:monitoring-state', Boolean(active)),

  onState: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('daemon:state', handler);
    return () => ipcRenderer.removeListener('daemon:state', handler);
  },
  onInputLive: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('daemon:input-live', handler);
    return () => ipcRenderer.removeListener('daemon:input-live', handler);
  },
  onScanResult: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('daemon:scan-result', handler);
    return () => ipcRenderer.removeListener('daemon:scan-result', handler);
  },
  onToast: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('daemon:toast', handler);
    return () => ipcRenderer.removeListener('daemon:toast', handler);
  },
  onOpenDevice: (cb) => {
    const handler = (_, devId) => cb(devId);
    ipcRenderer.on('ui:open-device', handler);
    return () => ipcRenderer.removeListener('ui:open-device', handler);
  },
  onAppSettings: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('app:settings', handler);
    return () => ipcRenderer.removeListener('app:settings', handler);
  },
});
