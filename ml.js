/* VoiceQuest : portage JavaScript de audio_features.py + SVM RBF.
   Les constantes doivent rester identiques à celles du notebook V4. */
(function (root) {
  'use strict';
  const SR = 16000, N_MFCC = 20, N_STEPS = 24, N_FFT = 512, WIN = 400, HOP = 160, N_MELS = 40;
  const TRIM_DB = 35, MIN_RMS = 1e-5, BINS = N_FFT / 2 + 1;

  const hann = new Float64Array(N_FFT);               // Hann périodique de 400, centrée dans 512
  for (let i = 0; i < WIN; i++) hann[i + (N_FFT - WIN) / 2] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN);
  const dct = [];                                     // DCT-II orthonormée
  for (let c = 0; c < N_MFCC; c++) {
    const s = Math.sqrt((c ? 2 : 1) / N_MELS);
    dct.push(Float64Array.from({ length: N_MELS }, (_, m) => s * Math.cos(Math.PI * c * (2 * m + 1) / (2 * N_MELS))));
  }

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const h = len >> 1;
      for (let k = 0; k < h; k++) {
        const a = -2 * Math.PI * k / len, wr = Math.cos(a), wi = Math.sin(a);
        for (let i = k; i < n; i += len) {
          const j = i + h, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
          re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
        }
      }
    }
  }

  /* Équivalent de librosa.effects.trim. Retourne null si l'audio est silencieux ou trop court. */
  function preprocess(audio) {
    let e = 0;
    for (const v of audio) e += v * v;
    if (!audio.length || !(Math.sqrt(e / audio.length) >= MIN_RMS)) return null;
    const frames = 1 + Math.floor(audio.length / HOP), db = new Float64Array(frames);
    let max = 0;
    for (let f = 0; f < frames; f++) {
      let s = 0;
      const a = f * HOP - WIN / 2;
      for (let i = Math.max(0, a); i < Math.min(audio.length, a + WIN); i++) s += audio[i] * audio[i];
      db[f] = Math.sqrt(s / WIN); max = Math.max(max, db[f]);
    }
    const thr = -TRIM_DB, ref = 20 * Math.log10(Math.max(1e-5, max));
    let first = -1, last = -1;
    for (let f = 0; f < frames; f++)
      if (20 * Math.log10(Math.max(1e-5, db[f])) - ref > thr) { if (first < 0) first = f; last = f; }
    if (first < 0) return null;
    const cut = audio.slice(first * HOP, Math.min(audio.length, (last + 1) * HOP));
    if (cut.length < WIN) return null;
    let peak = 0;
    for (const v of cut) peak = Math.max(peak, Math.abs(v));
    const out = new Float32Array(Math.max(cut.length, N_FFT));
    for (let i = 0; i < cut.length; i++) out[i] = cut[i] / peak;
    return { audio: out, duration: cut.length / SR };
  }

  function mfcc(audio, mel) {
    const T = 1 + Math.floor(audio.length / HOP), db = [], re = new Float64Array(N_FFT), im = new Float64Array(N_FFT);
    let top = -Infinity;
    for (let t = 0; t < T; t++) {
      const a = t * HOP - N_FFT / 2;
      for (let i = 0; i < N_FFT; i++) { const j = a + i; re[i] = j >= 0 && j < audio.length ? audio[j] * hann[i] : 0; im[i] = 0; }
      fft(re, im);
      const row = new Float64Array(N_MELS);
      for (let m = 0; m < N_MELS; m++) {
        let s = 0;
        for (let k = 0; k < BINS; k++) { const w = mel[m * BINS + k]; if (w) s += w * (re[k] * re[k] + im[k] * im[k]); }
        row[m] = 10 * Math.log10(Math.max(1e-10, s)); top = Math.max(top, row[m]);
      }
      db.push(row);
    }
    const out = Array.from({ length: N_MFCC }, () => new Float64Array(T));
    for (let t = 0; t < T; t++) for (let c = 0; c < N_MFCC; c++) {
      let s = 0;
      for (let m = 0; m < N_MELS; m++) s += dct[c][m] * Math.max(db[t][m], top - 80);
      out[c][t] = s;
    }
    return out;
  }

  function features(raw, mel) {
    const p = preprocess(raw);
    if (!p) return null;
    const M = mfcc(p.audio, mel), T = M[0].length, x = new Float32Array(981);
    const base = N_MFCC * N_STEPS, stat = base + N_MFCC * (N_STEPS - 1);
    for (let c = 0; c < N_MFCC; c++) {
      let prev = 0, mean = 0, sq = 0;
      for (let t = 0; t < N_STEPS; t++) {
        const pos = t * (T - 1) / (N_STEPS - 1), i = Math.min(Math.floor(pos), T - 2);
        const v = M[c][i] + (pos - i) * (M[c][i + 1] - M[c][i]);
        x[c * N_STEPS + t] = v;
        if (t) x[base + c * (N_STEPS - 1) + t - 1] = v - prev;
        prev = v;
      }
      for (const v of M[c]) mean += v / T;
      for (const v of M[c]) sq += (v - mean) ** 2 / T;
      x[stat + c] = mean; x[stat + N_MFCC + c] = Math.sqrt(sq);
    }
    x[980] = p.duration;
    return x;
  }

  function parse(buf) {
    const hl = new DataView(buf).getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const m = { classes: meta.classes, k: meta.k, nSV: meta.nSV, gamma: meta.gamma, nSupport: meta.nSupport };
    for (const [name, [off, len]] of Object.entries(meta.arrays))
      m[name] = name === 'sv' ? new Int8Array(buf, 4 + hl + off, len) : new Float32Array(buf, 4 + hl + off, len);
    return m;
  }

  /* Décision un-contre-un, comme SVC.predict : vote, puis marge minimale du gagnant. */
  function classify(m, x) {
    const D = m.mean.length, k = m.k, C = m.classes.length, z = new Float64Array(D), b = new Float64Array(k);
    let resid = 0;
    for (let i = 0; i < D; i++) { z[i] = (x[i] - m.mean[i]) / m.scale[i]; resid += z[i] * z[i]; }
    for (let j = 0; j < k; j++) {
      let s = 0;
      for (let i = 0; i < D; i++) s += m.proj[j * D + i] * z[i];
      b[j] = s; resid -= s * s;
    }
    resid = Math.max(0, resid);
    // ||b - sv||² = ||b||² + ||sv||² - 2 b·sv : les normes des vecteurs de support sont calculées une seule fois.
    if (!m.norm) {
      m.norm = new Float64Array(m.nSV);
      for (let n = 0, o = 0; n < m.nSV; n++) for (let j = 0; j < k; j++, o++) m.norm[n] += (m.sv[o] * m.q[j]) ** 2;
    }
    const bq = new Float64Array(k), sv = m.sv;
    let b2 = 0;
    for (let j = 0; j < k; j++) { b2 += b[j] * b[j]; bq[j] = b[j] * m.q[j]; }
    const sums = Array.from({ length: C }, () => new Float64Array(C - 1));
    for (let c = 0, n = 0; c < C; c++) for (let e = n + m.nSupport[c]; n < e; n++) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, j = 0, o = n * k;
      for (; j + 3 < k; j += 4, o += 4) {
        s0 += bq[j] * sv[o]; s1 += bq[j + 1] * sv[o + 1]; s2 += bq[j + 2] * sv[o + 2]; s3 += bq[j + 3] * sv[o + 3];
      }
      for (; j < k; j++, o++) s0 += bq[j] * sv[o];
      const d = resid + m.resid[n] + b2 + m.norm[n] - 2 * (s0 + s1 + s2 + s3);
      const K = Math.exp(-m.gamma * d);
      for (let r = 0; r < C - 1; r++) sums[c][r] += K * m.dual[r * m.nSV + n];
    }
    const votes = new Array(C).fill(0), margins = new Array(C).fill(Infinity);
    for (let i = 0, p = 0; i < C; i++) for (let j = i + 1; j < C; j++, p++) {
      const d = sums[i][j - 1] + sums[j][i] + m.intercept[p];
      votes[d > 0 ? i : j]++;
      margins[i] = Math.min(margins[i], d); margins[j] = Math.min(margins[j], -d);
    }
    const best = votes.indexOf(Math.max(...votes));
    return { label: m.classes[best], margin: margins[best], margins };
  }

  function predict(m, audio16k) {
    const x = features(audio16k, m.mel);
    return x && classify(m, x);
  }

  root.VQ = { SR, parse, features, classify, predict };
})(typeof window === 'undefined' ? globalThis : window);
