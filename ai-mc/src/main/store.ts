// 설정(JSON)과 API 키(OS 암호화: Windows DPAPI) 로컬 저장소

import { app, safeStorage } from 'electron';
import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, mergeSettings } from '@shared/defaults';
import type { SecretName, SecretStatus, Settings } from '@shared/types';

const SECRET_NAMES: SecretName[] = [
  'azureKey',
  'elevenKey',
  'googleKey',
  'clovaId',
  'clovaSecret',
  'anthropicKey',
  'liveAvatarKey',
  'heygenKey',
  'deepbrainAppId',
  'deepbrainUserKey',
  'tavusKey',
  'didKey',
];

async function atomicWrite(file: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, data, 'utf8');
  await fs.rename(tmp, file);
}

export class SettingsStore {
  private file = path.join(app.getPath('userData'), 'settings.json');
  private data: Settings;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    let raw: Partial<Settings> | null = null;
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      raw = null;
    }
    this.data = mergeSettings(DEFAULT_SETTINGS, raw);
  }

  get(): Settings {
    return this.data;
  }

  update(patch: Partial<Settings>): Settings {
    this.data = mergeSettings(this.data, patch);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 300);
    return this.data;
  }

  async flush(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await atomicWrite(this.file, JSON.stringify(this.data, null, 2));
  }
}

export class SecretStore {
  private file = path.join(app.getPath('userData'), 'secrets.json');
  private cache: Partial<Record<SecretName, string>> = {};
  private stored: Partial<Record<SecretName, string>> = {};

  constructor() {
    try {
      this.stored = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      this.stored = {};
    }
  }

  get encrypted(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  get(name: SecretName): string {
    if (name in this.cache) return this.cache[name]!;
    const enc = this.stored[name];
    let value = '';
    if (enc) {
      try {
        if (enc.startsWith('enc:')) value = safeStorage.decryptString(Buffer.from(enc.slice(4), 'base64'));
        else if (enc.startsWith('b64:')) value = Buffer.from(enc.slice(4), 'base64').toString('utf8');
      } catch (err) {
        console.warn('[secrets] decrypt failed', name, err);
      }
    }
    // 환경변수도 허용 (개발/무인 운영용)
    if (!value) value = process.env[ENV_NAMES[name]] ?? '';
    this.cache[name] = value;
    return value;
  }

  async set(name: SecretName, value: string): Promise<void> {
    const v = value.trim();
    this.cache[name] = v;
    if (!v) delete this.stored[name];
    else if (safeStorage.isEncryptionAvailable()) this.stored[name] = 'enc:' + safeStorage.encryptString(v).toString('base64');
    else this.stored[name] = 'b64:' + Buffer.from(v, 'utf8').toString('base64');
    await atomicWrite(this.file, JSON.stringify(this.stored, null, 2));
  }

  status(): SecretStatus {
    return Object.fromEntries(SECRET_NAMES.map((n) => [n, !!this.get(n)])) as SecretStatus;
  }
}

const ENV_NAMES: Record<SecretName, string> = {
  azureKey: 'AZURE_SPEECH_KEY',
  elevenKey: 'ELEVENLABS_API_KEY',
  googleKey: 'GOOGLE_TTS_API_KEY',
  clovaId: 'CLOVA_CLIENT_ID',
  clovaSecret: 'CLOVA_CLIENT_SECRET',
  anthropicKey: 'ANTHROPIC_API_KEY',
  liveAvatarKey: 'LIVEAVATAR_API_KEY',
  heygenKey: 'HEYGEN_API_KEY',
  deepbrainAppId: 'DEEPBRAIN_APP_ID',
  deepbrainUserKey: 'DEEPBRAIN_USER_KEY',
  tavusKey: 'TAVUS_API_KEY',
  didKey: 'DID_API_KEY',
};
