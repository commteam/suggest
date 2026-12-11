import { useEffect, useState, type ReactNode } from 'react';
import {
  AVATAR_BACKEND_LABELS,
  VIDEO_PROVIDER_LABELS,
  SECRET_LABELS,
  TTS_PROVIDER_LABELS,
  type BadgeAdjust,
  type CharacterInfo,
  type DisplayInfo,
  type SecretName,
  type SecretStatus,
  type Settings,
  type TTSProviderId,
  type VoiceOption,
  type AvatarBackendId,
  type VideoProviderId,
  type VideoProviderInfo,
  type VideoStatus,
} from '@shared/types';
import { DEFAULT_CONFIG, loadCharacterConfig } from '../stage/config';
import { api, events } from './api';

type Patch = (p: Partial<Settings>) => void;

const TABS = ['아바타', '화면', '3D 캐릭터·배지', '음성', 'AI 제스처', 'API 키', '정보'] as const;
type Tab = (typeof TABS)[number];

export function SettingsPanel({ settings, onSettings }: { settings: Settings; onSettings: Patch }) {
  const [tab, setTab] = useState<Tab>('아바타');
  return (
    <section className="panel settings-panel">
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="settings-body">
        {tab === '아바타' && <AvatarTab s={settings} set={onSettings} />}
        {tab === '화면' && <DisplayTab s={settings} set={onSettings} />}
        {tab === '3D 캐릭터·배지' && <CharacterTab s={settings} set={onSettings} />}
        {tab === '음성' && <VoiceTab s={settings} set={onSettings} />}
        {tab === 'AI 제스처' && <NlpTab s={settings} set={onSettings} />}
        {tab === 'API 키' && <SecretsTab />}
        {tab === '정보' && <InfoTab />}
      </div>
    </section>
  );
}

// ------------------------------------------------------------ 공용 컨트롤

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-ctl">{children}</span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function Slider({ value, min, max, step, onChange, fmt }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <span className="slider">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="slider-val">{fmt ? fmt(value) : value}</span>
    </span>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

/** 입력이 끝났을 때(포커스 해제/Enter)만 저장 — 세션 재연결이 글자마다 일어나지 않도록 */
function CommitInput({ value, onCommit, placeholder, mono }: { value: string; onCommit: (v: string) => void; placeholder?: string; mono?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => v.trim() !== value && onCommit(v.trim());
  return (
    <input
      type="text"
      className={mono ? 'mono' : ''}
      value={v}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

// ------------------------------------------------------------ 아바타 (AI 휴먼 영상 / 3D)

const VIDEO_PROVIDERS = Object.keys(VIDEO_PROVIDER_LABELS) as VideoProviderId[];

function AvatarTab({ s, set }: { s: Settings; set: Patch }) {
  const v = s.video;
  const setV = (p: Partial<Settings['video']>) => set({ video: { ...v, ...p } });
  const setChroma = (p: Partial<Settings['video']['chroma']>) => setV({ chroma: { ...v.chroma, ...p } });
  const setFit = (p: Partial<Settings['video']['fit']>) => setV({ fit: { ...v.fit, ...p } });
  const bo = s.badgeOverlay;
  const setBo = (p: Partial<Settings['badgeOverlay']>) => set({ badgeOverlay: { ...bo, ...p } });
  const [infos, setInfos] = useState<VideoProviderInfo[]>([]);
  const [status, setStatus] = useState<VideoStatus | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    void api.videoProviders().then(setInfos);
    void api.videoStatus().then(setStatus);
    return events.onVideoStatus((st) => {
      setStatus(st);
      void api.videoProviders().then(setInfos);
    });
  }, [s.video.provider, s.video.liveAvatarId, s.video.renderAvatarId, s.video.renderEngine]);
  const info = infos.find((i) => i.id === v.provider);
  const video = s.avatarBackend === 'video';

  return (
    <div className="form">
      <h3>아바타 방식</h3>
      <div className="row gap wrap">
        {(Object.keys(AVATAR_BACKEND_LABELS) as AvatarBackendId[]).map((b) => (
          <label key={b} className="check">
            <input
              type="radio"
              name="avatar-backend"
              checked={s.avatarBackend === b}
              onChange={() => {
                if (b !== s.avatarBackend && window.confirm(`아바타를 "${AVATAR_BACKEND_LABELS[b]}"(으)로 바꿀까요? 읽는 중인 대사는 멈추고 사회자 화면을 다시 띄웁니다.`)) set({ avatarBackend: b });
              }}
            />{' '}
            {AVATAR_BACKEND_LABELS[b]}
          </label>
        ))}
      </div>
      <p className="hint">컨트롤 패널·큐시트·단축키는 두 방식이 똑같이 동작합니다. 3D 캐릭터 설정은 "3D 캐릭터·배지" 탭에 있습니다.</p>

      {video && (
        <>
          <h3>AI 휴먼 서비스</h3>
          <Field label="공급자">
            <select value={v.provider} onChange={(e) => setV({ provider: e.target.value as VideoProviderId })}>
              {VIDEO_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {VIDEO_PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
          </Field>
          {info && (
            <div className="diag">
              <div>
                실시간 세션: <b>{info.streaming ? '사용 가능' : '불가'}</b> · 사전 렌더링: <b>{info.render ? '사용 가능' : '불가'}</b> · 제스처/감정 전달:{' '}
                <b>{info.gestures ? '사전 렌더링에서 지원' : '무시됨'}</b>
              </div>
              {info.reason && <div className="warn-text">⚠ {info.reason}</div>}
              {info.notes.map((n, i) => (
                <div key={i}>· {n}</div>
              ))}
            </div>
          )}
          {v.provider === 'mock' && (
            <Toggle checked={v.mockOffline} onChange={(mockOffline) => setV({ mockOffline })} label="(테스트) 네트워크 장애 흉내 — 캐시된 큐 영상은 재생되고 실시간 입력은 오류가 나는지 확인" />
          )}

          {v.provider === 'heygen' && (
            <>
              <h3>실시간 입력 (HeyGen LiveAvatar, LITE 모드)</h3>
              <Field label="LiveAvatar 아바타 ID" hint="LiveAvatar 대시보드의 아바타 UUID (HeyGen 영상 API 의 아바타 ID 와 다름)">
                <CommitInput value={v.liveAvatarId} onCommit={(liveAvatarId) => setV({ liveAvatarId })} placeholder="예: 9c59a215-4c9f-..." mono />
              </Field>
              <Field label="화질">
                <select value={v.liveQuality} onChange={(e) => setV({ liveQuality: e.target.value as Settings['video']['liveQuality'] })}>
                  <option value="very_high">매우 높음</option>
                  <option value="high">높음</option>
                  <option value="medium">보통</option>
                  <option value="low">낮음</option>
                </select>
              </Field>
              <Toggle checked={v.liveSandbox} onChange={(liveSandbox) => setV({ liveSandbox })} label="샌드박스 세션 (무료, 짧은 시간 제한 — 리허설용)" />
              <Toggle checked={v.autoConnect} onChange={(autoConnect) => setV({ autoConnect })} label="프로그램 시작 시 자동 연결 (연결된 동안 크레딧 차감)" />

              <h3>큐시트 사전 렌더링 (HeyGen 영상 API)</h3>
              <Field label="HeyGen 아바타 ID" hint="맞춤 아바타(디지털 트윈)의 avatar_id">
                <CommitInput value={v.renderAvatarId} onCommit={(renderAvatarId) => setV({ renderAvatarId })} placeholder="avatar_id" mono />
              </Field>
              <Field label="엔진" hint="Avatar 6 / Avatar V 에서만 제스처·감정(motion_prompt)이 전달됩니다">
                <select value={v.renderEngine} onChange={(e) => setV({ renderEngine: e.target.value as Settings['video']['renderEngine'] })}>
                  <option value="avatar_iv">Avatar IV (기본)</option>
                  <option value="avatar_6">Avatar 6</option>
                  <option value="avatar_v">Avatar V</option>
                </select>
              </Field>
              <Field label="출력 형식">
                <select value={v.renderFormat} onChange={(e) => setV({ renderFormat: e.target.value as Settings['video']['renderFormat'] })}>
                  <option value="webm">투명 배경 WebM (매팅 학습된 아바타만)</option>
                  <option value="mp4">그린스크린 MP4 (크로마키로 누끼)</option>
                </select>
              </Field>
              {v.renderFormat === 'mp4' && (
                <Field label="MP4 배경색">
                  <input type="color" value={v.renderBackground} onChange={(e) => setV({ renderBackground: e.target.value })} />
                </Field>
              )}
              <Field label="화면 비율">
                <select value={v.aspect} onChange={(e) => setV({ aspect: e.target.value as Settings['video']['aspect'] })}>
                  <option value="9:16">9:16 세로 (전신 권장)</option>
                  <option value="16:9">16:9 가로</option>
                </select>
              </Field>
            </>
          )}
          {v.provider === 'mock' && (
            <Field label="샘플 형식" hint="목업에서 투명 WebM / 그린스크린 MP4 처리를 각각 확인할 수 있습니다">
              <select value={v.renderFormat} onChange={(e) => setV({ renderFormat: e.target.value as Settings['video']['renderFormat'] })}>
                <option value="webm">투명 배경 WebM</option>
                <option value="mp4">그린스크린 MP4</option>
              </select>
            </Field>
          )}

          <h3>대기 화면</h3>
          <Field label="대기 영상">
            <select value={v.idleSource} onChange={(e) => setV({ idleSource: e.target.value as Settings['video']['idleSource'] })}>
              <option value="loop">미리 받은 대기 루프 영상 (권장, 세션 없이도 표시)</option>
              <option value="stream">실시간 세션의 대기 동작 (연결돼 있을 때)</option>
            </select>
          </Field>
          <div className="row gap wrap">
            <button
              disabled={!info?.render}
              onClick={() => {
                setMsg('대기 루프 영상 생성 중… (서비스에 따라 수 분)');
                void api.videoRenderIdle().then((c) => setMsg(c ? '대기 루프 영상이 준비되었습니다.' : '대기 영상을 만들지 못했습니다.'));
              }}
            >
              대기 루프 영상 생성
            </button>
            <span className="hint">{status?.idleReady ? '대기 영상 준비됨' : '대기 영상 없음'}{msg ? ` · ${msg}` : ''}</span>
          </div>
          <Field label="발화 ↔ 대기 전환"><Slider value={v.crossfadeMs} min={0} max={600} step={10} onChange={(crossfadeMs) => setV({ crossfadeMs })} fmt={(x) => `${(x / 1000).toFixed(2)}초`} /></Field>

          <h3>화면 배치</h3>
          <Field label="가로 위치"><Slider value={v.fit.x} min={-1} max={1} step={0.01} onChange={(x) => setFit({ x })} fmt={(x) => x.toFixed(2)} /></Field>
          <Field label="세로 위치"><Slider value={v.fit.y} min={-1} max={1} step={0.01} onChange={(y) => setFit({ y })} fmt={(x) => x.toFixed(2)} /></Field>
          <Field label="크기"><Slider value={v.fit.scale} min={0.2} max={2} step={0.01} onChange={(scale) => setFit({ scale })} fmt={(x) => `${Math.round(x * 100)}%`} /></Field>
          <button onClick={() => setFit({ x: 0, y: 0, scale: 1 })}>배치 초기화</button>

          <h3>크로마키 (그린스크린 누끼)</h3>
          <Field label="적용">
            <select value={v.chroma.mode} onChange={(e) => setChroma({ mode: e.target.value as Settings['video']['chroma']['mode'] })}>
              <option value="auto">자동 (투명 WebM 이면 끔, 그 외 켬)</option>
              <option value="on">항상 켬</option>
              <option value="off">끔</option>
            </select>
          </Field>
          <Field label="키 색상"><input type="color" value={v.chroma.color} onChange={(e) => setChroma({ color: e.target.value })} /></Field>
          <Field label="허용 범위" hint="키 색과 얼마나 비슷한 색까지 지울지. 배경이 남으면 올리고, 옷·머리가 비치면 내리세요">
            <Slider value={v.chroma.similarity} min={0.01} max={0.5} step={0.005} onChange={(similarity) => setChroma({ similarity })} fmt={(x) => x.toFixed(3)} />
          </Field>
          <Field label="가장자리 부드러움"><Slider value={v.chroma.smoothness} min={0.005} max={0.3} step={0.005} onChange={(smoothness) => setChroma({ smoothness })} fmt={(x) => x.toFixed(3)} /></Field>
          <Field label="색 번짐 제거" hint="머리카락·어깨 테두리의 녹색 번짐(despill)"><Slider value={v.chroma.spill} min={0.005} max={0.5} step={0.005} onChange={(spill) => setChroma({ spill })} fmt={(x) => x.toFixed(3)} /></Field>
          <button onClick={() => setChroma({ color: '#00b140', similarity: 0.18, smoothness: 0.08, spill: 0.12 })}>크로마키 기본값</button>
          <p className="hint">조정 결과는 A 모니터에 바로 반영됩니다. 확인할 때는 "화면" 탭에서 배경을 단색(사용자 색)으로 바꾸면 테두리가 잘 보입니다.</p>

          <h3>2D CI 배지 오버레이 (선택)</h3>
          <Toggle checked={bo.enabled} onChange={(enabled) => setBo({ enabled })} label="영상 위에 CI 배지 이미지 얹기" />
          <p className="warn-text small">
            ⚠ 이 배지는 화면에 고정된 2D 이미지라 사람이 몸을 돌리거나 움직이면 가슴 위치를 완벽히 따라가지 못합니다. 실제 CI 배지를 단 모습으로 맞춤 아바타를 만드는 것을
            권장하며, 이 기능은 기본으로 꺼 둡니다.
          </p>
          {bo.enabled && (
            <>
              <Field label="가로 위치"><Slider value={bo.x} min={0} max={1} step={0.002} onChange={(x) => setBo({ x })} fmt={(x) => `${(x * 100).toFixed(1)}%`} /></Field>
              <Field label="세로 위치"><Slider value={bo.y} min={0} max={1} step={0.002} onChange={(y) => setBo({ y })} fmt={(x) => `${(x * 100).toFixed(1)}%`} /></Field>
              <Field label="크기"><Slider value={bo.size} min={0.01} max={0.2} step={0.001} onChange={(size) => setBo({ size })} fmt={(x) => `${(x * 100).toFixed(1)}%`} /></Field>
              <Field label="불투명도"><Slider value={bo.opacity} min={0.2} max={1} step={0.01} onChange={(opacity) => setBo({ opacity })} fmt={(x) => `${Math.round(x * 100)}%`} /></Field>
            </>
          )}

          <h3>영상 캐시</h3>
          <div className="row gap wrap">
            <button
              onClick={() => {
                if (window.confirm('미리 렌더링한 큐 영상과 대기 영상을 모두 지울까요? 다시 만들려면 크레딧이 듭니다.'))
                  void api.videoClearCache().then((n) => setMsg(`영상 캐시 ${n}개를 지웠습니다.`));
              }}
            >
              영상 캐시 비우기
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ 화면

function DisplayTab({ s, set }: { s: Settings; set: Patch }) {
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  useEffect(() => {
    void api.displays().then(setDisplays);
    const t = setInterval(() => void api.displays().then(setDisplays), 4000);
    return () => clearInterval(t);
  }, []);
  const opt = (d: DisplayInfo) => `${d.label || '모니터'} ${d.bounds.width}×${d.bounds.height}${d.primary ? ' (주 모니터)' : ''}`;
  return (
    <div className="form">
      <h3>출력 모니터</h3>
      <Field label="사회자 화면 (모니터 A)">
        <select value={s.stageDisplayId ?? ''} onChange={(e) => set({ stageDisplayId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">자동 (보조 모니터 우선)</option>
          {displays.map((d) => (
            <option key={d.id} value={d.id}>{opt(d)}</option>
          ))}
        </select>
      </Field>
      <Field label="컨트롤 패널 (모니터 B)">
        <select value={s.controlDisplayId ?? ''} onChange={(e) => set({ controlDisplayId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">자동 (주 모니터)</option>
          {displays.map((d) => (
            <option key={d.id} value={d.id}>{opt(d)}</option>
          ))}
        </select>
      </Field>
      <Toggle checked={s.singleMonitorTest} onChange={(v) => set({ singleMonitorTest: v })} label="모니터 1대 테스트 모드 (화면 오른쪽에 사회자 창 표시)" />
      <Toggle checked={s.clickThrough} onChange={(v) => set({ clickThrough: v })} label="사회자 창 마우스 클릭 통과" />

      <h3>배경</h3>
      <div className="seg">
        {(
          [
            ['transparent', '투명(누끼)'],
            ['green', '크로마 그린'],
            ['blue', '크로마 블루'],
            ['custom', '사용자 색'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} className={s.background === v ? 'on' : ''} onClick={() => set({ background: v })}>{l}</button>
        ))}
      </div>
      {s.background === 'custom' && (
        <Field label="배경색">
          <input type="color" value={s.customBackground} onChange={(e) => set({ customBackground: e.target.value })} />
        </Field>
      )}
      <p className="hint">
        투명: 다른 화면 위에 사회자만 보입니다. 크로마키: OBS/vMix 등에서 창 캡처 후 크로마키 필터를 적용하세요(크로마 모드에서는 바닥 그림자를 숨깁니다).
      </p>

      <h3>품질</h3>
      <div className="seg">
        {(
          [
            ['high', '높음'],
            ['medium', '보통'],
            ['low', '낮음 (내장 그래픽)'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} className={s.quality === v ? 'on' : ''} onClick={() => set({ quality: v })}>{l}</button>
        ))}
      </div>
      <Toggle checked={s.floorShadow} onChange={(v) => set({ floorShadow: v })} label="바닥 그림자" />
      <Toggle checked={s.showFps} onChange={(v) => set({ showFps: v })} label="FPS 표시" />
    </div>
  );
}

// ------------------------------------------------------------ 캐릭터 + 배지

function CharacterTab({ s, set }: { s: Settings; set: Patch }) {
  const c = s.character;
  const setC = (p: Partial<Settings['character']>) => set({ character: { ...c, ...p } });
  const [info, setInfo] = useState<CharacterInfo | null>(null);
  const [cfgBadge, setCfgBadge] = useState<BadgeAdjust>({ ...DEFAULT_CONFIG.badge });
  useEffect(() => {
    void api.characterInfo().then(setInfo);
    void loadCharacterConfig()
      .then((cfg) => setCfgBadge({ offset: cfg.badge.offset, rotation: cfg.badge.rotation, size: cfg.badge.size }))
      .catch(() => undefined);
    return events.onCharacterInfo(setInfo);
  }, []);
  const b = s.badge ?? cfgBadge;
  const setB = (p: Partial<BadgeAdjust>) => set({ badge: { ...b, ...p } });
  const vec = (arr: [number, number, number], i: number, v: number): [number, number, number] => arr.map((x, j) => (j === i ? v : x)) as [number, number, number];

  return (
    <div className="form">
      <h3>위치·크기</h3>
      <Field label="가로 위치"><Slider value={c.x} min={-1} max={1} step={0.01} onChange={(x) => setC({ x })} fmt={(v) => v.toFixed(2)} /></Field>
      <Field label="세로 위치"><Slider value={c.y} min={-1} max={1} step={0.01} onChange={(y) => setC({ y })} fmt={(v) => v.toFixed(2)} /></Field>
      <Field label="크기"><Slider value={c.scale} min={0.3} max={2.5} step={0.01} onChange={(scale) => setC({ scale })} fmt={(v) => `${Math.round(v * 100)}%`} /></Field>
      <Field label="몸 방향"><Slider value={c.rotationY} min={-45} max={45} step={1} onChange={(rotationY) => setC({ rotationY })} fmt={(v) => `${v}°`} /></Field>
      <Toggle checked={c.mirror} onChange={(mirror) => setC({ mirror })} label="좌우 반전 (배지 로고는 반전되지 않음)" />
      <button onClick={() => setC({ x: 0, y: 0, scale: 1, rotationY: 0, mirror: false })}>위치 초기화</button>

      <h3>CI 배지 (착용자 왼쪽 가슴)</h3>
      <p className="hint">공식 파일 assets/ci/ajou_ci.png 를 그대로 사용합니다. 위치·크기·각도만 조정합니다.</p>
      {(['좌우', '상하', '앞뒤'] as const).map((l, i) => (
        <Field key={l} label={`위치 ${l}`}>
          <Slider value={b.offset[i]} min={-0.25} max={0.25} step={0.001} onChange={(v) => setB({ offset: vec(b.offset, i, v) })} fmt={(v) => `${(v * 100).toFixed(1)}cm`} />
        </Field>
      ))}
      {(['X(숙임)', 'Y(돌림)', 'Z(기울임)'] as const).map((l, i) => (
        <Field key={l} label={`회전 ${l}`}>
          <Slider value={b.rotation[i]} min={-60} max={60} step={1} onChange={(v) => setB({ rotation: vec(b.rotation, i, v) })} fmt={(v) => `${v}°`} />
        </Field>
      ))}
      <Field label="크기 (가로)"><Slider value={b.size} min={0.01} max={0.09} step={0.001} onChange={(size) => setB({ size })} fmt={(v) => `${(v * 100).toFixed(1)}cm`} /></Field>
      <button onClick={() => set({ badge: null })} disabled={!s.badge}>배지 설정 초기화 (character.config.json 값)</button>

      <h3>모델</h3>
      <div className="row gap wrap">
        <button onClick={() => void api.openAssets()}>에셋 폴더 열기</button>
        <button onClick={() => void api.reloadCharacter()}>캐릭터 다시 불러오기</button>
      </div>
      <p className="hint">character 폴더에 model.glb 를 넣고 "다시 불러오기"를 누르세요. 없으면 임시 마네킹을 표시합니다.</p>
      {info && (
        <div className="diag">
          <div>
            모델: <b>{info.source === 'glb' ? info.file : '임시 마네킹'}</b> · 배지: <b>{info.badge === 'image' ? 'CI 이미지' : info.badge === 'placeholder' ? '자리표시(파일 없음)' : '없음'}</b>
          </div>
          <div>본 {info.bonesFound.length}개 인식{info.bonesMissing.length > 0 && <span className="warn-text"> · 없음: {info.bonesMissing.join(', ')}</span>}</div>
          <div>표정 모프 {info.morphsFound.length}개{info.morphsMissing.length > 0 && <span className="warn-text"> · 없음: {info.morphsMissing.slice(0, 12).join(', ')}{info.morphsMissing.length > 12 ? ' …' : ''}</span>}</div>
          {info.warnings.map((w, i) => (
            <div key={i} className="warn-text">⚠ {w}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ 음성

const PROVIDERS = Object.keys(TTS_PROVIDER_LABELS) as TTSProviderId[];

function VoiceTab({ s, set }: { s: Settings; set: Patch }) {
  const t = s.tts;
  const setT = (p: Partial<Settings['tts']>) => set({ tts: { ...t, ...p } });
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [voiceErr, setVoiceErr] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [cacheMsg, setCacheMsg] = useState('');

  useEffect(() => {
    setVoices([]);
    setVoiceErr('');
    api.voices(t.provider).then(setVoices, (e: Error) => setVoiceErr(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')));
  }, [t.provider, t.azureRegion]);

  useEffect(() => {
    const load = () => void navigator.mediaDevices?.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audiooutput')));
    load();
    navigator.mediaDevices?.addEventListener('devicechange', load);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', load);
  }, []);

  const voiceKey: Partial<Record<TTSProviderId, keyof Settings['tts']>> = {
    azure: 'azureVoice',
    sapi: 'sapiVoice',
    elevenlabs: 'elevenVoiceId',
    google: 'googleVoice',
    clova: 'clovaSpeaker',
  };
  const vk = voiceKey[t.provider];
  const curVoice = vk ? String(t[vk]) : '';

  return (
    <div className="form">
      <h3>음성 엔진</h3>
      <Field label="사용할 음성">
        <select value={t.provider} onChange={(e) => setT({ provider: e.target.value as TTSProviderId })}>
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>{TTS_PROVIDER_LABELS[p]}</option>
          ))}
        </select>
      </Field>
      <Field label="네트워크 오류 시 대체" hint="인터넷이 끊기면 이 음성으로 자동 전환합니다. 미리 합성한 큐는 오프라인에서도 원래 음성으로 재생됩니다.">
        <select value={t.fallbackProvider ?? ''} onChange={(e) => setT({ fallbackProvider: (e.target.value || null) as TTSProviderId | null })}>
          <option value="">사용 안 함</option>
          {PROVIDERS.filter((p) => p !== t.provider).map((p) => (
            <option key={p} value={p}>{TTS_PROVIDER_LABELS[p]}</option>
          ))}
        </select>
      </Field>
      {t.provider === 'azure' && (
        <Field label="Azure 지역(region)">
          <input value={t.azureRegion} onChange={(e) => setT({ azureRegion: e.target.value.trim() })} placeholder="koreacentral" />
        </Field>
      )}
      {t.provider === 'elevenlabs' && (
        <Field label="ElevenLabs 모델">
          <input value={t.elevenModel} onChange={(e) => setT({ elevenModel: e.target.value.trim() })} />
        </Field>
      )}
      {vk && (
        <Field label="목소리" hint={voiceErr ? `목록을 불러오지 못했습니다: ${voiceErr}` : undefined}>
          <span className="row gap-s grow">
            {voices.length > 0 && (
              <select value={voices.some((v) => v.id === curVoice) ? curVoice : ''} onChange={(e) => e.target.value && setT({ [vk]: e.target.value } as Partial<Settings['tts']>)}>
                <option value="">(직접 입력)</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>{v.label}</option>
                ))}
              </select>
            )}
            <input className="grow" value={curVoice} onChange={(e) => setT({ [vk]: e.target.value } as Partial<Settings['tts']>)} />
          </span>
        </Field>
      )}
      <Field label="속도"><Slider value={t.rate} min={-50} max={100} step={5} onChange={(rate) => setT({ rate })} fmt={(v) => `${v > 0 ? '+' : ''}${v}%`} /></Field>
      <Field label="높낮이"><Slider value={t.pitch} min={-50} max={50} step={5} onChange={(pitch) => setT({ pitch })} fmt={(v) => `${v > 0 ? '+' : ''}${v}%`} /></Field>
      <Field label="볼륨"><Slider value={t.volume} min={0} max={100} step={1} onChange={(volume) => setT({ volume })} /></Field>
      <div className="row gap wrap">
        <button className="primary" onClick={() => void api.speak({ text: '안녕하십니까. 오늘 행사의 사회를 맡게 되었습니다.', mode: 'interrupt' })}>들어보기</button>
        <button onClick={() => void api.ttsCheck()}>연결 확인</button>
        <button
          onClick={async () => {
            if (!window.confirm('미리 합성한 음성 캐시를 모두 지울까요? 큐시트는 다시 합성해야 합니다.')) return;
            const n = await api.clearCache();
            setCacheMsg(typeof n === 'number' ? `${n}개 파일을 지웠습니다.` : '캐시를 지웠습니다.');
          }}
        >
          음성 캐시 비우기
        </button>
        {cacheMsg && <span className="hint">{cacheMsg}</span>}
      </div>
      <p className="hint">속도·목소리를 바꾸면 큐시트 항목을 자동으로 다시 합성합니다. 볼륨은 다시 합성하지 않습니다.</p>

      <h3>오디오 출력 장치</h3>
      <Field label="출력 장치">
        <select value={s.audioOutputDeviceId} onChange={(e) => set({ audioOutputDeviceId: e.target.value })}>
          <option value="">시스템 기본</option>
          {devices
            .filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
            .map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || `출력 장치 ${i + 1}`}</option>
            ))}
        </select>
      </Field>
    </div>
  );
}

// ------------------------------------------------------------ AI 제스처

function NlpTab({ s, set }: { s: Settings; set: Patch }) {
  const n = s.nlp;
  const setN = (p: Partial<Settings['nlp']>) => set({ nlp: { ...n, ...p } });
  return (
    <div className="form">
      <h3>제스처 자동 선택</h3>
      <Field label="제스처 빈도" hint="낮을수록 손짓이 적고 차분합니다.">
        <Slider value={n.gestureDensity} min={0} max={1} step={0.05} onChange={(gestureDensity) => setN({ gestureDensity })} fmt={(v) => `${Math.round(v * 100)}%`} />
      </Field>
      <p className="hint">기본은 키워드 규칙(환영, 소개, 감사, 첫째·둘째 …)으로 고릅니다. 대사 안의 수동 태그가 항상 우선합니다.</p>

      <h3>Claude 문맥 분석 (선택)</h3>
      <Toggle checked={n.claudeEnabled} onChange={(claudeEnabled) => setN({ claudeEnabled })} label="Claude 로 문장별 감정·제스처·강조어 분석" />
      <Field label="모델">
        <input value={n.claudeModel} onChange={(e) => setN({ claudeModel: e.target.value.trim() })} />
      </Field>
      <p className="hint">
        "API 키" 탭에서 Anthropic 키를 넣어야 동작합니다. 큐시트는 저장할 때 미리 분석해 결과를 시트에 함께 저장하므로 행사 중에는 네트워크 없이도 그대로 쓰입니다. 실시간 입력은
        1.5초 안에 응답이 없으면 규칙 기반으로 바로 진행합니다. 분석 요청이 안전 정책으로 거절되면 서버 측 대체 모델(fallbacks)로 자동 재시도합니다.
      </p>
    </div>
  );
}

// ------------------------------------------------------------ API 키

const SECRET_NAMES = Object.keys(SECRET_LABELS) as SecretName[];

function SecretsTab() {
  const [status, setStatus] = useState<SecretStatus | null>(null);
  const [encrypted, setEncrypted] = useState(true);
  const [drafts, setDrafts] = useState<Partial<Record<SecretName, string>>>({});
  const refresh = () =>
    void api.secretStatus().then((r) => {
      setStatus(r.status);
      setEncrypted(r.encrypted);
    });
  useEffect(refresh, []);

  const save = async (name: SecretName, value: string) => {
    await api.setSecret(name, value);
    setDrafts((d) => ({ ...d, [name]: '' }));
    refresh();
  };

  return (
    <div className="form">
      <h3>API 키</h3>
      <p className={encrypted ? 'hint' : 'warn-text'}>
        {encrypted
          ? '키는 이 PC에만 저장되며 운영체제 보안 저장소(Windows DPAPI)로 암호화됩니다. 화면에 다시 표시되지 않습니다.'
          : '이 환경에서는 OS 암호화를 사용할 수 없어 난독화만 적용됩니다. 공용 PC라면 사용 후 키를 삭제하세요.'}
      </p>
      {SECRET_NAMES.map((name) => (
        <Field key={name} label={SECRET_LABELS[name]}>
          <span className="row gap-s grow">
            <span className={`pill ${status?.[name] ? 'ok' : 'muted'}`}>{status?.[name] ? '설정됨' : '미설정'}</span>
            <input
              className="grow"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={status?.[name] ? '새 값으로 바꾸려면 입력' : '붙여 넣기'}
              value={drafts[name] ?? ''}
              onChange={(e) => setDrafts((d) => ({ ...d, [name]: e.target.value }))}
              onKeyDown={(e) => e.key === 'Enter' && drafts[name]?.trim() && void save(name, drafts[name]!.trim())}
            />
            <button className="primary" disabled={!drafts[name]?.trim()} onClick={() => void save(name, drafts[name]!.trim())}>저장</button>
            <button disabled={!status?.[name]} onClick={() => window.confirm(`${SECRET_LABELS[name]}를 삭제할까요?`) && void save(name, '')}>삭제</button>
          </span>
        </Field>
      ))}
      <p className="hint">환경 변수(AZURE_SPEECH_KEY, ANTHROPIC_API_KEY 등)로 지정한 키도 인식합니다.</p>
    </div>
  );
}

// ------------------------------------------------------------ 정보

function InfoTab() {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.appInfo>> | null>(null);
  useEffect(() => void api.appInfo().then(setInfo), []);
  return (
    <div className="form">
      <h3>프로그램 정보</h3>
      {info && (
        <div className="diag">
          <div>버전 {info.version} · {info.platform} · 모니터 {info.displays}대</div>
          <div>데이터 폴더: {info.userData}</div>
        </div>
      )}
      <h3>단축키</h3>
      <table className="keys">
        <tbody>
          <tr><td><kbd>Ctrl+Enter</kbd></td><td>입력한 대사 읽기 (Shift 를 더하면 대기열/즉시 반대로)</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>정지</td></tr>
          <tr><td><kbd>Ctrl+Space</kbd></td><td>일시정지 / 재개</td></tr>
          <tr><td><kbd>Space</kbd> / <kbd>PageDown</kbd></td><td>다음 큐 재생 (입력란 밖에서)</td></tr>
          <tr><td><kbd>PageUp</kbd></td><td>다음 큐 표시를 한 칸 위로</td></tr>
          <tr><td><kbd>Ctrl+S</kbd></td><td>큐 편집 저장</td></tr>
        </tbody>
      </table>
      <h3>대사 태그</h3>
      <table className="keys">
        <tbody>
          <tr><td><code>[gesture:소개]</code></td><td>환영, 소개, 강조, 박수, 감사, 열거, 마무리, 목례, 정중한인사, 없음</td></tr>
          <tr><td><code>[emotion:밝음]</code></td><td>기본, 밝음, 진지, 감사, 놀람</td></tr>
          <tr><td><code>[pause:500]</code></td><td>0.5초 쉼</td></tr>
        </tbody>
      </table>
    </div>
  );
}
