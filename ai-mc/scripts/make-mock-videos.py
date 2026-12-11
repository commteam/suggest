#!/usr/bin/env python3
"""목업 공급자(AI 휴먼 영상 테스트용) 샘플 영상 생성기.

실제 AI 휴먼이 아니라, 흐름(대기 ↔ 발화 크로스페이드, 크로마키, 캐시 재생)을
API 키 없이 확인하기 위한 단순한 그림 영상이다. 결과물은 assets/video-mock/ 에 저장된다.

  python3 scripts/make-mock-videos.py      (Pillow + ffmpeg 필요)

만드는 파일
  idle_green.mp4  대기 루프 (그린스크린, 4초)
  talk_green.mp4  말하기 루프 (그린스크린, 4초)
  idle_alpha.webm / talk_alpha.webm  같은 내용의 투명 배경(VP9 alpha) 버전
"""

import math
import os
import subprocess
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

W, H = 540, 960  # 9:16 세로 전신
SS = 2  # 슈퍼샘플링 (가장자리 안티에일리어싱 → 실제 촬영처럼 테두리에 녹색이 섞임)
FPS = 25
SECONDS = 4
GREEN = (0, 177, 64)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'video-mock')

SKIN = (236, 200, 178)
HAIR = (46, 32, 28)
SUIT = (28, 36, 64)
SUIT_HI = (44, 54, 92)
SHIRT = (246, 246, 250)
SHOE = (20, 20, 24)
LIP = (196, 92, 104)


def figure(t: float, talking: bool, alpha_bg: bool) -> Image.Image:
    w, h = W * SS, H * SS
    bg = (0, 0, 0, 0) if alpha_bg else GREEN + (255,)
    img = Image.new('RGBA', (w, h), bg)
    d = ImageDraw.Draw(img)
    s = SS
    p = 2 * math.pi * t / SECONDS  # 4초 주기 → 끊김 없는 루프

    breath = math.sin(p) * 3
    sway = math.sin(p) * 4  # 루프 경계에서 어긋나지 않게 정수 배 주기만 사용
    nod = (math.sin(p * 3) * 4 if talking else math.sin(p * 2) * 1.5)
    cx = W / 2 + sway

    def X(v):
        return v * s

    # 다리·구두
    for side in (-1, 1):
        lx = cx + side * 22
        d.rounded_rectangle([X(lx - 14), X(700), X(lx + 14), X(905)], radius=X(10), fill=SKIN)
        d.ellipse([X(lx - 20 + side * 4), X(890), X(lx + 22 + side * 4), X(918)], fill=SHOE)
    # 치마
    d.polygon([(X(cx - 70), X(560)), (X(cx + 70), X(560)), (X(cx + 84), X(720)), (X(cx - 84), X(720))], fill=SUIT)
    # 상체(재킷)
    top = 300 + breath * 0.3
    d.polygon([(X(cx - 92), X(top + 20)), (X(cx + 92), X(top + 20)), (X(cx + 78), X(575)), (X(cx - 78), X(575))], fill=SUIT)
    d.ellipse([X(cx - 104), X(top), X(cx - 60), X(top + 60)], fill=SUIT)
    d.ellipse([X(cx + 60), X(top), X(cx + 104), X(top + 60)], fill=SUIT)
    # 셔츠 V + 라펠
    d.polygon([(X(cx - 32), X(top + 4)), (X(cx + 32), X(top + 4)), (X(cx), X(top + 120))], fill=SHIRT)
    d.polygon([(X(cx - 34), X(top + 4)), (X(cx - 6), X(top + 128)), (X(cx - 40), X(top + 70))], fill=SUIT_HI)
    d.polygon([(X(cx + 34), X(top + 4)), (X(cx + 6), X(top + 128)), (X(cx + 40), X(top + 70))], fill=SUIT_HI)
    for by in (top + 150, top + 200):
        d.ellipse([X(cx - 5), X(by - 5), X(cx + 5), X(by + 5)], fill=(12, 14, 22))

    # 팔: 말할 때 오른팔(화면 왼쪽)을 들어 손짓
    def arm(shoulder, angle_deg, fore_deg):
        sx, sy = shoulder
        a = math.radians(angle_deg)
        ex, ey = sx + math.sin(a) * 120, sy + math.cos(a) * 120
        b = math.radians(fore_deg)
        hx, hy = ex + math.sin(b) * 105, ey + math.cos(b) * 105
        d.line([X(sx), X(sy), X(ex), X(ey)], fill=SUIT, width=X(38))
        d.line([X(ex), X(ey), X(hx), X(hy)], fill=SUIT, width=X(32))
        d.ellipse([X(ex - 19), X(ey - 19), X(ex + 19), X(ey + 19)], fill=SUIT)
        d.ellipse([X(hx - 16), X(hy - 16), X(hx + 16), X(hy + 16)], fill=SKIN)

    if talking:
        g = (1 - math.cos(p)) / 2  # 0→1→0
        arm((cx - 84, top + 40), 14 + g * 10, -10 - g * 95)
    else:
        arm((cx - 84, top + 40), 12, 4)
    arm((cx + 84, top + 40), -12, -4)

    # 목·머리
    hy = 175 + nod + breath * 0.4
    d.rounded_rectangle([X(cx - 18), X(hy + 90), X(cx + 18), X(top + 20)], radius=X(8), fill=SKIN)
    d.ellipse([X(cx - 70), X(hy - 22), X(cx + 70), X(hy + 128)], fill=HAIR)  # 뒷머리
    d.ellipse([X(cx - 54), X(hy), X(cx + 54), X(hy + 128)], fill=SKIN)  # 얼굴
    d.chord([X(cx - 62), X(hy - 18), X(cx + 62), X(hy + 70)], 180, 360, fill=HAIR)  # 앞머리
    d.rounded_rectangle([X(cx + 46), X(hy + 20), X(cx + 72), X(hy + 170)], radius=X(12), fill=HAIR)
    d.rounded_rectangle([X(cx - 72), X(hy + 20), X(cx - 46), X(hy + 170)], radius=X(12), fill=HAIR)

    # 눈(깜빡임: 루프 중 한 번)
    blink = abs(((t % SECONDS) - 2.6)) < 0.08
    for ex in (cx - 21, cx + 21):
        if blink:
            d.line([X(ex - 9), X(hy + 62), X(ex + 9), X(hy + 62)], fill=(40, 30, 30), width=X(3))
        else:
            d.ellipse([X(ex - 8), X(hy + 56), X(ex + 8), X(hy + 68)], fill=(40, 30, 30))
    # 입
    if talking:
        m = abs(math.sin(p * 7)) * 0.7 + abs(math.sin(p * 11 + 1)) * 0.3
        oh = 2 + m * 13
    else:
        oh = 2
    d.ellipse([X(cx - 15), X(hy + 96 - oh / 2), X(cx + 15), X(hy + 96 + oh / 2)], fill=LIP)

    small = img.resize((W, H), Image.LANCZOS)
    if not alpha_bg:
        # 실제 그린스크린 촬영처럼 테두리에 녹색 반사광(spill)을 약간 넣는다
        small = add_spill(small)
    # 목업 표시
    ImageDraw.Draw(small).text((10, H - 22), 'MOCK SAMPLE - not a real AI human', fill=(255, 255, 255, 255))
    return small


def add_spill(im: Image.Image) -> Image.Image:
    """인물 테두리 부근에 녹색 번짐을 더한다 (despill 테스트용)."""
    rgb = im.convert('RGB')
    r, g, b = rgb.split()
    # 녹색 배경 마스크
    key = Image.eval(ImageChops.subtract(g, r), lambda v: 255 if v > 80 else 0)
    halo = key.filter(ImageFilter.GaussianBlur(2))
    g2 = Image.composite(Image.eval(g, lambda v: min(255, v + 30)), g, halo)
    return Image.merge('RGB', (r, g2, b)).convert('RGBA')


def encode(name: str, talking: bool, alpha_bg: bool) -> None:
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    if alpha_bg:
        args = ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '40', '-row-mt', '1', '-auto-alt-ref', '0']
        pix_in = 'rgba'
    else:
        args = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart']
        pix_in = 'rgba'
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', pix_in, '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', *args, '-an', path]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(FPS * SECONDS):
        frame = figure(i / FPS, talking, alpha_bg)
        proc.stdin.write(frame.convert('RGBA').tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit(f'ffmpeg failed for {name}')
    print(name, os.path.getsize(path), 'bytes')


if __name__ == '__main__':
    encode('idle_green.mp4', False, False)
    encode('talk_green.mp4', True, False)
    encode('idle_alpha.webm', False, True)
    encode('talk_alpha.webm', True, True)
