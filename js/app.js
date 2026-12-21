// 화면 그리기와 누르기 처리
import * as L from './logic.js';
import { load, save, defaultState, exampleState, normalize, uid, loadParent, saveParent, clearParentCode, loadShare, saveShare, clearShare } from './store.js';
import { shareState, encodeShare, decodeShare, normShort, showShort, pickCode, liveCreate, livePut, liveDelete, liveGet } from './share.js';
import { fetchSchool } from './neis.js';
import { CATALOG } from './catalog.js';

const { ymd, addDays, parseYmd, diffDays, DOW, KIND_NAME, KIND_HL, clock, clockShort, dur, toMin, nowMin } = L;

let S = load();
let P = null;             // 부모님 모드로 보는 자료(받은 코드를 푼 것)
let PM = null;            // 부모님 모드 상태 { code, short, fetched, state: 'ok'|'fail'|'gone'|'wait' }. 있으면 보기 전용 화면
let SH = loadShare();     // 학생이 켠 실시간 공유 { code, key, lastAt, fail, gone }
const today = () => ymd(new Date());
const ui = {
  tab: 'today', sel: today(), week: L.weekFor(today()), month: today().slice(0, 7),
  edit: false, q: '', bannerOff: false, pick: null,
};
let ctx = null;          // 지금 열린 창 (ctx.back: 닫으면 돌아갈 창)
let lastKey = null;      // 창을 열기 전 초점이 있던 곳

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const OBJ = { homework: '숙제를', assessment: '수행평가를', supply: '준비물을', event: '일정을', school: '학사일정을' };
const ITEM_NAME = { ...KIND_NAME, event: '일정', school: '학사일정' };
const FAIL = '저장하지 못했어요. 기기 저장 공간을 확인하고 다시 눌러 주세요.';
const BAD = '코드를 읽지 못했어요. 다시 받아서 넣어 주세요.';
const GONE = '더 이상 보여 주지 않는 코드예요. 새 코드를 받아 넣어 주세요.';
const NONET = '받아 오지 못했어요. 인터넷을 확인해 주세요.';

function persist() { try { save(S); queueUp(); return true; } catch (e) { toast(FAIL); return false; } }

// 실시간 공유가 켜져 있으면 저장할 때마다 3초 묶어서 서버에 올린다. 실패하면 다음 저장 때 다시.
let upTimer = null, upBusy = false, upAgain = false;
function queueUp() { if (!SH) return; clearTimeout(upTimer); upTimer = setTimeout(pushUp, 3000); }
async function pushUp() {
  if (!SH || SH.gone) return;
  if (upBusy) { upAgain = true; return; }
  upBusy = true;
  const sh = SH;
  const r = await livePut(sh.code, sh.key, shareState(S, new Date()));
  upBusy = false;
  if (SH !== sh) return;   // 그사이 그만 보여 주기를 눌렀다
  if (r.status === 200) { sh.lastAt = Date.now(); sh.fail = false; } else if (r.status === 404 || r.status === 403) sh.gone = true; else sh.fail = true;
  saveShare(sh);
  const el = document.getElementById('upStat'); if (el) el.textContent = upText();
  if (upAgain) { upAgain = false; pushUp(); }
}
function upText() {
  if (SH.gone) return '서버에서 이 코드가 지워졌어요. 그만 보여 주기를 누르고 다시 켜 주세요.';
  if (SH.fail) return '올리지 못했어요. 인터넷을 확인해 주세요.';
  return `마지막으로 올린 때: ${stamp(SH.lastAt)}`;
}
// 오늘이면 시각만, 아니면 날짜도
function stamp(ts, withDate) {
  const d = new Date(ts), t = `${L.pad(d.getHours())}:${L.pad(d.getMinutes())}`;
  return withDate || ymd(d) !== today() ? `${d.getMonth() + 1}월 ${d.getDate()}일 ${t}` : t;
}
// 자료를 바꾸고 저장한다. 저장에 실패하면 바꾸기 전으로 되돌리고 false.
function change(fn) {
  const snap = JSON.stringify(S);
  fn();
  if (persist()) return true;
  S = JSON.parse(snap);
  return false;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2000);
}

function setSel(d) { ui.sel = d; ui.week = L.weekFor(d); ui.month = d.slice(0, 7); }

// 다시 그린 뒤 같은 단추로 초점을 돌려주기 위한 표시
const FKEYS = ['act', 't', 'd', 'p', 'type', 'id', 'k', 'm', 'r', 'i', 'label', 'n'];
function focusKey(el) {
  if (!el || el === document.body || !el.dataset) return null;
  if (el.id) return '#' + el.id;
  if (!el.dataset.act) return null;
  return FKEYS.filter(k => el.dataset[k] !== undefined).map(k => `[data-${k}="${el.dataset[k]}"]`).join('');
}
function refocus(scope, key) {
  if (!key || !scope) return;
  const el = scope.querySelector(key);
  if (el) el.focus({ preventScroll: true });
}

/* ---------- 공통 조각 ---------- */
function cardHtml(c) {
  const cur = c.cur ? `<div class="cur"><span>${esc(c.cur.text)}</span><div class="bar"><i style="width:${Math.round(c.cur.progress * 100)}%"></i></div><span>${esc(c.cur.remain)}</span></div>` : '';
  const next = c.left || c.right ? `<div class="next"><span>${esc(c.left)}</span><span>${esc(c.right)}</span></div>` : '';
  return `<section class="board" aria-label="지금 알림">${cur}<div class="lab">${esc(c.lab)}</div><div class="subj${c.bigText ? ' txt' : ''}">${esc(c.big)}</div>${next}${c.extra ? `<div class="extra">${esc(c.extra)}</div>` : ''}${TRAY}</section>`;
}
const TRAY = `<div class="tray" aria-hidden="true"><span><i class="s"></i>학교</span><span><i class="a"></i>학원</span><span><i class="h"></i>숙제</span><span><i class="t"></i>수행·시험</span></div>`;
const firstBoard = () => `<section class="board" aria-label="처음 안내"><div class="lab">아직 빈 칠판이에요</div><div class="subj txt">시간표를 채워 보세요</div><p class="note">칸을 눌러 과목을 넣거나, 예시 자료로 먼저 둘러볼 수 있어요.</p><div class="btns"><button class="btn" data-act="goEdit">시간표 고치기</button><button class="btn main" data-act="example">예시로 채우기</button></div>${TRAY}</section>`;
// 앞으로 일주일: 날짜 일곱 칸에 그날 있는 것을 형광펜 토막으로 찍고, 아래에 한 줄로 센다
function weekStrip(td) {
  const spans = L.schoolSpans(S), n = { h: 0, t: 0, a: 0 };
  let cells = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(td, i), dow = L.dowOf(d), ks = [], names = [];
    for (const s of spans) if (s.from <= d && d <= s.to) { ks.push('s'); names.push(s.name); }
    for (const e of L.eventsOn(S, d)) { ks.push('a'); names.push(e.title); n.a++; }
    for (const t of S.tasks) if (!t.done && (t.due === d || (i === 0 && t.due < d))) {
      const k = KIND_HL[t.kind]; ks.push(k); names.push(t.title); if (k in n) n[k]++;
    }
    const marks = ['s', 'a', 'h', 't'].filter(k => ks.includes(k)).map(k => `<i class="${k}"></i>`).join('');
    cells += `<button class="wd${i === 0 ? ' now' : ''}${dow === 0 || dow === 6 ? ' off' : ''}" data-act="goDate" data-d="${d}" aria-label="${L.dayLabel(d)}${i === 0 ? ', 오늘' : ''}${names.length ? ', ' + esc(names.join(', ')) : ', 일정 없음'}"><small>${DOW[dow]}</small><b>${parseYmd(d).getDate()}</b><span class="mk">${marks}</span></button>`;
  }
  const parts = [];
  if (n.h) parts.push(`<span class="hl h">숙제 ${n.h}개</span>`);
  if (n.t) parts.push(`<span class="hl t">수행평가 ${n.t}개</span>`);
  if (n.a) parts.push(`<span class="hl a">학원 ${n.a}번</span>`);
  return `<h2>앞으로 일주일</h2><div class="wstrip">${cells}</div><p class="wsum">${parts.length ? parts.join(' ') : '일주일 동안 적어 둔 일정이 없어요.'}</p>`;
}
const ddayHtml = tag => `<span class="dday${tag.startsWith('D-') ? ' num' : ''}">${tag}</span>`;
function taskLi(t, td) {
  return `<li class="${t.done ? 'done' : ''}"><button class="chkb" data-act="toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${esc(t.title)} 끝냈어요"><span class="chk"></span></button><button class="what txt" data-act="editItem" data-type="task" data-id="${t.id}" aria-label="${esc(t.title)} 고치기"><span class="hl ${KIND_HL[t.kind]}">${esc(t.title)}</span><small>${esc(L.taskLine(S, t, td))}</small></button>${ddayHtml(L.dueTag(t, td))}</li>`;
}
function memoBtn(m, cls = 'memo1') {
  const tags = cls === 'memo1' && (m.date || m.subjectId) ? `<span class="tags">${m.date ? `<span class="tag">${L.monthDay(m.date)}</span>` : ''}${m.subjectId && L.subjectById(S, m.subjectId) ? `<span class="tag">${esc(L.subjName(L.subjectById(S, m.subjectId)))}</span>` : ''}</span>` : '';
  return `<button class="${cls}" data-act="memo" data-id="${m.id}">${esc(m.text)}${tags}</button>`;
}
const firstBox = () => `<div class="firstbox"><b>시간표를 채워 보세요</b><p>칸을 눌러 과목을 넣거나, 예시 자료로 먼저 둘러볼 수 있어요.</p><div class="btns"><button class="btn" data-act="goEdit">시간표 고치기</button><button class="btn main" data-act="example">예시로 채우기</button></div></div>`;
function spanText(s) {
  if (s.from === s.to) return L.shortDay(s.from);
  const a = parseYmd(s.from), b = parseYmd(s.to);
  return a.getMonth() === b.getMonth() ? `${a.getDate()}일부터 ${b.getDate()}일까지` : `${L.monthDay(s.from)}부터 ${L.monthDay(s.to)}까지`;
}
function subjOptions(sel) {
  return `<option value="">고르지 않음</option>` + S.subjects.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.short || s.name)}${s.short && s.short !== s.name ? ` (${esc(s.name)})` : ''}</option>`).join('');
}
function alarmWords(t) {
  const h = toMin(t) / 60;
  return `${h >= 18 ? '저녁' : h >= 12 ? '오후' : '오전'} ${clockShort(t)}`;
}
function hwBtnLabel(hw, sup) { return sup && hw ? '함께 저장' : sup ? '준비물 저장' : '숙제 저장'; }

/* ---------- 오늘 ---------- */
function renderToday() {
  const td = today(), now = new Date();
  const near = L.nearestSchool(S, td);
  const subline = near ? (near.days === 0 ? `오늘은 ${near.name} 날이에요` : `${near.name}까지 ${near.days === 1 ? '하루' : near.days + '일'} 남았어요`) : '';
  let h = `<div class="head"><div><h1 class="date">${L.dayLabel(td)}</h1>${subline ? `<p class="sub">${esc(subline)}</p>` : ''}</div>
    <button class="icon" data-act="settings" aria-label="설정"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="7.6" stroke-width="3.2" stroke-dasharray="3 2.97"/><circle cx="12" cy="12" r="5.6" stroke-width="2"/><circle cx="12" cy="12" r="2" stroke-width="2"/></svg></button></div>`;
  h += L.timetableEmpty(S) ? firstBoard() : cardHtml(L.nextCard(S, now));
  h += weekStrip(td);

  const list = L.todayList(S, td);
  h += `<h2>오늘 할 일</h2>`;
  h += list.length ? `<ul class="todo">${list.map(t => taskLi(t, td)).join('')}</ul>` : `<p class="empty">오늘과 내일까지 할 일이 없어요.</p>`;

  const ov = L.overlapOn(S, td);
  if (ov) h += `<div class="gaprow"><span><span class="hl a">${esc(ov[0].title)}</span> ${clock(ov[0].start)}, <span class="hl a">${esc(ov[1].title)}</span> ${clock(ov[1].start)}</span><b>시간이 겹쳐요</b></div>`;
  else {
    const g = L.gapOn(S, td);
    if (g) h += `<div class="gaprow"><span>하교 ${clock(g.end)}, <span class="hl a">${esc(g.ev.title)}</span> ${clock(g.ev.start)}</span><b>${dur(g.minutes)} 비어요</b></div>`;
  }
  const r = L.nearestSchool(S, td, 14);
  if (r) h += `<div class="ribbon"><span class="rtxt">학사일정 <b>${esc(r.name)}</b> ${spanText(r)}</span>${ddayHtml(r.days ? 'D-' + r.days : '오늘')}</div>`;

  const memos = S.memos.filter(m => m.date === td).sort((a, b) => b.updatedAt - a.updatedAt);
  h += `<h2>오늘 메모</h2>`;
  h += memos.length ? memos.map(m => memoBtn(m)).join('') : `<button class="memo1 write" data-act="newMemo">오늘 메모 쓰기</button>`;
  return h;
}

/* ---------- 시간표 ---------- */
const arrow = (act, n, label) => `<button class="arw" data-act="${act}" data-n="${n}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${n < 0 ? 'M14.5 6 8.5 12l6 6' : 'M9.5 6l6 6-6 6'}"/></svg></button>`;
function renderWeek() {
  const mon = ui.week, td = today(), now = new Date();
  const days = [0, 1, 2, 3, 4].map(i => addDays(mon, i));
  const st = S.settings;
  const maxP = Math.min(st.periods.length, Math.max(0, ...[1, 2, 3, 4, 5].map(d => Number(st.periodsPerDay[d]) || 0)));
  const slots = days.map(d => L.slotsOn(S, d));
  const thisWeek = mon === L.weekFor(td);

  let h = `<div class="pnav">${arrow('week', -1, '지난 주')}<h1 class="date">${L.weekTitle(mon)}</h1>${arrow('week', 1, '다음 주')}<span class="sp"></span><button class="pill" data-act="editTT" aria-pressed="${ui.edit}">${ui.edit ? '끝내기' : '고치기'}</button></div>${thisWeek ? '' : '<button class="back" data-act="week" data-n="0">이번 주로</button>'}`;
  if (ui.edit) h += `<p class="edithelp">칸을 누르면 과목을 고를 수 있어요. ${st.semester}학기 시간표 전체에 적용돼요.</p>`;
  else if (L.timetableEmpty(S)) h += firstBox();

  h += `<div class="week ${ui.edit ? 'editing' : ''}"><span class="p ph">교시</span>`;
  h += days.map((d, i) => `<button class="d ${d === ui.sel ? 'sel' : ''}" data-act="selDay" data-d="${d}" aria-pressed="${d === ui.sel}" aria-label="${L.dayLabel(d)}">${DOW[i + 1]}<b>${parseYmd(d).getDate()}</b></button>`).join('');
  for (const s of L.schoolSpans(S)) {
    if (s.to < days[0] || s.from > days[4]) continue;
    const a = s.from < days[0] ? days[0] : s.from, b = s.to > days[4] ? days[4] : s.to;
    if (L.dowOf(a) === 0 || L.dowOf(a) === 6) continue;
    // 띠마다 줄이 따로라 다른 띠와 겹치지 않는다. 하루짜리는 두 칸 폭(금요일이면 왼쪽으로)을 써서 글자가 보이게.
    let c1 = diffDays(mon, a) + 2, c2 = diffDays(mon, b) + 3;
    if (c2 - c1 < 2) { if (c2 < 7) c2 += 1; else c1 -= 1; }
    h += `<div class="schedrow"><span class="sched" style="grid-column:${c1}/${c2}">${esc(s.name)}</span></div>`;
  }
  // 지금 시각 줄
  let nowP = 0;
  const m = nowMin(now);
  if (!ui.edit && days.includes(td) && maxP && m >= toMin(st.periods[0].start) && m < toMin(st.periods[maxP - 1].end)) {
    for (let p = 1; p <= maxP; p++) if (toMin(st.periods[p - 1].start) <= m) nowP = p;
  }
  for (let p = 1; p <= maxP; p++) {
    h += `<span class="p">${p}</span>`;
    days.forEach((d, i) => {
      const s = slots[i][p - 1];
      if (!s) { h += `<span class="cell none"></span>`; return; }
      let name, cls = '';
      if (ui.edit) {
        name = L.subjName(L.subjectById(S, s.baseId));
        if (!name) cls = 'off';
      } else {
        name = s.name;
        const test = S.tasks.some(t => !t.done && t.kind === 'assessment' && t.due === d && (Number(t.duePeriod) === p || (!t.duePeriod && t.subjectId && t.subjectId === s.subjectId)));
        cls = s.changed ? 'chg' : !name ? 'off' : test ? 't' : '';
        if (ui.pick === `${d}|${p}`) cls += ' pick';
      }
      h += `<button class="cell ${cls}" data-act="cell" data-d="${d}" data-p="${p}" aria-label="${DOW[i + 1]}요일 ${p}교시 ${esc(name || '빈 칸')}${s.changed && !ui.edit ? ', 이번 주만 바뀌었어요' : ''}"><span class="nm">${esc(name)}</span></button>`;
    });
    if (p === nowP) h += `<span class="nowline" data-t="지금 ${clock(`${now.getHours()}:${now.getMinutes()}`)}"></span>`;
    if (p === Number(st.lunchAfter) && p < maxP) h += `<span class="lunch">점심</span>`;
  }
  h += `</div>`;

  // 방과 후 줄에서만 끝의 "학원"을 뺀다
  const shortTitle = e => e.title.replace(/\s*학원$/, '').trim() || e.title;
  h += `<h2>방과 후</h2><div class="after"><span class="rowlab">저녁</span>`;
  h += days.map(d => `<div class="col">${L.eventsOn(S, d).map(e => `<span class="blk a" title="${esc(e.title)}"><span class="bt">${esc(shortTitle(e))}</span><small>${clockShort(e.start)}</small></span>`).join('')}</div>`).join('');
  h += `<span class="rowlab">마감</span>`;
  h += days.map(d => { const n = L.openTasksDue(S, d).length; return n ? `<span class="due"><b>${n}</b>건</span>` : '<span></span>'; }).join('');
  h += `</div>`;
  return h;
}

/* ---------- 달력 ---------- */
function renderCal() {
  const [y, mo] = ui.month.split('-').map(Number);
  const first = new Date(y, mo - 1, 1);
  const startD = addDays(ymd(first), -first.getDay());
  const dim = new Date(y, mo, 0).getDate();
  const rows = Math.ceil((first.getDay() + dim) / 7);
  const td = today();
  const has = d => S.school.some(e => e.date === d);

  let h = `<div class="pnav">${arrow('month', -1, '지난 달')}<h1 class="date">${y}년 ${mo}월</h1>${arrow('month', 1, '다음 달')}</div>${ui.month === today().slice(0, 7) ? '' : '<button class="back" data-act="month" data-n="0">이번 달로</button>'}`;
  h += `<div class="cal">` + DOW.map(w => `<span class="w">${w}</span>`).join('');
  for (let i = 0; i < rows * 7; i++) {
    const d = addDays(startD, i);
    const kinds = [];
    for (const t of S.tasks) if (t.due === d) kinds.push(KIND_HL[t.kind]);
    if (L.eventsOn(S, d).length) kinds.push('a');
    const dots = ['t', 'h', 's', 'a'].filter(k => kinds.includes(k)).slice(0, 3);
    let cls = d.slice(0, 7) !== ui.month ? 'o' : '';
    if (d === ui.sel) cls += ' sel';
    if (has(d)) { cls += ' ex'; if (!has(addDays(d, -1)) || i % 7 === 0) cls += ' first'; if (!has(addDays(d, 1)) || i % 7 === 6) cls += ' last'; }
    const names = L.schoolOn(S, d).map(e => e.name).join(', ');
    h += `<button class="day ${cls}" data-act="selDate" data-d="${d}" aria-pressed="${d === ui.sel}" aria-label="${L.monthDay(d)}${d === td ? ', 오늘' : ''}${names ? ', ' + esc(names) : ''}${kinds.length ? `, 일정 ${kinds.length}개` : ''}"><span>${parseYmd(d).getDate()}</span>${dots.length ? `<span class="dots">${dots.map(k => `<i class="${k}"></i>`).join('')}</span>` : ''}</button>`;
  }
  h += `</div>`;

  const d = ui.sel;
  h += `<div class="cmp" aria-live="polite"><div class="head"><b>${L.shortDay(d)}</b><span class="sub">${d === td ? '오늘' : ''}</span></div>`;
  const sl = L.slotsOn(S, d);
  if (sl.some(L.filled)) {
    const m = nowMin(new Date());
    h += `<div class="strip">${sl.map(s => `<span class="${!s.name ? 'off' : ''}${d === td && m >= toMin(s.start) && m < toMin(s.end) ? ' cur' : ''}" title="${s.p}교시">${esc(s.name)}</span>`).join('')}</div>`;
  } else h += `<div style="height:10px"></div>`;
  const sch = L.schoolOn(S, d), tasks = L.tasksDueOn(S, d), evs = L.eventsOn(S, d);
  if (sch.length || tasks.length || evs.length) {
    h += `<div class="mini">`;
    for (const e of sch) h += `<button class="txt" data-act="editItem" data-type="school" data-id="${e.id}"><span class="hl t">${esc(e.name)}</span></button><span>학사일정${e.source === 'neis' ? ', 나이스' : ''}</span>`;
    for (const t of tasks) h += `<button class="txt${t.done ? ' done' : ''}" data-act="editItem" data-type="task" data-id="${t.id}"><span class="hl ${KIND_HL[t.kind]}">${esc(t.title)}</span></button><span>${KIND_NAME[t.kind]}${t.duePeriod ? ` ${t.duePeriod}교시` : ''}${t.done ? ', 끝냈어요' : ''}</span>`;
    for (const e of evs) h += `<button class="txt" data-act="editItem" data-type="event" data-id="${e.id}"><span class="hl a">${esc(e.title)}</span></button><span>${clock(e.start)}부터 ${clock(e.end)}까지</span>`;
    h += `</div>`;
  }
  const memos = S.memos.filter(m => m.date === d);
  h += memos.map(m => memoBtn(m, 'memo')).join('');
  if (!tasks.length && !evs.length && !memos.length) h += `<p class="empty">이날은 할 일과 방과 후 일정, 메모가 없어요.</p>`;
  h += `</div>`;
  return h;
}

/* ---------- 메모 ---------- */
function memoList() {
  const q = ui.q.trim();
  const list = S.memos
    .filter(m => !q || m.text.includes(q) || L.subjName(L.subjectById(S, m.subjectId)).includes(q))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  if (!S.memos.length) return `<p class="empty">아직 메모가 없어요. 가운데 더하기 버튼을 눌러 메모를 써 보세요.</p>`;
  if (!list.length) return `<p class="empty">찾는 메모가 없어요. 다른 낱말로 찾아보세요.</p>`;
  return list.map(m => memoBtn(m)).join('');
}
function renderMemo() {
  return `<h1 class="date">메모</h1><div class="field"><label class="sr" for="q">메모 찾기</label><input id="q" class="in" type="search" placeholder="메모 찾기" value="${esc(ui.q)}"></div><div class="mlist" id="mlist">${memoList()}</div>`;
}

/* ---------- 부모님 모드 ---------- */
function renderParent() {
  const pbtns = `<div class="btns"><button class="btn" data-act="pExit">부모님 모드 나가기</button><button class="btn main" data-act="pNew">새 코드 넣기</button></div>`;
  if (!P) {   // 짧은 코드로 아직 받지 못했거나, 학생이 그만 보여 주기를 눌렀다
    const msg = PM.state === 'gone' ? '더 이상 보여 주지 않는 코드예요. 새 코드를 받아 넣어 주세요.' : PM.state === 'fail' ? NONET : '일정을 받아 오는 중이에요.';
    return `<div class="head"><div><h1 class="date">${L.dayLabel(today())}</h1><p class="sub">부모님 모드예요. 보기만 할 수 있어요.</p></div></div><p class="pfoot" role="status">${msg}</p>${pbtns}`;
  }
  const td = today(), now = new Date(), m = nowMin(now);
  let h = `<div class="head"><div><h1 class="date">${L.dayLabel(td)}</h1><p class="sub">${esc(P.name)} 님의 일정이에요. 보기만 할 수 있어요.</p></div></div>`;
  h += cardHtml(L.parentCard(P, now));

  const sl = L.slotsOn(P, td).filter(L.filled);
  h += `<h2>오늘 시간표</h2>`;
  h += sl.length ? `<ul class="todo plist">${sl.map(s => {
    const on = m >= toMin(s.start) && m < toMin(s.end);
    return `<li class="${on ? 'now' : ''}"><span class="pp">${s.p}교시${on ? '<span class="sr">, 지금 수업 중</span>' : ''}</span><span class="what"><span class="hl s">${esc(s.name)}</span>${s.room ? `<small>${esc(s.room)}</small>` : ''}</span><span class="ptime">${clock(s.start)}~${clock(s.end)}</span></li>`;
  }).join('')}</ul>` : `<p class="empty">오늘은 수업이 없어요.</p>`;

  const rows = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(td, i), day = `<span class="pp">${L.relDay(d, td)}</span>`;
    for (const e of L.schoolOn(P, d)) rows.push(`<li>${day}<span class="what"><span class="hl t">${esc(e.name)}</span><small>학사일정</small></span></li>`);
    for (const e of L.eventsOn(P, d)) rows.push(`<li>${day}<span class="what"><span class="hl a">${esc(e.title)}</span>${e.place ? `<small>${esc(e.place)}</small>` : ''}</span><span class="ptime">${clock(e.start)}~${clock(e.end)}</span></li>`);
  }
  h += `<h2>앞으로 일주일 학원과 일정</h2>`;
  h += rows.length ? `<ul class="todo plist">${rows.join('')}</ul>` : `<p class="empty">일주일 동안 적어 둔 일정이 없어요.</p>`;

  const tasks = P.tasks.filter(t => t.due >= td || !t.done).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  h += `<h2>숙제와 수행평가, 준비물</h2>`;
  h += tasks.length ? `<ul class="todo plist">${tasks.map(t => `<li class="${t.done ? 'done' : ''}"><span class="what"><span class="hl ${KIND_HL[t.kind]}">${esc(t.title)}</span><small>${esc(L.taskLine(P, t, td))}${t.done ? ', 끝냈어요' : ''}</small></span>${ddayHtml(t.done ? '끝냄' : L.dueTag(t, td))}</li>`).join('')}</ul>` : `<p class="empty">적어 둔 할 일이 없어요.</p>`;

  const foot = !PM.short ? `${stamp(P.at, true)}에 받은 일정이에요. 바뀌었으면 새 코드를 받아 주세요.`
    : PM.state === 'fail' ? `${stamp(PM.fetched, true)}에 마지막으로 받았어요. 지금은 새로 받지 못했어요.`
    : `${stamp(PM.fetched)}에 받은 일정이에요. 바뀌면 자동으로 따라와요.`;
  h += `<p class="pfoot">${foot}</p>${pbtns}`;
  return h;
}
// 받은 코드로 부모님 모드를 연다. 학생 자료는 건드리지 않는다. fetched가 있으면 짧은 코드로 받은 것
function openParent(code, p, fetched) {
  const short = !!fetched;
  P = p; PM = { code, short, fetched: fetched || 0, state: 'ok' };
  let ok = true;
  try { saveParent(short ? { code, data: p, fetched } : { code }); } catch (e) { ok = false; }
  ctx = null; $('#sheet').innerHTML = ''; setInert(false);
  render(); $('#screen').scrollTop = 0;
  toast(ok ? '부모님 모드로 열었어요' : FAIL);
}
// 짧은 코드는 서버에서 받아 오고, 긴 코드는 바로 푼다. 연 경우 true
async function openCode(raw) {
  const short = normShort(raw);
  if (short) {
    const r = await liveGet(short);
    if (r.data) { openParent(short, r.data, Date.now()); return true; }
    toast(r.status === 404 ? GONE : r.status === 0 ? NONET : r.status === 429 ? '너무 자주 찾았어요. 몇 분 뒤에 다시 넣어 주세요.' : BAD);
    return false;
  }
  const c = String(raw).replace(/\s+/g, '');
  const p = await decodeShare(c);
  if (!p) { toast(BAD); return false; }
  openParent(c, p);
  return true;
}
// 짧은 코드로 보는 중이면 최신 일정을 다시 받는다. 실패하면 마지막 일정을 그대로 둔다.
let pBusy = false;
async function pRefresh() {
  if (!PM || !PM.short || pBusy) return;
  pBusy = true;
  const pm = PM;
  const r = await liveGet(pm.code);
  pBusy = false;
  if (PM !== pm) return;
  if (r.data) { P = r.data; pm.fetched = Date.now(); pm.state = 'ok'; } else if (r.status === 404) { P = null; pm.state = 'gone'; } else pm.state = 'fail';
  if (pm.state !== 'fail') { try { saveParent({ code: pm.code, data: P, fetched: pm.fetched }); } catch (e) { /* 화면은 그대로 보여 준다 */ } }
  render();
}
// 주소에 #p=코드가 있으면 그 코드로 연다. 연 경우 true.
async function fromHash() {
  const m = location.hash.match(/^#p=(.*)$/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  return openCode(m[1]);
}

/* ---------- 그리기 ---------- */
function renderBanner() {
  const al = L.supplyAlerts(S, new Date());
  $('#banner').innerHTML = al.length && !ui.bannerOff
    ? `<div class="banner" role="status"><p><b>내일 준비물이 있어요</b><small>${esc(al.map(t => t.title).join(', '))}</small></p><button class="btn fit" data-act="bannerOff">확인했어요</button></div>` : '';
  if (al.length) deviceNotify(al);
}
function deviceNotify(al) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const key = 'planner.notified';
  const sent = (sessionStorage.getItem(key) || '').split(',');
  const fresh = al.filter(t => !sent.includes(t.id));
  if (!fresh.length) return;
  sessionStorage.setItem(key, sent.concat(fresh.map(t => t.id)).join(','));
  const body = al.map(t => t.title).join(', ');
  const opts = { body, tag: 'supply-' + today(), icon: 'icon-192.png' };
  if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(r => r.showNotification('내일 준비물이 있어요', opts)).catch(() => {});
  else { try { new Notification('내일 준비물이 있어요', opts); } catch (e) { /* 이 기기는 서비스 워커로만 알림 가능 */ } }
}
// 뒤로가기: 열린 창이 있으면 그 창부터 닫고, 다른 화면이면 오늘로 돌아온다. 오늘 화면에서 누르면 앱이 닫힌다.
// 돌아올 곳이 있는 동안에만 기록에 받침 한 칸을 깔아 둔다.
let skipPop = false;
function syncBack() {
  const need = !!ctx || (!PM && ui.tab !== 'today');
  const has = !!(history.state && history.state.g);
  if (need && !has) history.pushState({ g: 1 }, '');
  else if (!need && has && !skipPop) { skipPop = true; history.back(); }
}
window.addEventListener('popstate', () => {
  if (skipPop) { skipPop = false; syncBack(); return; }
  if (/^#p=/.test(location.hash)) return;
  if (ctx) softBack();
  else if (!PM && ui.tab !== 'today') { ui.tab = 'today'; ui.edit = false; render(); }
  syncBack();
});
function render() {
  syncBack();
  const scr = $('#screen');
  const top = scr.scrollTop;
  const tab = PM ? 'parent' : ui.tab;
  const same = scr.dataset.tab === tab;
  const key = scr.contains(document.activeElement) ? focusKey(document.activeElement) : null;
  $('#app').classList.toggle('pmode', !!PM);
  scr.className = 'scr' + (tab === 'cal' ? ' calscr' : '');
  scr.innerHTML = PM ? renderParent() : ui.tab === 'today' ? renderToday() : ui.tab === 'week' ? renderWeek() : ui.tab === 'cal' ? renderCal() : renderMemo();
  scr.dataset.tab = tab;
  if (same) scr.scrollTop = top;
  refocus(scr, key);
  document.querySelectorAll('.nav .tab').forEach(b => {
    const on = b.dataset.t === ui.tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (PM) $('#banner').innerHTML = ''; else renderBanner();
}

/* ---------- 창 ---------- */
function keepInputs() {
  if (!ctx) return;
  ctx.vals = ctx.vals || {};
  document.querySelectorAll('#sheet input[id], #sheet select[id], #sheet textarea[id]').forEach(el => { ctx.vals[el.id] = el.value; });
}
const v = (id, def = '') => esc(ctx && ctx.vals && ctx.vals[id] !== undefined ? ctx.vals[id] : def);

function setInert(on) {
  for (const s of ['#screen', '.nav', '#banner']) { const e = $(s); if (!e) continue; if (on) e.setAttribute('inert', ''); else e.removeAttribute('inert'); }
}
function openSheet(c) {
  if (!ctx) lastKey = focusKey(document.activeElement);
  ctx = c;
  renderSheet(true);
}
// 열린 창 위에 새 창을 연다. 닫거나 저장하면 아래 창으로 돌아간다.
function openChild(c) {
  if (!ctx) { openSheet(c); return; }
  keepInputs();
  c.back = ctx; ctx = c;
  renderSheet(true);
}
function closeSheet() {
  ctx = null; ui.pick = null;
  $('#sheet').innerHTML = '';
  setInert(false);
  render();
  refocus(document, lastKey);
}
// 저장이나 지우기를 마친 뒤: 돌아갈 창이 있으면 그리로, 없으면 닫기
function finish(target) {
  if (target) { ctx = target; renderSheet(true); render(); } else closeSheet();
}
function goBack() { finish(ctx && ctx.back); }
// 바깥을 누르거나 Esc로 닫을 때, 쓰던 글이 있으면 먼저 묻는다
function softBack() {
  const dirty = [...$('#sheet').querySelectorAll('input:not([type=checkbox]):not([type=radio]),textarea')].some(e => e.value !== e.defaultValue);
  if (!['cell', 'subj', 'add', 'memo'].includes(ctx.type) || !(dirty || ctx.dirty)) { goBack(); return; }
  const me = ctx; me.dirty = true;   // 확인 창에서 돌아와 다시 그려도 쓰던 글이 있었다는 걸 기억한다
  ask('쓰던 내용을 버릴까요?', '저장하지 않은 글은 사라져요.', '버리고 닫기', () => finish(me.back));
}

function renderSheet(fresh) {
  syncBack();
  const box = $('#sheet');
  if (!ctx) { box.innerHTML = ''; setInert(false); return; }
  const old = box.querySelector('.sheetup');
  const animate = !old;                 // 처음 열릴 때만 올라오는 움직임
  const key = old && old.contains(document.activeElement) ? focusKey(document.activeElement) : null;
  const top = old && !fresh ? old.scrollTop : 0;
  const body = { cell: cellSheet, subj: subjSheet, add: addSheet, memo: memoSheet, confirm: confirmSheet, settings: settingsSheet, catalog: catalogSheet, parentIn: parentInSheet }[ctx.type]();
  box.innerHTML = `<div class="veil"><div class="sheetup${ctx.type === 'settings' ? ' full' : ''}${animate ? ' anim' : ''}" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">${ctx.type === 'settings' ? '' : '<div class="grip"></div>'}${body}</div></div>`;
  const sh = box.querySelector('.sheetup');
  sh.scrollTop = top;
  setInert(true);
  if (fresh) {
    const f = sh.querySelector('input:not([type=hidden]), textarea, select, button');
    (ctx.type === 'cell' || ctx.type === 'settings' ? sh.querySelector('#sheetTitle') : f || sh).focus({ preventScroll: true });
  } else refocus(sh, key);
}

// 시간표 칸 창
function cellSheet() {
  const { d, p } = ctx;
  const s = L.slotsOn(S, d)[p - 1];
  const td = today();
  const wd = DOW[L.dowOf(d)] + '요일';
  // 다른 달 날짜는 요일을 뺀다
  const chip = x => { const r = L.relDay(x, td); return ['오늘', '내일', '모레', '어제'].includes(r) ? `${r} ${DOW[L.dowOf(x)]}요일` : r; };
  const c1 = addDays(d, 1), c2 = addDays(d, 2);
  const hw = (ctx.vals && ctx.vals.hwTitle || '').trim(), sup = (ctx.vals && ctx.vals.supTitle || '').trim();
  let h = `<div class="ttl" id="sheetTitle" tabindex="-1">${wd} ${p}교시 ${esc(s.name || '빈 칸')}</div>
    <p class="sub">${L.monthDay(d)}, ${clock(s.start)}부터 ${clock(s.end)}까지${s.room ? ', ' + esc(s.room) : ''}</p>
    <div class="field"><label for="hwTitle">숙제</label><input id="hwTitle" class="in" placeholder="예: 익힘책 52쪽 풀기" value="${v('hwTitle')}"></div>
    <div class="field"><span class="lbl" id="dueLbl">숙제 마감</span><div class="chips" role="group" aria-labelledby="dueLbl">
      <button class="chip dc" data-act="dueMode" data-m="1" aria-pressed="${ctx.dueMode === '1'}">${chip(c1)}</button>
      <button class="chip dc" data-act="dueMode" data-m="2" aria-pressed="${ctx.dueMode === '2'}">${chip(c2)}</button>
      <button class="chip dc" data-act="dueMode" data-m="pick" aria-pressed="${ctx.dueMode === 'pick'}">날짜 고르기</button></div>
      ${ctx.dueMode === 'pick' ? `<label class="sr" for="hwDate">마감 날짜</label><input id="hwDate" type="date" class="in" style="margin-top:8px" value="${v('hwDate', addDays(d, 3))}">` : ''}</div>
    <div class="field"><label for="supTitle">준비물</label><input id="supTitle" class="in" placeholder="없음" value="${v('supTitle')}"><small>${L.monthDay(d)} 수업에 가져가요. 전날 ${alarmWords(S.settings.supplyAlarm)}에 앱을 열면 알려 줘요.</small></div>
    <div class="btns"><button class="btn" data-act="ovOpen" aria-expanded="${!!ctx.ovOpen}">${ctx.ovOpen ? '바꾸기 접기' : '이번 주만 바꾸기'}</button><button class="btn main" data-act="saveHw" id="saveHwBtn">${hwBtnLabel(hw, sup)}</button></div>`;
  if (ctx.ovOpen) {
    const base = L.subjName(L.subjectById(S, s.baseId)) || '빈 칸';
    h += `<div class="field"><span class="lbl" id="ovLbl">${L.monthDay(d)} ${p}교시만 바꾸기</span><div class="chips" role="group" aria-labelledby="ovLbl">
      ${S.subjects.map(x => `<button class="chip" data-act="ovSubj" data-id="${x.id}" aria-pressed="${s.changed && !s.label && s.subjectId === x.id}">${esc(L.subjName(x))}</button>`).join('')}
      ${['자습', '휴강'].map(w => `<button class="chip" data-act="ovLabel" data-label="${w}" aria-pressed="${s.label === w}">${w}</button>`).join('')}</div>
      <small>다른 과목이나 글자로 그날 그 칸만 바뀌어요. 다른 주는 그대로예요.</small></div>
      <div class="field"><label for="ovText">다른 글자로</label><div class="btns" style="margin-top:0"><input id="ovText" class="in" style="flex:1;min-width:0" placeholder="예: 시험" value="${v('ovText')}"><button class="btn fit" data-act="ovText">바꾸기</button></div></div>
      ${s.changed ? `<div class="btns"><button class="btn" data-act="ovUndo">원래대로 되돌리기 (${esc(base)})</button></div>` : ''}`;
  }
  if (s.subjectId) {
    const tasks = S.tasks.filter(t => !t.done && t.subjectId === s.subjectId).sort((a, b) => (a.due < b.due ? -1 : 1));
    const memos = S.memos.filter(m => m.subjectId === s.subjectId).sort((a, b) => b.updatedAt - a.updatedAt);
    if (tasks.length) h += `<div class="list"><h2>${esc(s.name)} 안 끝난 할 일</h2><ul class="todo">${tasks.map(t => taskLi(t, td)).join('')}</ul></div>`;
    if (memos.length) h += `<div class="list"><h2>${esc(s.name)} 메모</h2>${memos.map(m => memoBtn(m)).join('')}</div>`;
  }
  return h;
}

// 과목 고르기 창 (시간표 고치기, 빈 칸 채우기)
function subjSheet() {
  const { d, p } = ctx;
  const s = L.slotsOn(S, d)[p - 1];
  return `<div class="ttl" id="sheetTitle">${DOW[L.dowOf(d)]}요일 ${p}교시 과목</div>
    <p class="sub">고르면 ${S.settings.semester}학기 내내 이 칸이 그 과목이 돼요.</p>
    <div class="chips" style="margin-top:14px">${S.subjects.map(x => `<button class="chip" data-act="pickSubj" data-id="${x.id}" aria-pressed="${s.baseId === x.id}">${esc(L.subjName(x))}</button>`).join('')}</div>
    <small class="help">과목은 설정에서 더하거나 고칠 수 있어요.</small>
    <div class="btns"><button class="btn" data-act="close">닫기</button>${s.baseId ? `<button class="btn" data-act="pickSubj" data-id="">칸 비우기</button>` : ''}</div>`;
}

// + 창 (고치기에도 같은 모양을 쓴다: ctx.editId)
const ADD_KINDS = [['homework', '숙제'], ['assessment', '수행평가'], ['supply', '준비물'], ['event', '학원과 일정'], ['memo', '메모'], ['school', '학사일정']];
function addSheet() {
  const k = ctx.kind, edit = !!ctx.editId;
  const btns = label => `<div class="btns">${edit ? `<button class="btn" data-act="delItem">지우기</button>` : ''}<button class="btn main" data-act="saveAdd">${label}</button></div>`;
  let h = edit
    ? `<div class="ttl" id="sheetTitle">${ITEM_NAME[k]} 고치기</div>`
    : `<div class="ttl" id="sheetTitle">더하기</div><div class="chips" role="group" aria-label="종류" style="margin-top:10px">${ADD_KINDS.map(([id, n]) => `<button class="chip" data-act="addKind" data-k="${id}" aria-pressed="${k === id}">${n}</button>`).join('')}</div>`;
  if (KIND_NAME[k]) {
    h += `<div class="field"><label for="aTitle">제목</label><input id="aTitle" class="in" value="${v('aTitle')}" placeholder="${k === 'supply' ? '예: 체육복' : k === 'assessment' ? '예: 국어 발표' : '예: 익힘책 52쪽'}"></div>
      <div class="field"><label for="aSubj">과목</label><select id="aSubj" class="in">${subjOptions(ctx.vals && ctx.vals.aSubj)}</select><small>고르지 않아도 돼요</small></div>
      <div class="field"><label for="aDue">${k === 'supply' ? '가져갈 날' : '마감 날짜'}</label><input id="aDue" type="date" class="in" value="${v('aDue', addDays(ui.sel, 1))}">${edit ? '' : '<small>처음에는 고른 날짜의 다음 날로 되어 있어요</small>'}</div>`;
    if (k === 'assessment') h += `<div class="field"><label for="aPeriod">교시</label><select id="aPeriod" class="in"><option value="">고르지 않음</option>${S.settings.periods.map((_, i) => `<option value="${i + 1}" ${String(ctx.vals && ctx.vals.aPeriod) === String(i + 1) ? 'selected' : ''}>${i + 1}교시</option>`).join('')}</select><small>시험이나 발표가 있는 교시예요. 고르지 않아도 돼요</small></div>`;
    h += btns(`${KIND_NAME[k]} 저장`);
  } else if (k === 'event') {
    const rep = ctx.repeat !== false;
    const days = ctx.days || [];
    h += `<div class="field"><label for="aTitle">제목</label><input id="aTitle" class="in" value="${v('aTitle')}" placeholder="예: 영어 학원"></div>
      <div class="field"><label for="aPlace">장소</label><input id="aPlace" class="in" value="${v('aPlace')}" placeholder="예: 사우동"><small>적지 않아도 돼요</small></div>
      <div class="field"><span class="lbl" id="repLbl">언제</span><div class="chips" role="group" aria-labelledby="repLbl"><button class="chip" data-act="repeat" data-r="1" aria-pressed="${rep}">매주 반복</button><button class="chip" data-act="repeat" data-r="0" aria-pressed="${!rep}">하루만</button></div></div>`;
    if (rep) h += `<div class="field"><span class="lbl" id="dLbl">요일</span><div class="chips" role="group" aria-labelledby="dLbl">${[1, 2, 3, 4, 5, 6, 0].map(i => `<button class="chip" data-act="addDay" data-i="${i}" aria-pressed="${days.includes(i)}">${DOW[i]}</button>`).join('')}</div><small>여러 요일을 고를 수 있어요</small></div>`;
    else h += `<div class="field"><label for="aDate">날짜</label><input id="aDate" type="date" class="in" value="${v('aDate', ui.sel)}"></div>`;
    h += `<div class="two"><div class="field"><label for="aStart">시작</label><input id="aStart" type="time" class="in" value="${v('aStart', '18:00')}"></div><div class="field"><label for="aEnd">끝</label><input id="aEnd" type="time" class="in" value="${v('aEnd', '20:00')}"></div></div>`;
    h += btns('일정 저장');
  } else if (k === 'memo') {
    h += `<div class="field"><label for="aText">메모</label><textarea id="aText" class="in">${v('aText')}</textarea></div>
      <div class="field"><label for="aDate">날짜 붙이기</label><input id="aDate" type="date" class="in" value="${v('aDate')}"><small>고르지 않아도 돼요. 날짜를 붙이면 해당 날짜의 달력과 오늘 화면에 보여요.</small></div>
      <div class="field"><label for="aSubj">과목 붙이기</label><select id="aSubj" class="in">${subjOptions(ctx.vals && ctx.vals.aSubj)}</select></div>`;
    h += btns('메모 저장');
  } else {
    h += `<div class="field"><label for="aDate">날짜</label><input id="aDate" type="date" class="in" value="${v('aDate', ui.sel)}"></div>
      <div class="field"><label for="aTitle">이름</label><input id="aTitle" class="in" value="${v('aTitle')}" placeholder="예: 입학식"><small>나이스에 없는 학교 행사를 직접 적어 둘 수 있어요</small></div>`;
    h += btns('학사일정 저장');
  }
  return h;
}

// 메모 편집 창
function memoSheet() {
  const m = ctx.id ? S.memos.find(x => x.id === ctx.id) : null;
  const val = m || { text: '', date: ctx.date || '', subjectId: '' };
  return `<div class="ttl" id="sheetTitle">${m ? '메모 고치기' : '메모 쓰기'}</div>
    <div class="field"><label for="mText">메모</label><textarea id="mText" class="in">${v('mText', val.text)}</textarea></div>
    <div class="field"><label for="mDate">날짜 붙이기</label><input id="mDate" type="date" class="in" value="${v('mDate', val.date || '')}"><small>비워 두면 날짜 없는 메모가 돼요</small></div>
    <div class="field"><label for="mSubj">과목 붙이기</label><select id="mSubj" class="in">${subjOptions(ctx.vals && ctx.vals.mSubj !== undefined ? ctx.vals.mSubj : val.subjectId)}</select></div>
    <div class="btns">${m ? `<button class="btn" data-act="delMemo">지우기</button>` : `<button class="btn" data-act="close">닫기</button>`}<button class="btn main" data-act="saveMemo">메모 저장</button></div>`;
}

function confirmSheet() {
  return `<div class="ttl" id="sheetTitle">${esc(ctx.title)}</div><p class="sub" style="margin-top:6px">${esc(ctx.text)}</p>
    <div class="btns"><button class="btn" data-act="confirmNo">그만두기</button><button class="btn main" data-act="confirmYes">${esc(ctx.ok)}</button></div>`;
}
function ask(title, text, ok, fn) {
  keepInputs();
  const back = ctx;
  if (!ctx) lastKey = focusKey(document.activeElement);
  ctx = { type: 'confirm', title, text, ok, fn, back };
  renderSheet(true);
}

// 김포고 과목에서 고르기
function catalogSheet() {
  const g = CATALOG[ctx.g || 0];
  const has = x => S.subjects.some(y => y.name === x[1] || y.short === x[0]);
  return `<div class="shead"><h2 class="ttl" id="sheetTitle" tabindex="-1">김포고 과목</h2><button class="btn fit" data-act="close">다 골랐어요</button></div>
    <p class="sub">2027학년도 입학생 편성표에 있는 과목이에요. 누르면 내 과목에 담겨요.</p>
    <div class="field"><span class="lbl" id="cgLbl">학년과 학기</span><div class="chips" role="group" aria-labelledby="cgLbl">${CATALOG.map((c, i) => `<button class="chip" data-act="catGroup" data-i="${i}" aria-pressed="${i === (ctx.g || 0)}">${c.label}</button>`).join('')}</div></div>
    <div class="field"><span class="lbl" id="ciLbl">${g.label} 과목</span><div class="chips" role="group" aria-labelledby="ciLbl">${g.items.map((x, i) => has(x)
      ? `<button class="chip got" disabled aria-label="${esc(x[1])}, 이미 담았어요">${esc(x[1])}</button>`
      : `<button class="chip" data-act="catAdd" data-i="${i}">${esc(x[1])}</button>`).join('')}</div>
    <small>진하게 칠해진 과목은 이미 내 과목에 있어요. 빼려면 설정의 과목 칸에서 지워요.</small></div>`;
}

// 부모님 모드: 받은 코드 넣기
function parentInSheet() {
  return `<div class="ttl" id="sheetTitle">부모님 모드로 보기</div>
    <p class="sub">받은 8글자 코드나 링크를 넣으면 보기 전용 화면이 열려요. 이 기기에 적어 둔 자료는 바뀌지 않아요.</p>
    <div class="field"><label for="pCode">받은 코드</label><textarea id="pCode" class="in code" spellcheck="false" autocapitalize="off" autocomplete="off">${v('pCode')}</textarea></div>
    <div class="btns"><button class="btn" data-act="close">닫기</button><button class="btn main" data-act="pView">보기</button></div>`;
}

// 설정 창
function settingsSheet() {
  const st = S.settings;
  const sel = (key, opts, cur) => `<select class="in" id="set-${key}" data-set="${key}">${opts.map(([val, n]) => `<option value="${val}" ${String(cur) === String(val) ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  const perm = typeof Notification === 'undefined' ? '이 브라우저는 기기 알림을 지원하지 않아요.'
    : Notification.permission === 'granted' ? '기기 알림이 허용되어 있어요.'
    : Notification.permission === 'denied' ? '기기 알림이 막혀 있어요. 브라우저 설정에서 풀 수 있어요.' : '아직 기기 알림을 허용하지 않았어요.';
  return `<div class="shead"><h2 class="ttl" id="sheetTitle" tabindex="-1">설정</h2><button class="btn fit" data-act="close">닫기</button></div>
  <h2>학교</h2>
  <div class="two"><div class="field"><label for="set-grade">학년</label>${sel('grade', [[1, '1학년'], [2, '2학년'], [3, '3학년']], st.grade)}</div>
  <div class="field"><label for="set-semester">학기</label>${sel('semester', [[1, '1학기'], [2, '2학기']], st.semester)}</div></div>
  <div class="field"><label for="set-classNo">반</label><input id="set-classNo" class="in" data-set="classNo" inputmode="numeric" value="${esc(st.classNo)}" placeholder="예: 3"><small>아직 모르면 비워 두어도 돼요</small></div>

  <h2>과목</h2>
  <p class="help">시간표에 쓸 약칭은 세 글자 이내가 잘 보여요.</p>
  ${S.subjects.map(x => `<div class="subrow">
    <div><label class="sr" for="sn-${x.id}">과목 이름</label><input id="sn-${x.id}" class="in" data-subj="${x.id}" data-f="name" value="${esc(x.name)}" placeholder="과목 이름"></div>
    <div><label class="sr" for="ss-${x.id}">약칭</label><input id="ss-${x.id}" class="in" data-subj="${x.id}" data-f="short" value="${esc(x.short)}" placeholder="약칭"></div>
    <div class="wide"><label class="sr" for="sr-${x.id}">교실</label><input id="sr-${x.id}" class="in" data-subj="${x.id}" data-f="room" value="${esc(x.room)}" placeholder="교실 (예: 본관 3층 영어실)"><button class="btn fit" data-act="delSubj" data-id="${x.id}" aria-label="${esc(x.name)} 지우기">지우기</button></div></div>`).join('')}
  <div class="btns"><button class="btn" data-act="addSubj">과목 더하기</button><button class="btn" data-act="catalog">김포고 과목에서 고르기</button></div>

  <h2>교시 시각</h2>
  ${st.periods.map((pp, i) => `<div class="prow"><span>${i + 1}교시</span><label class="sr" for="ps-${i}">${i + 1}교시 시작</label><input id="ps-${i}" type="time" class="in" data-per="${i}" data-f="start" value="${pp.start}"><label class="sr" for="pe-${i}">${i + 1}교시 끝</label><input id="pe-${i}" type="time" class="in" data-per="${i}" data-f="end" value="${pp.end}"></div>`).join('')}
  <div class="field"><label for="set-lunchAfter">점심 시간</label>${sel('lunchAfter', st.periods.map((_, i) => [i + 1, `${i + 1}교시 뒤`]), st.lunchAfter)}</div>

  <h2>요일별 교시 수</h2>
  <div class="dayn">${[1, 2, 3, 4, 5].map(d => `<div><label for="ppd-${d}" style="display:block">${DOW[d]}</label><select id="ppd-${d}" class="in" data-ppd="${d}">${st.periods.map((_, i) => i + 1).concat([0]).map(n => `<option value="${n}" ${Number(st.periodsPerDay[d]) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`).join('')}</div>

  <h2>학사일정 받아 오기</h2>
  <div class="field"><label for="set-neisKey">나이스 인증키</label><input id="set-neisKey" class="in" data-set="neisKey" value="${esc(st.neisKey)}" placeholder="없어도 돼요" autocomplete="off" spellcheck="false" autocapitalize="off"><small>인증키가 없으면 한 번에 5건만 받아 와요. 나이스 교육정보 개방 포털에서 받을 수 있어요. 한 번 받아 오면 그 뒤로는 앱을 열 때 하루에 한 번 저절로 받아 와요.</small></div>
  <div class="btns"><button class="btn main" data-act="sync" id="syncBtn">지금 받아 오기</button></div>
  <p class="result" aria-live="polite">${S.sync.lastResult ? esc(S.sync.lastResult) : '아직 받아 온 적이 없어요.'}</p>

  <h2>준비물 알림</h2>
  <div class="field"><label for="set-supplyAlarm">전날 알림 시각</label><input id="set-supplyAlarm" type="time" class="in" data-set="supplyAlarm" value="${esc(st.supplyAlarm)}"><small>이 시각이 지나 앱을 열면 화면 위에 띠로 알려 줘요. 시험판은 앱을 열어 둔 동안에만 알려 줘요.</small></div>
  <div class="btns"><button class="btn" data-act="notifyPerm">알림 허용</button></div>
  <p class="result">${perm}</p>

  <h2>부모님께 보여 주기</h2>
  <div class="field"><label for="set-shareName">이름</label><input id="set-shareName" class="in" data-set="shareName" value="${esc(st.shareName)}" placeholder="예: 하늘" autocomplete="off"><small>부모님 화면에 "○○ 님은 지금 …" 하고 보여요</small></div>
  ${SH ? `<div class="field"><span class="lbl">부모님께 알려 줄 코드</span><p class="scode">${showShort(SH.code)}</p></div>
  <div class="btns"><button class="btn" data-act="liveCopy">코드 복사</button><button class="btn" data-act="liveLink">링크로 보내기</button></div>
  <p class="result" id="upStat" aria-live="polite">${esc(upText())}</p>
  <div class="btns"><button class="btn" data-act="liveOff">그만 보여 주기</button></div>`
  : `<div class="btns"><button class="btn main" data-act="liveOn">실시간으로 보여 주기</button></div>`}
  <small class="help">켜 두면 시간표, 학원과 일정, 숙제·수행평가·준비물이 폰 밖의 서버에 저장되고, 고칠 때마다 저절로 올라가요. 메모는 올라가지 않아요. 코드를 아는 사람은 누구나 볼 수 있으니 부모님께만 알려 주세요. 그만 보여 주기를 누르면 서버에서 지워져요.</small>
  <div class="btns"><button class="btn fit" data-act="longOpen" aria-expanded="${!!ctx.longOpen}">인터넷 없이 보내기(긴 코드)</button></div>
  ${ctx.longOpen ? `<div class="btns"><button class="btn" data-act="makeCode">긴 코드 만들기</button></div>
  ${ctx.code ? `<div class="field"><label for="shareCode">만든 코드 (${ctx.code.length}글자)</label><textarea id="shareCode" class="in code" readonly>${esc(ctx.code)}</textarea></div>
  <div class="btns"><button class="btn" data-act="copyCode">코드 복사</button><button class="btn" data-act="shareLink">링크로 보내기</button></div>` : ''}
  <small class="help">긴 코드는 서버를 거치지 않고 일정을 통째로 담아요. 메모는 들어가지 않아요. 만든 순간의 일정이라, 일정이 바뀌면 새 코드를 만들어 다시 보내 주세요.</small>` : ''}
  <div class="btns"><button class="btn" data-act="parentIn">부모님 모드로 보기</button></div>
  <small class="help">부모님 폰에서 이 단추를 누르고 받은 코드를 넣으면 보기 전용 화면이 열려요.</small>

  <h2>자료</h2>
  <div class="btns"><button class="btn" data-act="export">내보내기</button><button class="btn" data-act="import">가져오기</button></div>
  <small class="help">내보내기는 모든 자료를 JSON 파일로 저장해요. 가져오기는 그 파일로 지금 자료를 바꿔요.</small>
  <div class="btns"><button class="btn" data-act="example">예시로 채우기</button><button class="btn" data-act="wipe">전부 지우기</button></div>
  <div style="height:24px"></div>`;
}

/* ---------- 누르기 ---------- */
const A = {
  tab(el) {
    ui.tab = el.dataset.t;
    if (ui.tab === 'cal') ui.month = ui.sel.slice(0, 7);
    if (ui.tab === 'week') ui.week = L.weekFor(ui.sel);
    if (ui.tab !== 'week') ui.edit = false;
    render(); $('#screen').scrollTop = 0;
  },
  add() { openSheet({ type: 'add', kind: 'homework', vals: {} }); },
  settings() { openSheet({ type: 'settings' }); },
  close() { goBack(); },
  goEdit() { ui.tab = 'week'; ui.edit = true; ui.week = L.weekFor(today()); if (ctx) closeSheet(); else render(); },
  example() {
    // 기본값과 다른 자료가 하나라도 있으면 확인을 받는다
    const d = defaultState();
    const busy = ['settings', 'subjects', 'timetable', 'overrides', 'events', 'tasks', 'memos', 'school'].some(k => JSON.stringify(S[k]) !== JSON.stringify(d[k]));
    const doIt = () => {
      if (!change(() => { S = exampleState(today(), S); })) return;
      setSel(today()); ctx = null; $('#sheet').innerHTML = ''; setInert(false); render(); toast('예시 자료를 채웠어요');
    };
    if (busy) ask('예시로 채울까요?', '지금 시간표와 일정, 메모, 과목 설정이 예시로 바뀌어요. 필요한 자료는 먼저 내보내 주세요.', '예시로 채우기', doIt);
    else doIt();
  },
  toggle(el) {
    const t = S.tasks.find(x => x.id === el.dataset.id); if (!t) return;
    const n = new Date();
    if (!change(() => { t.done = !t.done; t.doneAt = t.done ? `${ymd(n)}T${L.pad(n.getHours())}:${L.pad(n.getMinutes())}` : null; })) return;
    const done = S.tasks.find(x => x.id === el.dataset.id).done;
    render(); if (ctx) { keepInputs(); renderSheet(); }
    toast(done ? '끝낸 일로 표시했어요' : '안 끝난 일로 되돌렸어요');
  },
  bannerOff() { ui.bannerOff = true; renderBanner(); },

  // 시간표
  week(el) { const n = Number(el.dataset.n); ui.week = n ? addDays(ui.week, 7 * n) : L.weekFor(today()); render(); },
  editTT() { ui.edit = !ui.edit; render(); if (!ui.edit) toast('시간표를 저장했어요'); },
  selDay(el) { setSel(el.dataset.d); render(); },
  cell(el) {
    const d = el.dataset.d, p = Number(el.dataset.p);
    ui.pick = `${d}|${p}`;
    const s = L.slotsOn(S, d)[p - 1];
    if (ui.edit || (!s.name && !s.changed)) openSheet({ type: 'subj', d, p, then: !ui.edit });
    else openSheet({ type: 'cell', d, p, dueMode: '1', ovOpen: s.changed, vals: {} });
    render();
  },
  pickSubj(el) {
    const { d, p, then } = ctx;
    if (!change(() => { S.timetable[String(S.settings.semester)][L.dowOf(d) - 1][p - 1] = el.dataset.id || null; })) return;
    if (then && el.dataset.id) { ctx = { type: 'cell', d, p, dueMode: '1', ovOpen: false, vals: {} }; renderSheet(true); render(); toast('시간표에 넣었어요'); }
    else { closeSheet(); toast(el.dataset.id ? '시간표에 넣었어요' : '칸을 비웠어요'); }
  },
  dueMode(el) { keepInputs(); ctx.dueMode = el.dataset.m; renderSheet(); if (ctx.dueMode === 'pick') $('#hwDate').focus(); },
  saveHw() {
    keepInputs();
    const { d, p } = ctx;
    const s = L.slotsOn(S, d)[p - 1];
    const hw = (ctx.vals.hwTitle || '').trim(), sup = (ctx.vals.supTitle || '').trim();
    const due = ctx.dueMode === '1' ? addDays(d, 1) : ctx.dueMode === '2' ? addDays(d, 2) : ctx.vals.hwDate;
    if (!hw && !sup) { toast('숙제나 준비물을 적어 주세요'); $('#hwTitle').focus(); return; }
    if (hw && !due) { toast('마감 날짜를 골라 주세요'); return; }
    const ok = change(() => {
      if (hw) S.tasks.push({ id: uid(), title: hw, kind: 'homework', subjectId: s.subjectId, due, duePeriod: null, done: false, doneAt: null });
      if (sup) S.tasks.push({ id: uid(), title: sup, kind: 'supply', subjectId: s.subjectId, due: d, duePeriod: p, done: false, doneAt: null });
    });
    if (!ok) return;
    closeSheet();
    toast(hw && sup ? '숙제와 준비물을 저장했어요' : hw ? '숙제를 저장했어요' : '준비물을 저장했어요');
  },
  ovOpen() { keepInputs(); ctx.ovOpen = !ctx.ovOpen; renderSheet(); },
  ovSubj(el) { setOverride({ subjectId: el.dataset.id, label: '' }); },
  ovLabel(el) { setOverride({ subjectId: null, label: el.dataset.label }); },
  ovText() {
    keepInputs();
    const w = (ctx.vals.ovText || '').trim();
    if (!w) { toast('바꿀 글자를 적어 주세요'); $('#ovText').focus(); return; }
    if (setOverride({ subjectId: null, label: w.slice(0, 8) })) { ctx.vals.ovText = ''; renderSheet(); }
  },
  ovUndo() {
    keepInputs();
    const { d, p } = ctx;
    if (!change(() => { if (S.overrides[d]) { delete S.overrides[d][p]; if (!Object.keys(S.overrides[d]).length) delete S.overrides[d]; } })) return;
    render(); renderSheet(); toast('원래대로 되돌렸어요');
  },

  // 달력: 달을 넘기면 고른 날짜도 같은 일자로 따라간다(없는 날이면 말일)
  month(el) {
    if (el.dataset.n === '0') { setSel(today()); render(); return; }
    const [y, m] = ui.month.split('-').map(Number);
    const day = parseYmd(ui.sel).getDate();
    const d = new Date(y, m - 1 + Number(el.dataset.n), 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    setSel(ymd(d)); render();
  },
  selDate(el) { setSel(el.dataset.d); render(); },
  goDate(el) { ui.tab = 'cal'; setSel(el.dataset.d); render(); $('#screen').scrollTop = 0; },

  // 메모
  memo(el) { openChild({ type: 'memo', id: el.dataset.id, vals: {} }); },
  newMemo() { openSheet({ type: 'memo', id: null, date: today(), vals: {} }); },
  saveMemo() {
    keepInputs();
    const text = (ctx.vals.mText || '').trim();
    if (!text) { toast('메모 내용을 적어 주세요'); $('#mText').focus(); return; }
    const fields = { text, date: ctx.vals.mDate || null, subjectId: ctx.vals.mSubj || null, updatedAt: Date.now() };
    const id = ctx.id;
    if (!change(() => { if (id) Object.assign(S.memos.find(x => x.id === id), fields); else S.memos.push({ id: uid(), ...fields }); })) return;
    finish(ctx.back); toast('메모를 저장했어요');
  },
  delMemo() {
    const me = ctx, id = ctx.id;
    ask('메모 지우기', '이 메모를 지워요. 지우면 되돌릴 수 없어요.', '지우기', () => {
      if (!change(() => { S.memos = S.memos.filter(x => x.id !== id); })) return;
      finish(me.back); toast('메모를 지웠어요');
    });
  },
  confirmYes() { const fn = ctx.fn; fn(); },
  confirmNo() { goBack(); },

  // 할 일, 일정, 학사일정 고치기
  editItem(el) {
    const type = el.dataset.type, id = el.dataset.id;
    let c = null;
    if (type === 'task') {
      const t = S.tasks.find(x => x.id === id); if (!t) return;
      c = { type: 'add', kind: t.kind, editId: id, vals: { aTitle: t.title, aSubj: t.subjectId || '', aDue: t.due, aPeriod: t.duePeriod ? String(t.duePeriod) : '' } };
    } else if (type === 'event') {
      const e = S.events.find(x => x.id === id); if (!e) return;
      c = { type: 'add', kind: 'event', editId: id, repeat: !!e.repeat, days: e.repeat ? [...e.repeat.days] : [], vals: { aTitle: e.title, aPlace: e.place || '', aDate: e.date || ui.sel, aStart: e.start, aEnd: e.end } };
    } else {
      const s = S.school.find(x => x.id === id); if (!s) return;
      if (s.source === 'neis') { toast('나이스에서 받은 일정이에요'); return; }
      c = { type: 'add', kind: 'school', editId: id, vals: { aDate: s.date, aTitle: s.name } };
    }
    openChild(c);
  },
  delItem() {
    const me = ctx, k = ctx.kind, id = ctx.editId;
    const name = ITEM_NAME[k], obj = OBJ[k];
    ask(`${name} 지우기`, `이 ${obj} 지워요. 지우면 되돌릴 수 없어요.`, '지우기', () => {
      const ok = change(() => {
        if (KIND_NAME[k]) S.tasks = S.tasks.filter(x => x.id !== id);
        else if (k === 'event') S.events = S.events.filter(x => x.id !== id);
        else S.school = S.school.filter(x => x.id !== id);
      });
      if (!ok) return;
      finish(me.back); toast(`${obj} 지웠어요`);
    });
  },

  // + 창
  addKind(el) { keepInputs(); ctx.kind = el.dataset.k; renderSheet(); },
  repeat(el) { keepInputs(); ctx.repeat = el.dataset.r === '1'; renderSheet(); },
  addDay(el) {
    keepInputs();
    const i = Number(el.dataset.i); ctx.days = ctx.days || [];
    ctx.days = ctx.days.includes(i) ? ctx.days.filter(x => x !== i) : ctx.days.concat(i);
    renderSheet();
  },
  saveAdd() {
    keepInputs();
    const k = ctx.kind, vv = ctx.vals, editId = ctx.editId, back = ctx.back;
    const title = (vv.aTitle || '').trim();
    const put = (list, obj) => { if (editId) Object.assign(list.find(x => x.id === editId), obj); else list.push({ id: uid(), ...obj }); };
    let ok;
    if (KIND_NAME[k]) {
      if (!title) return need('제목을 적어 주세요', 'aTitle');
      if (!vv.aDue) return need('마감 날짜를 골라 주세요', 'aDue');
      ok = change(() => put(S.tasks, { title, kind: k, subjectId: vv.aSubj || null, due: vv.aDue, duePeriod: k === 'assessment' && vv.aPeriod ? Number(vv.aPeriod) : null, ...(editId ? {} : { done: false, doneAt: null }) }));
    } else if (k === 'event') {
      const rep = ctx.repeat !== false;
      if (!title) return need('제목을 적어 주세요', 'aTitle');
      if (rep && !(ctx.days || []).length) return need('반복할 요일을 골라 주세요');
      if (!rep && !vv.aDate) return need('날짜를 골라 주세요', 'aDate');
      if (!vv.aStart || !vv.aEnd) return need('시작과 끝 시각을 적어 주세요', 'aStart');
      if (toMin(vv.aEnd) <= toMin(vv.aStart)) return need('끝 시각이 시작보다 늦어야 해요', 'aEnd');
      ok = change(() => put(S.events, { title, kind: /학원/.test(title) ? 'academy' : 'etc', repeat: rep ? { days: [...ctx.days].sort() } : null, date: rep ? null : vv.aDate, start: vv.aStart, end: vv.aEnd, place: (vv.aPlace || '').trim() }));
    } else if (k === 'memo') {
      const text = (vv.aText || '').trim();
      if (!text) return need('메모 내용을 적어 주세요', 'aText');
      ok = change(() => S.memos.push({ id: uid(), text, date: vv.aDate || null, subjectId: vv.aSubj || null, updatedAt: Date.now() }));
      if (ok) { finish(back); toast('메모를 저장했어요'); }
      return;
    } else {
      if (!vv.aDate) return need('날짜를 골라 주세요', 'aDate');
      if (!title) return need('이름을 적어 주세요', 'aTitle');
      ok = change(() => put(S.school, { date: vv.aDate, name: title, source: 'manual' }));
    }
    if (!ok) return;
    finish(back); toast(`${OBJ[k]} 저장했어요`);
  },

  // 설정
  catalog() { openChild({ type: 'catalog', g: Math.max(0, CATALOG.findIndex(c => c.label.startsWith(S.settings.grade + '학년') && (S.settings.grade === 1 || c.label.endsWith(S.settings.semester + '학기')))) }); },
  catGroup(el) { ctx.g = Number(el.dataset.i); renderSheet(); },
  catAdd(el) {
    const x = CATALOG[ctx.g || 0].items[Number(el.dataset.i)];
    if (!change(() => S.subjects.push({ id: uid(), name: x[1], short: x[0], room: '', color: 'school' }))) return;
    renderSheet(); toast(`${x[1]} 과목을 담았어요`);
  },
  addSubj() {
    if (!change(() => S.subjects.push({ id: uid(), name: '새 과목', short: '새 과목', room: '', color: 'school' }))) return;
    renderSheet();
    const rows = document.querySelectorAll('#sheet .subrow');
    const inp = rows.length && rows[rows.length - 1].querySelector('input');
    if (inp) { inp.focus(); inp.select(); }
  },
  delSubj(el) {
    const id = el.dataset.id; const x = L.subjectById(S, id);
    ask('과목 지우기', `${x.name} 과목을 지워요. 시간표 칸은 비고, 할 일과 메모에서는 과목만 빠져요.`, '지우기', () => {
      const ok = change(() => {
        S.subjects = S.subjects.filter(s => s.id !== id);
        for (const k of Object.keys(S.timetable)) S.timetable[k] = S.timetable[k].map(r => r.map(c => (c === id ? null : c)));
        for (const d of Object.keys(S.overrides)) for (const p of Object.keys(S.overrides[d])) if (S.overrides[d][p].subjectId === id) delete S.overrides[d][p];
        S.tasks.forEach(t => { if (t.subjectId === id) t.subjectId = null; });
        S.memos.forEach(m => { if (m.subjectId === id) m.subjectId = null; });
      });
      if (!ok) return;
      ctx = { type: 'settings' }; renderSheet(true); render(); toast('과목을 지웠어요');
    });
  },
  async sync(el) {
    el.disabled = true; el.textContent = '받아 오는 중이에요';
    const r = await fetchSchool(S.settings);
    const n = new Date();
    const ok = change(() => {
      if (r.ok) {
        S.school = S.school.filter(e => e.source !== 'neis').concat(r.rows);
        S.sync = { lastAt: n.getTime(), lastResult: `${L.monthDay(ymd(n))} ${clock(`${n.getHours()}:${n.getMinutes()}`)}에 ${r.rows.length}건을 받았어요.${S.settings.neisKey ? '' : ' 인증키가 없어서 5건까지만 받았어요.'}` };
      } else S.sync = { ...S.sync, lastResult: r.message };
    });
    render();
    if (ctx && ctx.type === 'settings') renderSheet();
    if (ok) toast(r.ok ? '학사일정을 받아 왔어요' : '학사일정을 받지 못했어요');
  },
  async notifyPerm() {
    if (typeof Notification === 'undefined') { toast('이 브라우저는 기기 알림을 지원하지 않아요'); return; }
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? '기기 알림을 허용했어요' : '기기 알림이 허용되지 않았어요');
    renderSheet(); renderBanner();
  },
  export() {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `오늘칠판-자료-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('자료를 파일로 내보냈어요');
  },
  import() { $('#importFile').value = ''; $('#importFile').click(); },
  // 부모님 모드: 실시간 공유
  async liveOn(el) {
    const inp = $('#set-shareName'), name = inp ? inp.value.trim() : '';
    if (!name) return need('이름을 적어 주세요', 'set-shareName');
    if (name !== S.settings.shareName && !change(() => { S.settings.shareName = name; })) return;
    el.disabled = true; el.textContent = '만드는 중이에요';
    const r = await liveCreate(shareState(S, new Date()));
    const again = () => { if (ctx && ctx.type === 'settings') renderSheet(); };
    if (r.status !== 201 || !r.body || !normShort(r.body.code)) {
      toast(r.status === 0 ? '만들지 못했어요. 인터넷을 확인해 주세요.' : r.status === 429 ? '너무 자주 만들었어요. 조금 뒤에 다시 눌러 주세요.' : '만들지 못했어요. 조금 뒤에 다시 눌러 주세요.');
      return again();
    }
    const sh = { code: r.body.code, key: r.body.key, lastAt: Date.now(), fail: false };
    if (!saveShare(sh)) { liveDelete(sh.code, sh.key); toast(FAIL); return again(); }   // 키를 잃으면 지울 수 없으니 바로 거둔다
    SH = sh;
    again(); toast('실시간으로 보여 주기 시작했어요');
  },
  liveCopy() { copyText(SH.code, '코드를 복사했어요'); },
  liveLink() {
    const url = location.origin + location.pathname + '#p=' + SH.code;
    if (navigator.share) navigator.share({ title: '오늘칠판', text: `${S.settings.shareName} 님의 일정이에요`, url }).catch(() => {});
    else copyText(url, '링크를 복사했어요');
  },
  liveOff() {
    ask('그만 보여 주기', '서버에 올린 일정을 지워요. 부모님 화면에서도 더 이상 보이지 않아요.', '그만 보여 주기', async () => {
      const me = ctx, sh = SH;
      clearTimeout(upTimer);
      const r = await liveDelete(sh.code, sh.key);
      if (![204, 404, 403].includes(r.status)) { toast('지우지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.'); finish(me.back); return; }
      SH = null; clearShare();
      finish(me.back); toast('그만 보여 주기로 했어요. 서버에서 지웠어요.');
    });
  },
  longOpen() { ctx.longOpen = !ctx.longOpen; keepInputs(); renderSheet(); },
  // 부모님 모드: 긴 코드
  async makeCode() {
    const inp = $('#set-shareName'), name = inp ? inp.value.trim() : '';
    if (!name) return need('이름을 적어 주세요', 'set-shareName');
    if (name !== S.settings.shareName && !change(() => { S.settings.shareName = name; })) return;
    const code = await encodeShare(shareState(S, new Date()));
    if (!ctx || ctx.type !== 'settings') return;
    ctx.code = code; renderSheet(); toast('코드를 만들었어요');
  },
  copyCode() { copyText(ctx.code, '코드를 복사했어요'); },
  shareLink() {
    const url = location.origin + location.pathname + '#p=' + ctx.code;
    if (navigator.share) navigator.share({ title: '오늘칠판', text: `${S.settings.shareName} 님의 일정이에요`, url }).catch(() => {});
    else copyText(url, '링크를 복사했어요');
  },
  parentIn() { openChild({ type: 'parentIn', vals: {} }); },
  pNew() { openSheet({ type: 'parentIn', vals: {} }); },
  async pView(el) {
    keepInputs();
    el.disabled = true;
    const ok = await openCode(pickCode(ctx.vals.pCode));
    if (!ok) { el.disabled = false; const f = $('#pCode'); if (f) f.focus(); }   // 무엇이 틀렸는지는 openCode가 알려 준다
  },
  pExit() {
    ask('부모님 모드 나가기', '받은 일정을 이 기기에서 지우고 처음 화면으로 돌아가요. 다시 보려면 코드를 또 넣어야 해요.', '나가기', () => {
      clearParentCode(); P = null; PM = null;
      ctx = null; $('#sheet').innerHTML = ''; setInert(false); render(); $('#screen').scrollTop = 0; toast('부모님 모드에서 나왔어요');
    });
  },
  wipe() {
    ask('전부 지우기', '시간표, 할 일, 일정, 메모, 학사일정을 모두 지워요. 지우면 되돌릴 수 없어요.', '전부 지우기', () => {
      if (!change(() => { S = defaultState(); })) return;
      setSel(today()); ctx = null; $('#sheet').innerHTML = ''; setInert(false); render(); toast('전부 지웠어요');
    });
  },
};
function copyText(text, done) {
  const fail = () => toast('복사하지 못했어요. 칸을 길게 눌러 복사해 주세요.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(done), fail);
  else fail();
}
function need(msg, id) { toast(msg); if (id && document.getElementById(id)) document.getElementById(id).focus(); }
function setOverride(o) {
  keepInputs();
  const { d, p } = ctx;
  const s = L.slotsOn(S, d)[p - 1];
  if (!o.label && o.subjectId === s.baseId) { A.ovUndo(); return true; }
  if (!change(() => { S.overrides[d] = S.overrides[d] || {}; S.overrides[d][p] = o; })) return false;
  render(); renderSheet(); toast('이번 주만 바꿨어요');
  return true;
}

/* ---------- 이어 붙이기 ---------- */
document.addEventListener('click', e => {
  const veil = e.target.classList && e.target.classList.contains('veil');
  if (veil) { softBack(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = A[el.dataset.act];
  if (fn) fn(el, e);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && ctx) softBack();
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'q') { ui.q = e.target.value; $('#mlist').innerHTML = memoList(); }
  if ((id === 'hwTitle' || id === 'supTitle') && $('#saveHwBtn')) {
    $('#saveHwBtn').textContent = hwBtnLabel($('#hwTitle').value.trim(), $('#supTitle').value.trim());
  }
});
document.addEventListener('change', e => {
  const el = e.target, st = S.settings;
  let fn = null;
  if (el.dataset.set) {
    const k = el.dataset.set;
    if (k === 'supplyAlarm' && !el.value) return;
    fn = () => { st[k] = ['grade', 'semester', 'lunchAfter'].includes(k) ? Number(el.value) : el.value; };
    if (k === 'supplyAlarm') ui.bannerOff = false;
  } else if (el.dataset.subj) {
    const x = L.subjectById(S, el.dataset.subj); if (!x) return;
    fn = () => { x[el.dataset.f] = el.value.trim(); if (el.dataset.f === 'name' && !x.name) x.name = x.short || '이름 없는 과목'; };
  } else if (el.dataset.per) {
    if (!el.value) return;
    fn = () => { st.periods[Number(el.dataset.per)][el.dataset.f] = el.value; };
  } else if (el.dataset.ppd) {
    fn = () => { st.periodsPerDay[el.dataset.ppd] = Number(el.value); };
  } else if (el.id === 'importFile') {
    const f = el.files && el.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      let obj = null;
      try { obj = normalize(JSON.parse(rd.result)); } catch (err) { obj = null; }
      if (!obj) { toast('가져오지 못했어요. 이 앱에서 내보낸 JSON 파일인지 확인해 주세요.'); return; }
      ask('가져오기', `${f.name} 파일로 지금 자료를 바꿔요. 지금 자료는 사라져요.`, '가져오기', () => {
        if (!change(() => { S = obj; })) return;
        setSel(today()); ctx = null; $('#sheet').innerHTML = ''; setInert(false); render(); toast('자료를 가져왔어요');
      });
    };
    rd.readAsText(f);
    return;
  } else return;
  if (!change(fn)) { renderSheet(); return; }   // 실패하면 칸 값을 저장된 값으로 되돌려 보여 준다
  render();
});

// 1분마다 다시 계산
function tick() {
  const active = document.activeElement;
  const typing = active && active.id === 'q';
  if (PM || (!typing && (ui.tab === 'today' || ui.tab === 'week' || ui.tab === 'cal'))) render(); else renderBanner();
  setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

// 주소의 코드나 저장해 둔 코드가 있으면 부모님 모드로 연다
// 학사일정을 하루에 한 번 저절로 받아 온다. 인증키가 있거나 한 번이라도 받아 본 사람만. 실패하면 조용히 두고 한 시간 뒤에 다시.
let autoTry = 0;
async function autoSync() {
  const now = Date.now(), DAY = 24 * 3600000;
  if (PM || !(S.settings.neisKey || S.sync.lastAt) || now - (S.sync.lastAt || 0) < DAY || now - autoTry < 3600000) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  autoTry = now;
  const r = await fetchSchool(S.settings);
  if (!r.ok || PM) return;
  const n = new Date();
  change(() => {
    S.school = S.school.filter(e => e.source !== 'neis').concat(r.rows);
    S.sync = { lastAt: n.getTime(), lastResult: `${L.monthDay(ymd(n))} ${clock(`${n.getHours()}:${n.getMinutes()}`)}에 ${r.rows.length}건을 저절로 받았어요.${S.settings.neisKey ? '' : ' 인증키가 없어서 5건까지만 받았어요.'}` };
  });
  if (!ctx) render(); else if (ctx.type === 'settings') renderSheet();
}
async function boot() {
  if (!(await fromHash())) {
    const rec = loadParent(), short = rec && normShort(rec.code);
    if (short) { P = rec.data; PM = { code: short, short: true, fetched: rec.fetched, state: rec.data ? 'ok' : 'wait' }; pRefresh(); }
    else if (rec) { P = await decodeShare(rec.code); if (P) PM = { code: rec.code, short: false, fetched: 0, state: 'ok' }; }
    render();
  }
  if (SH) pushUp();   // 앱을 열 때도 한 번 올린다
  autoSync();
  setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}
boot();
window.addEventListener('hashchange', fromHash);
// 부모님 화면: 다시 보일 때와 5분마다 새로 받는다
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { pRefresh(); autoSync(); } });
setInterval(pRefresh, 5 * 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
