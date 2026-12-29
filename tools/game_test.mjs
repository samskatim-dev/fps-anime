// اختبار حقيقي بالمتصفح (puppeteer-core + Chrome في GitHub Actions):
// ردهة ١٢ شخصية + اختيار الفرق + بدء المباراة + منظور أول + إطلاق/تعبئة/تبديل/قفز/تصويب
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
  check('roster-12', roster.length === 12, 'count=' + roster.length);
  check('roster-all-loaded', roster.every(r => r.ok), roster.filter(r => !r.ok).map(r => r.id + ':' + r.err).join(' | ') || 'all ok');
  check('roster-thumbs', roster.every(r => r.thumb), roster.filter(r => !r.thumb).map(r => r.id).join(',') || 'all thumbs');
  const distinctWeapons = new Set(roster.map(r => r.weapon));
  check('roster-varied-weapons', distinctWeapons.size >= 4, [...distinctWeapons].join(','));
  check('roster-varied-speed', new Set(roster.map(r => r.speed)).size >= 5, [...new Set(roster.map(r => r.speed))].join(','));
  const cardCount = await page.evaluate(() => document.querySelectorAll('#cards .card').length);
  const imgOk = await page.evaluate(() => Array.from(document.querySelectorAll('#cards .card img')).filter(i => i.src && i.src.startsWith('data:image')).length);
  check('lobby-cards-dom', cardCount === 12 && imgOk === 12, 'cards=' + cardCount + ' dataURLimgs=' + imgOk);
  const slotCount = await page.evaluate(() => document.querySelectorAll('#slotsA .slot, #slotsB .slot').length);
  check('lobby-slots-6', slotCount === 6, 'slots=' + slotCount);

  for (const pid of ['naruto', 'itachi', 'anya']) {
    await page.evaluate((cid) => window.__game.api.preview(cid), pid);
    await sleep(450);
    await shot(page, 'char_' + pid, shots);
  }
  // اختيار شخصية
  await page.evaluate(() => window.__game.api.select('naruto'));
  await sleep(400);
  let lineup = await page.evaluate(() => window.__game.lineup);
  check('select-hero-naruto', lineup[0][0] === 'naruto', JSON.stringify(lineup));
  const heroName = await page.evaluate(() => document.getElementById('heroName').textContent);
  check('hero-info', heroName.includes('ناروتو'), heroName);
  // الفرق: ٦ شخصيات مختلفة
  const flat = [...lineup[0], ...lineup[1]];
  check('lineup-6-distinct', new Set(flat).size === 6, flat.join(','));
  await shot(page, '02_lobby_naruto', shots);

  // ---- بدء المباراة ----
  await clickSel(page, '#startBtn');
  await sleep(300);
  let st = await state(page);
  check('match-start', st.screen === 'match' && (st.phase === 'countdown' || st.phase === 'live'), st.screen + '/' + st.phase);
  check('fighters-6', st.fighters.length === 6 && st.fighters.filter(f => f.team === 0).length === 3 && st.fighters.filter(f => f.team === 1).length === 3, st.fighters.length);
  check('hud-visible', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden') && document.getElementById('lobby').classList.contains('hidden')));
  await sleep(600);
  await shot(page, '03_countdown', shots);
  st = await waitPhase(page, 'live', 20000);
  check('phase-live', st.phase === 'live', st.phase + ' t=' + st.timeLeft);
  await sleep(350);
  await shot(page, '04_fps_view', shots);
  const fov0 = st.player.fov;
  check('fps-camera', Math.abs(fov0 - 74) < 0.6, 'fov=' + fov0);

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
  let rel = await waitFor(page, (s) => s.player.reloading > 0, 4000);
  check('reload-starts', rel.player.reloading > 0, 'reloading=' + rel.player.reloading);
  let rel2 = await waitFor(page, (s) => s.player.reloading === 0, 30000);
  check('reload-completes', rel2.player.reloading === 0 && rel2.player.mag === maxMag, 'mag=' + rel2.player.mag + '/' + maxMag + ' reloading=' + rel2.player.reloading);

  // ---- تبديل سلاح ----
  const w0 = (await state(page)).player.weapon;
  await clickSel(page, '#swapBtn');
  let sw1 = await waitFor(page, (s) => s.player.weapon !== w0, 6000);
  check('weapon-swap', sw1.player.weapon !== w0, w0 + ' -> ' + sw1.player.weapon);
  await sleep(2200); // انتظر انتهاء تبديل السلاح (swapT) قبل الضغطة الثانية
  await clickSel(page, '#swapBtn');
  let sw2 = await waitFor(page, (s) => s.player.weapon === 'knife', 6000);
  check('weapon-swap-knife', sw2.player.weapon === 'knife', sw2.player.weapon);
  await sleep(2200);
  await page.evaluate(() => window.__game.api.swap(1));
  await waitFor(page, (s) => s.player.weapon !== 'knife', 6000);

  // ---- ADS ----
  const ar = await rectOf(page, '#adsBtn');
  await page.mouse.move(ar.x, ar.y); await page.mouse.down();
  const adsSt = await waitFor(page, (s) => s.player.ads > 0.5, 8000);
  await page.screenshot({ path: path.join(SHOTS, '06_ads.jpg'), type: 'jpeg', quality: 85 });
  shots.push({ name: '06_ads', file: 'shots/06_ads.jpg', size: fs.statSync(path.join(SHOTS, '06_ads.jpg')).size });
  await page.mouse.up();
  await waitFor(page, (s) => s.player.ads < 0.2, 6000);
  check('ads-zoom', adsSt.player.ads > 0.5 && adsSt.player.fov < fov0 - 4, 'ads=' + adsSt.player.ads + ' fov=' + adsSt.player.fov);

  // ---- قفز ----
  const jb = await rectOf(page, '#jumpBtn');
  await page.mouse.move(jb.x, jb.y); await page.mouse.down(); await sleep(30); await page.mouse.up();
  const jumpSt = await waitFor(page, (s) => s.player.y > 0.04 || s.player.grounded === false, 6000);
  check('jump', jumpSt.player.y > 0.04 || jumpSt.player.grounded === false, 'y=' + jumpSt.player.y + ' grounded=' + jumpSt.player.grounded);
  await waitFor(page, (s) => s.player.grounded === true, 6000);

  // ---- عصا الحركة ----
  before = await state(page);
  await touchDrag(page, '#joy', 0, -70, 800);
  await sleep(1400);
  await touchRelease(page);
  await sleep(250);
  after = await state(page);
  const movedDist = Math.hypot(after.player.x - before.player.x, after.player.z - before.player.z);
  check('joystick-move', movedDist > 0.35, 'moved=' + movedDist.toFixed(2) + 'm from ' + before.player.x + ',' + before.player.z + ' to ' + after.player.x + ',' + after.player.z);

  // ---- تحريك النظر باللمس ----
  before = await state(page);
  await sleep(120);
  await touchDrag(page, '#lookZone', 90, 0, 300);
  await sleep(120);
  await touchRelease(page);
  after = await state(page);
  check('touch-look', Math.abs(after.player.yaw - before.player.yaw) > 0.1, 'yaw ' + before.player.yaw + ' -> ' + after.player.yaw);

  // ---- البوتات تتحرك وتطلق ----
  const initPos = {};
  (await state(page)).fighters.filter(f => !f.isPlayer).forEach(f => { initPos[f.id] = { x: f.x, z: f.z }; });
  await page.evaluate(() => window.__game.api.look(0, 0));
  await sleep(4000);
  after = await state(page);
  let movedBots = 0;
  after.fighters.filter(f => !f.isPlayer && f.alive).forEach(f => { const p0 = initPos[f.id]; if (p0 && Math.hypot(f.x - p0.x, f.z - p0.z) > 0.8) movedBots++; });
  check('bots-move', movedBots >= 2, 'movedBots=' + movedBots + ' of ' + Object.keys(initPos).length);
  await shot(page, '07_bots_round', shots);

  // ---- قتل الخصوم → فوز بالجولة ----
  let preKill = await state(page);
  await page.evaluate(() => window.__game.api.killTeam(1));
  await sleep(350);
  let postKill = await state(page);
  check('round-win-on-eliminate', postKill.scores[0] === preKill.scores[0] + 1 && postKill.phase === 'roundEnd', 'scores=' + postKill.scores.join('-') + ' phase=' + postKill.phase);
  const bannerVisible = await page.evaluate(() => { const el = document.getElementById('roundBanner'); return el.style.opacity === '1' && document.getElementById('rbTitle').textContent.length > 0; });
  check('round-banner', bannerVisible, await page.evaluate(() => document.getElementById('rbTitle').textContent));
  await shot(page, '08_round_win', shots);

  // ---- الجولة التالية ----
  st = await waitFor(page, (s) => s.phase === 'live' && s.round === 2, 45000);
  check('round-2-starts', st.round === 2 && st.phase === 'live' && st.fighters.every(f => f.alive), 'round=' + st.round + ' phase=' + st.phase + ' alive=' + st.fighters.filter(f => f.alive).length);

  // ---- موت اللاعب + المشاهدة ----
  await page.evaluate(() => window.__game.api.hurtPlayer(999));
  st = await waitFor(page, (s) => s.player.alive === false, 6000);
  const respVis = await page.evaluate(() => getComputedStyle(document.getElementById('respawnMsg')).display !== 'none');
  check('player-death-spectate', st.player.alive === false && respVis, 'alive=' + st.player.alive + ' respawnMsg=' + respVis);
  await sleep(300);
  await shot(page, '09_spectate', shots);
  // اقضِ على زملاء اللاعب كمان حتى تنتهي الجولة لصالح الخصم
  await page.evaluate(() => window.__game.api.killTeam(0));
  st = await waitFor(page, (s) => s.phase === 'roundEnd' && s.scores[1] >= 1, 15000);
  check('round-loss-on-wipe', st.phase === 'roundEnd' && st.scores[1] === 1, 'phase=' + st.phase + ' scores=' + st.scores.join('-'));

  // ---- كمّل المباراة حتى الفوز ٥-١ ----
  let rounds = 0;
  while (rounds < 10) {
    st = await waitFor(page, (s) => s.phase === 'live' || s.phase === 'matchEnd', 60000);
    if (st.phase !== 'live') break;
    await page.evaluate(() => window.__game.api.killTeam(1));
    st = await waitFor(page, (s) => s.phase === 'roundEnd' || s.phase === 'matchEnd', 8000);
    rounds++;
    if (st.phase === 'matchEnd') break;
    st = await waitFor(page, (s) => s.phase === 'live' || s.phase === 'matchEnd', 60000);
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
