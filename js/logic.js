// 화면과 상관없는 계산 모음. DOM을 쓰지 않으므로 node에서도 돌릴 수 있다.

export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export const KIND_NAME = { homework: '숙제', assessment: '수행평가', supply: '준비물' };
export const KIND_HL = { homework: 'h', assessment: 't', supply: 's' };
const EVENING = 18 * 60; // 방과 후 일정이 없는 날, 이 시각부터 저녁으로 본다

export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export const diffDays = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000); // b - a
export const dowOf = s => parseYmd(s).getDay();
export function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
export const nowMin = now => now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;

// "13:55" -> "1:55"
export function clock(t) { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(m)}`; }
// "19:00" -> "7시", "18:30" -> "6:30"
export function clockShort(t) { const [h, m] = t.split(':').map(Number); return m ? `${h % 12 || 12}:${pad(m)}` : `${h % 12 || 12}시`; }
export function dur(min) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h && m ? `${h}시간 ${m}분` : h ? `${h}시간` : `${m}분`;
}
export function dayLabel(s) { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`; }
export function shortDay(s) { const d = parseYmd(s); return `${d.getDate()}일 ${DOW[d.getDay()]}요일`; }
export function monthDay(s) { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일`; }
// 오늘을 기준으로 한 말: 오늘, 내일, 모레, 16일 수요일, 4월 2일
export function relDay(s, today) {
  const n = diffDays(today, s);
  if (n === 0) return '오늘';
  if (n === 1) return '내일';
  if (n === 2) return '모레';
  if (n === -1) return '어제';
  if (s.slice(0, 7) === today.slice(0, 7)) return shortDay(s);
  return monthDay(s);
}

// 그 주 월요일
export function mondayOf(s) { const w = dowOf(s); return addDays(s, w === 0 ? -6 : 1 - w); }
// 시간표에 보일 주의 월요일. 주말이면 다가오는 주.
export function weekFor(s) { const w = dowOf(s); return w === 0 || w === 6 ? addDays(mondayOf(s), 7) : mondayOf(s); }
// "3월 셋째 주" (그 주 목요일이 속한 달 기준)
export function weekTitle(monday) {
  const th = parseYmd(addDays(monday, 3));
  const nth = ['첫째', '둘째', '셋째', '넷째', '다섯째'][Math.ceil(th.getDate() / 7) - 1];
  return `${th.getMonth() + 1}월 ${nth} 주`;
}

export const subjectById = (state, id) => (id ? state.subjects.find(s => s.id === id) || null : null);
export const subjName = s => (s ? s.short || s.name : '');

// 그 날의 교시 칸들. 주말이면 빈 배열.
export function slotsOn(state, date) {
  const dow = dowOf(date);
  if (dow < 1 || dow > 5) return [];
  const st = state.settings;
  const n = Math.min(Number(st.periodsPerDay[dow]) || 0, st.periods.length);
  const row = (state.timetable[String(st.semester)] || [])[dow - 1] || [];
  const ov = state.overrides[date] || {};
  const out = [];
  for (let p = 1; p <= n; p++) {
    const per = st.periods[p - 1];
    const baseId = row[p - 1] ?? null;
    let sid = baseId, label = '', changed = false;
    if (ov[p]) { sid = ov[p].subjectId ?? null; label = ov[p].label || ''; changed = true; }
    const subj = subjectById(state, sid);
    out.push({
      p, start: per.start, end: per.end, date,
      subjectId: subj ? subj.id : null, subj, baseId, changed, label,
      name: label || subjName(subj),
      room: subj && !label ? subj.room || '' : '',
    });
  }
  return out;
}
export const filled = s => !!s.name;
export const isSchoolDay = (state, date) => slotsOn(state, date).some(filled);
export function schoolEnd(state, date) {
  const f = slotsOn(state, date).filter(filled);
  return f.length ? f[f.length - 1].end : null;
}
export function nextSchoolDay(state, date, limit = 21) {
  for (let i = 1; i <= limit; i++) { const d = addDays(date, i); if (isSchoolDay(state, d)) return d; }
  return null;
}
export function timetableEmpty(state) {
  const t = state.timetable[String(state.settings.semester)] || [];
  return !t.some(row => row && row.some(Boolean));
}

export function eventsOn(state, date) {
  const dow = dowOf(date);
  return state.events
    .filter(e => (e.repeat ? e.repeat.days.includes(dow) : e.date === date))
    .sort((a, b) => toMin(a.start) - toMin(b.start));
}

const kindOrder = { assessment: 0, homework: 1, supply: 2 };
const byDue = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : kindOrder[a.kind] - kindOrder[b.kind]);
export const openTasksDue = (state, date) => state.tasks.filter(t => !t.done && t.due === date);
export const tasksDueOn = (state, date) => state.tasks.filter(t => t.due === date).sort(byDue);
// 오늘 할 일: 마감이 오늘, 내일이거나 지난 것(안 끝난 것) + 오늘 끝낸 것
export function todayList(state, today) {
  const tm = addDays(today, 1);
  return state.tasks
    .filter(t => t.due <= tm && (!t.done || (t.doneAt && t.doneAt.slice(0, 10) === today)))
    .sort(byDue);
}
export function dueTag(t, today) {
  const n = diffDays(today, t.due);
  if (n < 0) return '지남';
  if (n === 0) return '오늘';
  if (n === 1) return t.kind === 'supply' ? '내일' : 'D-1';
  return `D-${n}`;
}
export function upcomingTasks(state, today) {
  return state.tasks.filter(t => !t.done && t.due >= today).sort(byDue);
}
// 할 일 아래 작은 줄: "숙제, 내일 1교시 수학"
export function taskLine(state, t, today) {
  const parts = [KIND_NAME[t.kind] || ''];
  let when = relDay(t.due, today);
  const subj = subjectById(state, t.subjectId);
  if (t.duePeriod) when += ` ${t.duePeriod}교시`;
  else if (subj) {
    const s = slotsOn(state, t.due).find(x => x.subjectId === subj.id);
    if (s) when += ` ${s.p}교시`;
  }
  if (subj) when += ` ${subjName(subj)}`;
  parts.push(when);
  return parts.join(', ');
}

// 방과 후 일정끼리 겹치는 첫 쌍
export function overlapOn(state, date) {
  const ev = eventsOn(state, date);
  for (let i = 0; i < ev.length; i++)
    for (let j = i + 1; j < ev.length; j++)
      if (toMin(ev[i].start) < toMin(ev[j].end) && toMin(ev[j].start) < toMin(ev[i].end)) return [ev[i], ev[j]];
  return null;
}
export function gapOn(state, date) {
  const end = schoolEnd(state, date);
  if (!end) return null;
  const ev = eventsOn(state, date).find(e => toMin(e.start) >= toMin(end));
  if (!ev) return null;
  const minutes = toMin(ev.start) - toMin(end);
  return minutes >= 30 ? { end, ev, minutes } : null;
}

// 학사일정: 같은 이름이 날짜로 이어지면 한 덩어리로 묶는다
export function schoolSpans(state) {
  const list = [...state.school].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const spans = [];
  for (const e of list) {
    const open = spans.find(s => s.name === e.name && addDays(s.to, 1) === e.date);
    if (open) open.to = e.date;
    else if (!spans.some(s => s.name === e.name && s.from <= e.date && e.date <= s.to)) spans.push({ name: e.name, from: e.date, to: e.date });
  }
  return spans.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}
export function nearestSchool(state, today, maxDays = Infinity) {
  const s = schoolSpans(state).find(x => x.to >= today);
  if (!s) return null;
  const days = Math.max(0, diffDays(today, s.from));
  return days <= maxDays ? { ...s, days } : null;
}
export const schoolOn = (state, date) => state.school.filter(e => e.date === date);

// 준비물 전날 알림: 설정 시각이 지났고, 내일이 마감인 안 챙긴 준비물
export function supplyAlerts(state, now) {
  if (nowMin(now) < toMin(state.settings.supplyAlarm || '20:00')) return [];
  const tm = addDays(ymd(now), 1);
  return state.tasks.filter(t => t.kind === 'supply' && !t.done && t.due === tm);
}

// 칠판 카드. 화면 문구까지 만들어 돌려준다.
// { mode, cur:{text,progress,remain}|null, lab, big, bigText(큰 글씨가 문장이면 true), left, right, extra }
export function nextCard(state, now) {
  const today = ymd(now);
  const m = nowMin(now);
  const slots = slotsOn(state, today).filter(filled);
  if (!slots.length) return noClassCard(state, today);

  const first = slots[0];
  const cur = slots.find(s => m >= toMin(s.start) && m < toMin(s.end)) || null;
  const curRow = cur ? {
    text: `지금 ${cur.p}교시 ${cur.name}`,
    progress: (m - toMin(cur.start)) / (toMin(cur.end) - toMin(cur.start)),
    remain: `${Math.max(1, Math.ceil(toMin(cur.end) - m))}분 남음`,
  } : null;
  const next = slots.find(s => toMin(s.start) > m) || null;
  const card = (mode, lab, s, extra = '', c = null) => ({
    mode, cur: c, lab, big: `${s.p}교시 ${s.name}`, left: s.room, right: `${clock(s.start)} 시작`, extra,
  });

  if (m < toMin(first.start)) {
    const sup = state.tasks.filter(t => t.kind === 'supply' && !t.done && t.due === today);
    return card('before', '첫 수업', first, sup.length ? `오늘 준비물: ${sup.map(t => t.title).join(', ')}` : '');
  }
  if (next) {
    if (cur) return card('class', '다음 수업', next, '', curRow);
    const wait = Math.max(1, Math.ceil(toMin(next.start) - m));
    const la = Number(state.settings.lunchAfter);
    const lunchP = state.settings.periods[la - 1];
    const lunch = !!lunchP && next.p === la + 1 && m >= toMin(lunchP.end);
    return card('break', `${lunch ? '점심 시간, ' : ''}다음 수업 ${dur(wait)} 뒤`, next);
  }

  // 마지막 교시 중이거나 끝난 뒤
  const evs = eventsOn(state, today);
  const up = evs.find(e => toMin(e.end) > m);
  if (up) {
    const started = toMin(up.start) <= m;
    return {
      mode: 'after', cur: curRow, lab: started ? '지금 방과 후 일정' : '방과 후 일정',
      big: up.title, left: up.place || '', right: started ? `${clock(up.end)}까지` : `${clock(up.start)} 시작`, extra: '',
    };
  }
  const evening = !cur && (evs.length ? true : m >= EVENING);
  if (!evening) {
    const left = todayList(state, today).filter(t => !t.done);
    return {
      mode: 'after', cur: curRow, lab: cur ? '마지막 수업이에요' : '오늘 수업이 끝났어요',
      bigText: true, big: left.length ? `남은 할 일 ${left.length}개` : '남은 할 일이 없어요',
      left: left.length ? left[0].title : '', right: left.length ? dueTag(left[0], today) : '', extra: '',
    };
  }
  return tomorrowCard(state, today);
}

function whenWord(d, today) {
  const n = diffDays(today, d);
  return n === 1 ? '내일' : n < 7 ? `${DOW[dowOf(d)]}요일` : monthDay(d);
}
function dueByTomorrow(state, today) {
  const tm = addDays(today, 1);
  return state.tasks.filter(t => !t.done && t.due <= tm).length;
}
function tomorrowCard(state, today) {
  const nd = nextSchoolDay(state, today);
  const n = dueByTomorrow(state, today);
  const extra = n ? `내일까지 할 일 ${n}개` : '내일까지 할 일은 없어요';
  if (!nd) return { mode: 'evening', cur: null, lab: '다가오는 수업이 없어요', bigText: true, big: '푹 쉬어요', left: '', right: '', extra };
  const s = slotsOn(state, nd).filter(filled)[0];
  return { mode: 'evening', cur: null, lab: `${whenWord(nd, today)} 첫 수업`, big: `${s.p}교시 ${s.name}`, left: s.room, right: `${clock(s.start)} 시작`, extra };
}
function noClassCard(state, today) {
  const up = upcomingTasks(state, today).filter(t => diffDays(today, t.due) <= 7);
  const nd = nextSchoolDay(state, today);
  let extra = '';
  if (nd) {
    const s = slotsOn(state, nd).filter(filled)[0];
    extra = `${whenWord(nd, today)} 첫 수업은 ${s.p}교시 ${s.name}, ${clock(s.start)}`;
  }
  return {
    mode: 'noclass', cur: null, lab: '오늘은 수업이 없어요',
    bigText: true, big: up.length ? `다가오는 마감 ${up.length}개` : '다가오는 마감이 없어요',
    left: up.length ? `${up[0].title}, ${relDay(up[0].due, today)}` : '',
    right: up.length ? dueTag(up[0], today) : '', extra,
  };
}

// 받침이 있으면 '이에요', 없으면 '예요' (한글이 아니면 '예요')
export function ieyo(w) {
  const c = String(w).trim().slice(-1).charCodeAt(0) - 0xAC00;
  return c >= 0 && c <= 11171 && c % 28 ? '이에요' : '예요';
}
// 부모님 모드 칠판 카드: "{이름} 님은 지금" + "3교시 수학 수업 중이에요"
// state는 부호를 푼 자료(name이 들어 있다). 돌려주는 모양은 nextCard와 같다.
export function parentCard(state, now) {
  const today = ymd(now), m = nowMin(now);
  const lab = `${state.name} 님은 지금`;
  const say = w => w + ieyo(w);
  const card = (mode, big, left = '', right = '') => ({ mode, cur: null, lab, big, bigText: true, left, right, extra: '' });
  const evs = eventsOn(state, today);
  const ev = evs.find(e => toMin(e.start) <= m && m < toMin(e.end));
  if (ev) return card('event', say(ev.kind === 'academy' ? `${ev.title}에 있을 시간` : `${ev.title} 일정 중`), ev.place || '', `${clock(ev.end)}까지`);
  const nextEv = evs.find(e => toMin(e.start) > m);
  const evLine = nextEv ? [`다음은 ${nextEv.title}`, `${clock(nextEv.start)} 시작`] : [];
  const slots = slotsOn(state, today).filter(filled);
  if (!slots.length) return card('noclass', say('수업이 없는 날'), ...evLine);
  const first = slots[0], last = slots[slots.length - 1];
  if (m < toMin(first.start)) return card('before', say('등교 전'), `첫 수업은 ${first.p}교시 ${first.name}`, `${clock(first.start)} 시작`);
  if (m >= toMin(last.end)) return card('done', nextEv || !evs.length ? '학교가 끝났어요' : '오늘 일정이 다 끝났어요', ...evLine);
  const cur = slots.find(s => m >= toMin(s.start) && m < toMin(s.end));
  const next = slots.find(s => toMin(s.start) > m);
  if (cur) return card('class', say(`${cur.p}교시 ${cur.name} 수업 중`), next ? `다음은 ${next.p}교시 ${next.name}` : '오늘 마지막 수업', `${clock(cur.end)}까지`);
  const st = state.settings, la = Number(st.lunchAfter);
  const lunch = !!st.periods[la - 1] && !!st.periods[la] && m >= toMin(st.periods[la - 1].end) && m < toMin(st.periods[la].start);
  return card(lunch ? 'lunch' : 'break', say(lunch ? '점심시간' : '쉬는 시간'), `다음은 ${next.p}교시 ${next.name}`, `${clock(next.start)} 시작`);
}
