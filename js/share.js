// 부모님께 보낼 코드: 일정을 글자열 하나로 묶고 푼다. DOM을 쓰지 않으므로 node에서도 돌릴 수 있다.
// 코드 = 방식 한 글자('z' 압축, 'j' 압축 없음) + base64url(JSON)
import { ymd, addDays, KIND_NAME } from './logic.js';

const KEEP_DAYS = 14;   // 이보다 오래 지난 항목은 코드에 넣지 않는다

// 코드에 넣을 자료. 메모는 넣지 않는다.
export function shareState(state, now) {
  const from = addDays(ymd(now), -KEEP_DAYS);
  const st = state.settings, sem = String(st.semester);
  const tt = state.timetable[sem] || [];
  const overrides = {};
  for (const d of Object.keys(state.overrides)) if (d >= from) overrides[d] = state.overrides[d];
  const events = state.events.filter(e => e.repeat || e.date >= from)
    .map(({ title, kind, repeat, date, start, end, place }) => ({ title, kind, repeat, date, start, end, place }));
  const tasks = state.tasks.filter(t => t.due >= from)
    .map(({ title, kind, subjectId, due, duePeriod, done }) => ({ title, kind, subjectId, due, duePeriod, done }));
  const school = state.school.filter(e => e.date >= from).map(({ date, name }) => ({ date, name }));
  const used = new Set([...tt.flat(), ...Object.values(overrides).flatMap(o => Object.values(o).map(x => x.subjectId)), ...tasks.map(t => t.subjectId)]);
  const subjects = state.subjects.filter(s => used.has(s.id)).map(({ id, name, short, room }) => ({ id, name, short, room }));
  return {
    v: 1, name: (st.shareName || '').trim(), at: now.getTime(),
    settings: { semester: st.semester, periods: st.periods, lunchAfter: st.lunchAfter, periodsPerDay: st.periodsPerDay },
    subjects, timetable: { [sem]: tt }, overrides, events, tasks, school,
  };
}

const toB64 = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64 = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const pipe = (bytes, t) => new Response(new Blob([bytes]).stream().pipeThrough(t)).arrayBuffer().then(b => new Uint8Array(b));

export async function encodeShare(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream !== 'undefined') {
    try { return 'z' + toB64(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch (e) { /* 압축하지 못하면 그대로 */ }
  }
  return 'j' + toB64(bytes);
}

// 풀지 못하거나 모양이 다르면 null
export async function decodeShare(code) {
  try {
    const c = String(code || '').replace(/\s+/g, ''), body = c.slice(1);
    if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
    let bytes = fromB64(body);
    if (c[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    else if (c[0] !== 'j') return null;
    return checkShare(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch (e) { return null; }
}

/* ---------- 실시간 공유: 짧은 코드 + 작은 서버 ---------- */
const LOCAL = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);
export const SHARE_API = LOCAL ? 'http://localhost:8787' : 'https://todaysblackboard.duckdns.org';

// 짧은 코드: 헷갈리는 0 1 I O를 뺀 8글자. 소문자·띄어쓰기·하이픈은 봐준다. 짧은 코드가 아니면 null
export function normShort(s) {
  const c = String(s || '').replace(/[\s-]+/g, '').toUpperCase();
  return /^[2-9A-HJ-NP-Z]{8}$/.test(c) ? c : null;
}
// 읽기 쉽게 4글자씩 띄운다
export const showShort = c => c.slice(0, 4) + ' ' + c.slice(4);
// 붙여 넣은 글에서 코드만 꺼낸다(링크면 #p= 뒤)
export function pickCode(s) {
  let c = String(s || '').trim();
  const i = c.indexOf('#p='); if (i >= 0) c = c.slice(i + 3);
  return c;
}

// 서버 부르기. 인터넷이 안 되면 { status: 0 }
async function api(method, path, { data, key } = {}) {
  const headers = {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers.Authorization = 'Bearer ' + key;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000);
  try {
    const res = await fetch(SHARE_API + path, { method, headers, body: data === undefined ? undefined : JSON.stringify({ data }), cache: 'no-store', signal: ac.signal });
    let body = null;
    try { body = res.status === 204 ? null : await res.json(); } catch (e) { /* 본문 없음 */ }
    return { status: res.status, body };
  } catch (e) { return { status: 0, body: null }; } finally { clearTimeout(t); }
}
export const liveCreate = data => api('POST', '/api/share', { data });
export const livePut = (code, key, data) => api('PUT', '/api/share/' + code, { data, key });
export const liveDelete = (code, key) => api('DELETE', '/api/share/' + code, { key });
// 받아 온 자료도 긴 코드와 같은 검사를 거친다. 모양이 다르면 data: null
export async function liveGet(code) {
  const r = await api('GET', '/api/share/' + code);
  return { status: r.status, data: r.status === 200 && r.body ? checkShare(r.body.data) : null };
}

const isStr = x => typeof x === 'string';
const isTime = x => isStr(x) && /^\d{2}:\d{2}$/.test(x);
const isDate = x => isStr(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isObj = x => !!x && typeof x === 'object';
function checkShare(o) {
  if (!isObj(o) || o.v !== 1 || !isStr(o.name) || typeof o.at !== 'number') return null;
  const st = o.settings;
  if (!isObj(st) || !Array.isArray(st.periods) || !st.periods.every(p => isObj(p) && isTime(p.start) && isTime(p.end)) || !isObj(st.periodsPerDay)) return null;
  const tt = isObj(o.timetable) && o.timetable[String(st.semester)];
  if (!Array.isArray(tt) || !tt.every(Array.isArray)) return null;
  if (!['subjects', 'events', 'tasks', 'school'].every(k => Array.isArray(o[k]))) return null;
  if (!isObj(o.overrides) || !Object.values(o.overrides).every(d => isObj(d) && Object.values(d).every(isObj))) return null;
  if (!o.subjects.every(s => isObj(s) && isStr(s.id) && isStr(s.name))) return null;
  if (!o.events.every(e => isObj(e) && isStr(e.title) && isTime(e.start) && isTime(e.end) && (e.repeat ? Array.isArray(e.repeat.days) : isDate(e.date)))) return null;
  if (!o.tasks.every(t => isObj(t) && isStr(t.title) && Object.hasOwn(KIND_NAME, t.kind) && isDate(t.due))) return null;
  if (!o.school.every(e => isObj(e) && isDate(e.date) && isStr(e.name))) return null;
  return { ...o, memos: [] };
}
