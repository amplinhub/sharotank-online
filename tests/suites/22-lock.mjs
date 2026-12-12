/* v30.1: an automatic lock-on holds until the target dies or is > 45 m away — the Hornet's phase-2 flares and driving no longer drop it. */
import { client, toBoss } from '../harness.mjs';
const assert = (c, m) => { if (!c) throw new Error(m); };

export const tests = [
  { name: 'lock: Hornet phase 2 keeps the auto lock while driving and dropping flares', timeout: 120, async run(ctx) {
    const c = await client({ name: 'lock', touch: true }); ctx.clients.push(c);
    const s = await toBoss(c, { loc: 'auto', side: 'E', mission: 9 }); assert(s && s.type === 'hornet', 'no hornet');
    await c.js(() => { const D = __dbg, e = D.ENEMIES.find(x => x.boss); D.setAimMode('stick'); D.TK.hp = 99999; e.hp = e.maxHp * 0.5; e.ph = 2; e.flCD = 0; e.x = D.TK.x + 18; e.z = D.TK.z; D.AIM.manual = null; D.AIM.lockE = e; });
    let lost = 0, far = 0, flares = 0;
    for (let i = 0; i < 40; i++) {
      const r = await c.js(() => { const D = __dbg, e = D.ENEMIES.find(x => x.boss); D.TK.vx = 4 * Math.sin(D.TK.h); D.TK.vz = 4 * Math.cos(D.TK.h); D.TK.vF = 4; if (e.flCD > 9) e.flCD = 0.05;
        const d = Math.hypot(e.x - D.TK.x, e.z - D.TK.z); return { d, ok: D.AIM.lockE === e, fl: e.flCD }; });
      if (r.d <= 44 && !r.ok) lost++; if (r.d > 46) far++; if (r.fl > 0) flares++;
      await c.wait(200);
    }
    assert(lost === 0, `lock dropped ${lost} times within 45 m (far samples ${far})`);
    // beyond 45 m the lock lets go
    const away = await c.js(() => { const D = __dbg, e = D.ENEMIES.find(x => x.boss); e.x = D.TK.x + 70; e.z = D.TK.z; const lk = D.findLock(); return { held: !!lk && lk[0] === e, d: Math.hypot(e.x - D.TK.x, e.z - D.TK.z), mode: D.AIM.manual ? 'manual' : '' }; });
    assert(!away.held, 'lock held at 70 m: ' + JSON.stringify(away));
  } },
  { name: 'touch aim: swipe overrides auto lock; cover only breaks auto lock', timeout: 90, async run(ctx) {
    const c = await client({ name: 'swipe-lock', w: 390, h: 820, touch: true }); ctx.clients.push(c);
    await c.js(() => __dbg.goLocation('south', 'N'));
    assert(await c.until(() => !__dbg.transit && __dbg.LOC === 'south'), 'village did not load');
    await c.js(() => {
      const D = __dbg;
      for (const e of D.ENEMIES) if (!e.dead) D.eRemove(e);
      Object.assign(D.TK, { x: 40, z: 38, vx: 0, vz: 0, vF: 0 });
      window.testEnemy = D.spawnEnemy('bull', 40, 27);
      Object.assign(window.testEnemy, { speedW: 0, acc: 0, cd: 99 });
      D.setAimMode('swipe');
    });
    assert(await c.until(() => __dbg.AIM.lockE === window.testEnemy), 'visible enemy was not acquired');
    const touch = await c.page.context().newCDPSession(c.page);
    const send = (type, point) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    const reticle = () => c.js(() => document.querySelector('#ret').style.transform.match(/[-\d.]+/g).map(Number));
    await send('touchStart', { x: 170, y: 290 });
    await send('touchMove', { x: 198, y: 305 });
    assert(await c.until(() => __dbg.AIM.lockE === null), 'automatic lock survived an active swipe');
    const [x, y] = await reticle();
    await send('touchMove', { x: 183, y: 316 });
    await c.page.waitForFunction(([x, y]) => {
      const [rx, ry] = document.querySelector('#ret').style.transform.match(/[-\d.]+/g).map(Number);
      return Math.abs(rx - x + 30) < 2 && Math.abs(ry - y - 22) < 2;
    }, [x, y], { timeout: 5000 });
    await send('touchEnd');
    assert(await c.until(() => __dbg.AIM.lockE === window.testEnemy), 'auto lock did not return after the swipe');
    const point = await c.js(() => {
      const e = window.testEnemy;
      return __dbg.toScreen(e.x, e.y + e.hy, e.z);
    });
    await c.page.touchscreen.tap(point[0], point[1]);
    assert(await c.until(() => __dbg.AIM.manual === window.testEnemy), 'tap did not lock the target');
    await c.js(() => __dbg.dbgWall(37, 32, 43, 33, 5));
    await c.wait(300);
    assert(await c.js(() => __dbg.AIM.lockE === window.testEnemy), 'cover broke the manual lock');
    await c.js(() => { __dbg.AIM.manual = null; });
    assert(await c.until(() => __dbg.AIM.lockE === null), 'auto lock saw through the wall');
  } },
  { name: 'artillery: circles follow a moving robot and land on it', timeout: 120, async run(ctx) {
    const c = await client({ name: 'art' }); ctx.clients.push(c);
    await c.js(() => __dbg.goLocation('north', 'S')); await c.until(() => !__dbg.transit && __dbg.LOC === 'north', null, { timeout: 30000 }); await c.wait(500);
    await c.js(() => { const D = __dbg; for (const e of D.ENEMIES) if (!e.dead) D.eRemove(e); D.TK.hp = 99999; D.ST.kits.art = 1;
      const e = D.spawnEnemy('bull', D.TK.x + 4, D.TK.z + 18); e.hp = e.maxHp = 99999; e.noScrap = true; e.speedW = 0; e.acc = 0; e.cd = 99; /* only the test drags it — its own AI must not add motion */ window.__art = { e, x0: e.x, z0: e.z }; D.useArt(); });
    // drag the robot sideways at ~3 m/s while the salvo is in the air
    let miss = 0, n = 0;
    for (let i = 0; i < 30; i++) {
      const r = await c.js(() => { const D = __dbg, A = window.__art, e = A.e; const cs = D.ART.circles.filter(q => q.e === e && q.t > 1.5);
        const out = cs.map(q => Math.hypot(q.x - e.x - q.ox * (1 - 0.55 * (1 - Math.pow(1 - Math.min(1, q.t / 2), 2))), q.z - e.z - q.oz * (1 - 0.55 * (1 - Math.pow(1 - Math.min(1, q.t / 2), 2))))); e.x += 0.6; e.vx = 3; return out; });
      for (const d of r) { n++; if (d > 1.2) miss++; }
      await c.wait(200);
    }
    const moved = await c.js(() => window.__art.e.x - window.__art.x0);
    assert(moved > 10, 'robot did not move: ' + moved);
    assert(n > 0 && miss === 0, `circles did not follow the robot: ${miss} of ${n} late samples off`);
  } }
];
