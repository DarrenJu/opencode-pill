'use strict';

/**
 * main.js — opencode-pill
 * Floating always-on-top pill showing aggregate status of all opencode windows.
 */

const {
  app, BrowserWindow, Tray, Menu, ipcMain, screen,
  nativeImage, shell, Notification,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const { Aggregator } = require('./src/aggregator');

// ==================== Config ====================
const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
const DEFAULT_CONFIG = {
  host: '127.0.0.1',
  window: { x: null, y: null, expanded: false },
  notifications: { error: true, permission: true, completed: false },
  sound: { enabled: true, started: false, completed: true, error: true, permission: true },
};

const SOUNDS = {
  started: '/System/Library/Sounds/Pop.aiff',
  completed: '/System/Library/Sounds/Glass.aiff',
  error: '/System/Library/Sounds/Basso.aiff',
  permission: '/System/Library/Sounds/Ping.aiff',
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return { ...DEFAULT_CONFIG, ...raw, window: { ...DEFAULT_CONFIG.window, ...(raw.window || {}) } };
    }
  } catch {}
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}
function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
  } catch {}
}

let config = loadConfig();
let pillWin = null;
let dashboardWin = null;
let tray = null;
let aggregator = null;
let lastState = null;
let lastOverall = 'idle';

// ==================== Tray icon ====================
function buildTrayIcon(color = 'gray') {
  const size = 22;
  const buf = Buffer.alloc(size * size * 4);
  const colors = {
    green:  [76, 217, 100],
    red:    [255, 59, 48],
    yellow: [255, 204, 0],
    blue:   [79, 209, 255],
    gray:   [140, 140, 140],
  };
  const rgb = colors[color] || colors.gray;
  const cx = size / 2, cy = size / 2, r = size / 2 - 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx + 0.5, dy = y - cy + 0.5;
      const idx = (y * size + x) * 4;
      if (Math.sqrt(dx * dx + dy * dy) <= r) {
        buf[idx] = rgb[0]; buf[idx + 1] = rgb[1]; buf[idx + 2] = rgb[2]; buf[idx + 3] = 255;
      } else {
        buf[idx + 3] = 0;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

// ==================== Pill window ====================
function createPillWindow() {
  const disp = screen.getPrimaryDisplay();
  const w = 280, h = 44;
  const x = config.window.x != null ? config.window.x : disp.workArea.x + disp.workArea.width - w - 20;
  const y = config.window.y != null ? config.window.y : disp.workArea.y + 20;

  pillWin = new BrowserWindow({
    width: w, height: h, x, y,
    frame: false, transparent: true, resizable: false, movable: true,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  pillWin.setAlwaysOnTop(true, 'floating');
  pillWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  pillWin.loadFile(path.join(__dirname, 'renderer/pill.html'));
  pillWin.once('ready-to-show', () => pillWin.show());
  pillWin.on('move', () => {
    if (!pillWin) return;
    const [nx, ny] = pillWin.getPosition();
    config.window.x = nx; config.window.y = ny; saveConfig();
  });
  pillWin.on('closed', () => (pillWin = null));
}

function resizePill(expanded, contentHeight) {
  if (!pillWin) return;
  const [x] = pillWin.getPosition();
  const width = 320;
  const height = contentHeight || (expanded ? 200 : 44);
  pillWin.setSize(width, height);
  if (config.window.x == null) {
    const disp = screen.getPrimaryDisplay();
    pillWin.setPosition(disp.workArea.x + disp.workArea.width - width - 20, config.window.y || 20);
  }
}

// ==================== Tray ====================
function createTray() {
  tray = new Tray(buildTrayIcon('gray'));
  tray.setToolTip('opencode pill');
  updateTrayMenu();
  tray.on('click', () => togglePill());
  tray.on('double-click', () => openDashboard());
}

function updateTrayMenu() {
  if (!tray) return;
  const onlineCount = lastState ? lastState.instances.filter((i) => i.online).length : 0;
  const ports = lastState ? lastState.instances.filter((i) => i.online).map((i) => ':' + i.port).join(', ') : '';
  const menu = Menu.buildFromTemplate([
    { label: `opencode pill · ${onlineCount} 窗口在线`, enabled: false },
    { label: ports || '（无）', enabled: false },
    { type: 'separator' },
    { label: '打开详情窗口…', click: () => openDashboard() },
    { label: pillWin && pillWin.isVisible() ? '隐藏悬浮窗' : '显示悬浮窗', click: () => togglePill() },
    {
      label: (config.sound && config.sound.enabled === false ? '🔇 ' : '🔊 ') + '声音提醒',
      type: 'checkbox',
      checked: !!(config.sound && config.sound.enabled !== false),
      click: (item) => {
        config.sound = { ...(config.sound || {}), enabled: item.checked };
        saveConfig();
        updateTrayMenu();
      },
    },
    { label: '重置位置', click: () => resetPosition() },
    { type: 'separator' },
    { label: '退出', role: 'quit' },
  ]);
  tray.setContextMenu(menu);
}

function togglePill() {
  if (!pillWin) return;
  if (pillWin.isVisible()) pillWin.hide();
  else pillWin.show();
  updateTrayMenu();
}

function resetPosition() {
  if (!pillWin) return;
  const disp = screen.getPrimaryDisplay();
  const [w, h] = pillWin.getSize();
  const x = disp.workArea.x + disp.workArea.width - w - 20;
  const y = disp.workArea.y + 20;
  pillWin.setPosition(x, y);
  config.window.x = x; config.window.y = y; saveConfig();
}

// ==================== Dashboard window ====================
function activateApp() {
  if (process.platform !== 'darwin') return;
  app.dock.show();
  // accessory 应用需要主动激活才能把新窗口带到前台
  app.focus({ steal: true });
}

function openDashboard() {
  if (dashboardWin) {
    activateApp();
    setTimeout(() => {
      if (!dashboardWin) return;
      dashboardWin.show();
      dashboardWin.focus();
      dashboardWin.moveTop();
      if (lastState) dashboardWin.webContents.send('state', lastState);
    }, 120);
    return;
  }
  activateApp();
  const dw = 820, dh = 600;
  const wa = screen.getPrimaryDisplay().workArea;
  dashboardWin = new BrowserWindow({
    width: dw, height: dh,
    x: Math.round(wa.x + (wa.width - dw) / 2),
    y: Math.round(wa.y + (wa.height - dh) / 3),
    minWidth: 640, minHeight: 420,
    title: 'opencode 状态详情',
    backgroundColor: '#14161b',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 16 } : undefined,
    frame: process.platform !== 'darwin',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  dashboardWin.loadFile(path.join(__dirname, 'renderer/dashboard.html'));
  dashboardWin.once('ready-to-show', () => {
    // 等 dock 显示/激活完成后再 show，确保窗口到前台
    setTimeout(() => {
      if (!dashboardWin) return;
      dashboardWin.show();
      dashboardWin.focus();
      dashboardWin.moveTop();
      if (process.platform === 'darwin') app.focus({ steal: true });
    }, 150);
  });
  dashboardWin.webContents.on('did-finish-load', () => {
    if (lastState) dashboardWin.webContents.send('state', lastState);
  });
  dashboardWin.on('closed', () => {
    dashboardWin = null;
    // 详情窗关闭后回到 accessory 模式（仅悬浮窗+托盘，不占 Dock）
    if (process.platform === 'darwin') app.dock.hide();
  });
}

// ==================== Notifications ====================
function playSound(kind) {
  const s = config.sound || {};
  if (s.enabled === false) return;
  if (s[kind] === false) return;
  const file = SOUNDS[kind];
  if (!file || !fs.existsSync(file)) return;
  try {
    if (process.platform === 'darwin') {
      const child = spawn('/usr/bin/afplay', ['-v', '1', file], { stdio: 'ignore' });
      child.on('error', () => {});
    }
  } catch {}
}

function maybeNotify(prev, next) {
  if (prev === next) return;
  const n = config.notifications;
  if (next === 'error') {
    playSound('error');
    if (Notification.isSupported() && n.error !== false) {
      new Notification({ title: 'opencode：会话错误', body: '某个会话进入错误状态' }).show();
    }
  } else if (next === 'permission') {
    playSound('permission');
    if (Notification.isSupported() && n.permission !== false) {
      new Notification({ title: 'opencode：需要授权', body: '等待你的确认' }).show();
    }
  } else if (prev === 'busy' && (next === 'idle' || next === 'offline')) {
    playSound('completed');
    if (Notification.isSupported() && n.completed) {
      new Notification({ title: 'opencode：任务完成', body: '' }).show();
    }
  } else if (prev === 'idle' && next === 'busy') {
    playSound('started');
  }
}

// ==================== Backend ====================
function startBackend() {
  aggregator = new Aggregator({ host: config.host });
  aggregator.on('state', (state) => {
    const prevOverall = lastOverall;
    lastOverall = state.overall.state;
    lastState = state;
    if (tray) {
      tray.setImage(buildTrayIcon(state.overall.color));
      tray.setToolTip(`opencode：${state.overall.label}`);
      updateTrayMenu();
    }
    if (pillWin && !pillWin.isDestroyed()) {
      pillWin.webContents.send('state', state);
    }
    if (dashboardWin && !dashboardWin.isDestroyed()) {
      dashboardWin.webContents.send('state', state);
    }
    maybeNotify(prevOverall, state.overall.state);
  });
  aggregator.start();
}

function stopBackend() {
  if (aggregator) { aggregator.stop(); aggregator = null; }
}

// ==================== IPC ====================
ipcMain.handle('get-config', () => config);
ipcMain.on('resize', (_e, { expanded, height }) => {
  resizePill(expanded, height);
  config.window.expanded = expanded;
  saveConfig();
});
ipcMain.on('hide-window', () => { if (pillWin) pillWin.hide(); updateTrayMenu(); });
ipcMain.on('open-dashboard', () => openDashboard());
ipcMain.handle('get-messages', async (_e, sid, limit) => {
  if (!aggregator) return null;
  return aggregator.getMessages(sid, limit || 20);
});
ipcMain.on('open-external', (_e, url) => shell.openExternal(url));

// ==================== Lifecycle ====================
app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.hide();
  createPillWindow();
  createTray();
  startBackend();
});

app.on('window-all-closed', (e) => e.preventDefault());
app.on('before-quit', () => stopBackend());
