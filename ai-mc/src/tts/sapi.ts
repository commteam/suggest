// Windows 내장 음성(System.Speech, SAPI). 인터넷 없이 동작하는 오프라인 대체 음성.
// PowerShell 프로세스 하나를 띄워 두고 JSON 줄 단위로 요청/응답한다(매번 띄우면 1~2초 걸림).
// SAPI 의 VisemeReached 이벤트는 Azure 와 같은 viseme ID 체계(0~21)를 쓴다.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TTSSettings, Viseme, VoiceOption, WordMark } from '@shared/types';
import { TTSConfigError, type TTSProvider, type TTSRequest, type TTSResult } from './types';
import { wavDurationMs } from './wav';
import { visemesFromCharTimings } from './hangulVisemes';

const CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Speech.Synthesis;
using System.Text;
public static class McSapi {
  static string Esc(string s) { return s.Replace("\\", "\\\\").Replace("\"", "\\\""); }
  public static string Voices() {
    var sb = new StringBuilder("[");
    using (var s = new SpeechSynthesizer()) {
      bool first = true;
      foreach (var v in s.GetInstalledVoices()) {
        if (!v.Enabled) continue;
        if (!first) sb.Append(",");
        first = false;
        sb.Append("{\"id\":\"" + Esc(v.VoiceInfo.Name) + "\",\"culture\":\"" + v.VoiceInfo.Culture.Name + "\",\"gender\":\"" + v.VoiceInfo.Gender + "\"}");
      }
    }
    return sb.Append("]").ToString();
  }
  public static string Synth(string text, string voice, int rate, string outPath) {
    var vis = new List<string>();
    var words = new List<string>();
    object l = new object();
    using (var s = new SpeechSynthesizer()) {
      bool picked = false;
      if (!string.IsNullOrEmpty(voice)) { try { s.SelectVoice(voice); picked = true; } catch {} }
      if (!picked) {
        foreach (var v in s.GetInstalledVoices()) {
          if (v.Enabled && v.VoiceInfo.Culture.Name == "ko-KR") { s.SelectVoice(v.VoiceInfo.Name); picked = true; break; }
        }
      }
      s.Rate = rate;
      s.Volume = 100;
      s.VisemeReached += (o, e) => { lock (l) { vis.Add("[" + (long)e.AudioPosition.TotalMilliseconds + "," + e.Viseme + "]"); } };
      s.SpeakProgress += (o, e) => { lock (l) { words.Add("[" + (long)e.AudioPosition.TotalMilliseconds + "," + e.CharacterPosition + "," + e.CharacterCount + "]"); } };
      s.SetOutputToWaveFile(outPath);
      s.Speak(text);
      s.SetOutputToNull();
      return "{\"ok\":true,\"voice\":\"" + Esc(s.Voice.Name) + "\",\"visemes\":[" + string.Join(",", vis.ToArray()) + "],\"words\":[" + string.Join(",", words.ToArray()) + "]}";
    }
  }
}`;

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
Add-Type -TypeDefinition @'
${CSHARP}
'@ -ReferencedAssemblies System.Speech
[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    $req = $line | ConvertFrom-Json
    if ($req.cmd -eq 'voices') { $out = [McSapi]::Voices() }
    else {
      $text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($req.text))
      $out = [McSapi]::Synth($text, $req.voice, [int]$req.rate, $req.out)
    }
    [Console]::Out.WriteLine('{"id":' + $req.id + ',"result":' + $out + '}')
  } catch {
    $msg = $_.Exception.Message -replace '[\\\\"\\r\\n]', ' '
    [Console]::Out.WriteLine('{"id":' + $req.id + ',"error":"' + $msg + '"}')
  }
  [Console]::Out.Flush()
}
`;

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

export class SapiProvider implements TTSProvider {
  readonly id = 'sapi' as const;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private buffer = '';

  voiceKey(s: TTSSettings): string {
    return s.sapiVoice || 'default-ko';
  }

  isConfigured(): { ok: boolean; reason?: string } {
    if (process.platform !== 'win32') return { ok: false, reason: 'Windows 내장 음성은 Windows에서만 쓸 수 있습니다.' };
    return { ok: true };
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const file = path.join(os.tmpdir(), `ai-mc-sapi-${process.pid}.ps1`);
      // BOM 이 있어야 Windows PowerShell 5.1 이 UTF-8 로 읽는다
      await fs.writeFile(file, '﻿' + PS_SCRIPT, 'utf8');
      const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], {
        windowsHide: true,
      });
      this.proc = proc;
      proc.stdout.setEncoding('utf8');
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Windows 음성 엔진 시작 시간 초과')), 20000);
        proc.stdout.on('data', (d: string) => {
          this.buffer += d;
          let nl: number;
          while ((nl = this.buffer.indexOf('\n')) >= 0) {
            const line = this.buffer.slice(0, nl).trim();
            this.buffer = this.buffer.slice(nl + 1);
            if (!line) continue;
            let msg: { ready?: boolean; id?: number; result?: unknown; error?: string };
            try {
              msg = JSON.parse(line);
            } catch {
              continue;
            }
            if (msg.ready) {
              clearTimeout(timer);
              resolve();
              continue;
            }
            const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
            if (!p) continue;
            this.pending.delete(msg.id!);
            if (msg.error) p.reject(new Error(`Windows 음성 오류: ${msg.error}`));
            else p.resolve(msg.result);
          }
        });
        proc.stderr.on('data', (d) => console.warn('[sapi]', String(d)));
        proc.on('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Windows 음성 엔진 종료 (code ${code})`));
          for (const p of this.pending.values()) p.reject(new Error('Windows 음성 엔진이 종료되었습니다.'));
          this.pending.clear();
          this.proc = null;
          this.ready = null;
        });
      });
    })();
    this.ready.catch(() => (this.ready = null));
    return this.ready;
  }

  private async call(payload: Record<string, unknown>): Promise<unknown> {
    if (!this.isConfigured().ok) throw new TTSConfigError(this.isConfigured().reason!);
    await this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc!.stdin.write(JSON.stringify({ id, ...payload }) + '\n');
    });
  }

  warmUp(): void {
    if (this.isConfigured().ok) this.start().catch(() => undefined);
  }

  async synthesize(req: TTSRequest): Promise<TTSResult> {
    const out = path.join(os.tmpdir(), `ai-mc-sapi-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
    // 속도 %(-50~+100) → SAPI Rate(-10~10)
    const rate = Math.max(-10, Math.min(10, Math.round(req.rate / 10)));
    const res = (await this.call({
      cmd: 'synth',
      text: Buffer.from(req.text, 'utf8').toString('base64'),
      voice: req.settings.sapiVoice,
      rate,
      out,
    })) as { visemes: [number, number][]; words: [number, number, number][] };
    const audio = await fs.readFile(out);
    fs.unlink(out).catch(() => undefined);
    const durationMs = wavDurationMs(audio);
    const words: WordMark[] = res.words.map(([t, pos, len], i) => {
      const next = res.words[i + 1]?.[0] ?? durationMs;
      return { t, dur: Math.max(0, next - t), charIndex: pos, length: len, text: req.text.substr(pos, len) };
    });
    let visemes: Viseme[] = res.visemes.map(([t, id]) => ({ t, id }));
    // 일부 한국어 음성은 viseme 을 주지 않으므로 단어 타이밍 + 한글 분해로 근사
    if (visemes.filter((v) => v.id !== 0).length < 2 && words.length) visemes = visemesFromWords(req.text, words);
    return { audio, mime: 'audio/wav', visemes, words, durationMs, lipsync: visemes.length ? 'viseme' : 'amplitude' };
  }

  async listVoices(): Promise<VoiceOption[]> {
    const list = (await this.call({ cmd: 'voices' })) as { id: string; culture: string; gender: string }[];
    return list
      .sort((a, b) => (a.culture === 'ko-KR' ? -1 : 0) - (b.culture === 'ko-KR' ? -1 : 0))
      .map((v) => ({ id: v.id, label: `${v.id} (${v.culture}${v.gender === 'Female' ? ', 여성' : ''})` }));
  }

  dispose(): void {
    this.proc?.kill();
    this.proc = null;
    this.ready = null;
  }
}

function visemesFromWords(text: string, words: WordMark[]): Viseme[] {
  const chars: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  for (const w of words) {
    const seg = text.substr(w.charIndex, w.length);
    const n = Math.max(1, seg.length);
    const per = (w.dur * 0.85) / n;
    for (let i = 0; i < seg.length; i++) {
      chars.push(seg[i]);
      starts.push(w.t + i * per);
      ends.push(w.t + (i + 1) * per);
    }
  }
  return visemesFromCharTimings(chars, starts, ends);
}
