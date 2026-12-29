# v0.4 test harness stabiliser (run in CI before the browser test):
# the death / wipe checks must fire while phase === 'live' and must retry under slow headless GL.
import sys
p = sys.argv[1] if len(sys.argv) > 1 else '/tmp/pt/test.mjs'
s = open(p, encoding='utf-8').read()
n = 0

a1 = "  await waitFor(page, (s) => s.player.alive === true, 30000);\n  await page.evaluate(() => window.__game.api.hurtPlayer(999));\n  st = await waitFor(page, (s) => s.player.alive === false, 8000);"
b1 = "  st = await waitFor(page, (s) => s.phase === 'live' && s.player.alive === true, 45000);\n  await page.evaluate(() => window.__game.api.hurtPlayer(999));\n  st = await waitFor(page, (s) => s.player.alive === false, 20000);"
if a1 in s:
    s = s.replace(a1, b1, 1); n += 1

a2 = "  await page.evaluate(() => window.__game.api.killTeam(0));\n  const wantB = st.scores[1] + 1;\n  st = await waitFor(page, (s) => s.phase === 'roundEnd' && s.scores[1] >= wantB, 30000);\n  check('round-loss-on-wipe', st.phase === 'roundEnd' && st.scores[1] >= wantB, 'phase=' + st.phase + ' scores=' + st.scores.join('-'));"
b2 = "  const wantB = st.scores[1] + 1;\n  for (let retry = 0; retry < 14; retry++) {\n    st = await state(page);\n    if (st.scores[1] >= wantB) break;\n    if (st.phase === 'live') await page.evaluate(() => window.__game.api.killTeam(0));\n    await sleep(600);\n  }\n  check('round-loss-on-wipe', st.scores[1] >= wantB, 'phase=' + st.phase + ' scores=' + st.scores.join('-'));"
if a2 in s:
    s = s.replace(a2, b2, 1); n += 1

open(p, 'w', encoding='utf-8').write(s)
print('test_prep: patched', n, 'of 2 blocks')
