// Для отдельного листа Leaderboard укажите URL веб-приложения Apps Script, оканчивающийся на /exec.
const GOOGLE_SCRIPT_URL = '';
// Действующий рейтинг игры для публичной страницы. Очистите обе константы для деморежима.
const GAME_RATING_URL = 'https://script.google.com/macros/s/AKfycbzkplj1B7Z-k-cM30tiZFo9UV1eMf3agIMNZKwGvNq-knWfkWxF0zkc-esF_9Xhqf-F/exec';

const $ = id => document.getElementById(id);
const game = $('player');
const screen = $('screen');
const cover = $('cover');
const gameStatus = $('game-state');
const gameMessage = $('game-message');
const fullscreen = $('fullscreen');
const restart = $('restart');
const profileLabel = $('profile-name');
const rows = $('leader-rows');
const leaderStatus = $('leader-status');
const refresh = $('refresh');
const profileKey = 'amplinhub.portal.profile.v1';
const refreshInterval = 60_000;
const isPhone = () => matchMedia('(pointer: coarse)').matches ||
  (navigator.maxTouchPoints > 0 && matchMedia('(any-pointer: coarse), (max-width: 768px)').matches);
const gameUrl = new URL('../game.html?portal=1', document.baseURI);
const presetTanks = new Map([
  ['base', 'Шаротанк 5T-L'], ['ten', 'ЛТ-7 «Тень»'], ['krep', 'ТТ-14 «Крепость»'],
  ['igla', 'ПТ-6 «Игла»'], ['kovch', 'БТР-9 «Ковчег»'], ['pchela', 'ИТ-1 «Пчела»'], ['rszo', 'РСЗО-537']
]);
const sample = [
  ['Маяк', 'krep', '#df7766'], ['Туман', 'ten', '#a2d6cf'], ['Искра', 'igla', '#e3b787'],
  ['Комета', 'base', '#819cc7'], ['Кварц', 'kovch', '#9eb89c'], ['Гранит', 'krep', '#c58b96'],
  ['Штиль', 'rszo', '#72a9a2'], ['Пульс', 'pchela', '#d1ac70'], ['Вихрь', 'ten', '#8c9dc6'], ['Кедр', 'base', '#a1ba8a']
].map(([nickname, favoriteTank, skinColor], index) => ({ nickname, favoriteTank, skinColor, score: 1000 - index * 85 }));

let frame;
let frameReady = false;
let loadingTimer;
let openProfileOnReady = false;
let ranking = null;
let nextFetch = 0;
let refreshing = false;
let refreshTimer;
let lastPlayerUpdate;
let player = null;

function cleanPlayer(value) {
  if (!value || typeof value.nickname !== 'string') return null;
  const nickname = value.nickname.trim().slice(0, 48);
  if (!nickname) return null;
  return {
    nickname,
    score: Number.isFinite(value.score) ? value.score : 0,
    skinColor: typeof value.skinColor === 'string' && /^#[\da-f]{6}$/i.test(value.skinColor) ? value.skinColor : '',
    favoriteTank: typeof value.favoriteTank === 'string' ? value.favoriteTank.trim().slice(0, 60) : ''
  };
}

try {
  player = cleanPlayer(JSON.parse(localStorage.getItem(profileKey)));
} catch {
  // Браузер может запретить локальное хранилище.
}

function showPlayer() {
  profileLabel.textContent = player ? player.nickname : 'Гость ';
  if (!player) {
    const tip = document.createElement('small');
    tip.textContent = '(войдите в игре)';
    profileLabel.append(tip);
  }
}

function showGameState(message, showLink = false) {
  gameMessage.textContent = message;
  $('game-direct').hidden = !showLink;
  gameStatus.hidden = !message;
  $('game-label').textContent = message || 'Игра запущена';
}

function postToGame(type) {
  frame?.contentWindow?.postMessage({ type }, gameUrl.origin);
}

function loadGame() {
  if (frame) frame.remove();
  clearTimeout(loadingTimer);
  frameReady = false;
  cover.inert = true;
  cover.classList.add('is-away');
  showGameState('Загружаем игру…');
  restart.disabled = false;
  frame = document.createElement('iframe');
  frame.className = 'game-frame';
  frame.title = 'Шаротанк Онлайн';
  frame.allow = 'fullscreen; autoplay; gamepad';
  frame.allowFullscreen = true;
  frame.addEventListener('load', () => postToGame('AMPLIN_PORTAL_HELLO'), { once: true });
  frame.src = gameUrl.href;
  screen.prepend(frame);
  loadingTimer = setTimeout(() => showGameState('Игра не ответила. Можно перезапустить или открыть её отдельно.', true), 20_000);
}

function startGame(openProfile = false) {
  if (openProfile) {
    openProfileOnReady = true;
    if (frameReady) {
      postToGame('AMPLIN_OPEN_PROFILE');
      openProfileOnReady = false;
      frame.focus();
    }
  }
  if (!frame) loadGame();
  if (isPhone() && !isFullscreen()) enterFullscreen();
  else game.scrollIntoView({ block: 'nearest' });
}

window.addEventListener('message', event => {
  if (!frame || event.source !== frame.contentWindow || event.origin !== gameUrl.origin) return;
  if (event.data?.type === 'AMPLIN_GAME_READY') {
    frameReady = true;
    clearTimeout(loadingTimer);
    showGameState('');
    if (openProfileOnReady) {
      openProfileOnReady = false;
      postToGame('AMPLIN_OPEN_PROFILE');
    }
    frame.focus();
  }
  if (event.data?.type !== 'AMPLIN_PLAYER_UPDATE') return;
  const payload = event.data.payload;
  const updated = payload === null ? null : cleanPlayer(payload);
  if (payload !== null && !updated) return;
  if (JSON.stringify(player) === JSON.stringify(updated)) return;
  player = updated;
  try {
    if (player) localStorage.setItem(profileKey, JSON.stringify(player));
    else localStorage.removeItem(profileKey);
  } catch {
    // Профиль продолжает отображаться до закрытия страницы.
  }
  showPlayer();
  if (ranking) showRanking();
  clearTimeout(lastPlayerUpdate);
  // Даём игре синхронизировать рекорд с её сервером.
  if (player) lastPlayerUpdate = setTimeout(loadRanking, 65_000);
});

function isFullscreen() {
  return document.fullscreenElement === game || game.classList.contains('fullscreen-fallback');
}

function updateFullscreen() {
  const expanded = isFullscreen();
  document.documentElement.classList.toggle('game-locked', expanded);
  fullscreen.setAttribute('aria-pressed', String(expanded));
  fullscreen.querySelector('span').textContent = expanded ? 'Выйти из полноэкранного' : 'На весь экран';
}

async function enterFullscreen() {
  try {
    await game.requestFullscreen();
  } catch {
    game.classList.add('fullscreen-fallback');
  }
  updateFullscreen();
}

async function exitFullscreen() {
  if (document.fullscreenElement === game) await document.exitFullscreen();
  game.classList.remove('fullscreen-fallback');
  updateFullscreen();
  fullscreen.focus();
}

$('play').addEventListener('click', () => startGame());
$('profile').addEventListener('click', () => startGame(true));
restart.addEventListener('click', loadGame);
fullscreen.addEventListener('click', () => isFullscreen() ? exitFullscreen() : enterFullscreen());
document.addEventListener('fullscreenchange', updateFullscreen);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && game.classList.contains('fullscreen-fallback')) exitFullscreen();
});
$('privacy').addEventListener('click', () => $('policy').showModal());

const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(selected, focus = false) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !active;
  }
  if (focus) selected.focus();
}
for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const selection = { ArrowLeft: tabs.find(item => item !== tab), ArrowRight: tabs.find(item => item !== tab), Home: tabs[0], End: tabs[1] }[event.key];
    if (!selection) return;
    event.preventDefault();
    selectTab(selection, true);
  });
}
if (isPhone()) selectTab($('tab-phone'));

function skeleton() {
  rows.setAttribute('aria-busy', 'true');
  for (let i = 0; i < 5; i++) {
    const row = rows.insertRow();
    row.setAttribute('aria-hidden', 'true');
    for (let column = 0; column < 3; column++) {
      const placeholder = document.createElement('span');
      placeholder.className = 'skeleton';
      row.insertCell().append(placeholder);
    }
  }
}

function showRanking() {
  rows.replaceChildren();
  rows.setAttribute('aria-busy', 'false');
  if (!ranking.length) {
    const empty = rows.insertRow().insertCell();
    empty.colSpan = 3;
    empty.textContent = 'В таблице пока нет результатов.';
  }
  for (const [place, entry] of ranking.entries()) {
    const row = rows.insertRow();
    const mine = Boolean(player && player.nickname.toLowerCase() === entry.nickname.toLowerCase());
    if (mine) row.classList.add('active');
    row.insertCell().textContent = String(place + 1).padStart(2, '0');
    const name = row.insertCell();
    const dot = document.createElement('i');
    const color = (mine && player.skinColor) || entry.skinColor;
    dot.className = 'skin-dot';
    dot.title = color ? 'Цвет оформления' : 'Цвет оформления не передан';
    dot.setAttribute('aria-hidden', 'true');
    if (color) dot.style.setProperty('--skin', color);
    name.append(dot, entry.nickname);
    if (mine) name.setAttribute('aria-label', entry.nickname + ' · ваш профиль');
    const model = row.insertCell();
    model.textContent = presetTanks.get(entry.favoriteTank) ?? (entry.favoriteTank || '—');
    if (!GOOGLE_SCRIPT_URL && GAME_RATING_URL) model.title = 'Машина из профиля игрока';
  }
}

function updateRefreshButton() {
  clearTimeout(refreshTimer);
  const remaining = nextFetch - Date.now();
  refresh.disabled = refreshing || remaining > 0 || !(GOOGLE_SCRIPT_URL || GAME_RATING_URL);
  refresh.title = remaining > 0 ? 'Рейтинг можно обновлять раз в минуту' : '';
  if (remaining > 0) refreshTimer = setTimeout(updateRefreshButton, remaining);
}

async function loadRanking() {
  if (refreshing || Date.now() < nextFetch) return;
  const endpoint = GOOGLE_SCRIPT_URL || GAME_RATING_URL;
  if (!endpoint) {
    ranking = sample;
    leaderStatus.textContent = 'Демо · рейтинг ещё не подключён';
    showRanking();
    updateRefreshButton();
    return;
  }
  refreshing = true;
  nextFetch = Date.now() + refreshInterval;
  leaderStatus.textContent = ranking ? 'Обновляем рейтинг…' : 'Загружаем рейтинг…';
  if (!ranking) skeleton();
  updateRefreshButton();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const url = new URL(endpoint);
    if (!GOOGLE_SCRIPT_URL) url.searchParams.set('a', 'top');
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    if (!response.ok) throw new Error('Rating API');
    const result = await response.json();
    const source = Array.isArray(result) ? result : (result.ok && (result.players ?? result.list));
    if (!Array.isArray(source)) throw new Error('Rating format');
    ranking = source.map(entry => cleanPlayer(GOOGLE_SCRIPT_URL ? entry : {
      nickname: entry?.n, score: entry?.s, favoriteTank: entry?.t, skinColor: entry?.skinColor
    })).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 10);
    leaderStatus.textContent = 'Обновлено в ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch {
    if (!ranking) {
      ranking = sample;
      leaderStatus.textContent = 'Рейтинг недоступен · показан пример';
    } else {
      leaderStatus.textContent = ranking === sample
        ? 'Рейтинг недоступен · показан пример' : 'Не удалось обновить · показаны прежние данные';
    }
  } finally {
    clearTimeout(timeout);
    showRanking();
    refreshing = false;
    updateRefreshButton();
  }
}

refresh.addEventListener('click', loadRanking);
showPlayer();
updateFullscreen();
loadRanking();
