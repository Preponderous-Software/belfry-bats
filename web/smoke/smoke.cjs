// Smoke test for the browser build in headless Chromium (Playwright).
//
//   node web/smoke/smoke.cjs <url> <out-dir> [--phone]
//
// Checks: the page starts with no page errors and shows the title card; the
// canvas draws the village (not one flat colour); Fly starts night 1 with
// the flock in the air; the flock follows the pointer like a player leads it
// (the mouse on a desktop, a held finger on the iPhone 13 profile: real touch
// events); near the church (the belfry.warp page hook), the built-in pilot
// takes the flock into the belfry, the night ends with bats home and the
// card says so; Next night starts night 2; the sound button turns the sound
// off and a reload keeps it off. On the phone no two controls overlap and all
// are on screen. Writes PNGs to <out-dir>.
const path = require('path');
// The harness around these checks (the command line, Chromium, fail, open,
// status, until and colourCount) is the Strata web kit's smoke/, vendored in
// web/strata-kit/smoke/ (web/strata-kit/SOURCES). The options are where this
// copy differed from the harness defaults.
const { startSmoke } = require('../strata-kit/smoke/service.cjs');

(async () => {
  const smoke = await startSmoke({
    playwright: require('playwright'), game: 'belfry',
    failShotTimeoutMs: 60000, reload: 'reload-then-goto', readyFailSaysReload: true,
    untilMs: 30000, untilPollMs: 250, loaderCheck: 'none',
  });
  const { page, context, phone, outDir, fail, status, until, colourCount, errors, browser } = smoke;
  const open = (reload) => smoke.open({ reload });
  const shot = (name) => page.screenshot({ path: path.join(outDir, name), timeout: 180000 });
  const checkLayout = async (when) => {
    if (!phone) return;
    const boxes = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('#top button, #top .stat, #top .brand, .card button').forEach((b) => {
        const r = b.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && b.offsetParent && getComputedStyle(b).display !== 'none')
          out.push({ id: b.id || b.textContent.trim(), x: r.left, y: r.top, w: r.width, h: r.height });
      });
      return { out, vw: innerWidth, vh: innerHeight };
    });
    for (const a of boxes.out) {
      if (a.x < 0 || a.y < 0 || a.x + a.w > boxes.vw + 0.5 || a.y + a.h > boxes.vh + 0.5) await fail(`${when}: ${a.id} is off screen`);
      for (const b of boxes.out) {
        if (a === b) continue;
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) await fail(`${when}: ${a.id} overlaps ${b.id}`);
      }
    }
    console.log(`ok: ${boxes.out.length} controls on screen, none overlapping (${when})`);
  };

  await open(false);
  if (!(await page.locator('#title').waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)))
    await fail('the title card was not shown');
  await page.waitForTimeout(1500);
  const title = await shot('belfry-title.png');
  const colours = colourCount(title);
  console.log(`title: ${colours} distinct colours`);
  if (colours < 12) await fail('the canvas looks blank (' + colours + ' colours)');
  await checkLayout('title');

  if (phone) await page.locator('#startBtn').tap();
  else await page.locator('#startBtn').click();
  let s = await until((st) => st.phase === 'flying');
  console.log(`flying: night ${s.night}, ${s.flock} in the flock, ${s.strays} strays, ${s.owls} owls`);
  if (s.phase !== 'flying' || s.night !== 1 || s.flock !== 8) await fail('Fly did not start night 1 with eight bats: ' + JSON.stringify(s));
  await checkLayout('flying');
  // The camera's aspect is the canvas's (a stretched picture otherwise).
  const view = JSON.parse(await page.evaluate(() => window.belfry.guide()));
  const css = await page.evaluate(() => { const c = document.getElementById('canvas'); return { w: c.clientWidth, h: c.clientHeight }; });
  console.log(`camera ${view.w}x${view.h}, canvas ${css.w}x${css.h} CSS px`);
  if (Math.abs(view.w / view.h - css.w / css.h) > 0.03) await fail('the camera\'s aspect does not match the canvas');

  // Lead the flock to the right, as a player would: up and ahead of it.
  const box = await page.locator('#canvas').boundingBox();
  const lead = { x: box.x + box.width * 0.82, y: box.y + box.height * 0.42 };
  const startX = s.cx;
  let cdp = null;
  if (phone) {
    cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: lead.x, y: lead.y }] });
  } else {
    await page.mouse.move(lead.x - 20, lead.y);
    await page.mouse.move(lead.x, lead.y, { steps: 4 });
  }
  s = await until((st) => st.cx > startX + 8, 60000);
  console.log(`led: the flock's centre went from ${startX} to ${s.cx}`);
  if (!(s.cx > startX + 8)) await fail(`the flock did not follow the ${phone ? 'finger' : 'mouse'} (${startX} -> ${s.cx})`);
  await shot('belfry-flying.png');
  if (phone) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // Lifted: the flock circles where the finger was and stops going on.
    await page.waitForTimeout(4000);
    const a = await status();
    await page.waitForTimeout(3000);
    const b = await status();
    console.log(`finger lifted: centre ${a.cx} then ${b.cx}`);
    if (Math.abs(b.cx - a.cx) > 4) await fail('with the finger lifted the flock kept going');
  } else {
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  }

  // Near the church, the pilot takes the flock home.
  await page.evaluate(() => window.belfry.warp(window.belfryStatus.towerX - 16));
  await page.evaluate(() => window.belfry.autopilot(1));
  await page.waitForTimeout(2500);
  await shot('belfry-tower.png');  // the flock on its way into the belfry (the README's picture)
  s = await until((st) => st.phase !== 'flying', 150000);
  console.log(`night 1 over: ${s.home} of ${s.of} home, ending ${s.ending}, score ${s.score}`);
  if (s.phase !== 'over' || s.home < 1 || s.ending !== 'home') await fail('the pilot did not bring the flock into the belfry: ' + JSON.stringify(s));
  await page.evaluate(() => window.belfry.autopilot(0));
  // The page relabels itself from the status every 150 ms.
  if (!(await page.locator('#over').waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)))
    await fail('the end-of-night card was not shown');
  const words = await page.locator('#overCount').innerText();
  if (!new RegExp('^' + s.home + ' of ' + s.of + ' home$').test(words)) await fail('the card says ' + words);
  await page.waitForTimeout(800);
  await shot('belfry-home.png');
  await checkLayout('night over');
  if (phone) await page.locator('#nextBtn').tap();
  else await page.keyboard.press('Space');
  s = await until((st) => st.phase === 'flying' && st.night === 2);
  if (s.night !== 2 || s.phase !== 'flying') await fail('Next night did not start night 2: ' + JSON.stringify(s));
  console.log(`night 2: ${s.flock} in the flock, ${s.owls} owls, score carried ${s.score}`);

  // Keys on a desktop: the right arrow leads the flock on.
  if (!phone) {
    const k0 = s.cx;
    await page.keyboard.down('ArrowRight');
    s = await until((st) => st.cx > k0 + 6, 60000);
    await page.keyboard.up('ArrowRight');
    console.log(`arrow key: centre ${k0} -> ${s.cx}`);
    if (!(s.cx > k0 + 6)) await fail('the right arrow did not lead the flock');
  }

  // The leaderboard on the last card, with a stand-in for the arcade's service (the page is not on the arcade here).
  const service = (me, rows, mine) => page.evaluate(([who, list, answer]) => {
    window.asked = [];
    Object.assign(window.ArcadeScores, {
      whoami: () => Promise.resolve(who),
      top: (board, limit) => { window.asked.push(['top', board, limit]); return Promise.resolve(list); },
      submit: (board, value) => { window.asked.push(['submit', board, value]); return Promise.resolve(answer); },
    });
  }, [me, rows, mine]);
  const rowsShown = () => page.locator('#boardRows li').allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim()));
  // Five nights take too long to fly here, so the page is told that the fifth one has ended.
  const finish = async (score) => {
    await page.evaluate((n) => {
      const real = window.belfry.status;
      window.realStatus = window.realStatus || real;
      const st = JSON.parse(window.realStatus());
      window.belfry.status = () => JSON.stringify(Object.assign(st, { phase: 'finished', night: 5, score: n }));
    }, score);
    await page.locator('#done').waitFor({ state: 'visible', timeout: 10000 }).catch(() => fail('the last card was not shown'));
  };
  const resume = async () => {
    await page.evaluate(() => { window.belfry.status = window.realStatus; });
    await page.locator('#done').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => fail('the last card stayed up'));
  };
  const long = 'A Very Long Display Name That Has To Be Cut Short';
  await service({ signedIn: true, displayName: 'Pat' },
    [{ rank: 1, displayName: long, value: 90 }, { rank: 2, displayName: '<b>Sam</b>', value: 71 }], { rank: 12 });
  await finish(40);
  await page.locator('#board').waitFor({ state: 'visible', timeout: 10000 }).catch(() => fail('the leaderboard is not on the last card'));
  const asked = JSON.stringify(await page.evaluate(() => window.asked));
  if (asked !== JSON.stringify([['submit', 'most-home', 40], ['top', 'most-home', 5]])) await fail('the leaderboard was asked for ' + asked);
  const rows = JSON.stringify(await rowsShown());
  if (rows !== JSON.stringify([`1 ${long} 90`, '2 <b>Sam</b> 71'])) await fail('the leaderboard says ' + rows);
  if ((await page.locator('#boardNote').innerText()) !== 'Your place: 12.') await fail('a player below the top five is not told their place');
  if (await page.locator('#signIn').isVisible()) await fail('a signed-in player is asked to sign in');
  await checkLayout('last card');
  await shot('belfry-leaderboard.png');
  await resume();
  await service({ signedIn: false, displayName: null }, [], null);
  await finish(41);
  await page.locator('#board').waitFor({ state: 'visible', timeout: 10000 }).catch(() => fail('an empty leaderboard was not shown'));
  if ((await page.locator('#boardNote').innerText()) !== 'No scores yet.') await fail('an empty leaderboard does not say so');
  if (!(await page.locator('#signIn').isVisible())) await fail('a signed-out player is not offered the sign-in');
  await resume();
  await service(null, [], null);
  await finish(42);
  await page.waitForTimeout(400);
  if (await page.locator('#board').isVisible()) await fail('a leaderboard is shown although the service did not answer');
  await resume();

  // Sound off, and it stays off.
  if (phone) await page.locator('#soundBtn').tap();
  else await page.locator('#soundBtn').click();
  s = await until((st) => st.muted, 5000);
  if (!s.muted) await fail('the sound button did not turn the sound off');
  await open(true);
  s = await status();
  if (!s.muted) await fail('a reload turned the sound back on');
  if (s.phase !== 'title') await fail('a reload should start at the title');

  if (errors.length) await fail('page errors: ' + errors.join(' | '));
  console.log('PASS: ' + (phone ? 'phone' : 'desktop'));
  await browser.close();
})().catch((e) => {
  console.error('FAIL: ' + (e && e.stack || e));
  process.exit(1);
});
