// Web Audio 音效：程序化合成（无需音频素材），移动端首次交互解锁
// 防刺耳：总线动态压缩防爆音 + 同类音效冷却去重（同帧多击杀只响一次）
export class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private lastPlayed = new Map<string, number>();
  muted = false;

  /** 必须在用户手势（点击开始）里调用一次 */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    // 压缩器：限制峰值，避免多音效叠加削波失真
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 8;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.12;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.28;
    this.master.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.28;
    return this.muted;
  }

  /** 同类音效冷却：gap 毫秒内的重复调用直接丢弃 */
  private throttle(key: string, gapMs: number): boolean {
    const now = performance.now();
    const last = this.lastPlayed.get(key) ?? 0;
    if (now - last < gapMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur);
  }

  private noise(dur: number, vol: number, filterFreq: number) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    const len = Math.max(1, (dur * this.ctx.sampleRate) | 0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
  }

  // 各类音效：带冷却阈值，防止同帧事件叠加成噪音墙
  shoot() { if (this.throttle('shoot', 70)) { this.noise(0.1, 0.3, 2200); this.tone(180, 0.08, 'triangle', 0.15, -120); } }
  hit() { if (this.throttle('hit', 90)) { this.tone(880, 0.07, 'triangle', 0.2, -450); this.noise(0.05, 0.2, 4500); } }
  wallBreak() { if (this.throttle('wall', 120)) this.noise(0.2, 0.35, 1100); }
  explode() { if (this.throttle('explode', 300)) { this.noise(0.45, 0.5, 550); this.tone(75, 0.4, 'sine', 0.35, -35); } }
  pickup() {
    if (!this.throttle('pickup', 150)) return;
    this.tone(660, 0.08, 'sine', 0.22);
    setTimeout(() => this.tone(990, 0.1, 'sine', 0.22), 80);
  }
  countdown(final = false) {
    if (!this.throttle('count', 200)) return;
    this.tone(final ? 780 : 420, 0.12, 'triangle', 0.18);
  }

  // ---------------- 结算胜利音乐（程序化合成循环） ----------------

  private musicTimer: number | null = null;
  private musicNext = 0;
  private musicStep = 0;

  startResultMusic() {
    this.unlock();
    if (!this.ctx || this.musicTimer || this.muted) return;
    this.musicStep = 0;
    this.musicNext = this.ctx.currentTime + 0.1;
    // 100ms 轮询，提前 0.35s 调度音符（前瞻调度，不受主线程卡顿影响）
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 100);
  }

  stopResultMusic() {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private scheduleMusic() {
    if (!this.ctx || !this.master) return;
    const STEP = 0.21; // 每步约 143 BPM 的八分音符
    while (this.musicNext < this.ctx.currentTime + 0.35) {
      const s = this.musicStep % 32;
      const t = this.musicNext;
      // 和弦进行：A - E - F#m - D（每 8 步一个和弦，胜利进行感）
      const chordRoot = [110, 82.41, 92.5, 73.42][(s / 8) | 0];
      // 琶音主旋律（相对和弦根的音程）
      const ARP = [2, 3, 4, 6, 4, 3];
      const arp = ARP[s % 6];
      const lead = chordRoot * 4 * arp;
      const vol = this.musicVol(s);
      // 主旋律：三角波，柔和
      this.musicTone(lead, t, STEP * 0.9, 'triangle', 0.10 * vol);
      // 贝斯：每拍一个根音
      if (s % 2 === 0) this.musicTone(chordRoot, t, STEP * 1.6, 'sine', 0.16 * vol);
      // 踩镲：奇数步轻噪
      if (s % 2 === 1) this.musicNoise(t, 0.03, 0.05 * vol);
      // 每 8 步开头加一个短镲重音
      if (s % 8 === 0) this.musicNoise(t, 0.09, 0.10 * vol);
      this.musicNext += STEP;
      this.musicStep++;
    }
  }

  /** 循环内的音量起伏，避免呆板 */
  private musicVol(s: number): number {
    const phrase = s % 32;
    return phrase < 24 ? 1 : 0.6 + 0.4 * Math.sin((phrase - 24) * 0.4);
  }

  private musicTone(freq: number, at: number, dur: number, type: OscillatorType, vol: number) {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(this.master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  private musicNoise(at: number, dur: number, vol: number) {
    if (!this.ctx || !this.master) return;
    const len = Math.max(1, (dur * this.ctx.sampleRate) | 0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(at);
  }
}