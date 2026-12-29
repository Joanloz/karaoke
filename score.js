// Motor de evaluación: sin navegador, para poder probarlo con Node (tests/score.mjs).
export const STEP = 0.05; // segundos entre lecturas del micrófono
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const map = (x, a, b) => clamp((x - a) / (b - a));
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
const median = a => pct([...a].sort((x, y) => x - y), 0.5);

/** Tono fundamental (algoritmo YIN) y volumen de un trozo de sonido. midi es null si no hay una nota clara. */
export function detect(buf, rate) {
  let e = 0; for (const v of buf) e += v * v;
  const db = Math.max(-100, 10 * Math.log10(e / buf.length + 1e-10));
  const k = Math.max(1, Math.round(rate / 16000)), sr = rate / k, n = Math.floor(buf.length / k), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < k; j++) s += buf[i * k + j]; x[i] = s / k; }
  const lo = Math.floor(sr / 1100), hi = Math.min(Math.ceil(sr / 70), n >> 1), w = n - hi, d = new Float32Array(hi + 1);
  let sum = 0, best = -1; d[0] = 1;
  for (let t = 1; t <= hi; t++) {
    let s = 0; for (let i = 0; i < w; i++) { const q = x[i] - x[i + t]; s += q * q; }
    sum += s; d[t] = sum ? s * t / sum : 1;
  }
  for (let t = lo; t < hi; t++) if (d[t] < 0.18) { while (t + 1 < hi && d[t + 1] < d[t]) t++; best = t; break; }
  if (best < 1) return { db, midi: null };
  const a = d[best - 1], b = d[best], c = d[best + 1], den = a - 2 * b + c;
  const lag = best + (den > 0 ? clamp((a - c) / (2 * den), -1, 1) : 0);
  return { db, midi: 69 + 12 * Math.log2(sr / lag / 440) };
}

/** Volumen a partir del cual se considera que es el cantante y no la música de fondo. */
export function gateFor(frames, cal) {
  const base = cal ? cal.a + 0.5 * (cal.v - cal.a) : -45;
  if (frames.length < 60) return base;
  const floor = pct(frames.map(f => f.db).sort((a, b) => a - b), 0.1);
  return Math.max(base, Math.min(floor + 6, (cal ? cal.v : -20) - 6));
}

/** Agrupa las lecturas en notas mantenidas (al menos 0,2 s sobre el mismo tono). */
function notesOf(frames, gate) {
  const notes = []; let run = [];
  const close = () => { if (run.length >= 4) { const m = median(run); notes.push({ m, n: run.length, jit: run.reduce((s, v) => s + Math.abs(v - m), 0) / run.length }); } run = []; };
  let gap = 0, last = null;
  for (const f of frames) {
    const on = f.db > gate && f.midi != null && (last == null || f.t - last < 0.5); last = f.t;
    if (!on) { if (++gap > 1) close(); continue; }
    gap = 0;
    if (run.length && Math.abs(f.midi - median(run.slice(-6))) > 0.7) close();
    run.push(f.midi);
  }
  close(); return notes;
}

/** Cuánto encajan las notas en una tonalidad mayor o menor. No necesita conocer la melodía. */
function keyFit(notes) {
  const major = [0, 2, 4, 5, 7, 9, 11], tot = notes.reduce((s, x) => s + x.n, 0); let best = 0;
  for (let r = 0; r < 12; r += 0.25) {
    let s = 0;
    for (const x of notes) { const c = (((x.m - r) % 12) + 12) % 12; let d = 9; for (const g of major) { const q = Math.abs(c - g); d = Math.min(d, q, 12 - q); } s += x.n * Math.exp(-((d / 0.3) ** 2) / 2); }
    best = Math.max(best, s / tot);
  }
  return best;
}

export const parseLrc = txt => {
  const out = [];
  for (const l of txt.split('\n')) { const m = /^\s*\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/.exec(l); if (m) out.push({ t: +m[1] * 60 + +m[2], s: m[3].trim() }); }
  return out.sort((a, b) => a.t - b.t);
};
/** Tramos en los que se debería estar cantando, según la letra sincronizada. */
const windows = lines => lines.flatMap((l, i) => l.s ? [[l.t, Math.min(lines[i + 1]?.t ?? 1e9, l.t + 0.6 + l.s.length * 0.09)]] : []);

/** Compara cuándo se canta con cuándo hay letra, buscando el desfase entre la grabación original y el vídeo. */
function timing(frames, gate, lines) {
  const T = 0.1, wins = windows(lines), end = frames.at(-1).t, N = Math.ceil(end / T) + 1;
  const voice = new Float32Array(N), seen = new Uint8Array(N);
  for (const f of frames) { const i = Math.floor(f.t / T); if (i >= 0 && i < N) { seen[i] = 1; if (f.db > gate) voice[i] = 1; } }
  for (let i = 1; i < N - 1; i++) if (!voice[i] && voice[i - 1] && voice[i + 1]) voice[i] = 1;
  let best = { phi: 0, off: 0 };
  for (let off = -30; off <= 45; off += T) {
    const m = new Uint8Array(N);
    for (const [a, b] of wins) for (let i = Math.max(0, Math.round((a + off) / T)), e = Math.min(N, Math.round((b + off) / T)); i < e; i++) m[i] = 1;
    let a = 0, b = 0, c = 0, d = 0;
    for (let i = 0; i < N; i++) if (seen[i]) voice[i] ? (m[i] ? a++ : b++) : (m[i] ? c++ : d++);
    const q = Math.sqrt((a + b) * (c + d) * (a + c) * (b + d)), phi = q ? (a * d - b * c) / q : 0;
    if (phi > best.phi) best = { phi, off };
  }
  return best;
}

export const LEVELS = { facil: ['Familiar', 0.6], normal: ['Normal', 0.9], dificil: ['Exigente', 1.35] };

/** Nota final. frames: [{t, db, midi}]; lyrics: líneas con tiempo o null; dur: duración del vídeo en segundos. */
export function evaluate(frames, { cal = null, lyrics = null, dur = 0, level = 'normal' } = {}) {
  const none = { points: 0, parts: {}, sung: 0, enough: false };
  if (frames.length < 100) return none;
  // Mediana de 5 lecturas: un golpe suelto de la música no cuenta como voz.
  frames = frames.map((f, i) => ({ ...f, db: median(frames.slice(Math.max(0, i - 2), i + 3).map(x => x.db)) }));
  const gate = gateFor(frames, cal), loud = frames.filter(f => f.db > gate), sung = loud.length * STEP;
  const notes = notesOf(frames, gate), held = notes.reduce((s, x) => s + x.n, 0), voiced = loud.filter(f => f.midi != null).length;
  if (sung < 5 || held < 40) return { ...none, sung };
  const parts = {};
  parts.afinacion = map(keyFit(notes), 0.5, 0.88);
  const jit = notes.reduce((s, x) => s + x.jit * x.n, 0) / held;
  parts.control = 0.65 * map(held / Math.max(voiced, loud.length * 0.75), 0.3, 0.85) + 0.35 * (1 - map(jit, 0.12, 0.34));
  const lv = loud.map(f => f.db).sort((a, b) => a - b);
  parts.energia = 0.6 * map(median(lv) - gate, 1, 10) + 0.4 * map(pct(lv, 0.95) - pct(lv, 0.1), 3, 12);
  let off = null, words = 0;
  if (lyrics?.length > 5) {
    const r = timing(frames, gate, lyrics); off = r.off; parts.ritmo = 0.25 + 0.75 * map(r.phi, 0.2, 0.7);
    words = windows(lyrics).reduce((s, [a, b]) => s + b - a, 0);
  }
  const W = { afinacion: 45, ritmo: 25, control: 18, energia: 12 }; let s = 0, w = 0;
  for (const k in parts) { s += parts[k] * W[k]; w += W[k]; }
  // Cantar solo un trozo, o tararear siempre la misma nota, no puede dar una buena puntuación.
  const span = Math.max(30, dur || frames.at(-1).t), part = map(sung / Math.min(words || span * 0.4, span * 0.5), 0, 0.65);
  const hist = {}; for (const x of notes) { const c = ((Math.round(x.m) % 12) + 12) % 12; hist[c] = (hist[c] || 0) + x.n; }
  const variety = map(Object.values(hist).filter(v => v > held * 0.04).length, 0, 4);
  const q = clamp(s / w) ** LEVELS[level][1] * part * variety;
  return { points: Math.round(q * 1000) * 10, parts, sung, participation: part, offset: off, enough: true };
}
