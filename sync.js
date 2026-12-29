// Canal móvil ↔ TV: mensajes efímeros de Supabase Realtime. No se guarda nada en la base de datos.
const KEY = 'sb_publishable_u9Ao1KmgGAwZ0LFILCWEmA_4lbcfjbM', URL_ = 'wss://obyvvrgilyxduldhcvob.supabase.co/realtime/v1/websocket?vsn=1.0.0&apikey=' + KEY;
export const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', CODE_LEN = 5;
export const newCode = () => [...crypto.getRandomValues(new Uint32Array(CODE_LEN))].map(n => CHARS[n % CHARS.length]).join('');
export function connect(code, onMsg, onState = () => {}) {
  const topic = 'realtime:joe-karaoke-' + code; let ws, beat, retry, n = 1, up = false, closed = false, wait = 1000;
  const raw = (topic, event, payload) => ws?.readyState === 1 && ws.send(JSON.stringify({ topic, event, payload, ref: String(++n), join_ref: '1' }));
  const set = v => { if (up !== v) { up = v; onState(v); } };
  function open() {
    if (closed) return;
    const me = ws = new WebSocket(URL_);
    me.onopen = () => {
      me.send(JSON.stringify({ topic, event: 'phx_join', ref: '1', join_ref: '1', payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false } } }));
      clearInterval(beat); beat = setInterval(() => raw('phoenix', 'heartbeat', {}), 25000);
    };
    me.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.topic !== topic) return;
      if (m.event === 'phx_reply' && m.ref === '1') { if (m.payload.status === 'ok') { wait = 1000; set(true); } else me.close(); }
      if (m.event === 'phx_error' || m.event === 'phx_close') me.close();
      if (m.event === 'broadcast' && m.payload?.payload) onMsg(m.payload.payload);
    };
    me.onclose = () => { if (me !== ws) return; clearInterval(beat); set(false); clearTimeout(retry); if (!closed) retry = setTimeout(open, wait = Math.min(wait * 1.6, 15000)); };
  }
  open();
  return { send: payload => up && raw(topic, 'broadcast', { type: 'broadcast', event: 'm', payload }), close() { closed = true; clearTimeout(retry); clearInterval(beat); ws?.close(); }, wake() { if (!closed && ws?.readyState > 1) { clearTimeout(retry); open(); } } };
}
