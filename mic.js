const EARLY_MARGIN = 0.4;   // marge exigée pour répondre avant la fin du silence

/* Micro en continu : détecte un mot isolé et le renvoie en 16 kHz mono. */
class Mic {
  /* predict(audio16k) -> {label, margin} ; onWord(résultat, délai en ms depuis la fin du mot) */
  constructor(predict, onWord, onLevel) { this.predict = predict; this.onWord = onWord; this.onLevel = onLevel; this.on = false; }

  async start() {
    if (!navigator.mediaDevices || !window.AudioWorkletNode) throw new Error('unsupported');
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true }
      });
      await this.ctx.resume();
      await this.ctx.audioWorklet.addModule('recorder.js');
    } catch (e) { this.stop(); throw e; }
    this.segmenter = new Segmenter(this.ctx.sampleRate, (a, s) => this.attempt(a, s), this.onLevel);
    const node = new AudioWorkletNode(this.ctx, 'recorder');
    node.port.onmessage = e => this.on && this.segmenter.push(e.data);
    const mute = this.ctx.createGain(); mute.gain.value = 0;
    this.ctx.createMediaStreamSource(this.stream).connect(node).connect(mute).connect(this.ctx.destination);
    this.on = true;
  }

  stop() {
    this.on = false;
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close();
    this.stream = this.ctx = null;
  }

  /* Une tentative anticipée n'agit que si le modèle est sûr ; sinon on attend la fin du mot. */
  async attempt(audio, { id, final, quietMs }) {
    const t0 = performance.now(), seg = this.segmenter, a = await this.resample(audio);
    if (!this.on || seg.fired >= id) return;
    const r = this.predict(a);
    if (!r || (!final && (r.margin < EARLY_MARGIN || r.label === 'unknown'))) return;
    seg.fired = id;
    this.onWord(r, quietMs + performance.now() - t0);
  }

  async resample(a) {
    const rate = this.segmenter.rate;
    if (rate === 16000) return a;
    const off = new OfflineAudioContext(1, Math.round(a.length * 16000 / rate), 16000);
    const buf = off.createBuffer(1, a.length, rate); buf.copyToChannel(a, 0);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  }
}

/* Découpe le flux : début quand l'énergie dépasse le bruit ambiant. Tentatives après 60, 120 et
   180 ms de calme, puis fin à 260 ms (« stop » ou « right » contiennent un court silence). */
const EARLY_FRAMES = [3, 6, 9], END_FRAMES = 13;
class Segmenter {
  constructor(rate, onSegment, onLevel) {
    this.rate = rate; this.onSegment = onSegment; this.onLevel = onLevel || (() => {});
    this.size = Math.round(rate * 0.02); this.pending = []; this.have = 0;
    this.frames = []; this.noise = 0.004; this.active = false; this.loud = 0; this.quiet = 0; this.voiced = 0;
    this.id = 0; this.fired = 0; this.peak = 0;   // numéro du mot en cours, dernier mot déjà traité
  }

  push(block) {
    this.pending.push(block); this.have += block.length;
    if (this.have < this.size) return;
    const all = new Float32Array(this.have); let o = 0;
    for (const b of this.pending) { all.set(b, o); o += b.length; }
    let i = 0;
    for (; i + this.size <= all.length; i += this.size) this.frame(all.slice(i, i + this.size));
    this.pending = [all.slice(i)]; this.have = all.length - i;
  }

  frame(f) {
    let s = 0;
    for (const v of f) s += v * v;
    const rms = Math.sqrt(s / f.length), thr = Math.max(0.006, this.noise * 3), loud = rms > thr;
    this.onLevel(Math.min(1, rms * 8));
    this.frames.push(f);
    if (!this.active) {
      if (!loud) this.noise += (rms - this.noise) * 0.05;
      this.loud = loud ? this.loud + 1 : 0;
      if (this.loud >= 2) { this.active = true; this.quiet = 0; this.voiced = 2; this.id++; this.peak = rms; }
      else if (this.frames.length > 12) this.frames.shift();     // garde 240 ms avant le mot
      return;
    }
    this.peak = Math.max(this.peak, rms);
    // Loin sous le pic du mot, c'est déjà sa fin, même avec du bruit ou de l'écho.
    if (loud && rms > this.peak * 0.1) { this.voiced++; this.quiet = 0; } else this.quiet++;
    const done = this.fired === this.id;
    if (done && this.quiet >= 6) return this.reset();            // déjà traité : prêt pour le mot suivant
    if (!done && this.voiced >= 6 && EARLY_FRAMES.includes(this.quiet)) this.emit(false);
    const tooLong = this.frames.length >= 75;                    // 1,5 s : ce n'est pas un mot isolé
    if (this.quiet < END_FRAMES && !tooLong) return;
    if (tooLong) this.noise = Math.min(0.05, Math.max(this.noise, rms / 2));
    else if (this.voiced >= 6 && !done) this.emit(true);
    this.reset();
  }

  emit(final) {
    const out = new Float32Array(this.frames.length * this.size);
    this.frames.forEach((x, i) => out.set(x, i * this.size));
    this.onSegment(out, { id: this.id, final, quietMs: this.quiet * 20 });
  }

  reset() { this.frames = this.frames.slice(-6); this.active = false; this.loud = 0; }
}
if (typeof module !== 'undefined') module.exports = { Segmenter };
