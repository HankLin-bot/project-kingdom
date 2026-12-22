"""程序化合成全部音效与背景音乐（原创，无外部素材）。输出 OGG（Vorbis）到 public/assets/audio。
用法: python3 tools/gen_audio.py
"""
import numpy as np, os, subprocess, tempfile, wave
SR = 22050
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'audio')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def t(d): return np.arange(int(SR * d)) / SR


def env(n, a=0.005, d=0.1, s=0.0, r=0.05, total=None):
    """ADSR 包络（秒）"""
    total = total or n / SR
    tt = np.arange(n) / SR
    e = np.ones(n)
    e = np.where(tt < a, tt / max(a, 1e-6), e)
    dec = (tt >= a) & (tt < a + d)
    e = np.where(dec, 1 - (1 - s) * (tt - a) / max(d, 1e-6), e)
    e = np.where(tt >= a + d, s, e) if s > 0 else np.where(tt >= a + d, 0, e)
    if s > 0:
        rel = tt > total - r
        e = np.where(rel, s * np.maximum(0, (total - tt) / max(r, 1e-6)), e)
    return e


def expdec(n, k): return np.exp(-np.arange(n) / SR * k)


def tone(f, d, wave_='sine', k=8.0):
    x = t(d)
    ph = 2 * np.pi * np.cumsum(np.broadcast_to(f, x.shape) if np.ndim(f) else np.full(x.shape, f)) / SR
    if wave_ == 'sine': y = np.sin(ph)
    elif wave_ == 'square': y = np.sign(np.sin(ph)) * 0.5
    elif wave_ == 'tri': y = 2 / np.pi * np.arcsin(np.sin(ph))
    else: y = 2 * ((ph / (2 * np.pi)) % 1) - 1
    return y * expdec(len(x), k)


def noise(d, k=20.0, lp=None):
    y = rng.standard_normal(int(SR * d))
    if lp:  # 简单一阶低通
        a = np.exp(-2 * np.pi * lp / SR)
        out = np.zeros_like(y); acc = 0.0
        for i in range(len(y)): acc = (1 - a) * y[i] + a * acc; out[i] = acc
        y = out / (np.abs(out).max() + 1e-9)
    return y * expdec(len(y), k)


def pluck(f, d, bright=1.0, k=3.5):
    """拨弦（类似鲁特琴）：多个谐波，高次谐波衰减更快"""
    x = t(d); y = np.zeros_like(x)
    for h in range(1, 9):
        y += (1 / h ** (1.1 / bright)) * np.sin(2 * np.pi * f * h * x) * np.exp(-x * k * (1 + 0.45 * h))
    attack = np.minimum(1, x / 0.004)
    return y * attack * 0.5


def mix(*parts, length=None):
    n = length or max(len(p[1]) + int(p[0] * SR) for p in parts)
    out = np.zeros(n)
    for off, y, *g in parts:
        i = int(off * SR); y = y[: max(0, n - i)]
        out[i:i + len(y)] += y * (g[0] if g else 1)
    return out


def save(name, y, peak=0.85, quality=4):
    y = np.asarray(y, dtype=np.float64)
    y = y / (np.abs(y).max() + 1e-9) * peak
    pcm = (np.clip(y, -1, 1) * 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f: tmp = f.name
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', tmp, '-c:a', 'libvorbis', '-q:a', str(quality), os.path.join(OUT, name + '.ogg')], check=True)
    os.remove(tmp)


N = lambda semis: 293.66 * 2 ** (semis / 12)  # 以 D4 为 0

# ---------------- 界面 ----------------
save('click', mix((0, tone(1200, 0.05, 'sine', 70), 0.6), (0, tone(1800, 0.03, 'sine', 120), 0.3)), 0.6)
save('open', mix((0, tone(660, 0.12, 'tri', 25)), (0.05, tone(990, 0.14, 'tri', 22))), 0.55)
save('error', mix((0, tone(220, 0.12, 'square', 18)), (0.1, tone(180, 0.18, 'square', 14))), 0.45)
save('coin', mix((0, tone(1318, 0.12, 'sine', 18)), (0.06, tone(1976, 0.3, 'sine', 9)), (0.06, tone(3952, 0.2, 'sine', 20), 0.2)), 0.7)
save('build', mix(*[x for i in range(3) for x in ((i * 0.16, noise(0.08, 60), 0.6), (i * 0.16, tone(180 + 40 * (i % 2), 0.1, 'tri', 40)))]), 0.7)
save('done', mix((0, pluck(N(0), 0.5)), (0.09, pluck(N(4), 0.5)), (0.18, pluck(N(7), 0.5)), (0.27, pluck(N(12), 0.9))), 0.75)
save('quest', mix((0, pluck(N(7), 0.4)), (0.1, pluck(N(12), 0.4)), (0.2, pluck(N(16), 0.4)), (0.3, pluck(N(19), 1.0)), (0.3, pluck(N(12), 1.0), 0.6)), 0.8)
save('horn', (lambda x: np.sum([np.sin(2 * np.pi * 220 * h * x) / h for h in range(1, 7)], axis=0) * env(len(x), 0.08, 0.2, 0.7, 0.25))(t(0.9)) * (1 + 0.02 * np.sin(2 * np.pi * 5 * t(0.9))), 0.6)

# ---------------- 战斗 ----------------
save('arrow', mix((0, noise(0.12, 35, lp=3000), 0.5), (0, tone(np.linspace(900, 500, int(SR * 0.12)), 0.12, 'sine', 30), 0.3)), 0.5)
save('bolt', mix((0, noise(0.06, 60) * 0.7), (0, tone(np.linspace(300, 120, int(SR * 0.15)), 0.15, 'tri', 25))), 0.6)
save('cannon', mix((0, noise(0.6, 7, lp=400)), (0, tone(np.linspace(90, 40, int(SR * 0.4)), 0.4, 'sine', 9))), 0.9)
save('magic', mix(*[(i * 0.03, tone(880 * 2 ** (i / 6), 0.25, 'sine', 14), 0.5) for i in range(6)]), 0.5)
save('hit', mix((0, noise(0.07, 55, lp=1800), 0.8), (0, tone(160, 0.06, 'tri', 50), 0.4)), 0.55)
save('die', mix((0, tone(np.linspace(420, 140, int(SR * 0.28)), 0.28, 'square', 10) * 0.5), (0, noise(0.12, 30, lp=900) * 0.4)), 0.5)
save('skill', mix((0, noise(0.35, 8, lp=2500) * 0.5), (0, tone(np.linspace(300, 900, int(SR * 0.35)), 0.35, 'saw', 6) * 0.35), (0.1, tone(1200, 0.3, 'sine', 10) * 0.3)), 0.7)
save('explode', mix((0, noise(0.8, 5, lp=600)), (0, tone(np.linspace(70, 35, int(SR * 0.5)), 0.5, 'sine', 6))), 0.95)
save('leak', mix((0, tone(520, 0.15, 'square', 6)), (0.18, tone(390, 0.25, 'square', 6))), 0.5)
save('deploy', mix(*[(i * 0.11, noise(0.06, 50, lp=500) * 0.8 + tone(110, 0.06, 'sine', 40) * 0.5) for i in range(4)]), 0.7)
save('victory', mix((0, pluck(N(0), 0.4)), (0.15, pluck(N(4), 0.4)), (0.3, pluck(N(7), 0.4)), (0.45, pluck(N(12), 1.6)), (0.45, pluck(N(7), 1.6), 0.7), (0.45, pluck(N(4), 1.6), 0.6)), 0.8)
save('defeat', mix((0, pluck(N(7), 0.6, 0.6)), (0.3, pluck(N(5), 0.6, 0.6)), (0.6, pluck(N(3), 0.6, 0.6)), (0.9, pluck(N(0), 1.6, 0.6)), (0.9, pluck(N(-5), 1.6, 0.6), 0.6)), 0.75)

# ---------------- 音乐 ----------------
def song(bpm, bars, melody, chords, drums=False, bright=1.0, name='x'):
    beat = 60 / bpm
    total = bars * 4 * beat
    out = np.zeros(int(SR * total) + SR)
    def put(at, y, g=1.0):
        i = int(at * SR)
        if i >= len(out): return
        y = y[: len(out) - i]; out[i:i + len(y)] += y * g
    # 和弦：每小节一个，低音 + 分解和弦
    for b in range(bars):
        root, kind = chords[b % len(chords)]
        third = 3 if kind == 'm' else 4
        put(b * 4 * beat, pluck(N(root - 12), 4 * beat, 0.6, 1.2), 0.32)
        for k, iv in enumerate([0, 7, 12 + third, 12, 7 + 12, third + 12, 12, 7]):
            put(b * 4 * beat + k * beat / 2, pluck(N(root + iv - 12), beat, 0.8, 4.5), 0.18)
    # 旋律：(拍位置, 音高或 None, 时值拍)
    for (pos, p, dur) in melody:
        if p is None: continue
        put(pos * beat, pluck(N(p), dur * beat + 0.3, bright, 2.4), 0.62)
    if drums:
        for b in range(bars * 4):
            at = b * beat
            put(at, tone(np.linspace(120, 50, int(SR * 0.18)), 0.18, 'sine', 14), 0.5 if b % 2 == 0 else 0.25)
            put(at + beat / 2, noise(0.05, 70, lp=5000), 0.08)
            if b % 4 == 3: put(at + beat * 0.75, noise(0.12, 25, lp=1500), 0.2)
    # 循环接缝：首尾 30 毫秒淡入淡出
    out = out[: int(SR * total)]
    f = int(SR * 0.03); out[:f] *= np.linspace(0, 1, f); out[-f:] *= np.linspace(1, 0, f)
    save(name, out, 0.7, quality=3)


def phrase(start, notes):
    """notes: [(音高, 时值拍), ...] 从 start 拍开始顺序排列"""
    res, p = [], start
    for n, d in notes: res.append((p, n, d)); p += d
    return res

# 主城：D 多利亚，舒缓，80 BPM，16 小节
city_mel = []
A = [(9, 1), (7, 0.5), (5, 0.5), (4, 1), (2, 1), (4, 1.5), (5, 0.5), (7, 2), (9, 1), (12, 1), (11, 1), (9, 1), (7, 3), (None, 1)]
B = [(5, 1), (7, 0.5), (9, 0.5), (10, 1), (9, 1), (7, 1.5), (5, 0.5), (4, 2), (2, 1), (4, 1), (5, 1), (7, 1), (9, 3), (None, 1)]
C = [(14, 1.5), (12, 0.5), (9, 1), (7, 1), (9, 1), (12, 1), (14, 2), (12, 1), (9, 1), (7, 1), (4, 1), (2, 4)]
pos = 0
for ph in (A, B, A, C):
    city_mel += phrase(pos, ph); pos += sum(d for _, d in ph)
song(80, 16, city_mel, [(0, 'm'), (7, 'M'), (-2, 'M'), (5, 'M'), (0, 'm'), (-5, 'M'), (-2, 'M'), (-3, 'M')], drums=False, name='music_city')

# 战斗：D 小调，紧张，132 BPM，16 小节，带鼓
bat_mel = []
P = [(12, 0.5), (12, 0.5), (10, 0.5), (12, 0.5), (15, 1), (12, 1), (10, 0.5), (8, 0.5), (7, 1), (5, 1), (7, 1)]
Q = [(7, 0.5), (8, 0.5), (10, 1), (12, 0.5), (10, 0.5), (8, 1), (7, 0.5), (5, 0.5), (3, 1), (2, 1), (0, 1)]
pos = 0
for ph in (P, Q, P, Q, P, Q, P, Q):
    bat_mel += phrase(pos, ph); pos += sum(d for _, d in ph)
song(132, 16, bat_mel, [(0, 'm'), (-2, 'M'), (-4, 'M'), (-5, 'M')], drums=True, bright=1.4, name='music_battle')

print('audio', sorted(os.listdir(OUT)))
