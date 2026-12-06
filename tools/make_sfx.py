"""VideoRecipe 기본 효과음 팩 생성기 (모든 소리를 수식으로 합성 → 저작권 없음)
실행: python3 tools/make_sfx.py  →  src/assets/sfx/*.wav + manifest.json
"""
import json, os
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'sfx')
rng = np.random.default_rng(7)


# ---------------- 기본 도구 ----------------
def T(d): return np.arange(int(SR * d)) / SR
def noise(d): return rng.uniform(-1, 1, int(SR * d))
def pink(d):
    w = rng.standard_normal(int(SR * d))
    b, a = [0.049922035, -0.095993537, 0.050612699, -0.004408786], [1, -2.494956002, 2.017265875, -0.522189400]
    p = signal.lfilter(b, a, w)
    return p / (np.abs(p).max() + 1e-9)
def bp(x, lo, hi, order=2): return signal.sosfilt(signal.butter(order, [lo, hi], 'bandpass', fs=SR, output='sos'), x)
def lp(x, f, order=2): return signal.sosfilt(signal.butter(order, f, 'lowpass', fs=SR, output='sos'), x)
def hp(x, f, order=2): return signal.sosfilt(signal.butter(order, f, 'highpass', fs=SR, output='sos'), x)
def phase(freq): return 2 * np.pi * np.cumsum(freq) / SR          # 시간에 따라 변하는 주파수 → 위상
def sine(freq): return np.sin(phase(freq))
def saw(freq):
    ph = np.cumsum(freq) / SR
    return 2 * (ph - np.floor(ph + 0.5))
def square(freq): return np.sign(np.sin(phase(freq)))
def tri(freq): return 2 * np.abs(saw(freq)) - 1
def full(d, f): return np.full(int(SR * d), float(f))
def expdec(d, k): return np.exp(-k * T(d))
def adsr(d, a=0.01, r=0.05):
    n = int(SR * d); e = np.ones(n)
    na, nr = max(1, int(SR * a)), max(1, int(SR * r))
    e[:na] = np.linspace(0, 1, na); e[-nr:] *= np.linspace(1, 0, nr)
    return e
def sweep(d, f0, f1, curve='exp'):
    t = np.linspace(0, 1, int(SR * d))
    return f0 * (f1 / f0) ** t if curve == 'exp' else f0 + (f1 - f0) * t
def place(dst, src, at):
    src = src.copy(); n = min(len(src), int(SR * 0.006)); src[-n:] *= np.linspace(1, 0, n)
    i = int(SR * at); j = min(len(dst), i + len(src)); dst[i:j] += src[:j - i]; return dst
def silence(d): return np.zeros(int(SR * d))
def reverb(x, d=0.8, mix=0.25, k=5):
    x = x.copy(); n = min(len(x), int(SR * 0.03)); x[-n:] *= np.linspace(1, 0, n)
    ir = pink(d) * expdec(d, k); ir /= np.abs(ir).sum() ** 0.5 * 8
    wet = signal.fftconvolve(x, ir)[:len(x) + int(SR * d)]
    out = np.concatenate([x, np.zeros(len(wet) - len(x))])
    return out * (1 - mix) + wet * mix
def sat(x, drive=2.0): return np.tanh(x * drive) / np.tanh(drive)
def fade(x, out=0.03):
    n = int(SR * out); x = x.copy(); x[-n:] *= np.linspace(1, 0, n); return x
def norm(x, peak=0.89, target_db=-15.0):
    """체감 크기를 비슷하게: 소리가 나는 구간의 RMS를 target_db에 맞추고, 넘치는 부분은 부드럽게 눌러요."""
    x = x - np.mean(x)
    x = x / (np.abs(x).max() + 1e-9)
    active = np.abs(x) > 0.05
    rms = np.sqrt(np.mean(x[active] ** 2)) if active.any() else 0.1
    x = x * (10 ** (target_db / 20) / rms)
    if np.abs(x).max() > peak:
        x = np.tanh(x / peak) * peak
    return x
def note(name):
    names = {'C': -9, 'C#': -8, 'Db': -8, 'D': -7, 'D#': -6, 'Eb': -6, 'E': -5, 'F': -4, 'F#': -3, 'Gb': -3,
             'G': -2, 'G#': -1, 'Ab': -1, 'A': 0, 'A#': 1, 'Bb': 1, 'B': 2}
    n, o = name[:-1], int(name[-1])
    return 440 * 2 ** ((names[n] + (o - 4) * 12) / 12)
def bell(f, d, k=4.0):
    t = T(d)
    parts = [(1, 1), (2.0, .45), (2.76, .3), (5.4, .15), (8.9, .06)]
    return sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-k * (1 + m * 0.35) * t) for m, a in parts)
def brass(f, d, bright=2500, vib=0.0):
    freq = full(d, f) * (1 + vib * np.sin(2 * np.pi * 5.5 * T(d)) * np.linspace(0, 1, int(SR * d)))
    x = saw(freq) + 0.5 * saw(freq * 1.004) + 0.3 * saw(freq * 0.5)
    return lp(x, bright) * adsr(d, 0.03, 0.08)


# ---------------- 효과음 ----------------
S = {}
def sfx(id, label, cat):
    def deco(fn): S[id] = dict(fn=fn, label=label, category=cat); return fn
    return deco

# ===== 전환 =====
@sfx('whoosh', '휙', '전환')
def _():
    d = 0.6; x = pink(d); t = np.linspace(0, 1, len(x))
    env = np.sin(np.pi * t) ** 2.2
    lo = bp(x, 300, 900); mid = bp(x, 900, 2500); hi = bp(x, 2500, 7000)
    m = np.clip(t * 1.6, 0, 1)
    y = lo * (1 - m) + mid * np.sin(np.pi * t) + hi * m * (1 - t)
    return reverb(y * env, 0.4, 0.2)

@sfx('swoosh', '슉 (빠른 전환)', '전환')
def _():
    d = 0.28; x = pink(d); t = np.linspace(0, 1, len(x))
    return bp(x, 1200, 8000) * np.sin(np.pi * t) ** 1.5

@sfx('whoosh_low', '쉬익 (묵직한 전환)', '전환')
def _():
    d = 0.8; x = pink(d); t = np.linspace(0, 1, len(x))
    y = bp(x, 120, 1200) * np.sin(np.pi * t) ** 2 + 0.4 * sine(sweep(d, 90, 45)) * np.sin(np.pi * t)
    return reverb(y, 0.5, 0.25)

@sfx('riser', '슈우웅 (상승)', '전환')
def _():
    d = 1.6; t = np.linspace(0, 1, int(SR * d))
    x = hp(pink(d), 600) * t ** 2
    tone = saw(sweep(d, 120, 900)) * 0.35 * t ** 1.5
    return lp(x + tone, 9000) * adsr(d, 0.05, 0.02)

@sfx('glitch', '지지직 (글리치)', '전환')
def _():
    d = 0.45; y = silence(d)
    for k in range(9):
        seg = rng.uniform(0.015, 0.05)
        f = rng.uniform(200, 2000)
        s = np.round(square(full(seg, f)) * 3) / 3 * 0.6 + noise(seg) * 0.5
        place(y, s, rng.uniform(0, d - seg))
    return hp(y, 150)

@sfx('tape_stop', '우우웅 (테이프 멈춤)', '전환')
def _():
    d = 0.8; sp = np.linspace(1, 0.05, int(SR * d)) ** 1.3
    x = sum(saw(note(n) * sp) for n in ['C3', 'G3', 'C4'])
    return lp(x, 2500) * adsr(d, 0.01, 0.1)

@sfx('page', '착 (넘기기)', '전환')
def _():
    d = 0.22; x = bp(noise(d), 1500, 9000) * expdec(d, 18)
    return x + 0.4 * bp(noise(d), 200, 800) * expdec(d, 40)

# ===== 등장·강조 =====
@sfx('ding', '띵', '등장')
def _(): return reverb(bell(note('E6'), 1.0, 4.5), 0.5, 0.2)

@sfx('pop', '뽁', '등장')
def _():
    d = 0.14; return sine(sweep(d, 1100, 250)) * expdec(d, 30) + 0.2 * bp(noise(d), 1000, 5000) * expdec(d, 80)

@sfx('bling', '반짝', '등장')
def _():
    y = silence(1.2)
    for i, n in enumerate(['C6', 'E6', 'G6', 'C7', 'E7']):
        place(y, bell(note(n), 0.8, 6) * (0.9 - i * 0.08), i * 0.055)
    return reverb(y, 0.6, 0.3)

@sfx('notify', '띠링 (알림)', '등장')
def _():
    y = silence(0.9)
    place(y, bell(note('A5'), 0.6, 6), 0); place(y, bell(note('E6'), 0.8, 5), 0.12)
    return reverb(y, 0.4, 0.2)

@sfx('click', '딸깍', '등장')
def _():
    d = 0.06; return bp(noise(d), 2000, 9000) * expdec(d, 120) + 0.5 * sine(full(d, 1800)) * expdec(d, 150)

@sfx('camera', '찰칵', '등장')
def _():
    y = silence(0.35)
    c = lambda: bp(noise(0.05), 1500, 9000) * expdec(0.05, 90) + 0.5 * bp(noise(0.05), 300, 1200) * expdec(0.05, 60)
    place(y, c(), 0); place(y, c() * 0.8, 0.12)
    return y

@sfx('zoom_in', '쭉 (줌인)', '등장')
def _():
    d = 0.35; t = np.linspace(0, 1, int(SR * d))
    return sine(sweep(d, 300, 1600)) * t * (1 - t) * 4 * 0.6 + bp(pink(d), 2000, 8000) * t * 0.5

# ===== 놀람 =====
@sfx('boom', '붐 (묵직한 쿵)', '놀람')
def _():
    d = 1.8; f = 48 + 90 * np.exp(-14 * T(d))
    x = sine(f) * expdec(d, 2.2) + 0.5 * sine(f * 2) * expdec(d, 4)
    x = sat(x * 1.3, 2.5)
    click = lp(noise(0.02), 4000) * expdec(0.02, 200)
    place(x, click * 0.6, 0)
    return reverb(lp(x, 3000), 1.2, 0.35, 3.5)

@sfx('impact', '쾅', '놀람')
def _():
    d = 1.4; x = sine(45 + 140 * np.exp(-9 * T(d))) * expdec(d, 2.5) * 0.9 + 0.4 * lp(noise(d), 4000) * expdec(d, 14)
    return reverb(sat(x, 1.8), 1.0, 0.3)

@sfx('dundun', '둔둔둔 (충격 반전)', '놀람')
def _():
    y = silence(2.2)
    for at, n, d in [(0, 'D3', 0.22), (0.3, 'F3', 0.22), (0.6, 'C#3', 1.3)]:
        place(y, brass(note(n), d, 1800, vib=0.01 if d > 1 else 0) * (1.2 if d > 1 else 1), at)
        place(y, brass(note(n) / 2, d, 900) * 0.6, at)
    return reverb(sat(y * 0.5, 1.5), 1.2, 0.3)

@sfx('scratch', '끼익 (레코드 긁힘)', '놀람')
def _():
    d = 0.5; t = T(d); x = noise(d)
    out = np.zeros_like(x)
    centers = 700 + 1800 * np.abs(np.sin(2 * np.pi * 3 * t))
    for i in range(0, len(x), 512):
        c = centers[i]; seg = x[max(0, i - 2048):i + 512]
        out[i:i + 512] = bp(seg, c * 0.7, c * 1.3)[-len(out[i:i + 512]):]
    return out * adsr(d, 0.005, 0.05) * 2

@sfx('alarm', '삐용삐용 (경보)', '놀람')
def _():
    d = 1.2; f = np.where((T(d) * 4) % 1 < 0.5, 880, 660)
    return lp(square(f), 4000) * 0.6 * adsr(d, 0.01, 0.1)

@sfx('heartbeat', '두근두근', '놀람')
def _():
    y = silence(1.6)
    th = lambda a: sine(sweep(0.18, 90, 45)) * expdec(0.18, 18) * a
    for at in [0, 0.8]:
        place(y, th(1), at); place(y, th(0.7), at + 0.22)
    return lp(y, 600)

@sfx('gasp_hit', '헉 (짧은 놀람)', '놀람')
def _():
    d = 0.5; x = bp(pink(d), 600, 3000) * np.concatenate([np.linspace(0, 1, int(SR * 0.12)), np.exp(-10 * T(d - 0.12))])
    return x + 0.6 * sine(sweep(d, 700, 1000)) * expdec(d, 9) * 0.5

# ===== 웃김 =====
@sfx('boing', '띠용', '웃김')
def _():
    d = 0.9; t = T(d)
    f = 180 * (1 + 0.5 * np.exp(-4 * t) * np.sin(2 * np.pi * 22 * t)) * (1 + 0.6 * t)
    return (sine(f) + 0.3 * tri(f * 2)) * expdec(d, 3.5) * adsr(d, 0.005, 0.05)

@sfx('slide_up', '뾰로롱↑ (휘슬 상승)', '웃김')
def _():
    d = 0.5; f = sweep(d, 500, 2000) * (1 + 0.02 * np.sin(2 * np.pi * 9 * T(d)))
    return sine(f) * adsr(d, 0.03, 0.06) + 0.05 * bp(noise(d), 1500, 4000)

@sfx('slide_down', '뾰로롱↓ (휘슬 하강)', '웃김')
def _():
    d = 0.6; f = sweep(d, 2000, 400) * (1 + 0.02 * np.sin(2 * np.pi * 9 * T(d)))
    return sine(f) * adsr(d, 0.03, 0.08) + 0.05 * bp(noise(d), 1500, 4000)

@sfx('bonk', '콩 (머리 콩)', '웃김')
def _():
    d = 0.4; x = sine(full(d, 820)) * expdec(d, 28) + 0.6 * sine(full(d, 1330)) * expdec(d, 40)
    x += 0.7 * sine(sweep(d, 160, 80)) * expdec(d, 20) + 0.3 * bp(noise(d), 1000, 6000) * expdec(d, 120)
    return x

@sfx('squeak', '삑삑 (장난감)', '웃김')
def _():
    y = silence(0.5)
    s = lambda: sine(sweep(0.13, 1400, 2600)) * adsr(0.13, 0.01, 0.04) + 0.3 * sine(sweep(0.13, 2800, 5200)) * adsr(0.13, 0.01, 0.04)
    place(y, s(), 0); place(y, s(), 0.2)
    return y

@sfx('honk', '빵빵 (광대 나팔)', '웃김')
def _():
    y = silence(0.75)
    h = lambda: bp(saw(sweep(0.25, 330, 300)) + saw(sweep(0.25, 333, 303)), 400, 2200, 2) * adsr(0.25, 0.01, 0.05)
    place(y, h(), 0); place(y, h(), 0.35)
    return sat(y * 1.5, 2)

@sfx('rimshot', '바둠츠 (개그 마무리)', '웃김')
def _():
    y = silence(1.4)
    tom = lambda f: sine(sweep(0.25, f, f * 0.7)) * expdec(0.25, 14) + 0.2 * bp(noise(0.25), 200, 2000) * expdec(0.25, 30)
    place(y, tom(180), 0); place(y, tom(130), 0.17)
    cym = hp(noise(1.0), 5000) * expdec(1.0, 5) * 0.6
    place(y, cym, 0.34)
    return reverb(y, 0.5, 0.2)

@sfx('fall', '휘이익 퍽 (떨어짐)', '웃김')
def _():
    y = silence(1.1)
    place(y, sine(sweep(0.75, 1800, 300)) * adsr(0.75, 0.02, 0.02) * 0.8, 0)
    place(y, (sine(sweep(0.3, 120, 50)) * expdec(0.3, 12) + 0.5 * lp(noise(0.3), 1500) * expdec(0.3, 25)), 0.75)
    return y

@sfx('wobble', '뿌잉뿌잉', '웃김')
def _():
    d = 0.8; t = T(d); f = 300 * (1 + 0.25 * np.sin(2 * np.pi * 7 * t))
    return (tri(f) + 0.4 * sine(f * 2)) * adsr(d, 0.02, 0.15) * 0.8

@sfx('airhorn', '빠앙 (에어혼)', '웃김')
def _():
    y = silence(1.5)
    def blast(d):
        f = 466 * (1 + 0.03 * (1 - np.exp(-30 * T(d))))
        x = saw(f) + saw(f * 1.006) + saw(f * 0.994) + 0.7 * saw(f * 1.5) + 0.5 * saw(f * 2)
        return lp(x, 3500) * adsr(d, 0.01, 0.06)
    place(y, blast(0.18), 0); place(y, blast(0.18), 0.24); place(y, blast(0.8), 0.48)
    return sat(y * 0.4, 2.5)

# ===== 실패 =====
@sfx('sad_trombone', '빠밤빠바밤 (슬픈 트롬본)', '실패')
def _():
    y = silence(2.6)
    for at, n, d, v in [(0, 'D4', 0.4, 0), (0.45, 'C#4', 0.4, 0), (0.9, 'C4', 0.4, 0), (1.35, 'B3', 1.15, 0.03)]:
        x = brass(note(n) / 2, d, 1400, vib=v)
        t = np.linspace(0, 1, len(x)); wah = 600 + 900 * np.sin(np.pi * np.minimum(t * 2.5, 1))
        place(y, x * (0.6 + 0.4 * np.sin(np.pi * np.minimum(t * 3, 1))), at)
    return reverb(lp(y, 1800), 0.6, 0.2)

@sfx('buzzer', '삐- (오답 부저)', '실패')
def _():
    d = 0.7; x = square(full(d, 140)) + square(full(d, 147))
    return lp(x, 2500) * 0.5 * adsr(d, 0.01, 0.05)

@sfx('wrong', '띠링↓ (틀림)', '실패')
def _():
    y = silence(0.7)
    place(y, tri(full(0.22, 494)) * adsr(0.22, 0.01, 0.05), 0)
    place(y, tri(full(0.35, 349)) * adsr(0.35, 0.01, 0.1), 0.24)
    return y

@sfx('fail_drop', '뚜우우 (추락)', '실패')
def _():
    d = 1.0; return square(sweep(d, 900, 90)) * 0.35 * adsr(d, 0.01, 0.1)

@sfx('crash', '와장창', '실패')
def _():
    d = 1.2; x = hp(noise(d), 2500) * expdec(d, 5) * 0.8
    for k in range(10):
        place(x, bell(rng.uniform(2000, 6000), 0.3, 12) * 0.2, rng.uniform(0, 0.4))
    place(x, sine(sweep(0.3, 100, 50)) * expdec(0.3, 15), 0)
    return x

# ===== 성공 =====
@sfx('correct', '딩동 (정답)', '성공')
def _():
    y = silence(1.0)
    place(y, bell(note('C6'), 0.6, 5), 0); place(y, bell(note('G6'), 0.9, 4), 0.16)
    return reverb(y, 0.5, 0.2)

@sfx('fanfare', '빠바밤! (팡파레)', '성공')
def _():
    y = silence(1.8)
    for i, n in enumerate(['C4', 'E4', 'G4']):
        place(y, brass(note(n), 0.14, 3500), i * 0.12)
    for n in ['C4', 'E4', 'G4', 'C5']:
        place(y, brass(note(n), 1.1, 3500, vib=0.01) * 0.7, 0.36)
    return reverb(sat(y * 0.5, 1.5), 0.8, 0.25)

@sfx('cash', '짤랑 (돈)', '성공')
def _():
    y = silence(1.0)
    place(y, bp(noise(0.08), 2000, 9000) * expdec(0.08, 50), 0)
    for f in [2637, 3136, 3951]:
        place(y, bell(f, 0.8, 5) * 0.4, 0.09)
    return reverb(y, 0.4, 0.2)

@sfx('applause', '짝짝짝 (박수)', '성공')
def _():
    d = 2.2; y = silence(d)
    for k in range(260):
        at = rng.uniform(0, d - 0.05)
        c = bp(noise(0.03), rng.uniform(800, 1500), rng.uniform(2500, 5000)) * expdec(0.03, 120) * rng.uniform(0.3, 1)
        place(y, c, at)
    env = np.minimum(1, T(d) / 0.2) * np.minimum(1, (d - T(d)) / 0.8)
    return y * env

@sfx('levelup', '띠리링 (레벨업)', '성공')
def _():
    y = silence(0.8)
    for i, n in enumerate(['C5', 'E5', 'G5', 'C6', 'E6', 'G6']):
        place(y, square(full(0.08, note(n))) * 0.35 * adsr(0.08, 0.002, 0.01), i * 0.07)
    return y

@sfx('coin', '띠링 (코인)', '성공')
def _():
    y = silence(0.5)
    place(y, square(full(0.07, note('B5'))) * 0.35, 0)
    place(y, square(full(0.35, note('E6'))) * 0.35 * expdec(0.35, 6), 0.07)
    return y

# ===== 긴장 =====
@sfx('drumroll', '두구두구', '긴장')
def _():
    d = 1.6; y = silence(d); at = 0.0; gap = 0.07
    while at < d - 0.05:
        a = 0.35 + 0.65 * at / d
        place(y, (bp(noise(0.06), 800, 6000) * 0.8 + sine(full(0.06, 190)) * 0.4) * expdec(0.06, 45) * a * rng.uniform(0.85, 1), at)
        at += gap * rng.uniform(0.9, 1.1); gap = max(0.035, gap * 0.985)
    return y

@sfx('tick', '째깍째깍', '긴장')
def _():
    y = silence(2.0)
    for i in range(4):
        f = 2400 if i % 2 == 0 else 1900
        place(y, (sine(full(0.03, f)) + bp(noise(0.03), 2000, 7000)) * expdec(0.03, 150), i * 0.5)
    return y

@sfx('suspense', '긴장감 (드론)', '긴장')
def _():
    d = 2.5; t = np.linspace(0, 1, int(SR * d))
    x = saw(full(d, 55)) * 0.4 + saw(full(d, 55 * 1.06)) * 0.3 + sine(sweep(d, 220, 233)) * 0.3 * t
    return lp(x, 900) * adsr(d, 0.6, 0.3)

@sfx('stinger', '딴! (반전 효과)', '긴장')
def _():
    d = 1.6; x = sum(brass(note(n), d, 2600) for n in ['C3', 'F#3', 'C4', 'F#4'])
    x = x * expdec(d, 2) + 0.6 * sine(sweep(d, 80, 40)) * expdec(d, 3)
    return reverb(sat(x * 0.4, 2), 1.2, 0.35)


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(('.wav', '.mp3')): os.remove(os.path.join(OUT, f))
    manifest = []
    for id, s in S.items():
        x = fade(norm(s['fn']()), 0.02)
        tmp = os.path.join(OUT, f'{id}.tmp.wav')
        wavfile.write(tmp, SR, (x * 32767).astype(np.int16))
        # mp3로 줄여서 저장 (앱 용량 절약)
        os.system(f'ffmpeg -hide_banner -loglevel error -y -i "{tmp}" -ac 1 -b:a 128k "{os.path.join(OUT, id + ".mp3")}"')
        os.remove(tmp)
        manifest.append(dict(id=id, label=s['label'], category=s['category'], file=f'{id}.mp3', duration=round(len(x) / SR, 2)))
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as fp:
        json.dump(manifest, fp, ensure_ascii=False, indent=1)
    print(len(manifest), 'sounds')


if __name__ == '__main__':
    main()
