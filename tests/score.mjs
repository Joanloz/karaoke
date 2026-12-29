import assert from 'node:assert'; import { detect, evaluate, parseLrc, STEP } from '../score.js';
let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, G = () => Math.sqrt(-2 * Math.log(R())) * Math.cos(6.283 * R());
let worst = 0;
for (const sr of [44100, 48000]) for (let m = 40; m <= 80; m += 0.37) {
  const f = 440 * 2 ** ((m - 69) / 12), b = Float32Array.from({ length: 4096 }, (_, i) => { let s = 0; for (let h = 1; h < 7; h++) s += Math.sin(6.283185 * f * h * i / sr + h) / h; return 0.1 * s + 0.01 * G(); });
  const r = detect(b, sr); assert(r.midi != null, 'sin tono ' + m); worst = Math.max(worst, Math.abs(r.midi - m));
}
console.log('Error máximo de tono (semitonos):', worst.toFixed(3)); assert(worst < 0.1);
assert.equal(detect(Float32Array.from({ length: 4096 }, () => 0.1 * G()), 48000).midi, null);

// Canción inventada: 40 frases con notas de una escala; cantantes simulados de distinta calidad.
const scale = [0, 2, 4, 5, 7, 9, 11, 12], lines = []; let t = 12;
for (let i = 0; i < 40; i++) { const n = 5 + Math.floor(R() * 5), notes = Array.from({ length: n }, () => [scale[Math.floor(R() * 8)], 0.25 + R() * 0.35]); lines.push({ t, notes }); t += notes.reduce((s, x) => s + x[1], 0) + 0.7 + (i % 8 == 7 ? 8 : R()); }
const dur = t + 8, lrc = parseLrc(lines.map(l => `[${Math.floor(l.t / 60)}:${(l.t % 60).toFixed(2)}] ${'la '.repeat(l.notes.length * 1.4 | 0)}`).join('\n'));
const cal = { a: -60, v: -22 };
function sing({ sd = 0, wob = 0.08, late = 0, off = 6, only = 1, mono = false, talk = false, none = false, rnd = false }) {
  const fr = []; const ev = [];
  for (const l of lines) { let u = l.t + off + (rnd ? R() * 12 - 6 : G() * late); for (const [p, d] of l.notes) { ev.push([u, u + d, 55 + (mono ? 0 : p) + G() * sd]); u += d; } }
  for (let x = 0; x < dur + off; x += STEP) {
    const e = !none && x < dur * only && ev.find(v => x >= v[0] && x < v[1]);
    fr.push(e ? { t: x, db: -24 + G() * 4, midi: R() < 0.08 ? null : talk ? 50 + 5 * Math.sin(x * 9) + G() * 1.5 : e[2] + G() * wob } : { t: x, db: -46 + G() * 3, midi: R() < 0.4 ? 40 + R() * 30 : null });
  } return fr;
}
const cases = { excelente: { sd: .12, late: .05 }, bueno: { sd: .25, wob: .12, late: .15 }, normal: { sd: .4, wob: .18, late: .3 }, malo: { sd: 1.2, wob: .28, late: .8 }, hablando: { talk: true }, unaNota: { mono: true }, soloUnTrozo: { only: .15 }, aDestiempo: { sd: .12, rnd: true }, callado: { none: true } }, P = {};
for (const k in cases) { const f = sing(cases[k]), r = evaluate(f, { cal, lyrics: lrc, dur }), s = evaluate(f, { cal, dur }); P[k] = r.points; P[k + 'S'] = s.points; console.log(k.padEnd(12), r.points, 'sin letra', s.points, 'desfase', r.offset?.toFixed(1), Object.entries(r.parts).map(([a, b]) => a + ' ' + b.toFixed(2)).join(' ')); }
for (const s of ['', 'S']) { assert(P['excelente' + s] > P['bueno' + s] && P['bueno' + s] > P['normal' + s] && P['normal' + s] > P['malo' + s] + 1000); assert(P['excelente' + s] > 8500); for (const k of ['hablando', 'unaNota', 'soloUnTrozo']) assert(P[k + s] < P['normal' + s], k); assert.equal(P['callado' + s], 0); }
assert(P.aDestiempo < P.excelente - 1000);
console.log('Puntuación: OK');
