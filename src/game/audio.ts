/** Fully procedural WebAudio: engine, road, rivals, one-shot effects and a synthwave soundtrack. */
export type Sfx = 'count' | 'go' | 'checkpoint' | 'lap' | 'best' | 'pickup' | 'pad' | 'turbo' | 'crash' | 'smash' | 'nearmiss' | 'wreck' | 'finish' | 'ui' | 'shift' | 'finalLap';

interface Loop { f: BiquadFilterNode; g: GainNode }

class GameAudio {
  ctx: AudioContext | null = null;
  master!: GainNode; private sfxBus!: GainNode; private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private engGain!: GainNode; private engFilter!: BiquadFilterNode;
  private oscs: { o: OscillatorNode; mul: number }[] = [];
  private wind!: Loop; private spray!: Loop; private skid!: Loop; private jet!: Loop;
  private rival!: { o: OscillatorNode; o2: OscillatorNode; g: GainNode; pan: StereoPannerNode | null };
  private nextNote = 0; private step = 0;
  private vol = { sfx: 0.8, music: 0.5, muted: false };
  intensity = 0; // 0 menu, 1 race, 2 final lap

  init() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const c = new AC(); this.ctx = c;
      const comp = c.createDynamicsCompressor();
      comp.connect(c.destination);
      this.master = c.createGain(); this.master.connect(comp);
      this.sfxBus = c.createGain(); this.sfxBus.connect(this.master);
      this.musicBus = c.createGain(); this.musicBus.connect(this.master);
      const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = noise;
      this.engGain = c.createGain(); this.engGain.gain.value = 0;
      this.engFilter = c.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 600; this.engFilter.Q.value = 3;
      this.engFilter.connect(this.engGain); this.engGain.connect(this.sfxBus);
      this.oscs = ([['sawtooth', 1, 0.5], ['square', 0.5, 0.45], ['sawtooth', 1.505, 0.25]] as const).map(([type, mul, g]) => {
        const o = c.createOscillator(), gn = c.createGain();
        o.type = type; gn.gain.value = g; o.connect(gn); gn.connect(this.engFilter); o.start();
        return { o, mul };
      });
      const loop = (type: BiquadFilterType, freq: number, q: number): Loop => {
        const s = c.createBufferSource(); s.buffer = noise; s.loop = true;
        const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = c.createGain(); g.gain.value = 0;
        s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(0, Math.random());
        return { f, g };
      };
      this.wind = loop('bandpass', 420, 0.5);
      this.spray = loop('highpass', 2300, 0.4);
      this.skid = loop('bandpass', 1100, 3);
      this.jet = loop('bandpass', 750, 1.2);
      const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
      o.type = 'sawtooth'; o2.type = 'square'; lp.type = 'lowpass'; lp.frequency.value = 900; g.gain.value = 0;
      const pan = c.createStereoPanner ? c.createStereoPanner() : null;
      o.connect(lp); o2.connect(lp); lp.connect(g);
      if (pan) { g.connect(pan); pan.connect(this.sfxBus); } else g.connect(this.sfxBus);
      o.start(); o2.start();
      this.rival = { o, o2, g, pan };
      this.nextNote = c.currentTime + 0.1;
      this.setVolumes(this.vol.sfx, this.vol.music, this.vol.muted);
    } catch (e) { console.warn('Audio unavailable', e); this.ctx = null; }
  }

  setVolumes(sfx: number, music: number, muted: boolean) {
    this.vol = { sfx, music, muted };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.75, t, 0.02);
    this.sfxBus.gain.setTargetAtTime(sfx, t, 0.02);
    this.musicBus.gain.setTargetAtTime(music * 0.55, t, 0.02);
  }

  suspend() { void this.ctx?.suspend(); }
  resume() { void this.ctx?.resume(); }

  update(p: { active: boolean; speed: number; rpm: number; gear: number; throttle: number; spray: number; drift: number; boost: boolean }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, on = p.active ? 1 : 0;
    const f = 44 + p.rpm * 112 + p.gear * 5 + (p.boost ? 18 : 0);
    for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.03);
    this.engFilter.frequency.setTargetAtTime(320 + p.rpm * 1100 + p.throttle * 700, t, 0.05);
    this.engGain.gain.setTargetAtTime(on * (0.07 + p.throttle * 0.07), t, 0.06);
    this.wind.g.gain.setTargetAtTime(on * Math.min(0.22, p.speed * p.speed * 0.00004), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(300 + p.speed * 9, t, 0.1);
    this.spray.g.gain.setTargetAtTime(on * p.spray * 0.085, t, 0.08);
    this.skid.g.gain.setTargetAtTime(on * p.drift * 0.11, t, 0.05);
    this.jet.g.gain.setTargetAtTime(on && p.boost ? 0.26 : 0, t, 0.08);
  }

  /** nearest rival engine with distance falloff, stereo pan and doppler shift */
  setRival(dist: number, pan: number, speed: number, closing: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = (52 + (speed % 17) * 5 + speed * 0.9) * (1 + Math.max(-0.12, Math.min(0.12, closing * 0.004)));
    this.rival.o.frequency.setTargetAtTime(f, t, 0.05);
    this.rival.o2.frequency.setTargetAtTime(f * 0.503, t, 0.05);
    this.rival.g.gain.setTargetAtTime(dist < 40 ? 0.085 * (1 - dist / 40) : 0, t, 0.08);
    this.rival.pan?.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.08);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0, slide = 0, bus = this.sfxBus) {
    const c = this.ctx!;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
  }

  private burst(vol: number, freq: number, dur: number, type: BiquadFilterType = 'lowpass', delay = 0, sweep = 0, bus = this.sfxBus) {
    const c = this.ctx!;
    const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random()); s.stop(t + dur);
  }

  /** single entry point for every gameplay sound */
  play(name: Sfx, power = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const seq = (notes: number[], gap: number, dur: number, vol: number, type: OscillatorType = 'triangle') => notes.forEach((n, i) => this.tone(n, dur, vol, type, i * gap));
    switch (name) {
      case 'count': this.tone(520, 0.22, 0.3); break;
      case 'go': this.tone(1040, 0.55, 0.3); this.tone(1560, 0.4, 0.12, 'triangle'); break;
      case 'checkpoint': seq([880, 1318], 0.08, 0.22, 0.18); break;
      case 'lap': seq([660, 880, 1320], 0.1, 0.3, 0.2); break;
      case 'best': seq([660, 880, 1108, 1320, 1760], 0.08, 0.35, 0.2); break;
      case 'finalLap': seq([988, 988, 1319], 0.16, 0.25, 0.22, 'square'); break;
      case 'finish': seq([523, 659, 784, 1046, 784, 1046], 0.13, 0.55, 0.22); break;
      case 'pickup': seq([1175, 1568, 2349], 0.045, 0.18, 0.14, 'sine'); break;
      case 'pad': this.burst(0.35, 500, 0.7, 'bandpass', 0, 6); this.tone(220, 0.5, 0.15, 'sawtooth', 0, 3); break;
      case 'turbo': this.burst(0.25 + power * 0.1, 700, 0.55, 'bandpass', 0, 4); seq([440, 660, 880].slice(0, Math.max(1, power)), 0.05, 0.14, 0.14, 'square'); break;
      case 'crash': this.burst(Math.min(0.9, power), 900, 0.35); this.tone(110, 0.3, Math.min(0.5, power * 0.5), 'sine', 0, 0.4); break;
      case 'smash': this.burst(Math.min(0.6, power), 1800, 0.22); this.burst(Math.min(0.4, power), 4000, 0.1, 'highpass', 0.03); break;
      case 'nearmiss': this.burst(0.3, 1400, 0.28, 'bandpass', 0, 0.3); break;
      case 'wreck': this.burst(0.9, 600, 1.1, 'lowpass', 0, 0.2); this.tone(160, 0.9, 0.35, 'sawtooth', 0, 0.2); break;
      case 'ui': this.tone(720, 0.07, 0.1, 'triangle'); break;
      case 'shift': this.burst(0.08, 2600, 0.06, 'bandpass'); break;
    }
  }

  /** 16th note look-ahead sequencer: Am - F - C - G */
  tickMusic() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.vol.muted || this.vol.music <= 0.01) { this.nextNote = c.currentTime + 0.05; return; }
    const bpm = this.intensity === 2 ? 132 : this.intensity === 1 ? 122 : 100;
    const sixteenth = 60 / bpm / 4;
    if (this.nextNote < c.currentTime - 0.2) this.nextNote = c.currentTime + 0.05;
    const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
    while (this.nextNote < c.currentTime + 0.15) {
      const s = this.step % 16, bar = Math.floor(this.step / 16), chord = chords[bar % 4];
      const d = Math.max(0, this.nextNote - c.currentTime);
      const M = this.musicBus;
      if (s % 2 === 0) this.tone(hz(chord[0] - 12 + (s % 4 === 2 ? 12 : 0)), sixteenth * 1.7, 0.16, 'sawtooth', d, 0, M);
      if (this.intensity > 0) {
        if (s % 4 === 0) this.tone(130, 0.16, 0.5, 'sine', d, 0.35, M);
        if (s === 4 || s === 12) this.burst(0.18, 1900, 0.13, 'bandpass', d, 0, M);
        if (s % 2 === 1 || this.intensity === 2) this.burst(0.045, 7500, 0.04, 'highpass', d, 0, M);
      }
      if (this.intensity === 0 ? s % 4 === 0 : bar % 8 >= 2) {
        const n = chord[[0, 1, 2, 1][s % 4]] + 12 + (s >= 8 && bar % 2 ? 12 : 0);
        this.tone(hz(n), sixteenth * 1.4, 0.045, 'square', d, 0, M);
      }
      if (s === 0) for (const n of chord) this.tone(hz(n), sixteenth * 15, 0.035, 'triangle', d, 0, M);
      this.nextNote += sixteenth;
      this.step++;
    }
  }
}

export const audio = new GameAudio();
