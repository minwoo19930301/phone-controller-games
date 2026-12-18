// 최고 기록판(서버에 남는 역대 최대어). 큰 화면 왼쪽 열의 접히는 패널입니다.
// 사람이 자기 최대어를 새로 낚을 때만 서버에 올립니다(봇 제외). 서버가 없거나 실패해도 낚시는 그대로 이어집니다.
// 기록은 사용자 입력이 섞일 수 있으므로 모두 textContent 로 그립니다.
import { formatKg } from './logic.js';
import { t as T } from '/common/i18n.js';

const API = '/api/leaderboard/fishing';
const OPEN_KEY = 'pcg-fishing-records-open';
const SHOW = 10; // 패널에 보이는 줄 수(서버는 20개까지 보관)

export function createRecords(root) {
  const list = root.querySelector('.lb-list');
  const empty = root.querySelector('.lb-empty');
  let entries = [];
  let mine = new Set(); // 이 화면에서 올린 기록(강조 표시)

  try { root.open = localStorage.getItem(OPEN_KEY) !== '0'; } catch (e) {}
  root.addEventListener('toggle', () => {
    try { localStorage.setItem(OPEN_KEY, root.open ? '1' : '0'); } catch (e) {}
  });

  function render() {
    list.textContent = '';
    entries.slice(0, SHOW).forEach((e, i) => {
      const li = document.createElement('li');
      if (mine.has(`${e.at}|${e.score}`)) li.className = 'mine';
      const rank = document.createElement('span');
      rank.className = 'rk';
      rank.textContent = String(i + 1);
      const fish = document.createElement('span');
      fish.className = 'fs';
      fish.textContent = e.fish ? T(e.fish) : '-';
      const who = document.createElement('small');
      const d = new Date(e.at);
      who.textContent = `${e.name} · ${d.getMonth() + 1}/${d.getDate()}`;
      fish.appendChild(who);
      const kg = document.createElement('b');
      kg.textContent = formatKg(e.score);
      const unit = document.createElement('small');
      unit.textContent = 'kg';
      kg.appendChild(unit);
      li.append(rank, fish, kg);
      list.appendChild(li);
    });
    empty.classList.toggle('hidden', entries.length > 0);
  }

  function take(data) {
    if (data && Array.isArray(data.entries)) {
      entries = data.entries;
      render();
    }
  }

  async function load() {
    try {
      const res = await fetch(API, { cache: 'no-store' });
      if (res.ok) take(await res.json());
    } catch (e) {}
  }

  // id: 이 화면에서 한 낚시꾼을 가리키는 값. 같은 id 는 서버에서 한 줄로 합쳐져(더 큰 기록만) 한 사람이 판을 다 채우지 못합니다.
  async function submit({ id, name, weight, fish, species }) {
    if (!(weight > 0)) return null;
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name, score: weight, fish, species })
      });
      if (!res.ok) return null;
      const data = await res.json();
      const own = data.entries && data.rank ? data.entries[data.rank - 1] : null;
      if (own) mine.add(`${own.at}|${own.score}`);
      take(data);
      return data.rank || null;
    } catch (e) {
      return null;
    }
  }

  // 언어를 바꾸면 물고기 이름을 다시 옮깁니다.
  return { load, submit, render };
}
