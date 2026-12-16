/* «Онлайн рейтинг» (v30.0): пилот с PIN, вход с другого устройства, рейтинг по очкам, друзья (☆), карточка с 3D-машиной,
   врагами по видам и медалями, лом ползунком, сообщения → всплывающие уведомления, переписка.
   Сервер — мок Apps Script (tests/net/sheets-mock.mjs) с той же логикой, что server/sheets/core.js. */
import { client } from '../harness.mjs';
import { startSheets, loadCore, memDb, sha } from '../net/sheets-mock.mjs';
const assert = (c, m) => { if (!c) throw new Error(m); };

async function auth(c, kind, nick, pin) {
  await c.js(() => document.querySelector('#bDrv2').click());
  await c.until(() => !document.querySelector('#drvReg').hidden, null, { timeout: 5000 });
  await c.page.fill('#drvNick', nick); await c.page.fill('#drvPin', pin);
  await c.js(k => { const want = k === 'reg' ? 'Создать пилота' : 'Войти'; if (document.querySelector('#drvRegGo').textContent !== want) document.querySelector('#drvLogGo').click(); document.querySelector('#drvRegGo').click(); }, kind);
  return c.until(() => __dbg.DRV.nick || (document.querySelector('#drvMsg').classList.contains('err') && 'ERR:' + document.querySelector('#drvMsg').textContent), null, { timeout: 8000 });
}
const win = (c, boss) => c.js(b => { const D = __dbg, e = { type: b }; D.DRV.fight = { e, t: 120, hp: D.TK.hp, lost: 50, max: 100 }; D.drvBossWin(e); }, boss);

export const tests = [
  { name: 'online core: pin lock, friends only, limits, 7-day archive', timeout: 20, async run() {
    const c = loadCore(), db = memDb(c.SH_COLS); let now = 1e12; const H = p => c.shHandle(db, p, now, sha);
    assert(H({ a: 'reg', nick: 'Аня', pin: '1234' }).ok && H({ a: 'reg', nick: 'Боря', pin: '0000' }).ok, 'reg');
    assert(H({ a: 'reg', nick: 'X', pin: '12' }).err === 'nick' && H({ a: 'reg', nick: 'Вова', pin: '12a4' }).err === 'pin', 'validation');
    for (let i = 0; i < 5; i++) H({ a: 'login', nick: 'Аня', pin: '9999' });
    assert(H({ a: 'login', nick: 'Аня', pin: '1234' }).err === 'locked', 'no lock after 5 bad pins'); now += 11 * 60000;
    assert(H({ a: 'login', nick: 'аня', pin: '1234' }).ok, 'login after lock');
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'hi' }).err === 'not_friend', 'non-friend message accepted');
    H({ a: 'friend', nick: 'Аня', pin: '1234', who: 'Боря', on: '1' });
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'x'.repeat(51) }).err === 'bad', '51 chars accepted');
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'scrap', amount: 5 }).err === 'bad', '5 scrap accepted');
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'rep', amount: 1 }).err === 'bad', 'non-scrap parcel accepted');
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'привет' }).ok, 'message');
    const s = H({ a: 'sync', nick: 'Боря', pin: '0000', kills: 7, med: '["first"]' }); assert(s.inbox.length === 1 && s.me.score === 57, 'sync/score: ' + JSON.stringify(s));
    now += 8 * 864e5; H({ a: 'sync', nick: 'Боря', pin: '0000' }); assert(db.T.Messages.length === 0, 'old messages not removed');
  } },
  { name: 'online core: news feed — list for all, cached, likes/dislikes one per pilot (v30.6)', timeout: 20, async run() {
    const c = loadCore(), db = memDb(c.SH_COLS); let now = 1e12; const H = p => c.shHandle(db, p, now, sha);
    H({ a: 'reg', nick: 'Аня', pin: '1234' }); H({ a: 'reg', nick: 'Боря', pin: '0000' });
    assert(H({ a: 'news' }).news.length === 0, 'empty feed');
    db.T.News.push({ _r: 2, id: 'n2', time: now - 1000, title: 'Вторая', text: 'b', up: '', down: '', votes: '' }, { _r: 3, id: 'n1', time: now - 5000, title: 'Первая', text: 'a\nb', up: '', down: '', votes: '' }, { _r: 4, id: '', time: '', title: '', text: '', up: '', down: '', votes: '' });
    now += 61000; const L = H({ a: 'news' }).news;
    assert(L.length === 2 && L[0].id === 'n1' && L[1].title === 'Вторая', 'order / blank rows: ' + JSON.stringify(L));
    assert(H({ a: 'vote', id: 'n1', v: 1 }).err === 'auth', 'vote without login');
    assert(H({ a: 'vote', nick: 'Аня', pin: '1234', id: 'n1', v: 1 }).up === 1, 'like');
    let r = H({ a: 'vote', nick: 'Аня', pin: '1234', id: 'n1', v: 1 }); assert(r.up === 1 && r.my === 1, 'second like counted twice');
    r = H({ a: 'vote', nick: 'Боря', pin: '0000', id: 'n1', v: -1 }); assert(r.up === 1 && r.down === 1, 'dislike');
    r = H({ a: 'vote', nick: 'Аня', pin: '1234', id: 'n1', v: -1 }); assert(r.up === 0 && r.down === 2 && r.my === -1, 'switch to dislike');
    r = H({ a: 'vote', nick: 'Аня', pin: '1234', id: 'n1', v: 0 }); assert(r.down === 1 && r.my === 0, 'take back');
    assert(H({ a: 'news' }).news[0].down === 1, 'cache not refreshed after a vote');
    now=Date.parse('2026-12-13T00:00:00Z');
    const id='online-20261212';
    assert(H({a:'news'}).news.at(-1).id===id,'release in feed');
    assert(H({a:'vote',nick:'Аня',pin:'1234',id,v:1}).up===1,'release like');
    assert(H({a:'vote',nick:'Аня',pin:'1234',id,v:-1}).down===1,'release dislike');
    assert(H({a:'news'}).news.filter(n=>n.id===id).length===1,'one release');
    assert(H({ a: 'vote', nick: 'Аня', pin: '1234', id: 'zz', v: 1 }).err === 'no_news', 'unknown news');
  } },
  { name: 'online core: swear filter + 24 h mute, 10 messages a minute, cheap poll', timeout: 20, async run() {
    const c = loadCore(), db = memDb(c.SH_COLS); let now = 2e12; const H = p => c.shHandle(db, p, now, sha);
    H({ a: 'reg', nick: 'Аня', pin: '1234' }); H({ a: 'reg', nick: 'Боря', pin: '0000' }); H({ a: 'friend', nick: 'Аня', pin: '1234', who: 'Боря', on: '1' });
    // poll without new mail never reads the sheets
    let reads = 0; const rows = db.rows; db.rows = t => { reads++; return rows(t); };
    assert(H({ a: 'poll', nick: 'Боря', pin: '0000' }).inbox.length === 0 && reads === 0, 'empty poll touched the sheets: ' + reads); db.rows = rows;
    for (let i = 0; i < 10; i++) assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'го ' + i }).ok, 'msg ' + i);
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'ещё' }).err === 'spam', '11th message in a minute accepted');
    const poll=rev=>H({a:'poll',nick:'Боря',pin:'0000',rev});
    const first=poll('initial');
    assert(first.inbox.length===10&&first.unread['Аня']===10,'poll after mail');
    assert(poll('initial').unread['Аня']===10,'shared unread');
    H({a:'read',nick:'Боря',pin:'0000',who:'Аня',mid:first.inbox[8].mid});
    assert(poll(first.rev).unread['Аня']===1,'newer messages still unread');
    assert(H({ a: 'poll', nick: 'Боря', pin: '0000' }).inbox.length === 0, 'flag not cleared');
    now += 61000;
    const r = H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'ну ты и сука, xyй' });
    assert(r.ok && r.muted > now && !/сука|xyй/.test(r.text) && /^ну ты и /.test(r.text), 'swear not masked / no mute: ' + JSON.stringify(r));
    const got = H({ a: 'poll', nick: 'Боря', pin: '0000' }).inbox[0]; assert(got && got.text === r.text, 'recipient got the raw text: ' + JSON.stringify(got));
    const m = H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'привет' }); assert(m.err === 'muted' && m.until > now, 'mute not applied');
    assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'scrap', amount: 50 }).ok, 'scrap must still work while muted');
    now += 24 * 3600000 + 1000; assert(H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'привет' }).ok, 'mute did not expire');
    for (const w of ['страхую машину', 'употреблять', 'мандарин', 'небанальный', 'cocktail', 'assassin', 'хлебать', 'утварь']) assert(!c.shClean(w).bad, 'false positive: ' + w);
    for (const w of ['х у й', 'п.и.з.д.а', 'blyat', 'nahuy', 'заебал', 'fuuuck', 'sh1t', 'долбоёб']) assert(c.shClean(w).bad, 'missed: ' + w);
  } },
  { name: 'online core v5: read marks, delete (own → both, received → only me), idle pilots hidden from the rating (v30.9)', timeout: 20, async run() {
    const c = loadCore(), db = memDb(c.SH_COLS); let now = 3e12; const H = p => c.shHandle(db, p, now, sha);
    for (const [n, pin] of [['Аня', '1234'], ['Боря', '0000'], ['Amplin', '7777'], ['Вова', '5555']]) assert(H({ a: 'reg', nick: n, pin }).ok, 'reg ' + n);
    H({ a: 'friend', nick: 'Аня', pin: '1234', who: 'Боря', on: '1' }); H({ a: 'friend', nick: 'Боря', pin: '0000', who: 'Аня', on: '1' });
    const s1 = H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'раз' }); assert(s1.ok && s1.mid, 'send returns mid');
    const s2 = H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'два' });
    const card = (who, me, pin, rd) => H(Object.assign({ a: 'card', who, nick: me, pin }, rd ? { rd: '1' } : {}));
    card('Аня', 'Боря', '0000'); // background warm-up does not count as read
    assert(card('Боря', 'Аня', '1234').log.every(m => !m.read), 'read without the chat open');
    card('Аня', 'Боря', '0000', true);
    let la = card('Боря', 'Аня', '1234').log; assert(la.length === 2 && la.every(m => m.out && m.read === 1 && m.mid), 'read marks: ' + JSON.stringify(la));
    assert(H({ a: 'del', nick: 'Вова', pin: '5555', mid: s1.mid }).err === 'no_msg', 'a stranger deleted a message');
    assert(H({ a: 'del', nick: 'Боря', pin: '0000', mid: s2.mid }).ok, 'hide received');
    assert(card('Аня', 'Боря', '0000').log.length === 1 && card('Боря', 'Аня', '1234').log.length === 2, 'received message must vanish only for its addressee');
    assert(H({ a: 'del', nick: 'Аня', pin: '1234', mid: s1.mid }).ok, 'delete own');
    assert(card('Аня', 'Боря', '0000').log.length === 0 && card('Боря', 'Аня', '1234').log.length === 1, 'own message must vanish for both');
    const s3 = H({ a: 'send', nick: 'Аня', pin: '1234', to: 'Боря', kind: 'msg', text: 'три' }); H({ a: 'del', nick: 'Аня', pin: '1234', mid: s3.mid });
    assert(H({ a: 'poll', nick: 'Боря', pin: '0000' }).inbox.length === 0, 'deleted before delivery still delivered');
    // idle pilots
    const P = n => db.T.Pilots.find(x => x.nick === n); const top = () => { now += 61000; return H({ a: 'top' }).list.map(x => x.n).sort().join(','); };
    P('Аня').lastSeen = now - 31 * 864e5; P('Аня').score = 50; P('Боря').lastSeen = now - 31 * 864e5; P('Боря').score = 150; P('Amplin').lastSeen = now - 400 * 864e5; P('Amplin').score = 0;
    assert(top() === 'Amplin,Боря,Вова', 'idle filter (30 days / <100 points): ' + top());
    P('Боря').lastSeen = now - 91 * 864e5; assert(top() === 'Amplin,Вова', '90 days: ' + top());
    H({ a: 'login', nick: 'Боря', pin: '0000' }); assert(top() === 'Amplin,Боря,Вова', 'came back → shown again');
  } },
  { name: 'profile: news tab (background load, likes) and the chat field always on screen on a phone (v30.6)', timeout: 120, async run(ctx) {
    const sh = await startSheets(); ctx.onDone = () => sh.close();
    try {
      const now = Date.now();
      for (let i = 0; i < 6; i++) sh.db.T.News.push({ _r: i + 2, id: 'n' + i, time: now - (6 - i) * 864e5, title: 'Новость ' + i, text: 'Текст новости номер ' + i + '\nвторая строка', up: 0, down: 0, votes: '' });
      const a = await client({ name: 'news-a', net: { sheets: sh.url } }); ctx.clients.push(a);
      assert(await auth(a, 'reg', 'Greiv', '1234') === 'Greiv', 'Greiv');
      await a.js(() => { const D = __dbg; for (const t of ['jian', 'bull', 'drone', 'lamp', 'bomb', 'zont', 'katok', 'hive', 'factory']) for (let i = 0; i < 20; i++) D.drvKill(t, '', null);
        for (const m of ['first', 'krot', 'hornet', 'dragon', 'crypt', 'all4', 'clean', 'fast', 'shadow', 'arty', 'k100', 'ram']) D.DRV.medals[m] = Date.now(); D.DRV.syncT = 0; });
      const b = await client({ name: 'news-b', net: { sheets: sh.url }, w: 390, h: 760, touch: true }); ctx.clients.push(b);
      assert(await auth(b, 'reg', 'Fox', '0000') === 'Fox', 'Fox');
      // the feed arrives in the background, before the tab is opened
      await b.js(() => { __dbg.DRV.newsT = 0; });
      await b.until(() => (__dbg.DRV.cache.news || []).some(n=>n.id==='n5'), null, { timeout: 8000 });
      await b.js(() => document.querySelector('.drvTabs [data-t="news"]').click());
      const v = await b.js(() => { const B = document.querySelector('#drvBody'), it = [...B.querySelectorAll('.dnw[data-nid]')]; return { n: it.length, last: it.find(n=>n.dataset.nid==='n5')?.querySelector('h4').textContent, br: !!it[0].querySelector('p br'), atEnd: B.scrollHeight - B.clientHeight - B.scrollTop < 30, days: B.querySelectorAll('.dday').length, loading: /Подтягиваю|Загруж/.test(B.textContent) }; });
      assert(v.n >= 6 && v.last === 'Новость 5' && v.br && v.atEnd && v.days >= 6 && !v.loading, 'feed: ' + JSON.stringify(v));
      // like, then switch to dislike
      await b.js(() => document.querySelector('.dnw[data-nid="n5"] [data-vote="1"]').click());
      const row = () => sh.db.T.News.find(n => n.id === 'n5');
      for (let i = 0; i < 40 && (row().up !== 1 || await b.js(() => (document.querySelector('.dnw[data-nid="n5"] .dv.up.on b') || {}).textContent) !== '1'); i++) await b.wait(150);
      assert(row().up === 1 && await b.js(() => document.querySelector('.dnw[data-nid="n5"] .dv.up.on b').textContent) === '1', 'like: ' + JSON.stringify(row()));
      await b.js(() => document.querySelector('.dnw[data-nid="n5"] [data-vote="-1"]').click());
      for (let i = 0; i < 40 && (row().down !== 1 || !await b.js(() => !!document.querySelector('.dnw[data-nid="n5"] .dv.dn.on'))); i++) await b.wait(150);
      assert(row().up === 0 && row().down === 1 && await b.js(() => !!document.querySelector('.dnw[data-nid="n5"] .dv.dn.on')), 'dislike: ' + JSON.stringify(row()));
      // a new post shows up on the next background refresh, no reload of the tab
      sh.db.T.News.push({ _r: 9, id: 'n9', time: Date.now(), title: 'Свежая', text: '', up: 0, down: 0, votes: '' }); sh.db.cache.delete('news');
      await b.js(() => { __dbg.DRV.newsT = 0; });
      await b.until(() => [...document.querySelectorAll('#drvBody .dnw h4')].some(h => h.textContent === 'Свежая'), null, { timeout: 8000 });
      // the chat field of a friend with lots of medals is on screen without scrolling
      await b.js(() => { __dbg.DRV.topT = 0; }); await b.until(() => (__dbg.DRV.cache.top || []).some(x => x.n === 'Greiv'), null, { timeout: 8000 });
      await b.js(() => __dbg.drvTab('top')); await b.js(() => document.querySelector('[data-star="Greiv"]').click());
      await b.until(() => __dbg.DRV.friends.includes('Greiv'), null, { timeout: 8000 });
      await b.js(() => __dbg.drvCardOpen('Greiv'));
      await b.until(() => document.querySelectorAll('#drvCI .dmed button').length >= 10 && document.querySelector('#drvTxt'), null, { timeout: 8000 });
      const r = await b.js(() => { const t = document.querySelector('#drvTxt').getBoundingClientRect(); return [t.top, t.bottom, innerHeight]; });
      assert(r[0] > 0 && r[1] <= r[2], 'chat field off screen: ' + r);
    } finally { /* sh closed by ctx */ }
  } },
  { name: 'profile v30.9: «был … назад» in the lists, ✓✓ when read, delete and retry from the bubble menu', timeout: 200, async run(ctx) {
    const sh = await startSheets(); ctx.onDone = () => sh.close();
    try {
      const a = await client({ name: 'fox', net: { sheets: sh.url } }), b = await client({ name: 'wolf', net: { sheets: sh.url } }); ctx.clients.push(a, b);
      assert(await auth(a, 'reg', 'Лиса', '1111') === 'Лиса', 'Лиса'); assert(await auth(b, 'reg', 'Волк', '2222') === 'Волк', 'Волк');
      // Волк вне сети на время проверки: фоновая синхронизация иначе обновляет lastSeen.
      await b.page.route(sh.url + '**', r => r.fulfill({ json: {ok:false,err:'offline'} }));
      assert(await b.until(() => !__dbg.DRV.busy, null, { timeout: 8000 }), 'last profile request still pending');
      sh.db.T.Pilots.find(p => p.nick === 'Волк').lastSeen = Date.now() - 2 * 3600e3;
      sh.db.cache.delete('top');
      await a.js(() => __dbg.drvTop());
      await b.page.unroute(sh.url + '**');
      await a.js(() => __dbg.drvTab('top'));
      const row = await a.js(() => document.querySelector('#drvBody li[data-who="Волк"] .nm small').textContent);
      assert(row === 'был 2 часа назад', 'rating row: ' + row);
      assert(!(await a.js(() => /мед\./.test(document.querySelector('#drvBody').textContent))), 'medal count still in the list');
      await a.js(() => document.querySelector('[data-star="Волк"]').click()); await b.js(() => { __dbg.DRV.topT = 0; });
      await b.until(() => (__dbg.DRV.cache.top || []).some(x => x.n === 'Лиса'), null, { timeout: 8000 }); await b.js(() => __dbg.drvTab('top'));
      await b.js(() => document.querySelector('[data-star="Лиса"]').click());
      await a.until(() => __dbg.DRV.friends.includes('Волк'), null, { timeout: 8000 }); await b.until(() => __dbg.DRV.friends.includes('Лиса'), null, { timeout: 8000 });
      // Лиса writes: one tick; Волк opens the chat → two ticks at Лиса
      await a.js(() => __dbg.drvCardOpen('Волк')); await a.until(() => document.querySelector('#drvTxt'), null, { timeout: 8000 });
      await a.page.fill('#drvTxt', 'привет'); await a.js(() => document.querySelector('[data-say]').click());
      await a.until(() => { const m = document.querySelector('#drvChat .dmsg.out'); return m && !m.classList.contains('pend') && /✓/.test(m.textContent); }, null, { timeout: 8000 });
      assert(await a.js(() => !document.querySelector('#drvChat .dst.rd')), 'read before it was opened');
      await b.js(() => __dbg.drvCardOpen('Лиса'));
      for (let i = 0; i < 40 && !sh.db.T.Messages.some(m => m.read); i++) await b.wait(200);
      await a.js(() => { __dbg.DRV.chatT = 0; });
      assert(await a.until(() => { const d = document.querySelector('#drvChat .dmsg.out .dst'); return d && d.classList.contains('rd') && d.textContent === '✓✓'; }, null, { timeout: 8000 }), 'no ✓✓ after reading');
      await a.shot('read-ticks');
      // a failed send shows «!»; the bubble menu offers «Повторить», and it goes through
      await a.js(() => { const S = window.SHT_SHEETS, c0 = S.call.bind(S); window.__c0 = c0; S.call = (act, q) => act === 'send' ? Promise.resolve({ ok: false, err: 'net' }) : c0(act, q); });
      await a.page.fill('#drvTxt', 'ещё раз'); await a.js(() => document.querySelector('[data-say]').click());
      await a.until(() => document.querySelector('#drvChat .dmsg.err'), null, { timeout: 8000 });
      await a.js(() => { window.SHT_SHEETS.call = window.__c0; document.querySelector('#drvChat .dmsg.err').click(); });
      const menu = await a.js(() => [...document.querySelectorAll('.dmenu button')].map(b => b.textContent));
      assert(menu.join('|') === 'Повторить|Удалить', 'menu for a failed message: ' + menu);
      await a.wait(400); await a.shot('bubble-menu');
      await a.js(() => document.querySelector('.dmenu [data-mre]').click());
      assert(await a.until(() => !document.querySelector('#drvChat .dmsg.err') && !document.querySelector('#drvChat .dmsg.pend'), null, { timeout: 8000 }) && sh.db.T.Messages.some(m => m.text === 'ещё раз'), 'retry did not send');
      // delete own message → gone for both
      await a.js(() => { const m = [...document.querySelectorAll('#drvChat .dmsg.out')].find(x => /привет/.test(x.textContent)); m.click(); });
      assert(await a.js(() => document.querySelector('.dmenu [data-mdel]').textContent) === 'Удалить у всех', 'own sent message menu');
      await a.js(() => document.querySelector('.dmenu [data-mdel]').click());
      await a.until(() => ![...document.querySelectorAll('#drvChat .dmsg')].some(x => /привет/.test(x.textContent)), null, { timeout: 4000 });
      for (let i = 0; i < 40 && !sh.db.T.Messages.find(m => m.text === 'привет').del; i++) await a.wait(200);
      assert(sh.db.T.Messages.find(m => m.text === 'привет').del, 'delete not sent to the server');
      await b.js(() => { __dbg.DRV.chatT = 0; });
      assert(await b.until(() => { const t = document.querySelector('#drvChat').textContent; return /ещё раз/.test(t) && !/привет/.test(t); }, null, { timeout: 8000 }), 'deleted message still at the other side');
      // Волк hides a received message — only for himself
      await b.js(() => { const m = [...document.querySelectorAll('#drvChat .dmsg.in')].find(x => /ещё раз/.test(x.textContent)); m.click(); });
      assert(await b.js(() => document.querySelector('.dmenu [data-mdel]').textContent) === 'Удалить', 'received message menu');
      await b.js(() => document.querySelector('.dmenu [data-mdel]').click());
      for (let i = 0; i < 40 && !sh.db.T.Messages.find(m => m.text === 'ещё раз').hid; i++) await b.wait(200);
      await a.js(() => { __dbg.DRV.chatT = 0; }); await a.wait(1500);
      assert(await a.js(() => /ещё раз/.test(document.querySelector('#drvChat').textContent)), 'hidden message vanished for the sender too');
    } finally { await sh.close(); }
  } },
  { name: 'online rating: not configured → clear message', timeout: 60, async run(ctx) {
    const c = await client({ name: 'drv-off' }); ctx.clients.push(c);
    await c.js(() => document.querySelector('#bDrv2').click());
    const m = await c.js(() => document.querySelector('#drvMsg').textContent);
    assert(/не подключён/.test(m), 'no-server message: ' + m);
  } },
  { name: 'online rating: pilots, friends, card, scrap, messages, second device', timeout: 200, async run(ctx) {
    const sh = await startSheets(); ctx.onDone = () => sh.close();
    try {
      const a = await client({ name: 'anya', net: { sheets: sh.url } }), b = await client({ name: 'borya', net: { sheets: sh.url } }); ctx.clients.push(a, b);
      await a.js(() => { document.querySelector('[data-av="5"]') || 0; });
      assert(await auth(a, 'reg', 'Аня', '1234') === 'Аня', 'Аня not registered');
      const dup = await auth(b, 'reg', 'аня', '1111'); assert(String(dup).startsWith('ERR:') && /занят/.test(dup), 'duplicate nick accepted: ' + dup);
      assert(await auth(b, 'reg', 'Боря', '0000') === 'Боря', 'Боря not registered');

      // Аня fights: kills by type + a boss → medals, synced to the server
      await a.js(() => { const D = __dbg; for (let i = 0; i < 3; i++) D.drvKill('jian', '', null); D.drvKill('bull', 'ram', null); D.drvKill('dseg', '', null); D.ST.scrap = 1000; });
      await win(a, 'krot');
      await a.js(() => { __dbg.DRV.syncT = 0; });
      for (let i = 0; i < 40 && !/krot/.test(sh.db.T.Pilots.find(p => p.nick === 'Аня').med); i++) await a.wait(200);
      const pa = sh.db.T.Pilots.find(p => p.nick === 'Аня');
      assert(pa.kills === 4 && /"jian":3/.test(pa.kbt) && /krot/.test(pa.med) && /first/.test(pa.med), 'Аня on server: ' + JSON.stringify(pa));

      // Боря: rating shows Аня first, star → friends tab
      await b.js(() => { __dbg.DRV.topT = 0; });
      await b.until(() => (__dbg.DRV.cache.top || []).length === 2, null, { timeout: 8000 });
      await b.js(() => __dbg.drvTab('top'));
      const rows = await b.js(() => [...document.querySelectorAll('#drvBody .drvL li .nm')].map(n => n.firstChild.textContent));
      assert(rows[0] === 'Аня' && rows[1] === 'Боря', 'rating order: ' + rows);
      await b.js(() => document.querySelector('[data-star="Аня"]').click());
      await b.until(() => __dbg.DRV.friends.includes('Аня') && document.querySelector('[data-star="Аня"].on'), null, { timeout: 8000 });
      await b.js(() => __dbg.drvTab('fr'));
      assert(await b.js(() => document.querySelectorAll('#drvBody .drvL li').length) === 1, 'friends tab');

      await b.js(()=>{__dbg.DRV.unread['Аня']=11;__dbg.drvTab('top');});
      assert(await b.js(()=>document.querySelector('[data-who="Аня"] .mailBadge')?.textContent==='10+'),'rating badge');
      await b.js(()=>{__dbg.DRV.unread['Аня']=10;__dbg.drvTab('fr');});
      assert(await b.js(()=>document.querySelector('[data-who="Аня"] .mailBadge')?.textContent==='10'),'friends badge');
      await b.js(()=>{delete __dbg.DRV.unread['Аня'];});
      // Аня's card: 3D machine, kills by type, deaths, medals with descriptions
      await b.js(() => document.querySelector('#drvBody li[data-who="Аня"]').click());
      const card = await b.until(() => { const t = document.querySelector('#drvCI').textContent; return /Кузнечик/.test(t) && document.querySelector('[data-pane]') ? t : null; }, null, { timeout: 8000 });
      assert(card && /Бизон/.test(card), 'card content: ' + card);
      const cv = await b.js(() => ({ hid: document.querySelector('#drvTk').hidden, tk: document.querySelector('#drvTkN').textContent, med: document.querySelectorAll('#drvCI .dmed button').length }));
      assert(!cv.hid && /Шаротанк/.test(cv.tk) && cv.med === 2, 'card tank/medals: ' + JSON.stringify(cv));
      await b.js(() => document.querySelector('#drvCI [data-med="krot"]').click());
      assert(/Кротолов/.test(await b.js(() => document.querySelector('.dmedTx').textContent)), 'medal description');

      // scrap by number field, then a message
      const b0 = await b.js(() => __dbg.ST.scrap), a0 = await a.js(() => __dbg.ST.scrap);
      await b.js(() => document.querySelector('[data-pane="gift"]').click());
      await b.page.fill('#drvAmtN', '150'); await b.js(() => document.querySelector('[data-gift]').click());
      await b.until(() => /Отправлено/.test(document.querySelector('#drvMsg').textContent), null, { timeout: 8000 });
      assert(await b.js(() => __dbg.ST.scrap) === b0 - 150, 'sender scrap not deducted');
      await b.page.fill('#drvTxt', 'Аня, держи лом!'); await b.js(() => document.querySelector('[data-say]').click());
      // optimistic: the bubble is there at once, then gets its ✓
      assert(await b.js(() => [...document.querySelectorAll('#drvChat .dmsg.out')].some(m => /держи лом/.test(m.textContent))), 'message bubble not shown at once');
      assert(await b.until(() => document.querySelectorAll('#drvChat .dmsg').length === 2 && !document.querySelector('#drvChat .dmsg.pend'), null, { timeout: 8000 }), 'chat after sending');
      await a.js(() => { document.querySelector('#drvClose').click(); __dbg.DRV.pollT = 0; });
      assert(await a.until(s => __dbg.ST.scrap === s + 150, a0, { timeout: 8000 }), 'scrap not received');
      const note = await a.until(() => { const t = [...document.querySelectorAll('.dnote')].map(n => n.textContent).join('|'); return /ВХОДЯЩЕЕ СООБЩЕНИЕ ОТ Боря/.test(t) && /держи лом/.test(t) && /ПОСЫЛКА ОТ Боря/.test(t) ? t : null; }, null, { timeout: 6000 });
      assert(note, 'notes not shown');
      await a.shot('drv-notes');
      // tap the message → reply box, a solo game pauses; reply arrives to Боря
      await a.js(() => { const n = document.querySelector('.dnote.rep'), r = n.getBoundingClientRect(), o = { bubbles: true, clientX: r.x + 20, clientY: r.y + 10, pointerId: 7 };
        n.dispatchEvent(new PointerEvent('pointerdown', o)); n.dispatchEvent(new PointerEvent('pointerup', o)); });
      const rp = await a.js(() => ({ open: !document.querySelector('#drvReply').hidden, to: document.querySelector('#drvRepTo').textContent, paused: __dbg.PAUSED }));
      assert(rp.open && rp.to === 'Боря' && rp.paused, 'reply box: ' + JSON.stringify(rp));
      const t0 = await a.js(() => __dbg.TK.x); await a.wait(500);
      await a.page.fill('#drvRepTx', 'Спасибо!'); await a.js(() => document.querySelector('#drvRepGo').click());
      assert(await a.until(() => document.querySelector('#drvReply').hidden && !__dbg.PAUSED, null, { timeout: 8000 }), 'reply not sent / still paused: ' + await a.js(() => document.querySelector('#drvRepMsg').textContent));
      await b.js(() => { __dbg.DRV.pollT = 0; });
      assert(await b.until(() => [...document.querySelectorAll('.dnote')].some(n => /Спасибо/.test(n.textContent)), null, { timeout: 8000 }), 'reply not delivered');
      // swipe away
      await b.js(() => { const n = document.querySelector('.dnote'), r = n.getBoundingClientRect(), o = { bubbles: true, clientX: r.x + 20, clientY: r.y + 10, pointerId: 3 };
        n.dispatchEvent(new PointerEvent('pointerdown', o)); n.dispatchEvent(new PointerEvent('pointermove', { ...o, clientY: o.clientY - 90 })); n.dispatchEvent(new PointerEvent('pointerup', { ...o, clientY: o.clientY - 90 }));
        window.__sw = n.classList.contains('swipe'); });
      assert(await b.js(() => window.__sw), 'swipe effect not started');
      void t0;

      // second device: log in as Аня with the PIN, counters and medals come back
      const c = await client({ name: 'anya2', net: { sheets: sh.url } }); ctx.clients.push(c);
      const bad = await auth(c, 'login', 'Аня', '9999'); assert(String(bad).startsWith('ERR:'), 'wrong PIN accepted');
      await c.page.fill('#drvPin', '1234'); await c.js(() => document.querySelector('#drvRegGo').click());
      const back = await c.until(() => __dbg.DRV.nick === 'Аня' && __dbg.DRV.kills >= 4 && __dbg.DRV.medals.krot, null, { timeout: 8000 });
      assert(back, 'login did not restore Аня: ' + JSON.stringify(await c.js(() => [__dbg.DRV.nick, __dbg.DRV.kills, Object.keys(__dbg.DRV.medals)])));
      await c.js(() => document.querySelector('#drvMe').click());
      assert(await c.js(() => document.querySelectorAll('#drvCI .dmed button').length) === (await c.js(() => __dbg.MEDALS.length)), 'own card must list all medals');
      assert(await c.js(() => document.querySelectorAll('#drvCI .dav').length) === 9, '9 avatars');
      assert(await c.until(() => !__dbg.DRV.busy), 'previous profile request did not finish');
      await c.js(async () => {
        const d = __dbg.DRV;
        d.busy = true; // Simulate a poll in flight during the avatar change.
        try {
          document.querySelector('#drvCI [data-av="6"]').click();
          d.syncT = 0;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          if (d.syncT > 0 || !d.dirty) throw Error('busy poll consumed pending avatar sync');
        } finally { d.busy = false; }
      });
      for (let i = 0; i < 40 && sh.db.T.Pilots.find(p => p.nick === 'Аня').av !== 6; i++) await c.wait(200); // dirty clears when the request leaves
      assert(sh.db.T.Pilots.find(p => p.nick === 'Аня').av === 6, 'avatar not synced');
    } finally { await sh.close(); }
  } }
];
