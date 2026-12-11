// 두 창(A 모니터: 사회자 Stage / B 모니터: 컨트롤 패널) 생성과 디스플레이 배치

import { BrowserWindow, screen, type Display } from 'electron';
import path from 'node:path';
import type { DisplayInfo, Settings } from '@shared/types';

const isDev = !!process.env['ELECTRON_RENDERER_URL'];

function rendererUrl(page: 'stage' | 'control'): { url?: string; file?: string } {
  if (isDev) return { url: `${process.env['ELECTRON_RENDERER_URL']}/${page}/index.html` };
  return { file: path.join(__dirname, `../renderer/${page}/index.html`) };
}

function load(win: BrowserWindow, page: 'stage' | 'control'): void {
  const t = rendererUrl(page);
  if (t.url) void win.loadURL(t.url);
  else void win.loadFile(t.file!);
}

export function listDisplays(): DisplayInfo[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `${i + 1}번 모니터 ${d.size.width}×${d.size.height}${d.id === primary ? ' (주 모니터)' : ''}`,
    bounds: d.bounds,
    primary: d.id === primary,
    scaleFactor: d.scaleFactor,
  }));
}

/** 설정과 연결된 모니터 수로 Stage/Control 디스플레이를 고른다 */
export function pickDisplays(s: Settings): { stage: Display; control: Display; single: boolean } {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const byId = (id: number | null) => (id === null ? undefined : all.find((d) => d.id === id));
  const single = all.length < 2 || s.singleMonitorTest;
  // 기본: 사회자 = 보조 모니터, 컨트롤 = 주 모니터
  const stage = byId(s.stageDisplayId) ?? all.find((d) => d.id !== primary.id) ?? primary;
  let control = byId(s.controlDisplayId) ?? (all.find((d) => d.id !== stage.id) ?? primary);
  if (single) control = stage.id === primary.id ? primary : stage;
  return { stage: single ? control : stage, control, single };
}

export function stageBounds(s: Settings): Electron.Rectangle {
  const { stage, single } = pickDisplays(s);
  if (!single) return stage.bounds;
  // 단일 모니터 테스트: 오른쪽 40% 영역에 사회자 창
  const wa = stage.workArea;
  const w = Math.round(wa.width * 0.4);
  return { x: wa.x + wa.width - w, y: wa.y, width: w, height: wa.height };
}

export function controlBounds(s: Settings): Electron.Rectangle {
  const { control, single } = pickDisplays(s);
  const wa = control.workArea;
  if (single) {
    const w = Math.round(wa.width * 0.6);
    return { x: wa.x, y: wa.y, width: w, height: wa.height };
  }
  const w = Math.min(1500, wa.width);
  const h = Math.min(950, wa.height);
  return { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h };
}

export function createStageWindow(s: Settings, preload: string): BrowserWindow {
  const b = stageBounds(s);
  const win = new BrowserWindow({
    ...b,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    show: false,
    title: 'AI MC - Stage',
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  applyClickThrough(win, s.clickThrough);
  win.once('ready-to-show', () => win.showInactive());
  load(win, 'stage');
  return win;
}

export function applyClickThrough(win: BrowserWindow, on: boolean): void {
  if (on) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
}

export function createControlWindow(s: Settings, preload: string): BrowserWindow {
  const b = controlBounds(s);
  const win = new BrowserWindow({
    ...b,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0f1218',
    show: false,
    title: 'AI MC - 컨트롤 패널',
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win.show());
  load(win, 'control');
  return win;
}

export function repositionWindows(stage: BrowserWindow | null, control: BrowserWindow | null, s: Settings): void {
  if (stage && !stage.isDestroyed()) {
    stage.setBounds(stageBounds(s));
    stage.setAlwaysOnTop(true, 'screen-saver');
  }
  if (control && !control.isDestroyed() && !control.isMaximized()) control.setBounds(controlBounds(s));
}
