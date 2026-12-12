// 나이스 학사일정 받아 오기. 성공하면 source:"neis"만 갈아 끼우고, 실패하면 그대로 둔다.
import { uid } from './store.js';

const BASE = 'https://open.neis.go.kr/hub/SchoolSchedule';
const SIZE = 100;

function yearRange(now) {
  const y = now.getMonth() + 1 >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const febEnd = new Date(y + 1, 2, 0).getDate(); // 다음 해 2월 마지막 날
  return { from: `${y}0301`, to: `${y + 1}02${febEnd}`, year: y };
}

// 결과: { ok, rows?, message }
export async function fetchSchool(settings, now = new Date()) {
  const { from, to, year } = yearRange(now);
  const rows = [];
  for (let page = 1; page < 50; page++) {
    const q = new URLSearchParams({
      Type: 'json', pIndex: String(page), pSize: String(SIZE),
      ATPT_OFCDC_SC_CODE: settings.neisOffice, SD_SCHUL_CODE: settings.neisSchool,
      AA_FROM_YMD: from, AA_TO_YMD: to,
    });
    if (settings.neisKey) q.set('KEY', settings.neisKey.trim());
    let data;
    try {
      const res = await fetch(`${BASE}?${q}`);
      if (!res.ok) return { ok: false, message: `학사일정을 받지 못했어요. 나이스가 ${res.status} 오류를 돌려줬어요. 잠시 뒤 다시 눌러 주세요.` };
      data = await res.json();
    } catch (e) {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      return {
        ok: false,
        message: online
          ? '학사일정을 받지 못했어요. 브라우저가 나이스 연결을 막았을 수 있어요. 기존 일정은 그대로예요. 인터넷 연결을 확인하고 다시 눌러 주세요.'
          : '학사일정을 받지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.',
      };
    }
    if (data.RESULT) {
      if (data.RESULT.CODE === 'INFO-200' && page > 1) break;
      if (data.RESULT.CODE === 'INFO-200') return { ok: false, message: `${year}학년도 학사일정이 아직 나이스에 없어요. 지금 일정은 그대로 두었어요.` };
      return { ok: false, message: `학사일정을 받지 못했어요. 나이스 답: ${data.RESULT.MESSAGE || data.RESULT.CODE}. 인증키를 확인해 주세요.` };
    }
    const sec = data.SchoolSchedule;
    if (!Array.isArray(sec) || !sec[1] || !Array.isArray(sec[1].row)) return { ok: false, message: '학사일정을 받지 못했어요. 나이스에서 받은 자료를 읽지 못했어요. 기존 일정은 그대로예요. 잠시 뒤 다시 눌러 주세요.' };
    const head = sec[0] && sec[0].head ? sec[0].head : [];
    const total = Number((head.find(h => h.list_total_count) || {}).list_total_count) || 0;
    rows.push(...sec[1].row);
    if (sec[1].row.length < SIZE || (total && rows.length >= total)) break;
  }
  const list = rows
    .filter(r => r.AA_YMD && r.EVENT_NM && r.EVENT_NM.trim() !== '토요휴업일')
    .map(r => ({ id: uid(), date: `${r.AA_YMD.slice(0, 4)}-${r.AA_YMD.slice(4, 6)}-${r.AA_YMD.slice(6, 8)}`, name: r.EVENT_NM.trim(), source: 'neis' }));
  return { ok: true, rows: list, message: '' };
}
