/* ---- Apps Script adapter: Google Sheets as the database, a web app as the API ----
   Deploy: Расширения → Apps Script → вставить Code.gs целиком → Развертывание → Новое развертывание →
   «Веб-приложение», «Выполнять как: я», «У кого есть доступ: все» → скопировать адрес …/exec. */
/* Read-only requests (ping, rating, a card without login, an empty inbox poll) go without the lock and mostly without
   touching the sheet at all: the rating is cached for 60 s, "new mail" is a flag in CacheService. */
var GAS_RO = { ping: 1, top: 1, news: 1, matchProfile: 1 };
function doGet(e) {
  var p = (e && e.parameter) || {}, out, lock = null, now = Date.now();
  try {
    if (p.a === "review") return gasReviewResponse(shErr("bad"));
    var ro = GAS_RO[p.a] || (p.a === 'card' && !p.pin) || (p.a === 'poll' && shIdlePoll(gasDb(),p));
    if (!ro) { lock = LockService.getScriptLock(); lock.waitLock(15000); }
    out = shHandle(gasDb(), p, now, gasHash);
  }
  catch (err) { out = { ok: false, err: 'server', msg: String(err && err.message || err) }; }
  finally { if (lock) try { lock.releaseLock(); } catch (_) {} }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function gasReviewResponse(out) {
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  if (!e || !e.parameter || e.parameter.a !== 'review') return doGet(e);
  try { return gasReviewResponse(gasReview(e.parameter, Date.now())); }
  catch (_) { return gasReviewResponse(shErr('server')); }
}

// POST only. Reserve quota under the script lock, then release it before sending.
// Expiring per-browser hashes are kept for one minute, never included in mail.
function gasReview(p, now) {
  var text = String(p.text || '').trim();
  if (!text || text.length > 200 || !/^[a-f0-9]{32}$/.test(p.key || '')) return shErr('bad');
  function clean(s) { return String(s || '').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,24); }
  function number(s) { return /^\d{1,8}$/.test(s) ? s : '—'; }
  var visit = p.visitor === 'first' ? 'Первый' : p.visitor === 'return' ? 'Повторный' : 'Неизвестно';
  var modes = {menu:'Меню',solo:'Одиночная игра',ffa:'Каждый за себя',duel:'Снайперская дуэль'};
  var body = [text,'','Данные игрового клиента',
    'Позывной — ' + (clean(p.nick) || 'Гость'),
    'Визит в браузере — ' + visit,
    'Открытий с начала подсчёта — ' + number(p.visits),
    'В игре за этот сеанс, с — ' + number(p.seconds),
    'Последний режим — ' + (Object.prototype.hasOwnProperty.call(modes,p.mode) ? modes[p.mode] : '—'),
    'Тип устройства — ' + (p.device === 'touch' ? 'Сенсорный экран' : 'Компьютер'),
    'Средний FPS за сеанс — ' + (Number(p.fps) ? number(p.fps) : '—'),
    'Версия — ' + clean(p.version)].join('\n');
  var recipient = PropertiesService.getScriptProperties().getProperty('SHAROTANK_REVIEW_TO');
  var status;
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var store = PropertiesService.getScriptProperties(), day = Math.floor(now / 86400000);
    var state = JSON.parse(store.getProperty('reviews') || '{"recent":{}}');
    if (state.day !== day) { state.day = day; state.count = 0; }
    for (var k in state.recent) if (now - state.recent[k] >= 60000) delete state.recent[k];
    var key = gasHash(p.key).slice(0,24);
    if (state.recent[key] != null) return shErr('spam');
    if (state.count >= 80) return shErr('limit');
    var book = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = book.getSheetByName('Reviews');
    if (!sheet) {
      sheet = book.insertSheet('Reviews');
      sheet.appendRow(['Дата', 'Отзыв', 'Почта']);
    }
    // Prefix user text with a constant so the cell can never be a formula.
    sheet.appendRow([new Date(now), 'Отзыв — ' + body, 'В очереди']);
    status = sheet.getRange(sheet.getLastRow(), 3);
    SpreadsheetApp.flush();
    state.recent[key] = now;
    state.count++;
    store.setProperty('reviews', JSON.stringify(state));
  } finally { lock.releaseLock(); }
  return gasDeliverReview(recipient,body,status);
}

function gasDeliverReview(recipient,body,status) {
  var result = 'Нет адреса';
  try {
    if (recipient) {
      if (MailApp.getRemainingDailyQuota() < 1) result = 'Нет квоты';
      else {
        MailApp.sendEmail(recipient, 'sharotank', body);
        result = 'Принято MailApp';
      }
    }
  } catch (err) {
    result = 'Ошибка отправки';
    console.error('Review mail: ' + String(err));
  }
  status.setValue(result);
  return {ok:true, mailed:result === 'Принято MailApp'};
}

// Manual retry by the spreadsheet owner. Never exposed through doPost.
function retrySharotankReviews() {
  var recipient = PropertiesService.getScriptProperties().getProperty('SHAROTANK_REVIEW_TO');
  if (!recipient) throw Error('Настройте SHAROTANK_REVIEW_TO');
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Reviews');
  if (!sheet) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var rows = sheet.getDataRange().getValues();
    for (var i=1; i<rows.length; i++) {
      if (!['Нет адреса','Ошибка отправки','Нет квоты'].includes(rows[i][2])) continue;
      var sent = gasDeliverReview(recipient,String(rows[i][1]),sheet.getRange(i+1,3));
      SpreadsheetApp.flush();
      if (!sent.mailed) break;
    }
  } finally { lock.releaseLock(); }
}

function gasHash(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { var h = ((b + 256) % 256).toString(16); return h.length < 2 ? '0' + h : h; }).join('');
}

function gasCache() { return CacheService.getScriptCache(); }
function gasDb() {
  var ss = null, cache = {}, sheets = {}, C = gasCache();
  function sheet(t) { if (sheets[t]) return sheets[t]; ss = ss || SpreadsheetApp.getActiveSpreadsheet(); var s = ss.getSheetByName(t), cols = SH_COLS[t];
    if (!s) { s = ss.insertSheet(t); s.appendRow(cols); s.setFrozenRows(1); }
    else if (s.getLastColumn() < cols.length) s.getRange(1, 1, 1, cols.length).setValues([cols]); /* a column was added in a newer version */
    return (sheets[t] = s); }
  return {
    flagGet: function (k) { return C.get(k); },
    flagSet: function (k, v) { if (v) C.put(k, v, 21600); else C.remove(k); },
    cacheGet: function (k) { return C.get('c:' + k); },
    cachePut: function (k, v, secs) { try { C.put('c:' + k, v, secs); } catch (_) { /* > 100 KB: skip caching */ } },
    rows: function (t) {
      if (cache[t]) return cache[t];
      var s = sheet(t), n = s.getLastRow(), cols = SH_COLS[t], out = [];
      if (n > 1) s.getRange(2, 1, n - 1, cols.length).getValues().forEach(function (v, i) {
        var o = { _r: i + 2 }; cols.forEach(function (c, j) { o[c] = v[j]; }); out.push(o); });
      return (cache[t] = out);
    },
    append: function (t, obj) {
      var s = sheet(t), cols = SH_COLS[t]; s.appendRow(cols.map(function (c) { return obj[c] == null ? '' : obj[c]; }));
      obj._r = s.getLastRow(); if (cache[t]) cache[t].push(obj);
    },
    update: function (t, obj) {
      var cols = SH_COLS[t]; sheet(t).getRange(obj._r, 1, 1, cols.length).setValues([cols.map(function (c) { return obj[c] == null ? '' : obj[c]; })]);
    },
    dropHead: function (t, n) { if (n > 0) { sheet(t).deleteRows(2, n); cache[t] = null; } }
  };
}

/* Run once from the editor (▶ setup) if the tabs are missing. */
function setup() { var db = gasDb(); Object.keys(SH_COLS).forEach(function (t) { db.rows(t); }); }
