import { createSamples } from '/common/samples.js'
import { speaker } from '/common/sound-output.js';
// APEX 27. All layers are synthesized locally at the device sample rate.
// A 720° cycle keeps the six exhaust pulses phase coherent through rpm changes.
const clamp = (x, max = 1) => Math.max(0, Math.min(max, x || 0))

function exhaustCycle(ctx, bank) {
  const re = new Float32Array(79), im = new Float32Array(79)
  const pulses = [1, .93, 1.08, 1.03, .95, .9]
  const timing = [0, .007, -.008, .004, -.005, .003]
  for (let k = 1; k < re.length; ++k) {
    // Unequal primary lengths, alternating banks, low-order crank imbalance.
    for (let i = 0; i < 6; ++i) {
      const a = 2 * Math.PI * k * (i / 6 + timing[i])
      const pressure = pulses[i] * (i % 2 === bank ? 1 : .43)
      const gain = pressure * Math.exp(-k / 29) / (1 + k * .026)
      re[k] += Math.cos(a) * gain
      im[k] += Math.sin(a) * gain
    }
  }
  re[1] += .35
  re[2] += .84
  re[3] += .46
  re[6] += .86
  return ctx.createPeriodicWave(re, im)
}

// 전체 크기와 엔진 비중. 거실 TV 에서 시끄럽다는 말이 있어 전체는 약 7 dB, 엔진은 약 10 dB 낮췄습니다(효과음은 엔진에 안 묻힘).
const LEVEL = .3, ENGINE = .72
export class Motor {
  start() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!AC) return
    if (!this.ctx || this.ctx.state === 'closed') {
      try {
        this.ctx = new AC({latencyHint:'interactive'})
        this.build()
      } catch (err) {
        this.ctx?.close().catch(() => {})
        this.ctx = null
        console.warn('Motor audio unavailable', err)
        return
      }
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {})
  }

  build() {
    const c = this.ctx
    this.values = new WeakMap()
    this.gear = 0
    this.load = 0
    this.shiftTime = this.ventTime = -1
    const gain = (to, v = 0) => {
      const g = c.createGain()
      g.gain.value = v
      g.connect(to)
      return g
    }
    const pan = (to, p) => {
      if (!c.createStereoPanner) return to
      const g = c.createStereoPanner()
      g.pan.value = p
      g.connect(to)
      return g
    }
    const filter = (to, type, hz, q = .7) => {
      const f = c.createBiquadFilter()
      f.type = type
      f.frequency.value = hz
      f.Q.value = q
      f.connect(to)
      return f
    }
    const osc = (to, wave, hz) => {
      const o = c.createOscillator()
      if (typeof wave === 'string') o.type = wave
      else o.setPeriodicWave(wave)
      o.frequency.value = hz
      o.connect(to)
      o.start(startTime)
      return o
    }

    const startTime = c.currentTime
    // The master gate is after the limiter. Muting never stops the rpm phases.
    this.gate = gain(speaker(c), 0)
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = -11
    limiter.knee.value = 8
    limiter.ratio.value = 5
    limiter.attack.value = .003
    limiter.release.value = .14
    limiter.connect(this.gate)
    this.mix = filter(limiter, 'highpass', 36)
    this.samples = createSamples(c, this.mix)
    this.samples.preload(['kart/crash-', 'kart/skid-', 'kart/item-pickup', 'kart/rocket', 'kart/boost'])
    this.lastCue = new Map()
    this.cabin = filter(this.mix, 'lowpass', 8000)
    this.motor = gain(this.cabin, ENGINE)
    this.cut = gain(this.motor, 1)
    this.echo = c.createGain()
    this.echo.gain.value = .13
    // Two quiet, offset early reflections give the exposed engine some width.
    for (const [side,delay] of [[-.87,.017],[.87,.031]]) {
      const d = c.createDelay(.05)
      d.delayTime.value = delay
      this.echo.connect(d)
      d.connect(filter(pan(this.cabin, side), 'lowpass', 3200))
    }
    this.pipes = filter(this.cut, 'lowpass', 2700)
    this.pipes.connect(this.echo)
    this.body = gain(this.pipes)
    this.banks = [0,1].map(i => osc(pan(this.body, i ? .44 : -.44), exhaustCycle(c, i), 35))
    this.intake = gain(filter(this.cut, 'bandpass', 630, .8))
    this.intakeVoice = osc(this.intake, 'triangle', 105)
    this.gears = gain(this.motor)
    this.mesh = osc(this.gears, 'triangle', 450)
    this.turbo = gain(this.motor)
    this.compressor = osc(this.turbo, 'sine', 1280)

    // One stereo noise loop feeds the wind, tyre contact, induction and transients.
    const noise = c.createBufferSource()
    noise.buffer = c.createBuffer(2, c.sampleRate * 2, c.sampleRate)
    let seed = 2741
    for (let ch = 0; ch < 2; ++ch) {
      const data = noise.buffer.getChannelData(ch)
      for (let i = 0; i < data.length; ++i) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        data[i] = seed / 2147483648 - 1
      }
    }
    noise.loop = true
    noise.start(startTime)
    const air = (to, type, freq, q) => {
      const level = gain(to)
      const tone = filter(level, type, freq, q)
      noise.connect(tone)
      return {level:level.gain, freq:tone.frequency}
    }
    this.wind = air(this.cabin, 'lowpass', 760)
    this.rush = air(this.pipes, 'bandpass', 2010, .95)
    this.tread = air(this.cabin, 'bandpass', 235, .68)
    this.slip = air(this.cabin, 'bandpass', 970, 9)
    this.dirt = air(this.cabin, 'lowpass', 880)
    this.clunk = air(this.cabin, 'bandpass', 310, .7)
    this.bypass = air(this.cabin, 'bandpass', 3080, 1.45)
    this.rumble = gain(this.cabin)
    this.ridges = osc(this.rumble, 'triangle', 54)
    // Narrow filtered noise slightly perturbs pitch to avoid perfect test tones.
    const jitter = filter(gain(this.banks[0].detune, 146), 'lowpass', 23)
    noise.connect(jitter)
    jitter.connect(gain(this.banks[1].detune, 135))
    jitter.connect(gain(this.compressor.detune, 235))
    // Audio can outlive animation frames when a tab is hidden.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.ctx === c) this.set(this.gate.gain, 0, .012)
      })
    }
  }

  set(param, value, tau) {
    if (this.values.get(param) === value) return
    this.values.set(param,value)
    param.setTargetAtTime(value, this.ctx.currentTime, tau)
  }

  tick({rpm, speed, throttle, brake, gear, kerb, grass, paused, muted, view, dt}) {
    if (!this.ctx) return
    const off = paused || muted || (typeof document !== 'undefined' && document.hidden)
    this.set(this.gate.gain, off ? 0 : LEVEL, .014)
    const gas = clamp(throttle), stop = clamp(brake)
    const v = clamp(Math.abs(speed) / 93)
    const hz = Math.max(18, clamp(rpm, 16700) / 120)
    const rev = clamp((hz - 31) / 92)
    const cockpit = view === 2
    if (off) {
      this.gear = gear
      this.load = gas
      return
    }
    const now = this.ctx.currentTime
    const up = gear > this.gear
    const shift = this.gear > 0 && gear > 0 && this.gear !== gear && v > .055
    if (shift && now - this.shiftTime > .087) {
      this.shiftTime = now
      const cut = this.cut.gain
      cut.cancelScheduledValues(now)
      cut.setTargetAtTime(up ? .095 : 1.36, now, .006)
      cut.setTargetAtTime(1, now + (up ? .047 : .054), .018)
      const hit = this.clunk.level
      hit.cancelScheduledValues(now)
      hit.setTargetAtTime(up ? .73 : .51, now, .002)
      hit.setTargetAtTime(0, now + .009, .019)
    }
    if (now - this.ventTime > .12 && ((shift && up) || (this.load - gas > .33 && rev > .34))) {
      this.ventTime = now
      const vent = this.bypass.level
      vent.cancelScheduledValues(now)
      vent.setTargetAtTime((.07 + .12 * rev) * this.load, now, .009)
      vent.setTargetAtTime(0, now + .026, .06)
    }
    this.gear = gear
    this.load += (gas - this.load) * (1 - Math.exp(-clamp(dt || .016, .2) * 22))
    const load = this.load
    const spin = shift ? .012 : .026
    for (const b of this.banks) this.set(b.frequency, hz, spin)
    this.set(this.body.gain, .196 + .073 * rev + .176 * load, .027)
    this.set(this.pipes.frequency, 970 + 2070 * rev + (1420 + 2000 * rev) * load, .049)
    this.set(this.intakeVoice.frequency, 3 * hz, spin)
    this.set(this.intake.gain, .084 + .069 * rev + .099 * load, .04)
    this.set(this.rush.level, .023 + load * (.055 + .123 * rev), .042)
    this.set(this.rush.freq, 980 + 2440 * rev, .065)
    this.set(this.mesh.frequency, 360 + v * 1720 + rev * 155, .037)
    this.set(this.gears.gain, v * (.016 + stop * .013 + (cockpit ? .012 : 0)), .061)
    this.set(this.compressor.frequency, 1040 + rev * 1860 + load * 470, .17)
    this.set(this.turbo.gain, .015 * rev * load, .097)

    this.set(this.wind.freq, 470 + v * 1450, .095)
    this.set(this.wind.level, v ** 1.62 * (cockpit ? .36 : .425), .08)
    this.set(this.tread.level, (.072 + stop * .11 + (kerb ? .395 : 0)) * Math.sqrt(v), .024)
    this.set(this.tread.freq, 135 + v * 335, .065)
    this.set(this.slip.level, grass ? 0 : stop ** 2 * Math.min(1, v * 4) * .385, .05)
    this.set(this.slip.freq, 677 + v * 415 + stop * 89, .073)
    this.set(this.dirt.level, grass ? .59 * Math.sqrt(v) : 0, .03)
    this.set(this.ridges.frequency, 26 + v * 108, .031)
    this.set(this.rumble.gain, kerb ? .156 * Math.sqrt(v) : 0, .015)
    this.set(this.motor.gain, ENGINE * (cockpit ? .76 : view === 1 ? .88 : 1), .092)
    this.set(this.echo.gain, cockpit ? .071 : .131, .091)
    this.set(this.cabin.frequency, cockpit ? 3540 : view === 1 ? 6300 : 9130, .087)
  }

  cue(name, gain, pan = 0) {
    const c = this.ctx
    if (c?.state !== 'running' || document.hidden) return
    // Shared TV mix: simultaneous impacts from split screens should sound like one hit.
    const group = name.split('-')[0]
    if (c.currentTime - (this.lastCue.get(group) ?? -1) < (group === 'skid' ? .65 : .09)) return
    if (this.samples.play('kart/' + name, {gain, pan})) this.lastCue.set(group, c.currentTime)
  }

  beep(go) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const t = c.currentTime
    for (const [ratio, volume] of [[1,.154],[2,.032]]) {
      const tone = c.createOscillator(), g = c.createGain()
      tone.frequency.value = ratio * (go ? 1174.66 : 587.33)
      g.gain.setValueAtTime(0,t)
      g.gain.linearRampToValueAtTime(volume,t + .005)
      g.gain.exponentialRampToValueAtTime(.0001, t + (go ? .52 : .235))
      tone.connect(g)
      g.connect(this.mix)
      tone.start(t)
      tone.stop(t + .54)
    }
  }
}
