// 한눈에 보기: 칠판 카드와 할 일 두 줄
import { nextCard, todayList, upcomingTasks, relDay, ymd } from './logic.js';
import { load } from './store.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function draw() {
  const S = load();
  const now = new Date(), td = ymd(now);
  const c = nextCard(S, now);
  let tasks = todayList(S, td).filter(t => !t.done);
  if (!tasks.length) tasks = upcomingTasks(S, td);
  tasks = tasks.slice(0, 2);
  const w1 = c.cur ? `${c.cur.text}, ${c.cur.remain}` : '';
  document.getElementById('widget').innerHTML =
    (w1 ? `<div class="w1">${esc(w1)}</div>` : '') +
    `<div class="w1">${esc(c.lab)}</div><div class="w2${c.bigText ? ' txt' : ''}">${esc(c.big)}</div>` +
    (c.left || c.right ? `<div class="w3"><span>${esc(c.left)}</span><span>${esc(c.right)}</span></div>` : '') +
    `<hr>` +
    (tasks.length
      ? tasks.map(t => `<div class="w4"><span>${esc(t.title)}</span><span>${relDay(t.due, td)}${t.kind === 'supply' ? '' : '까지'}</span></div>`).join('')
      : `<div class="w4"><span>할 일이 없어요</span><span></span></div>`);
}

draw();
setTimeout(function tick() { draw(); setTimeout(tick, 60000 - (Date.now() % 60000) + 50); }, 60000 - (Date.now() % 60000) + 50);
window.addEventListener('storage', draw);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
