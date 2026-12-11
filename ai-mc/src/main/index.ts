// Electron Main: 창 생성, 디스플레이 관리, IPC 중계, 설정·큐시트 저장

import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import { FromStage, Invoke, ToControl, ToStage, type StageEvent } from '@shared/ipc';
import type { CharacterInfo, CueSheet, SecretName, Settings, SpeakRequest, TTSProviderId, VideoStatus } from '@shared/types';
import { SettingsStore, SecretStore } from './store';
import { ensureUserAssetsDir, handleAssetProtocol, openAssetsFolder, registerAssetScheme, bundledAssetsDir, setVideoCacheDir } from './assets';
import { applyClickThrough, createControlWindow, createStageWindow, listDisplays, repositionWindows } from './windows';
import { SpeechEngine } from './speechEngine';
import { CueStore } from './cues';
import { VideoManager } from './video/manager';

// 투명 창에서 오디오 자동 재생 허용 + 백그라운드에서도 60fps 유지
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (process.env['AI_MC_DISABLE_GPU'] === '1') app.disableHardwareAcceleration();

registerAssetScheme();
// 테스트/다중 인스턴스용 사용자 데이터 폴더 지정
if (process.env['AI_MC_USER_DATA']) app.setPath('userData', process.env['AI_MC_USER_DATA']);

if (!app.requestSingleInstanceLock()) app.quit();

let stageWin: BrowserWindow | null = null;
let controlWin: BrowserWindow | null = null;
let settings: SettingsStore;
let secrets: SecretStore;
let engine: SpeechEngine;
let cues: CueStore;
let video: VideoManager;
let characterInfo: CharacterInfo | null = null;

const preload = path.join(__dirname, '../preload/index.js');

function toStage(channel: string, payload?: unknown): void {
  if (stageWin && !stageWin.isDestroyed()) stageWin.webContents.send(channel, payload);
}

function toControl(channel: string, payload?: unknown): void {
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send(channel, payload);
}

function broadcastSettings(s: Settings): void {
  toStage(ToStage.settings, s);
  toControl(ToControl.settings, s);
}

function applySettings(prev: Settings, next: Settings): void {
  const displayChanged =
    prev.stageDisplayId !== next.stageDisplayId ||
    prev.controlDisplayId !== next.controlDisplayId ||
    prev.singleMonitorTest !== next.singleMonitorTest;
  if (displayChanged) repositionWindows(stageWin, controlWin, next);
  if (prev.clickThrough !== next.clickThrough && stageWin) applyClickThrough(stageWin, next.clickThrough);
  broadcastSettings(next);
  const ttsChanged = JSON.stringify(prev.tts) !== JSON.stringify(next.tts);
  if (ttsChanged) void engine.checkConnection();

  // 아바타 백엔드 전환: 재생을 멈추고 사회자 창을 새 백엔드로 다시 띄운다
  if (prev.avatarBackend !== next.avatarBackend) {
    engine.stop();
    void video.stopAll();
    video.setStatus({ stream: 'off', message: '', sessionStartedAt: null });
    stageWin?.webContents.reload();
    return;
  }
  const v0 = prev.video;
  const v1 = next.video;
  const sessionChanged =
    v0.provider !== v1.provider || v0.liveAvatarId !== v1.liveAvatarId || v0.liveQuality !== v1.liveQuality || v0.liveSandbox !== v1.liveSandbox || v0.mockOffline !== v1.mockOffline;
  if (next.avatarBackend === 'video' && sessionChanged) {
    video.disconnect();
    if (v1.autoConnect || v1.provider === 'mock') setTimeout(() => video.connect(), 300);
  }
  const renderChanged = v0.provider !== v1.provider || v0.renderAvatarId !== v1.renderAvatarId || v0.renderEngine !== v1.renderEngine || v0.renderFormat !== v1.renderFormat || v0.aspect !== v1.aspect || v0.renderBackground !== v1.renderBackground;
  if (next.avatarBackend === 'video' && renderChanged) void video.idleClip().then((c) => toStage(ToStage.idleClip, c));
}

function registerIpc(): void {
  ipcMain.handle(Invoke.settingsGet, () => settings.get());
  ipcMain.handle(Invoke.settingsUpdate, (_e, patch: Partial<Settings>) => {
    const prev = settings.get();
    const next = settings.update(patch);
    applySettings(prev, next);
    return next;
  });
  ipcMain.handle(Invoke.secretsSet, async (_e, name: SecretName, value: string) => {
    await secrets.set(name, value);
    void engine.checkConnection();
    return { status: secrets.status(), encrypted: secrets.encrypted };
  });
  ipcMain.handle(Invoke.secretsStatus, () => ({ status: secrets.status(), encrypted: secrets.encrypted }));

  ipcMain.handle(Invoke.speak, (_e, req: SpeakRequest) => engine.speak(req));
  ipcMain.handle(Invoke.stop, () => engine.stop());
  ipcMain.handle(Invoke.pause, () => engine.pause());
  ipcMain.handle(Invoke.resume, () => engine.resume());
  ipcMain.handle(Invoke.setEmotion, (_e, emotion: string) => toStage(ToStage.emotion, emotion));
  ipcMain.handle(Invoke.playGesture, (_e, gesture: string) => toStage(ToStage.gesture, gesture));
  ipcMain.handle(Invoke.stageState, () => engine.getState());

  ipcMain.handle(Invoke.cuesList, () => cues.list());
  ipcMain.handle(Invoke.cuesLoad, async (_e, id: string) => {
    const sheet = await cues.load(id);
    if (sheet) {
      settings.update({ lastCueSheetId: id });
      // 음성 설정이 바뀌었을 수 있으므로 캐시 상태를 실제 파일 기준으로 다시 확인
      const videoMode = settings.get().avatarBackend === 'video';
      for (const it of sheet.items) {
        if (it.cacheStatus === 'ready' && !(await engine.isCached(it))) it.cacheStatus = 'none';
        if (videoMode) {
          const ok = await engine.isVideoCached(it);
          if (ok) it.videoStatus = 'ready';
          else if (it.videoStatus === 'ready') it.videoStatus = 'none';
        }
      }
    }
    return sheet;
  });
  ipcMain.handle(Invoke.cuesSave, (_e, sheet: CueSheet) => cues.save(sheet));
  ipcMain.handle(Invoke.cuesDelete, (_e, id: string) => cues.remove(id));
  ipcMain.handle(Invoke.cuesImport, () => (controlWin ? cues.importDialog(controlWin) : null));
  ipcMain.handle(Invoke.cuesExport, (_e, id: string) => (controlWin ? cues.exportDialog(controlWin, id) : null));
  ipcMain.handle(Invoke.cuesPrecache, async (_e, sheetId: string, itemIds: string[] | null) => {
    const sheet = await cues.load(sheetId);
    if (!sheet) return null;
    return engine.precache(sheet, itemIds, async (s) => {
      // 사전 캐싱 동안 사용자가 편집했을 수 있으니 최신 시트에 결과만 반영
      const latest = (await cues.load(sheetId)) ?? s;
      for (const it of latest.items) {
        const done = s.items.find((x) => x.id === it.id);
        if (done && done.text === it.text && (!itemIds || itemIds.includes(it.id))) {
          it.cacheStatus = done.cacheStatus;
          it.cacheError = done.cacheError;
          it.analysis = done.analysis;
          it.videoStatus = done.videoStatus;
          it.videoError = done.videoError;
        }
      }
      return cues.save(latest);
    });
  });

  ipcMain.handle(Invoke.displaysList, () => listDisplays());
  ipcMain.handle(Invoke.ttsVoices, async (_e, provider: TTSProviderId) => {
    const p = engine.providers[provider];
    if (!p?.listVoices) return [];
    return p.listVoices(settings.get().tts);
  });
  ipcMain.handle(Invoke.ttsStatus, () => engine.getTTSStatus());
  ipcMain.handle(Invoke.ttsCheck, () => engine.checkConnection());
  ipcMain.handle(Invoke.ttsClearCache, () => engine.clearCache());
  ipcMain.handle(Invoke.openAssetsFolder, () => openAssetsFolder());
  ipcMain.handle(Invoke.appInfo, () => ({
    version: app.getVersion(),
    platform: process.platform,
    userData: app.getPath('userData'),
    displays: screen.getAllDisplays().length,
  }));
  ipcMain.handle(Invoke.characterInfo, () => characterInfo);
  ipcMain.handle(Invoke.reloadCharacter, () => toStage(ToStage.reloadCharacter));

  // ----- AI 휴먼 영상
  ipcMain.handle(Invoke.videoProviders, () => video.providersInfo());
  ipcMain.handle(Invoke.videoStatus, () => video.getStatus());
  ipcMain.handle(Invoke.videoConnect, () => video.connect());
  ipcMain.handle(Invoke.videoDisconnect, () => video.disconnect());
  ipcMain.handle(Invoke.videoStartSession, () => video.startSession());
  ipcMain.handle(Invoke.videoStopSession, (_e, id: string) => video.stopSession(id));
  ipcMain.handle(Invoke.videoIdleClip, () => video.idleClip());
  ipcMain.handle(Invoke.videoRenderIdle, async () => {
    try {
      return await video.renderIdle(true);
    } catch (err) {
      video.setStatus({ message: `대기 영상 생성 실패: ${(err as Error).message}` });
      toControl(ToControl.toast, { level: 'error', message: `대기 영상 생성 실패: ${(err as Error).message}` });
      return null;
    }
  });
  ipcMain.handle(Invoke.videoClearCache, () => video.clearCache());
  ipcMain.handle(Invoke.videoPreloadCue, async (_e, sheetId: string, cueId: string) => {
    if (settings.get().avatarBackend !== 'video') return false;
    const item = (await cues.load(sheetId))?.items.find((i) => i.id === cueId);
    const clip = item ? await engine.cueClip(item) : null;
    if (clip) toStage(ToStage.preloadClip, clip);
    return !!clip;
  });

  // ----- Stage → Main
  ipcMain.on(FromStage.event, (_e, ev: StageEvent) => engine.onStageEvent(ev));
  ipcMain.on(FromStage.preview, (_e, dataUrl: string) => toControl(ToControl.preview, dataUrl));
  ipcMain.on(FromStage.ready, () => {
    toStage(ToStage.settings, settings.get());
    const s = settings.get();
    if (s.avatarBackend === 'video' && (s.video.autoConnect || s.video.provider === 'mock')) video.connect();
  });
  ipcMain.on(FromStage.videoStatus, (_e, patch: Partial<VideoStatus>) => video.setStatus(patch));
  ipcMain.on(FromStage.characterInfo, (_e, info: CharacterInfo) => {
    characterInfo = info;
    toControl(ToControl.characterInfo, info);
  });
}

function createWindows(): void {
  const s = settings.get();
  stageWin = createStageWindow(s, preload);
  controlWin = createControlWindow(s, preload);
  stageWin.on('closed', () => (stageWin = null));
  controlWin.on('closed', () => {
    controlWin = null;
    // 컨트롤 패널을 닫으면 앱 종료 (투명 사회자 창만 남지 않도록)
    app.quit();
  });
  stageWin.webContents.on('render-process-gone', (_e, d) => {
    toControl(ToControl.toast, { level: 'error', message: `사회자 화면이 중단되었습니다(${d.reason}). 다시 띄웁니다.` });
    stageWin?.destroy();
    stageWin = createStageWindow(settings.get(), preload);
    stageWin.on('closed', () => (stageWin = null));
  });
}

app.whenReady().then(async () => {
  settings = new SettingsStore();
  secrets = new SecretStore();
  cues = new CueStore();
  handleAssetProtocol();
  await ensureUserAssetsDir();
  await cues.init(app.isPackaged ? path.join(process.resourcesPath, 'cue-sheets') : path.join(app.getAppPath(), 'cue-sheets'));
  const videoCacheDir = path.join(app.getPath('userData'), 'video-cache');
  setVideoCacheDir(videoCacheDir);
  video = new VideoManager({ settings: () => settings.get(), secrets, cacheDir: videoCacheDir, toStage, toControl });
  engine = new SpeechEngine({
    video,
    settings: () => settings.get(),
    secrets,
    cacheDir: path.join(app.getPath('userData'), 'tts-cache'),
    toStage,
    toControl,
    findCue: async (sheetId, cueId) => (await cues.load(sheetId))?.items.find((i) => i.id === cueId) ?? null,
  });
  registerIpc();
  createWindows();
  console.log('[main] assets:', bundledAssetsDir());

  const onDisplays = () => {
    repositionWindows(stageWin, controlWin, settings.get());
    toControl(ToControl.toast, { level: 'info', message: `모니터 구성이 바뀌었습니다 (${screen.getAllDisplays().length}대).` });
  };
  screen.on('display-added', onDisplays);
  screen.on('display-removed', onDisplays);
  screen.on('display-metrics-changed', () => repositionWindows(stageWin, controlWin, settings.get()));

  void engine.checkConnection();
  setInterval(() => void engine.checkConnection(), 60_000);
});

app.on('second-instance', () => {
  if (controlWin) {
    if (controlWin.isMinimized()) controlWin.restore();
    controlWin.focus();
  }
});

let quitting = false;
app.on('before-quit', (e) => {
  void settings?.flush();
  if (quitting || !video) return;
  // 과금되는 스트리밍 세션은 종료 전에 반드시 닫는다 (최대 3초 대기)
  e.preventDefault();
  quitting = true;
  void Promise.race([video.stopAll(), new Promise((r) => setTimeout(r, 3000))]).finally(() => app.quit());
});

app.on('window-all-closed', () => app.quit());
