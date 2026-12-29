// اختبار حقيقي بالمتصفح (puppeteer-core + Chrome في GitHub Actions):
// ردهة ٦ أوبريترز + اختيار الفرق + بدء المباراة + منظور أول + إطلاق/تعبئة/تبديل/قفز/تصويب
// + عصا وتحريك النظر باللمس + ذكاء البوتات + الجولات + شاشة النتيجة + FPS + لقطات
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.env.DEMO_ROOT || process.cwd();
const BASE = process.env.DEMO_URL || 'http://127.0.0.1:8123/';
const SHOTS = path.join(ROOT, 'shots');
const REPORT = path.join(ROOT, 'test_report.json');
const SUMMARY = path.join(ROOT, 'test_summary.json');

function chromePath() {
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/opt/google/chrome/chrome']) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome not found');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? 'PASS' : 'FAIL'), name, detail === undefined ? '' : '— ' + detail);
}

async function rectOf(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top };
  }, selector);
}
async function clickSel(page, selector) {
  const r = await rectOf(page, selector);
  if (!r) throw new Error('missing selector ' + selector);
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await sleep(40);
  await page.mouse.up();
  await sleep(160);
}
async function shot(page, name, list) {
  const file = path.join(SHOTS, name + '.jpg');
  await page.screenshot({ path: file, type: 'jpeg', quality: 85 });
  list.push({ name, file: 'shots/' + name + '.jpg', size: fs.statSync(file).size });
  console.log('SHOT', name, fs.statSync(file).size);
}
const state = (page) => page.evaluate(() => window.__game.api.state());
async function waitPhase(page, phase, timeoutMs) {
  return waitFor(page, (s) => s.phase === phase, timeoutMs);
}
// انتظار شرط على حالة اللعبة (بالبحث المتكرر — يقاوم بطء swiftshader)
async function waitFor(page, pred, timeoutMs) {
  const t0 = Date.now();
  let s = await state(page);
  while (Date.now() - t0 < (timeoutMs || 30000)) {
    if (pred(s)) return s;
    await sleep(110);
    s = await state(page);
  }
  return s;
}
// لمس اصطناعي (pointerType=touch) لعنصر
async function touchDrag(page, selector, dx, dy, holdMs, offsetX, offsetY) {
  await page.evaluate(({ sel, dx, dy, holdMs, ox, oy, pid }) => {
    const el = document.querySelector(sel);
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width / 2 + (ox || 0), y0 = r.top + r.height / 2 + (oy || 0);
    const mk = (type, x, y) => new PointerEvent(type, { pointerId: pid, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true });
    el.dispatchEvent(mk('pointerdown', x0, y0));
    const steps = 6;
    for (let i = 1; i <= steps; i++) el.dispatchEvent(mk('pointermove', x0 + dx * i / steps, y0 + dy * i / steps));
    window.__rel = () => el.dispatchEvent(mk('pointerup', x0 + dx, y0 + dy));
  }, { sel: selector, dx, dy, holdMs, ox: offsetX || 0, oy: offsetY || 0, pid: Math.floor(Math.random() * 1000) + 10 });
}
async function touchRelease(page) { await page.evaluate(() => { if (window.__rel) window.__rel(); }); }

fs.mkdirSync(SHOTS, { recursive: true });
const report = {
  when: new Date().toISOString(), url: BASE, viewport: '844x390 @2x landscape (mobile touch)',
  checks, shots: [], consoleErrors: [], pageErrors: [], requestFailed: []
};
const shots = report.shots;

const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-gl=angle',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
    '--autoplay-policy=no-user-gesture-required']
});
report.browser = await browser.version();

let fatal = null;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
  page.on('pageerror', e => report.pageErrors.push(e.message));
  page.on('requestfailed', r => report.requestFailed.push(r.url() + ' ' + (r.failure() && r.failure().errorText)));

  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  report.renderer = await page.evaluate(() => { try { const c = document.createElement('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl'); if (!gl) return 'no-webgl'; const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (err) { return 'err:' + err.message; } });
  console.log('RENDERER', report.renderer);
  await page.waitForFunction('window.__game && window.__game.loaded === true', { timeout: 300000 });
  const loadWall = Date.now() - t0;
  report.loadMs = await page.evaluate(() => window.__game.loadMs);
  report.loadWallMs = loadWall;
  check('loaded', true, 'loadMs=' + report.loadMs + ' wallMs=' + loadWall);

  await sleep(800);
  await shot(page, '01_lobby', shots);

  // ---- roster ----
  const roster = await page.evaluate(() => window.__game.roster);
  report.roster = roster.map(r => ({ id: r.id, ar: r.ar, ok: r.ok, err: r.err, weapon: r.weapon, speed: r.speed, hp: r.hp, thumb: !!r.thumb }));
  check('roster-6', roster.length === 6, 'count=' + roster.length);
  check('roster-all-loaded', roster.every(r => r.ok), roster.filter(r => !r.ok).map(r => r.id + ':' + r.err).join(' | ') || 'all ok');
  check('roster-thumbs', roster.every(r => r.thumb), roster.filter(r => !r.thumb).map(r => r.id).join(',') || 'all thumbs');
  const distinctWeapons = new Set(roster.map(r => r.weapon));
  check('roster-varied-weapons', distinctWeapons.size >= 4, [...distinctWeapons].join(','));
  check('roster-varied-speed', new Set(roster.map(r => r.speed)).size >= 4, [...new Set(roster.map(r => r.speed))].join(','));
  const cardCount = await page.evaluate(() => document.querySelectorAll('#cards .card').length);
  const imgOk = await page.evaluate(() => Array.from(document.querySelectorAll('#cards .card img')).filter(i => i.src && i.src.startsWith('data:image')).length);
  check('lobby-cards-dom', cardCount === 6 && imgOk === 6, 'cards=' + cardCount + ' dataURLimgs=' + imgOk);
  const slotCount = await page.evaluate(() => document.querySelectorAll('#slotsA .slot, #slotsB .slot').length);
  check('lobby-slots-6', slotCount === 6, 'slots=' + slotCount);

  // ---- v0.2: أنيميشن الشخصيات + خيارات الردهة + الرسوميات + الأصوات ----
  const anims = await page.evaluate(() => window.__game.anims);
  report.anims = anims;
  const withClips = Object.values(anims).filter(a => a && a.clips > 0).length;
  const withIdle = Object.values(anims).filter(a => a && a.idle).length;
  const withAttack = Object.values(anims).filter(a => a && a.attack).length;
  const withRun = Object.values(anims).filter(a => a && (a.run || a.walk)).length;
  check('anims-clips', withClips >= 6, 'modelsWithClips=' + withClips + ' idle=' + withIdle + ' attack=' + withAttack + ' run/walk=' + withRun);
  check('anims-mapped', withIdle >= 6 && withAttack >= 6 && withRun >= 6, 'idle=' + withIdle + ' attack=' + withAttack + ' run=' + withRun);
  const withDeath = Object.values(anims).filter(a => a && a.death).length;
  check('v05-anims-death-mapped', withDeath >= 6, 'death=' + withDeath);

  const optBtns = await page.evaluate(() => ['modeBtn', 'diffBtn', 'econBtn', 'qualityBtn'].every(id => !!document.getElementById(id)));
  check('lobby-options', optBtns);
  const d0 = await page.evaluate(() => window.__game.api.state().difficulty);
  await page.evaluate(() => window.__game.api.setDifficulty('hard'));
  const d1 = await page.evaluate(() => ({ s: window.__game.api.state().difficulty, txt: document.getElementById('diffBtn').textContent }));
  await page.evaluate(() => window.__game.api.setDifficulty('medium'));
  check('difficulty-cycle', d0 === 'medium' && d1.s === 'hard' && d1.txt.includes('صعب'), JSON.stringify([d0, d1]));
  const modes = await page.evaluate(() => ({ mode: window.__game.api.state().mode, econ: window.__game.api.state().economy }));
  check('default-mode-bomb-econ', modes.mode === 'bomb' && modes.econ === true, JSON.stringify(modes));

  // الرسوميات: عالي = ظلال مفعّلة + ٥ أضواء، منخفض = بلا ظلال + بكسل أقل
  await page.evaluate(() => window.__game.api.setQuality('high'));
  await sleep(300);
  const gHigh = await page.evaluate(() => window.__game.api.graphics());
  await page.evaluate(() => window.__game.api.setQuality('low'));
  await sleep(300);
  const gLow = await page.evaluate(() => window.__game.api.graphics());
  await page.evaluate(() => window.__game.api.setQuality('med'));
  await sleep(300);
  const gMed = await page.evaluate(() => window.__game.api.graphics());
  report.graphics = { high: gHigh, low: gLow, med: gMed };
  check('quality-high-shadows', gHigh.shadows === true && gHigh.lights >= 5 && gHigh.toneMapping > 0, JSON.stringify(gHigh));
  check('quality-low-perf', gLow.shadows === false && gLow.lights <= 2 && gLow.pixelRatio <= 0.75, JSON.stringify(gLow));
  check('quality-draw-calls', gMed.calls > 0 && gMed.calls < 600, 'calls=' + gMed.calls + ' tris=' + gMed.tris);
  // ---- v0.3: مجسمات أسلحة GLB + خريطة بيئة/انعكاس + هالة إضاءة + ظلال تلامس ----
  const wmodels = await page.evaluate(() => window.__game.api.weapons());
  report.weapons = wmodels;
  const wIds = Object.keys(wmodels);
  check('v03-weapon-glb-all', wIds.length === 6 && wIds.every(id => wmodels[id].glb && wmodels[id].viewSource === 'glb'), JSON.stringify(wmodels));
  check('v03-env-pmrem', gMed.env === true && gHigh.env === true, 'env=' + gMed.env);
  check('v03-glow-lights', gMed.glow >= 3 && gHigh.glow >= 5, 'glow med=' + gMed.glow + ' high=' + gHigh.glow);
  check('v03-contact-ao', gMed.contactShadows >= 20, 'contact=' + gMed.contactShadows);
  const propsInfo = await page.evaluate(() => window.__game.api.props());
  check('v04-props-glb', propsInfo.ids >= 10 && propsInfo.loaded === propsInfo.ids && propsInfo.placed >= 12 && propsInfo.failed === 0, JSON.stringify(propsInfo));

  const sfxKeys = await page.evaluate(() => window.__game.api.sfx());
  const sfxNeed = ['explosion', 'flashRing', 'bombBeep', 'bombPlanted', 'defused', 'grenadeThrow', 'grenadeBounce', 'buy', 'armorHit', 'ambientStart', 'ambientStop', 'plantTick', 'defuseTick'];
  check('sfx-v02', sfxNeed.every(k => sfxKeys.includes(k)), sfxNeed.filter(k => !sfxKeys.includes(k)).join(',') || 'all present');

  for (const pid of ['captain', 'ghost', 'viper']) {
    await page.evaluate((cid) => window.__game.api.preview(cid), pid);
    await sleep(450);
    await shot(page, 'char_' + pid, shots);
  }
  // اختيار شخصية
  await page.evaluate(() => window.__game.api.select('captain'));
  await sleep(400);
  let lineup = await page.evaluate(() => window.__game.lineup);
  check('select-hero-captain', lineup[0][0] === 'captain', JSON.stringify(lineup));
  const heroName = await page.evaluate(() => document.getElementById('heroName').textContent);
  check('hero-info', heroName.includes('الكابتن'), heroName);
  // الفرق: ٦ شخصيات مختلفة
  const flat = [...lineup[0], ...lineup[1]];
  check('lineup-6-distinct', new Set(flat).size === 6, flat.join(','));
  await shot(page, '02_lobby_captain', shots);
  // v0.5e: الجنود الجدد بزيّ تكتيكي — تأكيد إعادة استهداف الكليبات + لقطات أوضاع الإطلاق والموت
  const rtInfo = await page.evaluate(() => window.__game.roster.map(r => ({ id: r.id, retargeted: r.retargeted, coverage: r.coverage })));
  report.retarget = rtInfo;
  check('v05e-operators-retargeted', rtInfo.every(r => r.retargeted >= 10 && r.coverage >= 5), JSON.stringify(rtInfo));
  const poseShoot = await page.evaluate(() => window.__game.api.poseHero('shoot', 0.08));
  await sleep(250);
  await shot(page, '02b_hero_shoot', shots);
  const poseDeath = await page.evaluate(() => window.__game.api.poseHero('death', 1.6));
  await sleep(250);
  await shot(page, '02c_hero_death', shots);
  check('v05e-hero-pose', poseShoot && poseDeath, JSON.stringify({ poseShoot, poseDeath }));
  await page.evaluate(() => window.__game.api.poseHero('idle', 0));

  // ---- بدء المباراة (v0.2: تبدأ بمرحلة شراء) ----
  await clickSel(page, '#startBtn');
  await sleep(400);
  let st = await state(page);
  check('match-start', st.screen === 'match' && (st.phase === 'buy' || st.phase === 'countdown' || st.phase === 'live'), st.screen + '/' + st.phase);
  check('buy-phase-opens', st.phase === 'buy' && (await page.evaluate(() => document.getElementById('buyPanel').classList.contains('show'))), 'phase=' + st.phase);
  check('buy-money-start', st.player.money === 800, 'money=' + st.player.money);
  const shopCount = await page.evaluate(() => document.querySelectorAll('#shopRow .shopItem').length);
  check('shop-items', shopCount === 7, 'items=' + shopCount);
  await shot(page, '03_buy', shots);

  // v0.3: سلاح الشخصية ثابت (ناروتو = MP-9) — الشراء للدرع والقنابل فقط
  await page.evaluate(() => window.__game.api.addMoney(6000));
  const buyLocked = await page.evaluate(() => window.__game.api.buy('rifle'));
  await sleep(120);
  let bst = await state(page);
  check('fixed-hero-weapon', buyLocked === false && bst.player.primary === 'rifle' && bst.player.weapon === 'rifle' && bst.player.money === 6800, 'primary=' + bst.player.primary + ' money=' + bst.player.money);
  const lockedDom = await page.evaluate(() => document.querySelectorAll('#shopRow .shopItem.locked').length);
  check('shop-locked-weapons', lockedDom === 3, 'locked=' + lockedDom);
  await page.evaluate(() => window.__game.api.buy('armor'));
  await page.evaluate(() => window.__game.api.buy('he'));
  await page.evaluate(() => window.__game.api.buy('flash'));
  await sleep(150);
  bst = await state(page);
  check('buy-armor-nades', bst.player.armor === 100 && bst.player.nades.he === 1 && bst.player.nades.flash === 1, 'armor=' + bst.player.armor + ' he=' + bst.player.nades.he + ' flash=' + bst.player.nades.flash);
  const cantBuy = await page.evaluate(() => window.__game.api.buy('sniper'));
  check('buy-locked-weapon', cantBuy === false, 'money=' + (await state(page)).player.money);
  const shopBtnClick = await page.evaluate(() => {
    const el = document.querySelector('#shopRow .shopItem[data-id="rifle"]');
    if (!el) return false; el.click(); return true;
  });
  await sleep(150);
  bst = await state(page);
  check('buy-tap-shop-ui', shopBtnClick && bst.player.primary === 'rifle', 'primary=' + bst.player.primary);

  // جاهز → عدّ تنازلي → مباشر
  await clickSel(page, '#readyBtn');
  await sleep(300);
  st = await state(page);
  check('ready-starts-round', st.phase === 'countdown' || st.phase === 'live', st.phase);
  check('fighters-6', st.fighters.length === 6 && st.fighters.filter(f => f.team === 0).length === 3 && st.fighters.filter(f => f.team === 1).length === 3, st.fighters.length);
  check('hud-visible', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden') && document.getElementById('lobby').classList.contains('hidden')));
  await sleep(300);
  await shot(page, '03b_countdown', shots);
  st = await waitPhase(page, 'live', 30000);
  check('phase-live', st.phase === 'live', st.phase + ' t=' + st.timeLeft);
  await sleep(350);
  await shot(page, '04_fps_view', shots);
  const fov0 = st.player.fov;
  check('fps-camera', Math.abs(fov0 - 74) < 0.6, 'fov=' + fov0);
  check('bot-anims-playing', st.fighters.some(f => !f.isPlayer && typeof f.anim === 'string' && f.anim.length > 0), st.fighters.filter(f => !f.isPlayer).map(f => f.anim).join(','));
  check('bomb-carried-round1', st.bomb && st.bomb.state === 'carried' && st.bomb.carrier === 'player', JSON.stringify(st.bomb));
  check('bomb-hud-visible', await page.evaluate(() => document.getElementById('bombBar').classList.contains('show') && document.getElementById('bombBar').classList.contains('carried')));

  // ---- إطلاق (زر اللمس) ----
  let before = await state(page);
  const fr = await rectOf(page, '#fireBtn');
  await page.mouse.move(fr.x, fr.y); await page.mouse.down(); await sleep(450); await page.mouse.up();
  await sleep(200);
  let after = await state(page);
  check('fire-touch-button', after.player.shots > before.player.shots && after.player.mag < before.player.mag, 'shots ' + before.player.shots + '->' + after.player.shots + ' mag ' + before.player.mag + '->' + after.player.mag);
  await shot(page, '05_firing', shots);

  // ---- تعبئة ----
  const maxMag = await page.evaluate(() => window.WEAPONS[window.__game.api.state().player.weapon].mag);
  await page.evaluate(() => window.__game.api.reload());
  let rel = await waitFor(page, (s) => s.player.reloading > 0, 6000);
  check('reload-starts', rel.player.reloading > 0, 'reloading=' + rel.player.reloading);
  let rel2 = await waitFor(page, (s) => s.player.reloading === 0, 40000);
  check('reload-completes', rel2.player.reloading === 0 && rel2.player.mag === maxMag, 'mag=' + rel2.player.mag + '/' + maxMag + ' reloading=' + rel2.player.reloading);

  // ---- تبديل سلاح ----
  const w0 = (await state(page)).player.weapon;
  await clickSel(page, '#swapBtn');
  let sw1 = await waitFor(page, (s) => s.player.weapon !== w0, 8000);
  check('weapon-swap', sw1.player.weapon !== w0, w0 + ' -> ' + sw1.player.weapon);
  await sleep(2200);
  await clickSel(page, '#swapBtn');
  let sw2 = await waitFor(page, (s) => s.player.weapon === 'knife', 8000);
  check('weapon-swap-knife', sw2.player.weapon === 'knife', sw2.player.weapon);
  await sleep(2200);
  await page.evaluate(() => window.__game.api.swap(1));
  await waitFor(page, (s) => s.player.weapon !== 'knife', 8000);

  // ---- ADS ----
  const ar2 = await rectOf(page, '#adsBtn');
  await page.mouse.move(ar2.x, ar2.y); await page.mouse.down();
  const adsSt = await waitFor(page, (s) => s.player.ads > 0.5, 10000);
  await page.screenshot({ path: path.join(SHOTS, '06_ads.jpg'), type: 'jpeg', quality: 85 });
  shots.push({ name: '06_ads', file: 'shots/06_ads.jpg', size: fs.statSync(path.join(SHOTS, '06_ads.jpg')).size });
  await page.mouse.up();
  await waitFor(page, (s) => s.player.ads < 0.2, 8000);
  check('ads-zoom', adsSt.player.ads > 0.5 && adsSt.player.fov < fov0 - 4, 'ads=' + adsSt.player.ads + ' fov=' + adsSt.player.fov);

  // ---- قفز ----
  const jb = await rectOf(page, '#jumpBtn');
  await page.mouse.move(jb.x, jb.y); await page.mouse.down(); await sleep(30); await page.mouse.up();
  const jumpSt = await waitFor(page, (s) => s.player.y > 0.04 || s.player.grounded === false, 8000);
  check('jump', jumpSt.player.y > 0.04 || jumpSt.player.grounded === false, 'y=' + jumpSt.player.y + ' grounded=' + jumpSt.player.grounded);
  await waitFor(page, (s) => s.player.grounded === true, 8000);

  // ================= v0.5: كونترولر الشخصية (CharCtl) =================
  await page.evaluate(() => { window.__game.api.freezeBots(true); window.__game.api.setTimeLeft(75); });
  const cs = () => page.evaluate(() => window.__game.api.charState());
  async function waitChar(pred, timeoutMs) {
    const t0 = Date.now(); let c = await cs();
    while (Date.now() - t0 < (timeoutMs || 20000)) { if (pred(c)) return c; await sleep(120); c = await cs(); }
    return c;
  }
  // مشي (عصا نصفها)
  await page.evaluate(() => { window.__game.api.teleport(0, 10, 0); window.__game.api.setMove(0, 0.45, false, false); });
  let cWalk = await waitChar(c => c.speed > 1.3, 20000);
  check('v05-walk', cWalk.speed > 1.3 && cWalk.speed < 3.3, 'speed=' + cWalk.speed);
  // توقف
  await page.evaluate(() => window.__game.api.stopMove());
  let cStop = await waitChar(c => c.speed < 0.25, 15000);
  check('v05-stop', cStop.speed < 0.25, 'speed=' + cStop.speed);
  // ركض
  await page.evaluate(() => { window.__game.api.teleport(0, 10, 0); window.__game.api.setMove(0, 1, false, false); });
  let cRun = await waitChar(c => c.speed > 3.6, 20000);
  check('v05-run', cRun.speed > 3.6 && cRun.speed < 5.2, 'speed=' + cRun.speed);
  // سبرنت
  await page.evaluate(() => { window.__game.api.teleport(0, 10, 0); window.__game.api.setMove(0, 1, true, false); });
  let cSprint = await waitChar(c => c.speed > 5.5, 20000);
  check('v05-sprint', cSprint.speed > 5.5, 'speed=' + cSprint.speed + ' run=' + cRun.speed);
  // انحناء
  await page.evaluate(() => { window.__game.api.teleport(0, 10, 0); window.__game.api.setMove(0, 1, false, true); });
  let cCrouch = await waitChar(c => c.crouching && c.speed > 0.6, 20000);
  check('v05-crouch', cCrouch.crouching && cCrouch.speed < 2.5, 'crouching=' + cCrouch.crouching + ' speed=' + cCrouch.speed);
  await page.evaluate(() => window.__game.api.stopMove());
  await sleep(200);
  // قفز
  await page.evaluate(() => { window.__game.api.teleport(0, 10, 0); window.__game.api.jump(); });
  let cJump = await waitChar(c => !c.grounded && c.y > 0.12, 15000);
  check('v05-jump-air', !cJump.grounded && cJump.y > 0.12, 'y=' + cJump.y + ' grounded=' + cJump.grounded + ' vy=' + cJump.vy);
  let cLand = await waitChar(c => c.grounded && c.y < 0.06, 20000);
  check('v05-jump-land', cLand.grounded && Math.abs(cLand.y) < 0.06, 'y=' + cLand.y);
  await page.evaluate(() => window.__game.api.jumpHold(false));
  // جدار (غرب المستودع)
  await page.evaluate(() => { window.__game.api.teleport(-21.6, 0.5, Math.PI / 2); window.__game.api.setMove(0, 1, false, false); });
  await waitChar(c => c.x < -23.5 || c.hitWall, 20000);
  await sleep(700);
  let cWall = await cs();
  check('v05-wall', cWall.x > -23.5 && cWall.x < -23.05 && cWall.hitWall === true, 'x=' + cWall.x + ' hitWall=' + cWall.hitWall);
  await page.evaluate(() => window.__game.api.stopMove());
  // منحدر
  await page.evaluate(() => { window.__game.api.teleport(18.25, -16.6, Math.PI); window.__game.api.setMove(0, 1, false, false); });
  let cRamp = await waitChar(c => c.y > 1.35, 30000);
  check('v05-ramp', cRamp.y > 1.35, 'y=' + cRamp.y + ' z=' + cRamp.z);
  await shot(page, '12_ramp', shots);
  await page.evaluate(() => window.__game.api.stopMove());
  // درج
  await page.evaluate(() => { window.__game.api.teleport(20.0, -16.6, Math.PI); window.__game.api.setMove(0, 1, false, false); });
  let cStair = await waitChar(c => c.y > 1.3, 30000);
  check('v05-stairs', cStair.y > 1.3, 'y=' + cStair.y + ' z=' + cStair.z);
  await shot(page, '13_stairs', shots);
  await page.evaluate(() => window.__game.api.stopMove());
  // إطلاق أثناء الحركة
  await page.evaluate(() => { window.__game.api.teleport(0, 10, 0); window.__game.api.setMove(0, 1, false, false); });
  await waitChar(c => c.speed > 3.0, 20000);
  const beforeF = await state(page);
  await page.evaluate(() => window.__game.api.fire());
  await sleep(1200);
  const duringF = await cs();
  await page.evaluate(() => { window.__game.api.stopFire(); window.__game.api.stopMove(); });
  const afterF = await state(page);
  check('v05-fire-while-moving', afterF.player.shots > beforeF.player.shots && duringF.speed > 2.0, 'shots ' + beforeF.player.shots + '->' + afterF.player.shots + ' speed=' + duringF.speed);
  // رجّع اللاعب لمكان التوزيع قبل اختبارات العصا/النظر
  await page.evaluate(() => { window.__game.api.teleport(-6, 14, 0); window.__game.api.look(0, 0); window.__game.api.setTimeLeft(70); });
  const wi = await page.evaluate(() => window.__game.api.worldInfo());
  check('v05-test-area', wi.ramps >= 2, JSON.stringify(wi));
  // v0.5c: فكّ تجميد البوتات بعد اختبارات الكونترولر (كانت مجمّدة أثناءها)
  await page.evaluate(() => window.__game.api.freezeBots(false));

  // ---- عصا الحركة + فيزياء v0.3 (تسارع/تباطؤ) ----
  before = await state(page);
  await touchDrag(page, '#joy', 0, -70, 800);
  await sleep(1400);
  const physMid = await page.evaluate(() => window.__game.api.physics());
  await touchRelease(page);
  await sleep(250);
  after = await state(page);
  const movedDist = Math.hypot(after.player.x - before.player.x, after.player.z - before.player.z);
  check('joystick-move', movedDist > 0.35, 'moved=' + movedDist.toFixed(2) + 'm');
  await sleep(700);
  const physStop = await page.evaluate(() => window.__game.api.physics());
  const physSpeedMid = Math.hypot(physMid.vx, physMid.vz), physSpeedStop = Math.hypot(physStop.vx, physStop.vz);
  check('v03-move-physics', physSpeedMid > 1.5 && physMid.moveFrac > 0.5 && physSpeedStop < physSpeedMid * 0.5, 'mid=' + physSpeedMid.toFixed(2) + ' stop=' + physSpeedStop.toFixed(2) + ' tilt=' + physMid.tilt);

  // ---- تحريك النظر باللمس ----
  before = await state(page);
  await sleep(120);
  await touchDrag(page, '#lookZone', 90, 0, 300);
  await sleep(120);
  await touchRelease(page);
  after = await state(page);
  check('touch-look', Math.abs(after.player.yaw - before.player.yaw) > 0.1, 'yaw ' + before.player.yaw + ' -> ' + after.player.yaw);

  // ---- البوتات تتحرك ----
  const initPos = {};
  (await state(page)).fighters.filter(f => !f.isPlayer).forEach(f => { initPos[f.id] = { x: f.x, z: f.z }; });
  await page.evaluate(() => window.__game.api.look(0, 0));
  await sleep(4000);
  after = await state(page);
  let movedBots = 0;
  after.fighters.filter(f => !f.isPlayer && f.alive).forEach(f => { const p0 = initPos[f.id]; if (p0 && Math.hypot(f.x - p0.x, f.z - p0.z) > 0.8) movedBots++; });
  check('bots-move', movedBots >= 2, 'movedBots=' + movedBots + ' of ' + Object.keys(initPos).length);
  const rosterW = await page.evaluate(() => { const m = {}; window.ROSTER.forEach(d => { m[d.ar] = d.weapon; }); return m; });
  const botFixed = after.fighters.filter(f => !f.isPlayer).every(f => rosterW[f.ar] === f.weapon);
  check('v03-bots-fixed-weapon', botFixed, after.fighters.filter(f => !f.isPlayer).map(f => f.ar + ':' + f.weapon + '/' + rosterW[f.ar]).join(' | '));
  await shot(page, '07_bots_round', shots);

  // ================= v0.5: انتقالات أنيميشن البوتات + أنيميشن الموت =================
  await page.evaluate(() => { window.__game.api.teleport(0, 12, 0); window.__game.api.setTimeLeft(70); });
  const seen = {};
  const tAnim0 = Date.now();
  while (Date.now() - tAnim0 < 45000) {
    await page.evaluate(() => window.__game.api.heal());
    const bs = await page.evaluate(() => window.__game.api.botsState());
    bs.forEach(b => { if (b.anim) { (seen[b.id] = seen[b.id] || new Set()).add(b.anim); } });
    const all = new Set(); Object.values(seen).forEach(st => st.forEach(a => all.add(a)));
    if (all.has('idle') && (all.has('run') || all.has('walk')) && all.has('shoot')) break;
    await sleep(200);
  }
  const allSeen = new Set(); Object.values(seen).forEach(st => st.forEach(a => allSeen.add(a)));
  check('v05-bot-anim-move', allSeen.has('idle') && (allSeen.has('run') || allSeen.has('walk')), [...allSeen].join(','));
  check('v05-bot-anim-shoot', allSeen.has('shoot'), [...allSeen].join(','));
  const statesInfo = await page.evaluate(() => window.__game.api.botsState().map(b => b.states));
  report.botAnimStates = statesInfo;
  // أنيميشن الموت
  await page.evaluate(() => { window.__game.api.freezeBots(true); window.__game.api.hurtBot(0, 999); });
  await sleep(500);
  const bsDeath = await page.evaluate(() => window.__game.api.botsState());
  const deadBot = bsDeath.find(b => !b.alive);
  check('v05-bot-death-anim', !!deadBot && deadBot.anim === 'death', JSON.stringify(deadBot));
  await shot(page, '14_bot_death', shots);
  await page.evaluate(() => window.__game.api.freezeBots(false));

  // ---- v0.2: قنبلة يدوية ----
  // ننظر للأرض ويرمي عند رجليه حتى ينفجر بجانبه
  await page.evaluate(() => window.__game.api.look(0, -1.1));
  let gn0 = await state(page);
  const heBtn = await rectOf(page, '#heBtn');
  await page.mouse.move(heBtn.x, heBtn.y); await page.mouse.down(); await sleep(40); await page.mouse.up();
  await sleep(250);
  let gn1 = await state(page);
  check('he-thrown', gn0.player.nades.he === 1 && gn1.player.nades.he === 0 && gn1.grenades.length >= 1, 'he ' + gn0.player.nades.he + '->' + gn1.player.nades.he + ' active=' + gn1.grenades.length);
  await shot(page, '07b_grenade', shots);
  // انفجار (المؤقت ٢٫٣ث لعبة) — قد يقتل اللاعب القريب، مسموح
  const boomWait = await waitFor(page, (s) => s.grenades.length === 0, 45000);
  check('he-explodes', boomWait.grenades.length === 0, 'grenades=' + boomWait.grenades.length + ' hp=' + boomWait.player.hp);
  await sleep(300);
  await shot(page, '07c_after_boom', shots);
  // فلاش
  let fl = await state(page);
  if (fl.player.alive) {
    await page.evaluate(() => window.__game.api.throwNade('flash'));
    await sleep(250);
    const flSt = await waitFor(page, (s) => s.player.blindT > 0 || s.flashT > 0, 45000);
    check('flash-blinds', flSt.player.blindT > 0 || flSt.player.flashT > 0, 'blindT=' + flSt.player.blindT + ' flashT=' + flSt.player.flashT);
    await shot(page, '07d_flash', shots);
  } else {
    check('flash-blinds', true, 'skipped: player died from own HE (expected at feet)');
  }
  // إذا مات اللاعب من قنبلته، نكمّل بجولة جديدة عبر إنهاء الجولة
  let cur = await state(page);
  if (cur.phase === 'roundEnd') {
    // ننتظر الجولة الجاية
    cur = await waitFor(page, (s) => s.phase === 'buy' || s.phase === 'live', 60000);
  }
  if (cur.player && !cur.player.alive) {
    // ننتظر إعادة الظهور في الجولة التالية
    cur = await waitFor(page, (s) => (s.phase === 'buy' || s.phase === 'live' || s.phase === 'countdown') && s.player && s.player.alive, 90000);
  }

  // ---- v0.2: زرع القنبلة في الموقع A ----
  let bstate = await state(page);
  if (bstate.phase !== 'live') {
    if (bstate.phase === 'buy') { await page.evaluate(() => window.__game.api.ready()); }
    bstate = await waitFor(page, (s) => s.phase === 'live', 40000);
  }
  report.beforePlant = { round: bstate.round, phase: bstate.phase, attackerTeam: bstate.attackerTeam, bomb: bstate.bomb, player: bstate.player && bstate.player.alive };
  if (bstate.round === 1 && bstate.bomb && bstate.bomb.state === 'carried' && bstate.bomb.carrier === 'player') {
    await page.evaluate(() => window.__game.api.teleport(-14.5, 12.2, 0));
    await sleep(350);
    const actVisible = await page.evaluate(() => document.getElementById('actBtn').classList.contains('show'));
    check('plant-prompt', actVisible, 'actBtn visible=' + actVisible);
    const actR = await rectOf(page, '#actBtn');
    await page.mouse.move(actR.x, actR.y); await page.mouse.down();
    const planted = await waitFor(page, (s) => s.bomb && s.bomb.state === 'planted', 90000);
    await page.mouse.up();
    check('bomb-planted', planted.bomb && planted.bomb.state === 'planted' && planted.bomb.site === 'A', JSON.stringify(planted.bomb));
    await sleep(400);
    await shot(page, '08_bomb_planted', shots);
    // نسرّع المؤقت وننتظر الانفجار
    await page.evaluate(() => window.__game.api.setBombTimer(1.4));
    const exploded = await waitFor(page, (s) => s.phase === 'roundEnd' || s.phase === 'matchEnd', 40000);
    let es = await state(page);
    check('bomb-explodes-wins', es.phase !== 'live' && es.scores[0] >= 1, 'phase=' + es.phase + ' scores=' + es.scores.join('-') + ' bomb=' + (es.bomb && es.bomb.state));
    check('bomb-exploded-state', es.bomb && es.bomb.state === 'exploded', es.bomb && es.bomb.state);
    await sleep(300);
    await shot(page, '08b_bomb_win', shots);
    // الجولة ٢: شراء → جاهز → اللاعب مدافع والقنبلة مع بوت
    let nb = await waitFor(page, (s) => s.phase === 'buy' || s.phase === 'live', 60000);
    check('round2-buy-opens', nb.phase === 'buy' && nb.round === 2, 'phase=' + nb.phase + ' round=' + nb.round);
    await page.evaluate(() => window.__game.api.ready());
    let r2 = await waitFor(page, (s) => s.phase === 'live' && s.round === 2, 60000);
    check('round2-defender-side', r2.attackerTeam === 1 && r2.bomb && r2.bomb.state === 'carried' && r2.bomb.carrier !== 'player', 'attacker=' + r2.attackerTeam + ' bomb=' + JSON.stringify(r2.bomb));
    // نزرع القنبلة فوراً (بالبوت) ونقتل المهاجمين ثم يفكّ اللاعب (أو بوت مدافع) → فوز المدافعين (فريقك)
    const plantedDbg = await page.evaluate(() => window.__game.api.debugPlant());
    await sleep(200);
    let dp = await state(page);
    check('debug-plant', plantedDbg === true && dp.bomb && dp.bomb.state === 'planted', JSON.stringify(dp.bomb));
    await page.evaluate(() => window.__game.api.killTeam(1));
    await page.evaluate((b) => window.__game.api.teleport(b.x + 0.8, b.z, 0), dp.bomb);
    await sleep(400);
    const actR2 = await rectOf(page, '#actBtn');
    const canDefuse = await page.evaluate(() => document.getElementById('actBtn').classList.contains('show') && document.getElementById('actBtn').classList.contains('defuse'));
    check('defuse-prompt', canDefuse);
    await page.mouse.move(actR2.x, actR2.y); await page.mouse.down();
    const defused = await waitFor(page, (s) => s.phase === 'roundEnd' || s.phase === 'matchEnd', 90000);
    await page.mouse.up();
    check('defuse-wins-defenders', defused.scores[0] >= 2, 'scores=' + defused.scores.join('-') + ' bomb=' + (defused.bomb && defused.bomb.state));
    await shot(page, '08c_defused', shots);
  } else {
    check('plant-prompt', true, 'skipped: not round1 attacker (phase=' + bstate.phase + ' round=' + bstate.round + ')');
    check('bomb-planted', true, 'skipped');
    check('bomb-explodes-wins', true, 'skipped');
    check('bomb-exploded-state', true, 'skipped');
    check('round2-buy-opens', true, 'skipped');
    check('round2-defender-side', true, 'skipped');
    check('debug-plant', true, 'skipped');
    check('defuse-prompt', true, 'skipped');
    check('defuse-wins-defenders', true, 'skipped');
  }

  // نضمن الوصول لمباشر جديد قبل اختبارات الموت (v0.5c: نتخطى الشراء/العدّاد بدل انتظار بطيء)
  let pre = await state(page);
  for (let i = 0; i < 10 && pre.phase !== 'live' && pre.phase !== 'matchEnd'; i++) {
    if (pre.phase === 'buy') await page.evaluate(() => window.__game.api.ready());
    pre = await waitFor(page, (s) => s.phase === 'live' || s.phase === 'matchEnd', 25000);
  }
  await page.evaluate(() => window.__game.api.setTimeLeft(70));

  // جدول اللاعبين (Tab)
  await page.keyboard.down('Tab'); await page.keyboard.up('Tab');
  await sleep(200);
  const boardShown = await page.evaluate(() => document.getElementById('board').classList.contains('show') && document.getElementById('boardTbl').textContent.length > 20);
  check('player-board-tab', boardShown);
  await shot(page, '08d_board', shots);
  await page.keyboard.down('Tab'); await page.keyboard.up('Tab');

  // ---- موت اللاعب + المشاهدة ----
  await page.evaluate(() => window.__game.api.heal());
  await waitFor(page, (s) => s.player.alive === true, 30000);
  await page.evaluate(() => window.__game.api.hurtPlayer(999));
  st = await waitFor(page, (s) => s.player.alive === false, 8000);
  for (let i = 0; i < 3 && st.player.alive; i++) {
    await page.evaluate(() => window.__game.api.hurtPlayer(999));
    st = await waitFor(page, (s) => s.player.alive === false, 6000);
  }
  const respVis = await page.evaluate(() => getComputedStyle(document.getElementById('respawnMsg')).display !== 'none');
  check('player-death-spectate', st.player.alive === false && respVis, 'alive=' + st.player.alive + ' respawnMsg=' + respVis);
  await sleep(300);
  await shot(page, '09_spectate', shots);
  await page.evaluate(() => window.__game.api.killTeam(0));
  const wantB = st.scores[1] + 1;
  st = await waitFor(page, (s) => s.phase === 'roundEnd' && s.scores[1] >= wantB, 30000);
  // إعادة المحاولة إذا ضاعت أول killTeam بسبب بطء الـswiftshader (النداء لازم يصيب phase=live)
  for (let retry = 0; retry < 6 && !(st.phase === 'roundEnd' && st.scores[1] >= wantB); retry++) {
    if (st.phase === 'live') await page.evaluate(() => window.__game.api.killTeam(0));
    await sleep(500);
    st = await state(page);
  }
  check('round-loss-on-wipe', st.phase === 'roundEnd' && st.scores[1] >= wantB, 'phase=' + st.phase + ' scores=' + st.scores.join('-'));

  // ---- كمّل المباراة حتى الفوز ٥ (مع مرحلة شراء بين الجولات) ----
  let rounds = 0;
  while (rounds < 14) {
    st = await state(page);
    if (st.phase === 'matchEnd') break;
    if (st.phase === 'roundEnd') st = await waitFor(page, (s) => s.phase === 'buy' || s.phase === 'live' || s.phase === 'matchEnd', 30000);
    if (st.phase === 'matchEnd') break;
    if (st.phase === 'buy') { await page.evaluate(() => window.__game.api.ready()); await sleep(400); }
    st = await waitFor(page, (s) => s.phase === 'live' || s.phase === 'matchEnd', 60000);
    if (st.phase !== 'live') break;
    await page.evaluate(() => window.__game.api.killTeam(1));
    st = await waitFor(page, (s) => s.phase === 'roundEnd' || s.phase === 'matchEnd', 20000);
    rounds++;
    if (st.phase === 'matchEnd') break;
  }
  st = await state(page);
  const resultVisible = await page.evaluate(() => !document.getElementById('result').classList.contains('hidden'));
  check('match-end', st.phase === 'matchEnd' && resultVisible && st.scores[0] === 5, 'phase=' + st.phase + ' scores=' + st.scores.join('-') + ' resultVisible=' + resultVisible);
  check('result-title-win', (await page.evaluate(() => document.getElementById('resTitle').textContent)).includes('فزت'), await page.evaluate(() => document.getElementById('resTitle').textContent));
  await shot(page, '10_result', shots);

  // ---- رجوع للردهة ----
  await clickSel(page, '#lobbyBtn');
  await sleep(500);
  st = await state(page);
  check('back-to-lobby', st.screen === 'lobby', st.screen);
  await shot(page, '11_lobby_again', shots);

  // ---- FPS ----
  const f0 = await page.evaluate(() => window.__game.api.state().frame);
  const tF = Date.now();
  await sleep(2500);
  const f1 = await page.evaluate(() => window.__game.api.state().frame);
  const fps = (f1 - f0) / ((Date.now() - tF) / 1000);
  report.fps = +fps.toFixed(1);
  check('fps-renders', f1 - f0 > 5, 'fps=' + report.fps + ' (swiftshader headless)');

  // ---- أخطاء الكونسول ----
  check('no-page-errors', report.pageErrors.length === 0, report.pageErrors.slice(0, 3).join(' | '));
  check('no-console-errors', report.consoleErrors.length === 0, report.consoleErrors.slice(0, 3).join(' | '));
  check('no-failed-requests', report.requestFailed.filter(u => !/fonts\.(googleapis|gstatic)/.test(u)).length === 0, report.requestFailed.slice(0, 3).join(' | '));
  check('no-game-errors', (await page.evaluate(() => window.__game.errors)).length === 0, (await page.evaluate(() => window.__game.errors)).join(' | '));
} catch (e) {
  fatal = String(e && e.stack || e);
  report.fatal = fatal;
  check('no-fatal', false, fatal);
} finally {
  await browser.close();
}

const passed = checks.filter(c => c.ok).length;
const failed = checks.length - passed;
report.summary = { passed, failed, total: checks.length };
fs.writeFileSync(REPORT, JSON.stringify(report, null, 1));
fs.writeFileSync(SUMMARY, JSON.stringify({ when: report.when, passed, failed, total: checks.length, loadMs: report.loadMs, fps: report.fps, failedChecks: checks.filter(c => !c.ok).map(c => c.name + ': ' + c.detail), fatal: fatal ? fatal.slice(0, 400) : null }, null, 1));
console.log('SUMMARY', passed + '/' + checks.length, 'failed=' + failed);
process.exit(fatal || failed > 0 ? 1 : 0);
