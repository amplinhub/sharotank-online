/*
 * Дополнительный рейтинг. Разворачивается в отдельном проекте Apps Script.
 * В свойствах скрипта задайте LEADERBOARD_SPREADSHEET_ID и LEADERBOARD_WRITE_TOKEN.
 * Выполните setupLeaderboard() для создания листа, затем разверните веб-приложение.
 * Чтение публичное. Запись принимает токен доверенного серверного клиента из тела запроса.
 * Этот токен нельзя помещать в app.js или отправлять из браузера.
 */

const RANK_HEADERS = ['nickname', 'score', 'skinColor', 'favoriteTank'];
const RANK_SHEET = 'Leaderboard';

function rankJson(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function rankSpreadsheet() {
  const id = PropertiesService.getScriptProperties().getProperty('LEADERBOARD_SPREADSHEET_ID');
  if (!id) throw new Error('Set LEADERBOARD_SPREADSHEET_ID');
  return SpreadsheetApp.openById(id);
}

function rankCheckHeader(sheet) {
  const actual = sheet.getRange(1, 1, 1, RANK_HEADERS.length).getValues()[0];
  if (actual.some((value, index) => value !== RANK_HEADERS[index])) throw new Error('Unexpected sheet headers');
}

function rankRows(sheet) {
  const count = sheet.getLastRow() - 1;
  return count > 0 ? sheet.getRange(2, 1, count, RANK_HEADERS.length).getValues() : [];
}

function rankPlayer(value) {
  if (!value || typeof value.nickname !== 'string' || typeof value.skinColor !== 'string' ||
      typeof value.favoriteTank !== 'string') return null;
  const nickname = value.nickname.trim();
  const favoriteTank = value.favoriteTank.trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,47}$/u.test(nickname) ||
      !Number.isSafeInteger(value.score) || value.score < 0 ||
      !/^#[0-9a-f]{6}$/i.test(value.skinColor) ||
      (favoriteTank && !/^[\p{L}\p{N}][\p{L}\p{N} «»()._-]{0,59}$/u.test(favoriteTank))) return null;
  return { nickname, score: value.score, skinColor: value.skinColor, favoriteTank };
}

function setupLeaderboard() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = rankSpreadsheet();
    const sheet = spreadsheet.getSheetByName(RANK_SHEET) || spreadsheet.insertSheet(RANK_SHEET);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, RANK_HEADERS.length).setValues([RANK_HEADERS]);
      sheet.setFrozenRows(1);
    }
    rankCheckHeader(sheet);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  try {
    const sheet = rankSpreadsheet().getSheetByName(RANK_SHEET);
    if (!sheet) return rankJson({ ok: false, err: 'setup_required' });
    rankCheckHeader(sheet);
    const players = rankRows(sheet)
      .map(([nickname, score, skinColor, favoriteTank]) => rankPlayer({ nickname, score, skinColor, favoriteTank }))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname, 'ru'))
      .slice(0, 10);
    return rankJson({ ok: true, players });
  } catch {
    return rankJson({ ok: false, err: 'server' });
  }
}

function doPost(e) {
  const contents = e && e.postData && e.postData.contents;
  if (typeof contents !== 'string' || contents.length > 4096) return rankJson({ ok: false, err: 'invalid_body' });
  let value;
  try {
    value = JSON.parse(contents);
  } catch {
    return rankJson({ ok: false, err: 'invalid_body' });
  }
  const token = PropertiesService.getScriptProperties().getProperty('LEADERBOARD_WRITE_TOKEN');
  if (!token || !value || value.token !== token) return rankJson({ ok: false, err: 'unauthorized' });
  const player = rankPlayer(value);
  if (!player) return rankJson({ ok: false, err: 'invalid_player' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return rankJson({ ok: false, err: 'busy' });
  try {
    const sheet = rankSpreadsheet().getSheetByName(RANK_SHEET);
    if (!sheet) return rankJson({ ok: false, err: 'setup_required' });
    rankCheckHeader(sheet);
    const entries = rankRows(sheet);
    const index = entries.findIndex(row => String(row[0]).trim().toLowerCase() === player.nickname.toLowerCase());
    const previous = entries[index];
    const row = [previous ? previous[0] : player.nickname, Math.max(previous ? Number(previous[1]) || 0 : 0, player.score), player.skinColor, player.favoriteTank];
    if (previous) sheet.getRange(index + 2, 1, 1, row.length).setValues([row]);
    else sheet.appendRow(row);
    SpreadsheetApp.flush();
    return rankJson({ ok: true });
  } catch {
    return rankJson({ ok: false, err: 'server' });
  } finally {
    lock.releaseLock();
  }
}
