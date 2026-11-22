const { chromium } = require('playwright');

async function debug() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const consoleLogs = [];
  page.on('console', msg => consoleLogs.push(`${msg.type()}: ${msg.text()}`));
  page.on('pageerror', err => consoleLogs.push(`ERROR: ${err.message}`));

  // Check class before navigation
  let htmlClass = await page.evaluate(() => document.documentElement.className);
  console.log('Before nav:', htmlClass);

  await page.goto('http://localhost:8787/', { waitUntil: 'networkidle' });

  // Wait a bit for JS to run
  await page.waitForTimeout(5000);

  // Print console logs
  console.log('\nConsole logs:');
  consoleLogs.forEach(log => console.log('  ', log));

  // Check class after navigation
  htmlClass = await page.evaluate(() => document.documentElement.className);
  console.log('\nAfter nav:', htmlClass);

  // Check content container class
  const contentClass = await page.evaluate(() => {
    const content = document.getElementById('masterlistContent');
    return content ? content.className : 'NOT FOUND';
  });
  console.log('Content class:', contentClass);

  // Check skeleton
  const skeletonClass = await page.evaluate(() => {
    const skeleton = document.getElementById('masterlistSkeleton');
    return skeleton ? skeleton.className : 'NOT FOUND';
  });
  console.log('Skeleton class:', skeletonClass);

  // Check sessionStorage
  const motionSeen = await page.evaluate(() => sessionStorage.getItem('sz-motion-seen'));
  console.log('sz-motion-seen:', motionSeen);

  // Check if animation is running
  const animations = await page.evaluate(() => {
    const targets = document.querySelectorAll('.sz-first-load-target');
    return Array.from(targets).map((el, i) => {
      const anims = el.getAnimations();
      const style = window.getComputedStyle(el);
      return {
        index: i,
        opacity: parseFloat(style.opacity),
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationFillMode: style.animationFillMode,
        animationDelay: style.animationDelay,
        runningAnimations: anims.filter(a => a.playState === 'running').length,
        allAnimations: anims.map(a => ({ name: a.animationName, state: a.playState, currentTime: a.currentTime }))
      };
    });
  });

  console.log('\nAnimation details:');
  animations.forEach(a => console.log(JSON.stringify(a, null, 2)));

  // Check at different times
  for (const t of [200, 600, 1500, 3000]) {
    await page.waitForTimeout(t);
    const opacities = await page.$$eval('.sz-first-load-target', els => els.map(el => parseFloat(window.getComputedStyle(el).opacity)));
    console.log(`At ${t}ms: [${opacities.join(', ')}]`);
  }

  await browser.close();
}

debug().catch(console.error);