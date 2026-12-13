"""Magnetic • a 5.2-second piece for the MRI fly-through.

Synthesis and mix are deterministic and use no recordings. Run with Python 3,
NumPy and SciPy. The 24-bit PCM master is 156 frames at 30 fps, 48 kHz stereo.
"""
from pathlib import Path
import wave

import numpy as np
from scipy import signal

RATE = 48000
N = 156 * RATE // 30
T = np.arange(N) / RATE
RNG = np.random.default_rng(528084)
TAU = 2 * np.pi
SCORE = {name: np.zeros((N, 2)) for name in
         ('field', 'travel', 'machinery', 'gradient', 'slices', 'dust', 'bloom', 'motif')}
BORE, SPACE = np.zeros(N), np.zeros(N)


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def db(level):
    return 10 ** (level / 20)


def clock(length):
    return np.arange(round(RATE * length)) / RATE


def ramp(t, start, end):
    v = np.clip((t - start) / (end - start), 0., 1.)
    return (3 - 2 * v) * v * v


def gate(t, attack=.008, release=.04):
    return ramp(t, 0, attack) * ramp(t, t[-1], t[-1] - release)


def strike(t, attack, decay):
    return (-np.expm1(-t / attack)) * np.exp(-t / decay) * gate(t, .0003, min(.02, t[-1] * .3))


def filt(x, cut, kind, order=2):
    return signal.sosfilt(signal.butter(order, cut, btype=kind, fs=RATE, output='sos'), x, axis=0)


def tone(f, t, offset=0):
    return np.sin(TAU * (t * f if np.ndim(f) == 0 else np.cumsum(f) / RATE) + offset)


def noise(size, a, b):
    x = filt(RNG.normal(size=size), [a, b], 'bandpass')
    return x / np.sqrt(np.mean(x * x) + 1.e-14)


def wind(freq, width):
    """Variable-speed playback of a narrow band of freshly synthesized air."""
    idx = np.cumsum(freq) / 2400
    air = noise(int(idx[-1]) + 601, 2400 / width, 2400 * width)[600:]
    return np.interp(idx, np.arange(air.size), air)


def peak_rms(x, window=.035):
    n = min(len(x), round(RATE * window))
    s = np.r_[0, np.cumsum(x * x)]
    return np.sqrt(np.max(s[n:] - s[:-n]) / n + 1.e-15)


def put(bus, at, x, level, pan=0, room=-17, hall=-60):
    i = round(at * RATE)
    if i >= N:
        return
    x = (x * (db(level) / peak_rms(x)))[:N-i]
    target = slice(i, i + len(x))
    SCORE[bus][target, 0] += x * np.sqrt(1 - pan)
    SCORE[bus][target, 1] += x * np.sqrt(1 + pan)
    BORE[target] += x * db(room)
    SPACE[target] += x * db(hall)


def swell(at, length, note, level, rise, bus='field', hall=-17, pan=.36, warmth=.25):
    """A central reed and two slow, decorrelated side voices."""
    t = clock(length)
    for side in [0, 1, -1]:
        f = hz(note) * 2 ** ((side * 3.7 + 1.5 * np.sin(TAU * (.43 + .02*side) * t)) / 1200)
        ph = RNG.uniform(0, TAU)
        body = tone(f, t, ph)
        body += warmth * (tone(2*f, t, 1.2) + .55 * tone(3*f, t, ph) + .23 * tone(4*f, t))
        env = gate(t, rise, length * .52)
        put(bus, at, body * env, level - (8 if side else 0), side * pan, -20, hall)


def drop(at, note, level, length, pitch=1.75, bus='machinery'):
    """Felt, pitched low-end transient with a small physical knock at the front."""
    t = clock(length)
    f = hz(note) * (1 + pitch * np.exp(-t/.019) + .07 * np.exp(-t/.11))
    body = tone(f, t) + .32 * tone(2*f, t, .3) + .12 * tone(3*f, t, .75)
    body += .07 * noise(len(t), 90, 345) * np.exp(-t/.09)
    put(bus, at, body * strike(t, .009, length / 3) * gate(t, .003, length * .43),
        level, 0, -17, -27)


def coil(at, level, pitch, pan, small=False):
    """Short mechanical excitation of an oval, lightly damped metal housing."""
    t = clock(.115 if small else .164)
    partials = [(162, 1., .041), (208, .51, .021), (333, .76, .035),
                (445, .44, .027), (668, .26, .016), (851, .21, .018),
                (1181, .3, .011), (1744, .26, .010), (2382, .19, .007),
                (3120, .11, .008), (4485, .065, .005)]
    body = np.zeros_like(t)
    for freq, gain, decay in partials:
        f = freq * pitch * (1 + .095 * np.exp(-t/.004))
        body += gain * tone(f, t, RNG.uniform(0, .24)) * np.exp(-t / decay)
    body += .8 * noise(len(t), 410, 2550) * np.exp(-t/.006)
    body += .3 * noise(len(t), 2500, 6100) * np.exp(-t/.003)
    if small:
        body *= np.exp(-t/.023)
        body = filt(body, 286, 'highpass')
    put('slices' if small else 'gradient', at, body * gate(t,.00085,.025), level,
        pan, -12, -21 if small else -35)


def pulse_train(at, spacing, pitch, level, pan, count, small=False):
    """Rapid reversing gradients. Change the spacing and arc between each burst."""
    accent = [0, -2.6, -1.1, -3.4, -2.3, -3.7]
    for n in range(count):
        frac = n / (count - 1)
        coil(at + n * spacing * (1 - .055 * frac), level + accent[n],
             pitch * (1 - .047 * frac + RNG.uniform(-.008,.008)),
             pan * (1 - 1.55 * frac), small)
    t = clock(count * spacing + .032)
    u = t / t[-1]
    f = (435 if small else 286) * pitch * (.94 + .22 * np.sin(3.32*u))
    arc = .65 + .35 * tone(1/spacing, t)
    m = tone(f, t) + .49 * tone(2*f,t,.13) + .17 * tone(3*f,t,.46)
    m += .16 * noise(len(t), 470, 1920)
    put('slices' if small else 'gradient', at, m * arc * gate(t,.014,.046),
        level - 7, pan * .45, -14, -23)


def bell(at, note, level, pan, decay=.41, bus='motif', hall=-8):
    """Glass bar with a soft mallet, a hollow early ring and a stable singing tail."""
    t = clock(2.0)
    f = hz(note) * (1 + .004 * np.exp(-t/.046) + .0007 * np.sin(TAU * 4.32*t))
    y = tone(f, t) * strike(t, .006, decay)
    y += .22 * tone(2.002*f, t) * strike(t, .004, decay*.71)
    y += .068 * tone(2.684*f, t) * strike(t, .0018, .049)
    y += .11 * tone(3.005*f, t) * strike(t, .005, decay*.46)
    y += .060 * tone(4.011*f, t) * strike(t, .0019, .107)
    y += .027 * tone(5.43*f, t) * strike(t, .001, .037)
    y += .090 * noise(len(t), 1060, 4150) * strike(t, .001, .011)
    y += .24 * tone(.5 * f, t) * strike(t,.018,decay * 1.26)
    put(bus, at, y, level, pan, -15, hall)
    if bus == 'motif':
        # A breath of upper partials floats outward from each glass attack.
        for side in [-1, 1]:
            shimmer = noise(len(t), 2550, 6700) * strike(t, .021, .115)
            for part, gain in [(4, .43), (5, .31), (8, .13)]:
                ratio = part * (1 + .0016 * side)
                shimmer += gain * tone(f * ratio, t, side*.74) * strike(t, .038, .242)
            put(bus, at + .011, shimmer, level - 29, side*.93, -20, -8)
    # soft, detuned rim of the resonator
    for side in [-1,1]:
        x = tone(f * (1 + side*.0036), t, side*.48)
        x += .28 * tone(f * 2.005, t, 1.2)
        put(bus, at + .009 + side * .003, x * strike(t, .041, .48),
            level - 13.5, side*.77, -18, hall - 2)


def pixel(at, note, level, pan, length):
    """A few round-edged steps, lightly voiced with odd partials."""
    t = clock(length)
    f = hz(note)
    x = tone(f,t) + .18 * tone(3*f,t) + .083 * tone(5*f,t)
    put('dust', at, x * gate(t, .004, length * .57), level, pan, -12, -7)


def approach():
    # The moving bed. Its opening two knocks foreshadow the pulse trains.
    drop(.017, 40, -23, .47, .82)
    coil(.024, -25.6, .905, -.21)
    coil(.155, -31.4, 1.35, .18)
    for note, level in [(38,-24), (50,-29.5), (57,-32.5), (64,-36.5)]:
        swell(0,1.81, note, level, .49)
    for side in [-1, 1]:
        t = clock(1.49)
        f = hz(45) * (.68 + .3 * ramp(t, .04, 1.19) + .002 * side)
        y = .68 * tone(f,t) + .51 * tone(2*f,t,.3) + .2 * tone(4*f,t)
        y += .12 * tone(8*f,t,.6) + .29 * wind(3*f,1.39)
        y *= (.92 + .08 * tone(.155*f,t)) * gate(t,.37,.37)
        put('travel',0,y,-32, side*.48,-12)
        y = wind(282 + 725 * ramp(t,.17,1.25), 1.65)
        y += .21 * wind(1250 + 1680 * ramp(t,.23,1.28), 1.73)
        put('travel',0,y * gate(t,.51,.3),-34.4,side*.8,-12)

    # Light caught on the ring. A high reverse glint and a curved Doppler dip.
    for note, level, pan in [(69,-38,-.22),(76,-42,.35)]:
        t = clock(.77)
        f = hz(note) * (.993 + .007 * ramp(t,.06,.63))
        put('travel',.49,tone(f,t) * gate(t,.68,.12)**2,level,pan,-12,-16)
    for side in [-1,1]:
        t = clock(1.55)
        u = t - .948 + side * .012
        proximity = (1 + (u/.194)**2)**(-.78)
        v = .80 - .34 * np.tanh(u/.109)
        y = wind(295*v,1.87) + .48 * wind(856*v,1.57)
        y += .21*wind(2300*v,1.76) + .056 * wind(4270*v,1.38)
        put('travel',.32,y * proximity * gate(t,.35,.23),-25.8,side*.67,-15)
        put('travel',.32,tone(188*v,t) * proximity * gate(t,.35,.23),
            -29.5,side*.28,-13)
    drop(1.265,38,-17,.559,1.46)
    coil(1.267,-25,.91,.08)

    # Three short, increasingly tight, hollow coil bursts down the bore.
    for k,(at, spacing, pitch, count) in enumerate([
            (1.456,.036,.95,4), (1.681,.0325,1.066,4), (1.884,.029,1.153,5)]):
        pan = (-.34,.34,-.26)[k]
        pulse_train(at,spacing,pitch,-21.8 + k*.5,pan,count)
        t = clock(.247)
        x = wind(480 * (1.47 - ramp(t, .02,.17)), 1.7)
        put('travel',at-.081,x * gate(t,.075,.16),-31 + k,pan,-13)
    swell(1.35,1.04,45,-27,.18)
    swell(1.48,.78,52,-34,.26)


def scan():
    # Shutter of light, then suspended slices. The fundamental moves to B minor.
    t = clock(.49)
    y = wind(540 + 2430 * ramp(t,0,.425),1.6) + .18 * wind(5340+0*t,1.3)
    put('travel',1.711,y * gate(t,.431,.066)**2,-30,-.18,-11,-10)
    drop(2.156,35,-16.8,.851,1.95)
    coil(2.163,-24,.829,.02)
    bell(2.166,66,-25.5,-.1,.31,'slices',-7.5)
    for side in [1,-1]:
        t = clock(.80)
        f = 850 + 2670 * np.exp(-t/.16)
        air = wind(f,1.61) + .69 * wind(f*.36,1.53)
        put('slices',2.158,air * strike(t,.015,.145),-31.8,.79*side,-12,-7)
    for note,level in [(35,-25.5),(47,-30.5),(54,-30),(62,-34),(69,-38)]:
        swell(2.217,1.36,note,level,.30,bus='slices',hall=-10,pan=.63)

    for k, (at,spacing,count) in enumerate([
            (2.379,.034,4),(2.599,.031,4),(2.798,.028,4),
            (2.979,.025,4),(3.145,.022,5)]):
        pan = [.36,-.38,.42,-.37,.34][k]
        pulse_train(at,spacing,1.01 + .094*k,-26.5 - .52*k,pan,count,True)
        # A softer low layer keeps the little clicks tied to the scanner body.
        coil(at,-26.6-.65*k,.814+.033*k,pan * .56)

    # An ascending point cloud, reflected once in the opposite channel.
    sequence = [69,74,78,81,83,88,86,90]
    for j,n in enumerate(sequence):
        at = 2.519+j*.121-.00325*j*j
        pan = .59 * (-1)**j
        pixel(at,n,-38.0-j*.4,pan,.059-j*.0028)
        pixel(at+.118,n,-47.8-j*.4,-pan,.053)
    for side in [-1,1]:
        t = clock(.912)
        peak = ramp(t,.07,.836)
        y = wind(176 + 660*peak,1.69) + .43 * wind(855+1740*peak,1.56)
        y += .105 * wind(2390+3210*peak,1.36)
        put('slices',2.526,y * gate(t,.85,.085)**2,-28.5,side*.73,-16,-13)
        y = tone(hz(57) * (1 + side*.0038),t) + .4 * tone(hz(64),t)
        put('slices',2.515,y * gate(t,.813,.116)**3,-33,side*.4,-19,-12)


def reveal():
    # A - E - D. The upper second folds down as the model comes to rest.
    drop(3.426,38,-17.5,1.25,1.42,'bloom')
    for note,level,rise in [(38,-25.5,.326),(50,-28,.33),(57,-30,.26),
                             (62,-31,.292),(66,-32,.46),(76,-43,.35)]:
        swell(3.385,1.734,note,level,rise,'bloom',-10,.73,.152)
    for side in [-1,1]:
        t = clock(1.38)
        y = wind(682 + 890 * ramp(t,.03,.81), 1.53)
        y += .42 * wind(3180+1830*ramp(t,0,.79),1.6)
        put('bloom',3.404, y * strike(t,.069,.346) * gate(t,.022,.35),
            -36.7,side*.85,-17,-9.5)
    bell(3.438,69,-21.9,-.10,.353)
    bell(3.745,76,-23.1,.14,.303)
    bell(4.094,74,-21.2,-.01,.425)
    pixel(4.264,88,-42,.49,.065)
    pixel(4.363,86,-40,-.44,.112)


def reflections(dry, length, bright, predelay, seeds):
    """Stereo early reflections and a diffuse band-dependent decay."""
    t = clock(length * 1.14)
    sides = []
    for side in [0,1]:
        ir = np.zeros_like(t)
        for lo, hi, proportion, weight in [(120,460,.84,.62),
                                             (460,1800,1.,.53),
                                             (1800,6500,bright,.245)]:
            ir += weight * noise(len(t),lo,hi) * np.exp(-6.908*t/(length*proportion))
        ir *= gate(t,.017,.095)
        ir /= np.sqrt(np.sum(ir*ir))
        for j,ms in enumerate(seeds[side]):
            ir[round(ms*RATE/1000)] += (-1)**(j+side) * .87 * (.8**j)
        data = signal.fftconvolve(dry, ir, mode='full')
        sides.append(np.r_[np.zeros(round(RATE*predelay)), data][:N])
    wet = filt(filt(np.stack(sides,axis=1),140,'highpass'), 6900,'lowpass')
    return wet * np.sqrt(np.mean(dry**2) / np.mean(wet**2))


def master():
    approach()
    scan()
    reveal()
    SCORE['bore'] = reflections(BORE,.66,.56,.003,
                                [[3.1,7.7,15.6,21.8,36.2],[3.8,9.2,13.4,24.7,39.2]])
    SCORE['space'] = reflections(SPACE,2.04,.68,.021,
                                 [[4.9,13.6,34.4,51.4],[7.2,16.4,38.5,56.3]])
    mix = sum(SCORE.values())
    # Center the low end, soften transients and let the tail breathe out.
    mid = np.mean(mix,axis=1)
    side = filt(.59 * (mix[:,0] - mix[:,1]),142,'highpass')
    mix = np.stack([mid+side, mid-side],axis=1)
    mix = filt(filt(mix,33,'highpass'),11300,'lowpass')
    mix *= (ramp(T,0,.009) * ramp(T,5.197,4.555))[:,None]
    drive = 1.08
    return .942 * np.tanh(drive * mix)


def write_pcm24(y):
    dest = Path(__file__).with_name('magnetic.wav')
    lsb = RNG.uniform(-.5,.5,y.shape) + RNG.uniform(-.5,.5,y.shape)
    raw = np.round(y * (2**23-1) + lsb).astype('<i4')
    with wave.open(str(dest), 'wb') as w:
        w.setparams((2,3,RATE,N,'NONE','not compressed'))
        w.writeframes(np.ascontiguousarray(raw).view('u1').reshape(-1,4)[:,:3].tobytes())
    print(dest, N, 'samples/channel')
    print('Peak %.1f dBFS; RMS %.1f dBFS; stereo correlation %.3f' %
          (20*np.log10(np.max(np.abs(y))),10*np.log10(np.mean(y**2)),np.corrcoef(y.T)[0,1]))


if __name__ == '__main__':
    write_pcm24(master())
