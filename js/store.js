// 저장과 기본값, 예시 자료. localStorage는 load/save 안에서만 쓴다.
import { addDays, dowOf } from './logic.js';

export const KEY = 'planner.v1';

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

const DEFAULT_SUBJECTS = [
  ['국어', '공통국어1'], ['수학', '공통수학1'], ['영어', '공통영어1'], ['한국사', '한국사1'],
  ['통사', '통합사회1'], ['통과', '통합과학1'], ['과탐실', '과학탐구실험1'], ['체육', '체육1'],
  ['음악', '음악'], ['미술', '미술'], ['정보', '정보'], ['한문', '한문'],
  ['창체', '창체'], ['동아리', '동아리'], ['진로', '진로'],
  // 김포고 1학년 2학기 시간표에서 확인: 통합사회·통합과학은 선생님 두 분이 A, B로 나눠 가르친다
  ['통사A', '통합사회 A'], ['통사B', '통합사회 B'], ['통과A', '통합과학 A'], ['통과B', '통합과학 B'], ['특색', '특색'],
];
const SUBJ_VER = 2;   // 기본 과목이 늘면 올린다. 옛 자료에는 빠진 과목만 덧붙인다

const emptyTable = () => Array.from({ length: 5 }, () => Array(7).fill(null));

export function defaultState() {
  return {
    version: 1, subjVer: SUBJ_VER,
    settings: {
      grade: 1, semester: 1, classNo: '',
      periods: [
        { start: '09:05', end: '09:55' }, { start: '10:05', end: '10:55' }, { start: '11:05', end: '11:55' },
        { start: '12:55', end: '13:45' }, { start: '13:55', end: '14:45' }, { start: '14:55', end: '15:45' }, { start: '15:55', end: '16:45' },
      ],
      lunchAfter: 3,
      periodsPerDay: { 1: 7, 2: 7, 3: 7, 4: 7, 5: 5 },
      supplyAlarm: '20:00',
      neisKey: '', neisOffice: 'J10', neisSchool: '7530058',
      shareName: '',
    },
    subjects: DEFAULT_SUBJECTS.map(([short, name], i) => ({ id: 's' + (i + 1), name, short, room: '', color: 'school' })),
    timetable: { 1: emptyTable(), 2: emptyTable() },
    overrides: {},
    events: [],
    tasks: [],
    memos: [],
    school: [],
    sync: { lastAt: null, lastResult: '' },
  };
}

// 모양이 맞는지 보고 빠진 칸은 기본값으로 채운다. 쓸 수 없으면 null.
export function normalize(obj) {
  if (!obj || typeof obj !== 'object' || obj.version !== 1) return null;
  const d = defaultState();
  const s = { ...d, ...obj, settings: { ...d.settings, ...(obj.settings || {}) }, sync: { ...d.sync, ...(obj.sync || {}) } };
  for (const k of ['subjects', 'events', 'tasks', 'memos', 'school']) if (!Array.isArray(s[k])) return null;
  if (!s.timetable || typeof s.timetable !== 'object') s.timetable = d.timetable;
  for (const k of ['1', '2']) if (!Array.isArray(s.timetable[k])) s.timetable[k] = emptyTable();
  if (!s.overrides || typeof s.overrides !== 'object') s.overrides = {};
  if (obj.subjVer !== SUBJ_VER) {
    for (const x of d.subjects) if (!s.subjects.some(y => y.short === x.short || y.id === x.id)) s.subjects.push(x);
    s.subjVer = SUBJ_VER;
  }
  return s;
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = normalize(JSON.parse(raw)); if (s) return s; }
  } catch (e) { /* 깨진 자료면 새로 시작 */ }
  return defaultState();
}
export function save(state) { localStorage.setItem(KEY, JSON.stringify(state)); }

// 부모님 모드로 받은 코드. 학생 자료(KEY)와 따로 둔다.
// { code, data, fetched }: 짧은 코드면 마지막으로 받은 일정과 받은 때도 둔다. 긴 코드는 { code }만.
export const PARENT_KEY = 'planner.parent.v1';
export function loadParent() {
  try {
    const raw = localStorage.getItem(PARENT_KEY);
    if (!raw) return null;
    if (raw[0] !== '{') return { code: raw, data: null, fetched: 0 };   // 예전에는 긴 코드 글자열만 저장했다
    const o = JSON.parse(raw);
    return o && typeof o.code === 'string' ? { code: o.code, data: o.data || null, fetched: o.fetched || 0 } : null;
  } catch (e) { return null; }
}
export function saveParent(rec) { localStorage.setItem(PARENT_KEY, JSON.stringify(rec)); }
export function clearParentCode() { try { localStorage.removeItem(PARENT_KEY); } catch (e) { /* 지우지 못해도 화면은 나간다 */ } }

// 학생이 켠 실시간 공유: { code, key, lastAt, fail, gone }. 학생 자료(KEY)와 따로 둔다.
export const SHARE_KEY = 'planner.share.v1';
export function loadShare() {
  try { const o = JSON.parse(localStorage.getItem(SHARE_KEY) || 'null'); return o && o.code && o.key ? o : null; } catch (e) { return null; }
}
export function saveShare(sh) { try { localStorage.setItem(SHARE_KEY, JSON.stringify(sh)); return true; } catch (e) { return false; } }
export function clearShare() { try { localStorage.removeItem(SHARE_KEY); } catch (e) { /* 넘어간다 */ } }

// 예시 자료: 오늘 날짜 기준 상대 날짜
export function exampleState(today, keep) {
  const s = defaultState();
  if (keep) s.settings = { ...s.settings, neisKey: keep.settings.neisKey || '', shareName: keep.settings.shareName || '' };
  const id = n => s.subjects.find(x => x.short === n).id;
  const rooms = { 영어: '본관 3층 영어실', 통과: '과학관 2층 과학실', 과탐실: '과학관 1층 실험실', 체육: '운동장', 음악: '예술관 음악실', 정보: '본관 4층 컴퓨터실' };
  s.subjects.forEach(x => { x.room = rooms[x.short] || '우리 반 교실'; });
  const week = [
    ['국어', '수학', '영어', '통과', '한국사', '체육', '창체'],
    ['수학', '통사', '국어', '정보', '통과', '음악', '진로'],
    ['영어', '국어', '수학', '한국사', '과탐실', '통사', '동아리'],
    ['통과', '정보', '영어', '수학', '체육', '음악', '통사'],
    ['국어', '한국사', '통과', '정보', null],
  ];
  s.timetable[String(s.settings.semester)] = week.map(r => { const row = r.map(n => (n ? id(n) : null)); while (row.length < 7) row.push(null); return row; });
  s.events = [
    { id: uid(), title: '영어 학원', kind: 'academy', repeat: { days: [1, 3, 5] }, date: null, start: '19:00', end: '21:00', place: '사우동 영어학원' },
    { id: uid(), title: '수학 학원', kind: 'academy', repeat: { days: [2, 4] }, date: null, start: '18:00', end: '20:00', place: '북변동 수학학원' },
  ];
  // 다음 체육 수업 날짜(준비물용)
  let gym = addDays(today, 1);
  for (let i = 1; i <= 7; i++) { const d = addDays(today, i); const w = dowOf(d); if (w === 1 || w === 4) { gym = d; break; } }
  const t = (title, kind, subj, due, duePeriod = null) => ({ id: uid(), title, kind, subjectId: subj ? id(subj) : null, due, duePeriod, done: false, doneAt: null });
  s.tasks = [
    t('수학 익힘책 52쪽', 'homework', '수학', addDays(today, 1)),
    t('통사 학습지 2장', 'homework', '통사', addDays(today, -1)),
    t('영어 단어 30개 외우기', 'homework', '영어', addDays(today, 2)),
    t('국어 발표 자료', 'assessment', '국어', addDays(today, 3), 3),
    t('통과 실험 보고서', 'assessment', '통과', addDays(today, 6)),
    t('체육복 챙기기', 'supply', '체육', gym),
  ];
  const now = Date.now();
  s.memos = [
    { id: uid(), text: '수학 시험 범위는 3단원 끝까지', date: today, subjectId: id('수학'), updatedAt: now },
    { id: uid(), text: '영어 학원 단어 시험은 매주 금요일', date: null, subjectId: null, updatedAt: now - 60000 },
    { id: uid(), text: '국어 발표 순서는 세 번째', date: addDays(today, 3), subjectId: id('국어'), updatedAt: now - 120000 },
  ];
  s.school = [
    { id: uid(), date: addDays(today, 2), name: '진로 체험의 날', source: 'manual' },
    { id: uid(), date: addDays(today, 9), name: '중간고사', source: 'manual' },
    { id: uid(), date: addDays(today, 10), name: '중간고사', source: 'manual' },
  ];
  return s;
}
