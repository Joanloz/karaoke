// Búsqueda de canciones en YouTube y de letras sincronizadas (solo los tiempos) en LRCLIB.
import { parseLrc } from './score.js';
const SRV = 'https://obyvvrgilyxduldhcvob.supabase.co', PUB = 'sb_publishable_u9Ao1KmgGAwZ0LFILCWEmA_4lbcfjbM';
const get = (store, k) => { try { return JSON.parse(store.getItem(k)); } catch { return null; } };
let key = null;
/** Clave propia o, si en este navegador hay sesión de JoeTube Music, la compartida de esa cuenta. */
export async function ytKey() {
  if (key) return key;
  const own = get(localStorage, 'kar.key') || get(localStorage, 'mt.key'); if (own) return key = own;
  const auth = get(localStorage, 'mt.auth') || get(sessionStorage, 'mt.auth'); if (!auth?.token) return null;
  try {
    const r = await fetch(SRV + '/rest/v1/rpc/mt_state_get', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: PUB }, body: JSON.stringify({ p_token: auth.token }) });
    return r.ok ? key = (await r.json()).youtube_key || null : null;
  } catch { return null; }
}
export function setKey(v) { key = v || null; v ? localStorage.setItem('kar.key', JSON.stringify(v)) : localStorage.removeItem('kar.key'); }
async function api(path, params, k) {
  let r; try { r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`, { headers: { 'X-Goog-Api-Key': k } }); } catch { throw Error('No hay conexión. Revisa la red y vuelve a buscar.'); }
  const d = await r.json().catch(() => ({})); if (r.ok) return d;
  const why = JSON.stringify(d.error || {});
  if (/quota|rateLimit/i.test(why)) throw Error('Se han agotado las búsquedas gratuitas de hoy. Puedes pegar el enlace de un vídeo.');
  if (/API_KEY_INVALID|keyInvalid/.test(why)) throw Error('Google no reconoce la clave de YouTube. Cámbiala en Ajustes.');
  if (/REFERRER/i.test(why)) throw Error(`La clave de YouTube no admite esta página. Añade ${location.origin}/* a sus sitios permitidos.`);
  throw Error('YouTube ha rechazado la búsqueda: ' + (d.error?.message || r.status));
}
const decode = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;
const secs = s => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s || ''); return m ? (m[1] || 0) * 3600 + (m[2] || 0) * 60 + +(m[3] || 0) : 0; };
export async function search(q) {
  const k = await ytKey(); if (!k) throw Object.assign(Error('nokey'), { code: 'nokey' });
  const d = await api('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: 20, q: /karaoke/i.test(q) ? q : q + ' karaoke', regionCode: 'ES', relevanceLanguage: 'es' }, k);
  const list = d.items.filter(v => v.id.videoId).map(v => ({ id: v.id.videoId, title: decode(v.snippet.title), by: decode(v.snippet.channelTitle), dur: 0 }));
  if (list.length) try { const t = await api('videos', { part: 'contentDetails', id: list.map(v => v.id).join() }, k), by = new Map(t.items.map(v => [v.id, secs(v.contentDetails.duration)])); list.forEach(v => v.dur = by.get(v.id) || 0); } catch {}
  return list.filter(v => !v.dur || (v.dur > 60 && v.dur < 720)); // fuera cortos y recopilaciones
}
export const videoId = s => /^[\w-]{11}$/.test(s = s.trim()) && /[\d_A-Z-]/.test(s) ? s : /(?:youtu\.be\/|[?&]v=|\/(?:embed|shorts|live)\/)([\w-]{11})/.exec(s)?.[1] || null;
export async function fromLink(id) {
  let r; try { r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id)); } catch { throw Error('No hay conexión con YouTube.'); }
  if (!r.ok) throw Error('Ese vídeo no existe o no deja reproducirse fuera de YouTube.');
  const d = await r.json(); return { id, title: d.title, by: d.author_name || '', dur: 0 };
}

const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const cleanTitle = s => s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/(in the style of|al estilo de|made famous by|popularizado por)/gi, ' ').replace(/\b(karaoke|version|versión|instrumental|lyrics?|letra|con|official|oficial|hd|4k|video|vídeo|no guide|melody)\b/gi, ' ').replace(/[|•"“”]+|\s-\s|-\s*$/g, ' ').replace(/\s+/g, ' ').trim();
/** Letras candidatas, cada una con su duración; se elige al final con la duración real del vídeo. */
export async function lyricsFor(song, query = '') {
  const tries = [...new Set([cleanTitle(song.title), cleanTitle(query)])].filter(x => x.length > 2), words = new Set(norm(song.title + ' ' + query).split(' '));
  for (const q of tries) try {
    const r = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(q)); if (!r.ok) continue;
    const out = (await r.json()).filter(x => x.syncedLyrics && !x.instrumental && cleanTitle(x.trackName).split(' ').every(w => !norm(w) || norm(w).split(' ').every(z => words.has(z)))).map(x => ({ dur: x.duration, lines: parseLrc(x.syncedLyrics) }));
    if (out.length) return out;
  } catch {}
  return [];
}
export function pickLyrics(list, dur) {
  const b = [...list].sort((a, b) => Math.abs(a.dur - dur) - Math.abs(b.dur - dur))[0];
  return b && Math.abs(b.dur - dur) <= 25 ? b.lines : null;
}
