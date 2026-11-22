const { chromium } = require('playwright');

async function testAnimation() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto('http://localhost:8787/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Manually trigger animation
  await page.evaluate(() => {
    const content = document.getElementById('masterlistContent');
    if (content) {
      content.classList.remove('d-none');
      content.classList.add('sz-animate-in');
    }
  });

  console.log('Triggered animation manually');

  // Check animation details immediately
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

  console.log('\nAnimation details at start:');
  animations.forEach(a => console.log(JSON.stringify(a, null, 2)));

  // Check opacity at different times - should show staggered animation
  for (const t of [50, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1500, 2000]) {
    await page.waitForTimeout(t);
    const opacities = await page.$$eval('.sz-first-load-target', els => els.map(el => parseFloat(window.getComputedStyle(el).opacity)));
    console.log(`At ${t}ms: [${opacities.map(o => o.toFixed(4)).join(', ')}]`);
  }

  // Check final state
  const finalOpacities = await page.$$eval('.sz-first-load-target', els => els.map(el => parseFloat(window.getComputedStyle(el).opacity)));
  console.log(`\nFinal opacities: [${finalOpacities.join(', ')}]`);

  // Check tile values
  const tileTexts = await page.$$eval('.summary-value', els => els.map(el => el.textContent.trim()));
  console.log(`Tile values: [${tileTexts.join(', ')}]`);

  await browser.close();
}

testAnimation().catch(console.error);