// 개발용 스모크 테스트: Electron 을 띄워 두 창을 캡처하고 (테스트 음성으로) 발화를 실행한다.
// 사용법: xvfb-run -a node scripts/smoke.mjs [출력폴더]
import { createRequire } from 'node:module';
const { _electron: electron } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const projectDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = process.argv[2] ?? path.join(os.tmpdir(), 'ai-mc-smoke');
fs.mkdirSync(outDir, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-mc-ud-'));
const bg = process.env.SMOKE_BG ?? 'custom';
fs.writeFileSync(
  path.join(userData, 'settings.json'),
  JSON.stringify({
    background: bg,
    customBackground: '#6f7782',
    singleMonitorTest: true,
    clickThrough: false,
    tts: { provider: 'mock', fallbackProvider: null },
    ...(process.env.SMOKE_SETTINGS ? JSON.parse(process.env.SMOKE_SETTINGS) : {}),
  }),
);

// 테스트용 파일을 사용자 데이터 폴더에 복사: SMOKE_FILES='{"assets/ci/ajou_ci.png":"/path/to/test.png"}'
for (const [rel, src] of Object.entries(process.env.SMOKE_FILES ? JSON.parse(process.env.SMOKE_FILES) : {})) {
  fs.mkdirSync(path.dirname(path.join(userData, rel)), { recursive: true });
  fs.copyFileSync(src, path.join(userData, rel));
}

const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: [projectDir, '--no-sandbox'],
  env: { ...process.env, AI_MC_USER_DATA: userData },
});
const log = [];
app.process().stdout.on('data', (d) => log.push(String(d)));
app.process().stderr.on('data', (d) => log.push(String(d)));

const waitWin = async (pred) => {
  for (let i = 0; i < 100; i++) {
    for (const w of app.windows()) if (pred(w.url())) return w;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('window not found');
};
const stage = await waitWin((u) => u.includes('stage'));
const control = await waitWin((u) => u.includes('control'));
stage.on('console', (m) => log.push('[stage] ' + m.text()));
control.on('console', (m) => log.push('[control] ' + m.text()));
await stage.waitForFunction(() => !!window.__mcStage, null, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 1500));
await stage.screenshot({ path: path.join(outDir, 'stage-idle.png') });

const steps = (process.env.SMOKE_STEPS ?? '').split(';').filter(Boolean);
for (const step of steps) {
  const [kind, arg, wait] = step.split('|');
  if (kind === 'gesture') await control.evaluate((g) => window.mc.invoke('stage:playGesture', g), arg);
  if (kind === 'speak') await control.evaluate((t) => window.mc.invoke('speech:speak', { text: t, mode: 'interrupt' }), arg);
  if (kind === 'shot') await stage.screenshot({ path: path.join(outDir, `${arg}.png`) });
  if (kind === 'cshot') await control.screenshot({ path: path.join(outDir, `${arg}.png`) });
  if (kind === 'key') await control.keyboard.press(arg);
  if (kind === 'click') await control.click(arg);
  if (kind === 'ceval') console.log(arg, '=>', JSON.stringify(await control.evaluate(arg)));
  if (kind === 'wait') await new Promise((r) => setTimeout(r, Number(arg)));
  if (kind === 'eval') console.log(arg, '=>', JSON.stringify(await stage.evaluate(arg)));
  // sample|ms : 영상 백엔드의 레이어 투명도(크로스페이드)를 50ms 간격으로 기록
  if (kind === 'sample') {
    const rows = await stage.evaluate(async (ms) => {
      const out = [];
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        const d = window.__mcBackend.debug();
        out.push(`${Math.round(performance.now() - t0)}ms target=${d.target} idle=${d.alphas.idle.toFixed(2)} stream=${d.alphas.stream.toFixed(2)} clip=${d.alphas.clip.toFixed(2)}`);
        await new Promise((r) => setTimeout(r, 50));
      }
      return out;
    }, Number(arg));
    console.log(rows.join('\n'));
  }
  if (wait) await new Promise((r) => setTimeout(r, Number(wait)));
}
const info = await stage.evaluate(() => window.__mcStage.info ?? null);
console.log('characterInfo', JSON.stringify(info));
await control.screenshot({ path: path.join(outDir, 'control.png') });
await app.close();
fs.writeFileSync(path.join(outDir, 'log.txt'), log.join(''));
console.log('done ->', outDir);
