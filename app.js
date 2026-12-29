import { STEP, LEVELS, detect, gateFor, evaluate } from './score.js';
import { connect, newCode, CHARS, CODE_LEN } from './sync.js';
import { qrSvg } from './qr.js';
import { search, videoId, fromLink, lyricsFor, pickLyrics, setKey, ytKey } from './songs.js';

/* ---------- Utilidades ---------- */
const $ = id => document.getElementById(id), app = $('app'), dlg = $('dlg');
function h(tag, props, ...kids) { const [t, ...c] = tag.split('.'), e = document.createElement(t || 'div'); if (c.length) e.className = c.join(' '); for (const k in props) { const v = props[k]; k.includes('-') ? e.setAttribute(k, v) : e[k] = v; } e.append(...kids.flat().filter(x => x != null && x !== false)); return e; }
const btn = (cls, text, onclick, more) => h('button' + (cls ? '.' + cls : ''), { type: 'button', onclick, ...more }, text);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('kar.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('kar.' + k, JSON.stringify(v)); } catch {} };
let toastT; function toast(s, ms = 5000) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), ms); }
const fmt = n => n.toLocaleString('es-ES', { useGrouping: 'always' }), clock = s => s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '';
const COLORS = ['#ffc83d', '#ff8b6b', '#4fd6a0', '#6cc4ff', '#f59ad0', '#c4d94e', '#b9a4ff', '#f2efe6'];
const avatar = (p, big) => h('span.av' + (big ? '.big' : ''), { style: `background:${p.color}` }, [...p.name][0].toUpperCase());
const show = (cls, ...kids) => { app.className = cls; app.replaceChildren(...kids.flat().filter(Boolean)); scrollTo(0, 0); };
let lock; const awake = async () => { try { if (!lock || lock.released) lock = await navigator.wakeLock.request('screen'); } catch {} };

/* ---------- Reproductor de YouTube ---------- */
let ytReady;
const yt = () => ytReady ??= new Promise((ok, ko) => { if (window.YT?.Player) return ok(); window.onYouTubeIframeAPIReady = ok; const s = h('script', { src: 'https://www.youtube.com/iframe_api' }); s.onerror = () => { ytReady = null; ko(Error('No se ha podido cargar YouTube. Revisa la conexión o el bloqueador de anuncios.')); }; document.head.append(s); });
async function video(box, id, ev, autoplay) {
  await yt(); const slot = h('div'); box.replaceChildren(slot);
  const p = new YT.Player(slot, { videoId: id, width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, controls: 1, iv_load_policy: 3, cc_load_policy: 0, autoplay: autoplay ? 1 : 0, origin: location.origin }, events: {
    onReady: () => { if (autoplay) p.playVideo(); ev.ready?.(); }, onAutoplayBlocked: () => ev.blocked?.(),
    onStateChange: e => { if (e.data === 0) ev.end?.(); else ev.state?.(e.data === 1); }, onError: e => ev.error?.(e.data) } });
  return p;
}
const pos = p => p?.getCurrentTime ? { t: p.getCurrentTime() || 0, dur: p.getDuration?.() || 0, on: p.getPlayerState?.() === 1, ad: p.getPlayerState?.() === -1 && p.getCurrentTime() > 0.2 } : null; // durante un anuncio YouTube da estado -1 con el tiempo avanzando

/* ---------- Dibujo de la voz ---------- */
class Trail {
  constructor(canvas) { this.c = canvas; this.v = []; }
  push(...n) { this.v.push(...n); this.v.splice(0, this.v.length - 160); this.draw(); }
  draw() {
    const c = this.c, w = c.clientWidth, H = c.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w) return;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(H * r)) { c.width = Math.round(w * r); c.height = Math.round(H * r); }
    const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, H);
    const on = this.v.filter(Boolean).sort((a, b) => a - b), mid = on.length ? on[on.length >> 1] : 57; this.m = this.m == null ? mid : this.m + (mid - this.m) * 0.06;
    const y = m => H / 2 - Math.max(-11, Math.min(11, m - this.m)) * H / 24, lw = Math.max(4, H / 22);
    g.strokeStyle = '#1b3a4f'; g.lineWidth = 1; for (let i = -9; i <= 9; i += 3) { g.beginPath(); g.moveTo(0, H / 2 + i * H / 24); g.lineTo(w, H / 2 + i * H / 24); g.stroke(); }
    g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#ffc83d'; g.beginPath(); let prev = 0;
    this.v.forEach((m, i) => { const x = w - 12 - (this.v.length - 1 - i) * (w - 24) / 160; if (m) prev && Math.abs(m - prev) < 4 ? g.lineTo(x, y(m)) : (g.moveTo(x, y(m)), g.lineTo(x + .1, y(m))); prev = m; }); g.stroke();
    if (prev) { g.fillStyle = '#f6f1e4'; g.beginPath(); g.arc(w - 12, y(prev), lw, 0, 7); g.fill(); }
  }
}

/* ---------- Trozos comunes al móvil y la TV ---------- */
const NAMES = { afinacion: 'Afinación', ritmo: 'Ritmo', control: 'Control', energia: 'Energía' };
const bars = parts => Object.keys(NAMES).filter(k => k in parts).map(k => h('.bar', {}, h('span', {}, NAMES[k]), h('.meter', {}, h('i', { style: `transform:scaleX(${parts[k]})` })), h('b', {}, String(Math.round(parts[k] * 100)))));
const verdict = r => !r.enough ? 'Casi no se ha oído la voz' : r.points >= 8500 ? '¡Actuación de estrella!' : r.points >= 7000 ? '¡Menudo directo!' : r.points >= 5000 ? '¡Bien cantado!' : r.points >= 3000 ? 'Vas entrando en calor' : 'La próxima sale mejor';
function advice(r) {
  if (!r.enough) return 'Acerca el móvil a la boca y repite la prueba de micrófono.';
  if (r.participation < 0.6) return 'Has dejado mucha canción sin cantar: canta todas las frases para subir nota.';
  const [k, v] = Object.entries(r.parts).sort((a, b) => a[1] - b[1])[0]; if (v > 0.8) return 'Muy completo en todo. Difícil de superar.';
  return { afinacion: 'Para subir: escucha la melodía y ajusta el tono.', ritmo: 'Para subir: entra justo cuando aparece cada frase.', control: 'Para subir: mantén las notas largas sin que tiemblen.', energia: 'Para subir: canta con más fuerza y contraste.' }[k];
}
const ranking = list => h('ol.list', {}, list.map((p, i) => h('li.card.rank' + (i || !p.total ? '' : '.first'), {}, h('b', {}, i + 1 + '.º'), avatar(p), h('span.name', {}, p.name), h('b', {}, fmt(p.total)))));

/* ================= TV ================= */
function tv() {
  document.body.classList.add('istv'); document.title = 'JoeTube Karaoke · TV';
  let code = load('tvcode', null), link, last = null, player = null, trail = null, pts = null, song = 0, tick, host = null, hostAt = 0; if (!/^[A-Z]{5}$/.test(code || '')) save('tvcode', code = newCode());
  const send = m => link?.send({ from: 'tv', ...m }), hi = () => send({ k: 'hi', host, away: !!host && Date.now() - hostAt > 14000 }), logo = () => h('img', { src: 'icon.svg', alt: '', style: 'height:16vh' });
  const stop = () => { clearInterval(tick); try { player?.destroy(); } catch {} player = null; song = 0; };
  const url = location.origin + location.pathname.replace(/index\.html$/, '') + '#tv=' + code;
  // QR pequeño siempre a la vista para que se unan más móviles.
  const mini = h('.mini', { role: 'img', 'aria-label': 'Código QR para unirse a la partida', innerHTML: qrSvg(url) }); mini.append(h('b', {}, code)); mini.hidden = true; document.body.append(mini);
  function idle() {
    mini.hidden = true; const qr = h('.qr', { role: 'img', 'aria-label': 'Código QR para abrir la app en el móvil', innerHTML: qrSvg(url) }); qr.dataset.url = url;
    show('', h('.mid', {}, h('.pair', {}, h('div', {}, h('h2', {}, 'Escanea con la cámara del móvil'), qr), h('div', {}, h('p.soft', {}, 'O abre en el móvil'), h('p.url', {}, url.replace(/^https?:\/\/|\/?#.*$/g, '')), h('p.soft', {}, 'toca «Conectar la TV» y escribe'), h('.code', {}, code))), h('p.soft', {}, 'Esperando al móvil…')));
  }
  function draw(s) {
    mini.hidden = false;
    if (s.v !== 'sing') stop();
    if (s.v === 'wait') show('', h('.mid', {}, logo(), h('h1', {}, 'JoeTube Karaoke'), s.players.length ? h('.row', {}, s.players.map(p => avatar(p))) : null, h('p.soft', {}, s.players.length ? 'Preparando la partida' : 'TV conectada')));
    if (s.v === 'turn') show('', h('.mid', {}, h('p.soft', {}, `Ronda ${s.round} de ${s.rounds}`), avatar(s.p, true), h('h1', {}, `Le toca a ${s.p.name}`), h('p.soft', {}, s.song ? s.song.title : 'Eligiendo canción…'), s.rank.some(p => p.total) ? ranking(s.rank.slice(0, 5)) : null));
    if (s.v === 'result') show('', h('.mid', {}, h('.row', {}, avatar(s.p), h('h1', {}, verdict(s.r))), h('.pts.xl', { style: 'min-width:0' }, fmt(s.r.points)), bars(s.r.parts), h('p.soft', {}, advice(s.r))));
    if (s.v === 'final') show('', h('.mid', {}, h('h1', {}, s.title), ranking(s.rank.slice(0, 8))));
    if (s.v === 'sing') sing(s);
  }
  async function sing(s) {
    if (song === s.key) return; stop(); song = s.key; const box = h('.video'), cv = h('canvas'); pts = h('.pts', {}, '0'); trail = new Trail(cv);
    show('', h('.stage', {}, box), h('.foot', {}, h('.row', {}, avatar(s.p), h('h2', {}, s.p.name)), cv, pts));
    const post = () => { const q = pos(player); if (q) send({ k: 'pos', key: s.key, ...q }); };
    try {
      player = await video(box, s.song.id, { state: post, end: () => send({ k: 'end', key: s.key }), error: c => send({ k: 'err', key: s.key, c }), blocked: () => toast('Pulsa OK sobre el vídeo para que empiece', 9000) }, true);
      if (song !== s.key) { player.destroy(); return; } clearInterval(tick); tick = setInterval(post, 500);
    } catch (e) { toast(e.message, 9000); }
  }
  function onMsg(m) {
    if (m.from !== 'phone') return;
    // Solo un móvil dirige la partida (host); los demás se unen a ella.
    const fresh = m.k === 'claim' ? !host || Date.now() - hostAt > 14000 : m.k === 'state' && !host; if (fresh) { host = m.id; hostAt = Date.now(); hi(); }
    if (m.k === 'who') hi();
    if (m.k === 'state' && m.id === host) { hostAt = Date.now(); const j = JSON.stringify(m.s); if (j !== last) { last = j; draw(m.s); } }
    if (m.k === 'bye' && m.id === host) { host = last = null; stop(); idle(); hi(); }
    if (m.k === 'live' && trail && song && m.key === song) { trail.push(...m.n.slice(0, 40).map(x => x / 10)); pts.textContent = fmt(m.p); }
    if (m.k === 'cmd' && player && m.key === song) try { m.c === 'pause' ? player.pauseVideo() : player.playVideo(); } catch {}
  }
  // El QR sale al abrir la página. El navegador exige una pulsación para dejar sonar los vídeos: la pide este botón.
  const sound = btn('main.sound', 'Pulsa OK para activar el sonido', () => {});
  const unlock = () => { awake(); document.documentElement.requestFullscreen?.().catch(() => {}); sound.remove(); removeEventListener('click', unlock); removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Enter' || e.key === ' ') unlock(); };
  addEventListener('click', unlock); addEventListener('keydown', key); document.body.append(sound);
  awake(); yt().catch(() => {}); idle(); sound.focus();
  link = connect(code, onMsg, up => { if (up) hi(); else toast('Conectando…', 4000); }); setInterval(hi, 4000);
}

/* ================= Móvil ================= */
const blank = () => ({ v: 'home', players: [], rounds: 2, level: 'normal', r: 0, i: 0, seq: 1, results: [], song: null });
const stored = () => { const g = { ...blank(), ...load('game', {}) }; if (g.turn != null) { const n = g.players.length || 1; g.r = Math.floor(g.turn / n); g.i = g.turn % n; delete g.turn; } return g; };
let ME = load('id', null); if (!ME) save('id', ME = newCode() + newCode());
let G = stored(), cal = load('cal', null), link = null, tvSeen = 0, tvOn = false, leaving = false, onTv = null, lyr = null, cur = null;
// solo: sin TV. host: dirige la partida y manda en la TV. guest: unido a la partida de otro móvil.
let role = 'solo', hostId = null, hostAway = false, hostView = null, drawn = '', freeT;
const keep = () => { if (role !== 'guest') save('game', G); }, setCal = v => save('cal', cal = v), P = () => G.players[G.i] || G.players[0], round = () => G.r + 1, over = () => G.r >= G.rounds;
const mine = () => { const p = P(); return !!p && (role === 'solo' || p.dev === ME || (role === 'host' && !p.dev)); }, reset = () => Object.assign(G, { r: 0, i: 0, results: [], song: null, seq: G.seq + 1 });
const rank = () => G.players.map((p, i) => ({ ...p, total: G.results.filter(r => r.i === i).reduce((s, r) => s + r.points, 0) })).sort((a, b) => b.total - a.total);
let tvState = { v: 'wait', players: [] };
const send = m => link?.send({ from: 'phone', id: ME, ...m });
const push = () => { if (role === 'host' && !leaving) { const { players, rounds, level, r, i, seq, results, v } = G; send({ k: 'state', s: tvState, g: { players, rounds, level, r, i, seq, results, v } }); } };
/** Lo que debe verse en la TV. Un invitado se lo pide al móvil que dirige. */
const tell = s => { if (role === 'guest') { if (mine()) send({ k: 'perf', to: hostId, seq: G.seq, s }); return; } tvState = s; push(); };
function pair(code) {
  link?.close(); save('tv', code); link = null; tvSeen = 0; leaving = false; hostId = null; clearTimeout(freeT);
  if (role === 'guest') { cur?.stop(); role = 'solo'; G = stored(); home(); } role = 'solo'; setTv(false); if (!code) return;
  link = connect(code, onLink, up => { if (up) send({ k: 'who' }); });
}
function onLink(m) {
  if (leaving) return;
  if (m.from === 'tv') {
    tvSeen = Date.now();
    if (m.k === 'hi') {
      clearTimeout(freeT);
      if (m.host && m.host !== ME) { const away = hostAway !== m.away; hostId = m.host; hostAway = m.away; if (role !== 'guest') enter(); else if (away) guestDraw(); }
      else if (role === 'guest') { if (m.host === ME) lead(); else freeT = setTimeout(lead, 1500 + Math.random() * 1500); }
      else { role = 'host'; push(); }
    }
    if (!tvOn) setTv(true); onTv?.(m); return;
  }
  if (role === 'guest' && m.id === hostId) { if (m.k === 'state') { const song = m.g.seq === G.seq ? G.song : null; hostView = m.s; G = { ...G, ...m.g, song }; guestDraw(); } if (m.k === 'no' && m.dev === ME) toast(m.msg); }
  if (role === 'host' && m.to === ME) fromGuest(m);
}
/** Este móvil se une a una partida que ya dirige otro. Su partida propia, si la había, queda guardada. */
function enter() { cur?.stop(); role = 'guest'; G = { ...blank(), seq: -1 }; drawn = ''; hostView = null; if (dlg.open) dlg.close(); show('', h('.grow'), h('h1.center', {}, 'Entrando en la partida…'), h('.grow'), btn('plain', 'Salir de la partida', leave)); }
/** Este móvil pasa a dirigir la partida, porque el que lo hacía se ha ido. */
function lead() { if (role !== 'guest' || G.seq < 0) return; role = 'host'; hostId = null; send({ k: 'claim' }); keep(); toast('Ahora la partida se dirige desde este móvil'); if (cur) { push(); return; } ({ home, setup, final }[G.v] || turn)(); }
function leave() { leaving = true; send({ k: 'bye' }); setTimeout(() => pair(null), 200); if (dlg.open) dlg.close(); }
const exit = () => role === 'guest' ? leave() : home();
function guestDraw() {
  if (G.seq < 0) return; const my = ['turn', 'result'].includes(G.v) && mine(), k = my ? 'yo' + G.seq : JSON.stringify([G.v, G.seq, G.players, G.results.length, hostAway, hostView.v, hostView.song?.title, hostView.r?.points]);
  if (k === drawn) return; drawn = k; cur?.stop(); if (my) { navigator.vibrate?.(200); turn(); } else if (G.v === 'final') final(); else watch();
}
function addPlayer(name, dev) {
  const n = String(name ?? '').trim().slice(0, 16); if (!n) return 'Escribe un nombre.'; if (G.players.length >= 12) return 'Caben 12 jugadores como máximo.';
  if (G.players.some(p => p.name.toLowerCase() === n.toLowerCase())) return 'Ya hay alguien con ese nombre.';
  G.players.push({ name: n, dev, color: COLORS.find(c => !G.players.some(p => p.color === c)) || COLORS[G.players.length % 8] }); keep(); return '';
}
function fromGuest(m) {
  if (m.k === 'addp') {
    const e = addPlayer(m.name, m.id); if (e) return send({ k: 'no', dev: m.id, msg: e }); toast(`${G.players.at(-1).name} se une a la partida`);
    if (G.v === 'setup') return setup(); if (tvState.rank) tvState = { ...tvState, rank: rank() }; if (tvState.players) tvState = { ...tvState, players: G.players }; push(); if (G.v === 'turn' && !mine()) watch(); return;
  }
  if (P()?.dev !== m.id || m.seq !== G.seq || G.v !== 'turn') return; // solo quien tiene el turno
  if (m.k === 'perf' && ['turn', 'sing', 'result'].includes(m.s?.v)) { tell(m.s); watch(); }
  if (m.k === 'done') advance(Math.max(0, Math.min(10000, +m.points || 0)), String(m.title || '').slice(0, 200));
}
function advance(points, title) {
  if (role === 'guest') { const q = G.seq; send({ k: 'done', to: hostId, seq: q, points, title }); setTimeout(() => { if (role === 'guest' && G.seq === q) toast('El móvil que dirige la partida no responde. Inténtalo otra vez.'); }, 5000); return; }
  G.results.push({ i: G.i, points, title }); G.song = null; G.seq++; if (++G.i >= G.players.length) { G.i = 0; G.r++; } turn();
}
/** Pantalla de espera: canta otro móvil, o aún no ha empezado la partida. */
function watch() {
  const guest = role === 'guest', s = guest ? hostView : tvState, on = G.v === 'turn' || G.v === 'result', p = P(), old = $('who'), inp = h('input', { id: 'who', value: old?.value || '', placeholder: 'Tu nombre', maxLength: 16, autocomplete: 'off', 'aria-label': 'Tu nombre' }), foc = old && document.activeElement === old, me = G.players.some(x => x.dev === ME);
  awake(); const doing = s.v === 'sing' ? 'Está en el escenario' : s.v === 'result' ? `Ha sacado ${fmt(s.r.points)} puntos` : s.song ? 'Va a cantar: ' + s.song.title : 'Está eligiendo canción';
  show('', on ? h('.row', {}, avatar(p), h('div.grow', {}, h('p.soft', {}, `Ronda ${round()} de ${G.rounds}`), h('h1', { style: 'font-size:27px' }, `Le toca a ${p.name}`), h('p.soft', {}, doing))) : h('h1', {}, me ? '¡Estás dentro!' : 'Únete a la partida'),
    guest && hostAway ? h('.card', { style: 'display:flex;flex-direction:column;gap:12px' }, h('p', {}, 'El móvil que dirige la partida no responde.'), btn('', 'Dirigirla desde aquí', lead)) : null,
    guest ? h('form.row', { onsubmit: e => { e.preventDefault(); if (!inp.value.trim()) return inp.focus(); send({ k: 'addp', to: hostId, name: inp.value }); inp.value = ''; inp.blur(); } }, inp, h('button', { type: 'submit' }, me ? 'Añadir otro' : 'Unirme')) : null,
    G.players.length ? ranking(rank()) : null, h('.grow'), guest ? h('p.soft', {}, me ? 'Cuando te toque, elegirás canción y cantarás con este móvil.' : 'Pon tu nombre para cantar con este móvil.') : null,
    guest ? null : [btn('', 'Cantar con este móvil', () => { p.dev = ME; keep(); turn(); }), btn('plain', 'Saltar turno', () => advance(0, ''))], btn('plain', guest ? 'Salir de la partida' : 'Salir', exit));
  if (foc) $('who').focus();
}
function setTv(v) { const was = tvOn; tvOn = v; document.querySelectorAll('.tv').forEach(b => b.replaceWith(tvBtn())); if (v && !was) { toast('TV conectada'); if (dlg.open && dlg.dataset.k === 'tv') dlg.close(); } if (!v && was && link) toast('Se ha perdido la conexión con la TV'); }
setInterval(() => { if (tvOn && Date.now() - tvSeen > 12000) setTv(false); }, 2000);
const tvBtn = () => btn('tv', '', tvDialog, { innerHTML: `<span class="dot${tvOn ? ' on' : ''}"></span><span>${tvOn ? 'TV conectada' : 'Conectar la TV'}</span>` });
function openDlg(k, ...kids) { dlg.dataset.k = k; dlg.replaceChildren(h('div', {}, ...kids, btn('plain', 'Cerrar', () => dlg.close()))); if (!dlg.open) dlg.showModal(); }
function tvDialog() {
  if (tvOn) return openDlg('tv', h('h2', {}, 'TV conectada'), h('p.soft', {}, 'El vídeo y el sonido salen por la TV. El móvil hace de micrófono. Para que se unan más móviles, escanead el código QR de la esquina de la TV.'), btn('', 'Desconectar', leave));
  const inp = h('input.codein', { maxLength: CODE_LEN, autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': 'Código de la TV', placeholder: '·····' });
  const go = btn('main', 'Conectar', () => { const c = inp.value.toUpperCase().trim(); if (c.length !== CODE_LEN || [...c].some(x => !CHARS.includes(x))) return toast('El código son las 5 letras que salen en la TV.'); pair(c); go.textContent = 'Buscando la TV…'; setTimeout(() => { if (!tvOn && go.isConnected) { go.textContent = 'Conectar'; toast('No encuentro esa TV. Comprueba el código y que la página siga abierta.'); } }, 8000); });
  openDlg('tv', h('h2', {}, 'Conectar la TV'), h('p', {}, '1. Abre el navegador de la TV (o de un ordenador conectado a ella) en:'), h('.card', { style: 'overflow-wrap:anywhere;font-weight:700' }, (location.host + location.pathname).replace(/index\.html$/, '') + '?tv'), h('p', {}, '2. Escanea el QR que aparece, o escribe aquí el código:'), inp, go,
    h('p.soft', {}, '¿Tu TV no tiene navegador? Duplica la pantalla del móvil (AirPlay o Enviar pantalla), no conectes nada aquí y gira el móvil al cantar.'));
}

function home() {
  G.v = 'home'; keep(); tell({ v: 'wait', players: [] });
  show('', h('.grow'), h('.center', { style: 'display:flex;flex-direction:column;gap:14px' }, h('img', { src: 'icon.svg', alt: '', width: 132, height: 132 }), h('h1', {}, 'JoeTube Karaoke'), h('p.soft', {}, 'Elegid canción, cantad por turnos y que decida el micrófono.')), h('.grow'),
    G.players.length && !over() && G.results.length ? btn('main', 'Seguir la partida', turn) : null, btn(G.players.length && !over() && G.results.length ? '' : 'main', 'Nueva partida', () => { reset(); setCal(null); setup(); }), tvBtn(), btn('plain', 'Ajustes', settings));
}
async function settings() {
  const k = h('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Clave de YouTube', placeholder: 'Clave de YouTube Data API v3' }), has = await ytKey();
  openDlg('set', h('h2', {}, 'Búsqueda de canciones'), h('p.soft', {}, has ? 'La búsqueda ya tiene clave de YouTube. Puedes cambiarla aquí.' : 'Para buscar por nombre hace falta la clave de YouTube. Si inicias sesión en JoeTube Music en este mismo navegador, se usa la suya automáticamente.'), k, btn('main', 'Guardar', () => { if (!k.value.trim()) return toast('Pega primero la clave.'); setKey(k.value.trim()); dlg.close(); toast('Clave guardada en este móvil'); }));
}
function setup() {
  G.v = 'setup'; keep(); tell({ v: 'wait', players: G.players });
  const old = $('newp'), foc = old && document.activeElement === old, inp = h('input', { id: 'newp', value: old?.value || '', placeholder: 'Nombre del jugador', maxLength: 16, autocomplete: 'off', enterKeyHint: 'done', 'aria-label': 'Nombre del jugador' });
  const add = () => { const n = inp.value.trim(); if (!n) return inp.focus(); const e = addPlayer(n, ME); if (e) return toast(e); inp.value = ''; setup(); app.querySelector('input').focus(); };
  const seg = (label, opts, val, set) => h('div', {}, h('h2', { style: 'margin-bottom:8px' }, label), h('.seg', { role: 'group', 'aria-label': label }, opts.map(([v, t]) => btn('', t, () => { set(v); setup(); }, { 'aria-pressed': String(v === val) }))));
  show('', h('h1', {}, '¿Quién canta?'), h('form.row', { onsubmit: e => { e.preventDefault(); add(); } }, inp, h('button', { type: 'submit' }, 'Añadir')),
    h('ul.list', {}, G.players.map((p, i) => h('li.card.row', { style: 'padding:6px 6px 6px 12px' }, avatar(p), h('span.name', {}, p.name), btn('x', '✕', () => { G.players.splice(i, 1); setup(); }, { 'aria-label': 'Quitar a ' + p.name })))),
    seg('Canciones por jugador', [1, 2, 3, 4, 5].map(n => [n, String(n)]), G.rounds, v => G.rounds = v), seg('Jurado', Object.entries(LEVELS).map(([k, v]) => [k, v[0]]), G.level, v => G.level = v), h('.grow'), tvBtn(),
    btn('main', 'Empezar', () => { if (inp.value.trim()) return add(); turn(); }, { disabled: !G.players.length }), btn('plain', 'Volver', home));
  if (foc) $('newp').focus();
}
const turnInfo = song => ({ v: 'turn', p: P(), round: round(), rounds: G.rounds, song: song ? { title: song.title } : null, rank: rank() });
function turn() {
  if (over()) return final(); G.v = 'turn'; keep(); awake(); if (!mine()) { tell(turnInfo()); return watch(); } if (G.song) return ready(); tell(turnInfo());
  const inp = h('input', { type: 'search', placeholder: 'Canción o artista', value: '', enterKeyHint: 'search', autocomplete: 'off', 'aria-label': 'Buscar canción o pegar enlace de YouTube' }), out = h('div', { 'aria-live': 'polite' });
  let n = 0;
  const go = async e => {
    e.preventDefault(); const q = inp.value.trim(), me = ++n; if (!q) return inp.focus(); inp.blur(); out.replaceChildren(h('p.soft', {}, 'Buscando…'));
    try {
      const id = videoId(q); if (id) { const s = await fromLink(id); if (me === n) choose(s, ''); return; }
      const list = await search(q); if (me !== n) return;
      out.replaceChildren(list.length ? h('ul.list', {}, list.map(s => h('li', {}, btn('song', '', () => choose(s, q))))) : h('p.soft', {}, `No hay karaokes de «${q}». Prueba con título y artista.`));
      out.querySelectorAll('.song').forEach((b, i) => b.append(h('img', { src: `https://i.ytimg.com/vi/${list[i].id}/mqdefault.jpg`, alt: '', loading: 'lazy' }), h('span', {}, list[i].title, h('small', {}, [clock(list[i].dur), list[i].by].filter(Boolean).join(' · ')))));
    } catch (x) {
      if (me !== n) return;
      out.replaceChildren(x.code === 'nokey' ? h('.card', { style: 'display:flex;flex-direction:column;gap:12px' }, h('p', {}, 'La búsqueda dentro de la app necesita la clave de YouTube.'), btn('', 'Poner la clave', settings), h('p.soft', {}, h('a', { href: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q + ' karaoke'), target: '_blank', rel: 'noopener' }, 'Buscar en YouTube'), ' y pega aquí arriba el enlace del vídeo.')) : h('p', { role: 'alert' }, x.message));
    }
  };
  show('', h('.row', {}, avatar(P()), h('div.grow', {}, h('p.soft', {}, `Ronda ${round()} de ${G.rounds}`), h('h1', { style: 'font-size:27px' }, `${P().name}, ¿qué cantas?`))), h('form.row', { onsubmit: go }, inp, h('button', { type: 'submit' }, 'Buscar')), out, h('.grow'), tvBtn(),
    h('.row', {}, btn('plain.grow', 'Saltar turno', () => advance(0, '')), btn('plain.grow', 'Salir', exit)));
}
function choose(s, q) { G.song = { ...s, q }; lyr = null; turn(); }
function ready() {
  const s = G.song; tell(turnInfo(s)); if (!lyr || lyr.id !== s.id) { const o = lyr = { id: s.id, list: [] }; lyricsFor(s, s.q).then(l => o.list = l); }
  show('', h('.row', {}, avatar(P()), h('h1.grow', { style: 'font-size:27px' }, `Escenario listo, ${P().name}`)), h('.card.song', {}, h('img', { src: `https://i.ytimg.com/vi/${s.id}/mqdefault.jpg`, alt: '' }), h('span', {}, s.title, h('small', {}, s.by))),
    h('p', {}, tvOn ? 'Sujeta el móvil como un micrófono, a un palmo de la boca. La letra sale en la TV.' : 'Sin TV, el vídeo sale en este móvil. Canta cerca de él, o usa auriculares para que la música no se cuele.'), h('.grow'), tvBtn(),
    cal ? [btn('main', 'Cantar', sing), btn('', 'Repetir prueba de micrófono', calibrate)] : btn('main', 'Probar el micrófono', calibrate), btn('plain', 'Elegir otra canción', () => { G.song = null; turn(); }));
}

/* ---------- Micrófono ---------- */
let ac, mic = null;
async function openMic() {
  closeMic(); if (!navigator.mediaDevices?.getUserMedia) throw Error('Este navegador no deja usar el micrófono. Abre la app con https en Safari, Chrome o Brave.');
  ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume();
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !tvOn, noiseSuppression: false, autoGainControl: false } }); }
  catch (e) { throw Error(e.name === 'NotAllowedError' ? 'Sin permiso para el micrófono no puedo puntuar. Actívalo en los ajustes del navegador para esta página.' : 'No se ha podido abrir el micrófono. Cierra otras apps que lo estén usando.'); }
  await ac.resume(); const src = ac.createMediaStreamSource(stream), an = ac.createAnalyser(), mute = ac.createGain(); an.fftSize = 4096; mute.gain.value = 0;
  src.connect(an); an.connect(mute); mute.connect(ac.destination); // sin salida, algunos navegadores dejan de procesar el audio
  const buf = new Float32Array(4096);
  mic = { stream, src, mute, read() { an.getFloatTimeDomainData(buf); return detect(buf, ac.sampleRate); } }; return mic;
}
function closeMic() { mic?.stream.getTracks().forEach(t => t.stop()); mic?.src.disconnect(); mic?.mute.disconnect(); mic = null; }
const mid = a => a.sort((x, y) => x - y)[a.length >> 1];
async function calibrate() {
  try { await openMic(); } catch (e) { return toast(e.message, 9000); }
  const title = h('h1'), sub = h('p.soft'), bar = h('i'); let stop = false;
  show('center', h('.grow'), title, sub, h('.meter', {}, bar), h('.grow'), btn('plain', 'Cancelar', () => { stop = true; closeMic(); ready(); }));
  const listen = async (t, s, ms) => { title.textContent = t; sub.textContent = s; const v = []; for (const end = Date.now() + ms; Date.now() < end && !stop;) { await new Promise(r => setTimeout(r, 50)); if (!mic) break; const { db } = mic.read(); v.push(db); bar.style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 70) / 60))})`; } return v; };
  const a = (await listen('Silencio…', 'Mido el ruido de la sala', 2000)).slice(8); if (stop) return;
  const v = await listen('¡Canta algo!', 'Un «laaa» fuerte, como en el escenario', 3500); if (stop) return; closeMic();
  const amb = mid(a), voice = v.sort((x, y) => x - y)[Math.floor(v.length * 0.7)];
  console.info('Micrófono: sala', amb?.toFixed(1), 'voz', voice?.toFixed(1), 'lecturas', a.length, v.length, 'ceros', v.filter(x => x <= -99).length);
  if (!(voice - amb > 10)) { ready(); return toast('No te he oído lo bastante. Acércate más y repite la prueba.', 7000); }
  setCal({ a: amb, v: voice }); toast('¡Te oigo perfectamente!'); ready();
}

/* ---------- Actuación ---------- */
async function sing() {
  if (cur) return; const remote = tvOn, s = G.song, key = Date.now(), me = cur = { frames: [], done: false }; let clk = { t: 0, on: false, at: 0 }, dur = s.dur || 0, player = null, best = 0, out = [], timer, slow, n = 0;
  me.stop = () => { me.done = true; cur = null; }; try { await openMic(); } catch (e) { cur = null; return toast(e.message, 9000); } if (me.done) return closeMic(); awake();
  const box = remote ? null : h('.video'), cv = h('canvas', { style: `height:${remote ? 220 : 110}px` }), pts = h('.pts', {}, '0'), hint = h('p.soft.hint', {}, remote ? 'Cargando el vídeo en la TV…' : 'Si no empieza solo, toca el vídeo.'), trail = new Trail(cv);
  const pause = btn('grow', 'Pausa', () => { const c = clk.on ? 'pause' : 'play'; remote ? send({ k: 'cmd', key, c }) : c === 'pause' ? player?.pauseVideo() : player?.playVideo(); });
  show('sing' + (remote ? '' : ' local'), box, h('.row.head', {}, avatar(P()), h('span.name', {}, P().name), pts), cv, h('.row.btns', {}, pause, btn('stop.grow', 'Terminar', () => finish())), hint, remote ? h('.grow') : null);
  const time = () => clk.on ? clk.t + Math.min(3, (Date.now() - clk.at) / 1000) : clk.t;
  const setClk = q => { clk = { t: q.t, on: q.on, at: Date.now() }; if (q.dur) dur = q.dur; pause.textContent = q.ad ? 'Anuncio…' : q.on ? 'Pausa' : 'Seguir'; pause.disabled = !!q.ad;
    if (q.ad) { clearTimeout(slow); hint.textContent = 'YouTube está poniendo un anuncio. La canción empieza después y ahora no puntúa.'; } if (q.on) { clearTimeout(slow); hint.textContent = remote ? '¡A cantar! Mira la letra en la TV.' : ''; } };
  const clean = () => { me.done = true; clearInterval(timer); clearTimeout(slow); onTv = null; document.removeEventListener('visibilitychange', hide); closeMic(); try { player?.destroy(); } catch {} cur = null; };
  me.stop = clean; const fail = c => { if (me.done) return; clean(); G.song = null; turn(); toast(c === 101 || c === 150 || c === 153 ? 'Ese vídeo no deja reproducirse fuera de YouTube. Elige otra versión.' : 'Ese vídeo no funciona. Elige otra versión.', 8000); };
  const finish = () => { if (me.done) return; clean(); result(evaluate(me.frames, { cal, lyrics: pickLyrics(lyr?.id === s.id ? lyr.list : [], dur), dur, level: G.level }), s); };
  const hide = () => { if (document.hidden) { remote ? send({ k: 'cmd', key, c: 'pause' }) : player?.pauseVideo(); } else { ac?.resume(); awake(); } }; document.addEventListener('visibilitychange', hide);
  if (remote) { onTv = m => { if (m.key !== key) return; if (m.k === 'pos') setClk(m); if (m.k === 'end') finish(); if (m.k === 'err') fail(m.c); }; tell({ v: 'sing', key, p: P(), song: { id: s.id, title: s.title } }); slow = setTimeout(() => hint.textContent = 'La TV tarda en empezar. Pulsa OK sobre el vídeo con el mando de la TV.', 9000); }
  else video(box, s.id, { state: () => { const q = pos(player); if (q) setClk(q); }, end: finish, error: fail, blocked: () => hint.textContent = 'Toca el vídeo para empezar.' }, true).then(p => me.done ? p.destroy() : player = p, e => { if (!me.done) { clean(); ready(); toast(e.message, 8000); } });
  let gate = gateFor([], cal), l3 = [0, 0, 0];
  timer = setInterval(() => {
    if (!mic) return; n++; if (!remote && n % 10 === 0) { const q = pos(player); if (q) setClk(q); }
    const f = mic.read(); l3 = [l3[1], l3[2], f.midi != null && f.db > gate ? f.midi : 0]; const voice = mid([...l3]); // mediana: quita saltos sueltos entre notas
    trail.push(voice); out.push(Math.round(voice * 10));
    if (clk.on) me.frames.push({ t: time(), db: f.db, midi: f.midi });
    if (n % 40 === 0 && me.frames.length > 200) { gate = gateFor(me.frames, cal); const r = evaluate(me.frames, { cal, dur: me.frames.length * STEP, level: G.level }); best = Math.max(best, Math.round(r.points * Math.min(1, time() / (dur || 210)) / 10) * 10); pts.textContent = fmt(best); }
    if (remote && out.length >= 6) { send({ k: 'live', key, n: out, p: best }); out = []; }
  }, STEP * 1000);
}
function result(r, s) {
  if (role !== 'guest') G.v = 'result'; const p = P(), next = () => advance(r.points, s.title);
  tell({ v: 'result', p, r: { points: r.points, parts: r.parts, enough: r.enough, participation: r.participation } });
  show('', h('.grow'), h('.center', { style: 'display:flex;flex-direction:column;gap:12px' }, avatar(p, true), h('h1', {}, verdict(r)), h('.pts.xl', {}, fmt(r.points)), h('p.soft', {}, advice(r))), r.enough ? h('.card.list', {}, bars(r.parts)) : null,
    r.enough && !('ritmo' in r.parts) ? h('p.soft.center', {}, 'No hay letra sincronizada de esta canción: el ritmo no puntúa.') : null, h('.grow'), btn('main', G.r + 1 >= G.rounds && G.i + 1 >= G.players.length ? 'Ver al ganador' : 'Siguiente cantante', next), btn('plain', 'Repetir la actuación', () => { G.v = 'turn'; ready(); }));
}
function final() {
  const l = rank(), tie = l.length > 1 && l[0].total === l[1].total, title = !l[0].total ? 'Fin de la partida' : tie ? '¡Empate en lo más alto!' : `¡Gana ${l[0].name}!`; G.v = 'final'; keep(); tell({ v: 'final', title, rank: l });
  const top = G.results.filter(r => r.points).sort((a, b) => b.points - a.points)[0];
  show('', h('h1.center', { style: 'margin-top:20px' }, title), ranking(l), top ? h('.card', {}, h('p.soft', {}, 'Mejor actuación'), h('p', {}, `${G.players[top.i].name}, ${fmt(top.points)} puntos`), h('p.soft', {}, top.title)) : null, h('.grow'), role === 'guest' ? btn('plain', 'Salir de la partida', leave) : [btn('main', 'Revancha', () => { reset(); turn(); }), btn('', 'Cambiar jugadores', () => { reset(); setup(); }), btn('plain', 'Inicio', home)]);
}

if (new URLSearchParams(location.search).has('tv')) tv();
else {
  // El QR de la TV abre la app con #tv=CÓDIGO y la conecta sin escribir nada.
  const scanned = () => { const m = /^#tv=([A-Z]{5})$/.exec(location.hash); if (m) history.replaceState(null, '', location.pathname); return m?.[1]; };
  const c = scanned() || load('tv', null); if (/^[A-Z]{5}$/.test(c || '')) pair(c); addEventListener('hashchange', () => { const n = scanned(); if (n) pair(n); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; link?.wake(); if (role !== 'solo') { awake(); send({ k: 'who' }); } });
  G.players.length && G.v === 'setup' ? setup() : G.v === 'final' && over() ? final() : home();
}
