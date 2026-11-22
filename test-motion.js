const { chromium } = require('playwright');
const fs = require('fs');

async function runTests() {
  const browser = await chromium.launch({ headless: true });
  const results = [];

  // Helper to get computed opacity of elements
  async function getOpacities(page, selector) {
    return await page.$$eval(selector, els => els.map(el => {
      const style = window.getComputedStyle(el);
      return parseFloat(style.opacity);
    }));
  }

  // Helper to take screenshot
  async function screenshot(page, name) {
    await page.screenshot({ path: `screenshot-${name}.png`, fullPage: true });
    results.push(`Screenshot saved: screenshot-${name}.png`);
  }

  // Test a: Fresh context, open / (masterlist)
  console.log('\n=== Test a: Fresh context, open / (masterlist) ===');
  const context1 = await browser.newContext();
  const page1 = await context1.newPage();

  // Navigate and wait for load
  await page1.goto('http://localhost:8787/', { waitUntil: 'networkidle' });

  // Check opacity at different times
  const times = [200, 600, 1500, 3000];
  for (const t of times) {
    await page1.waitForTimeout(t);
    const opacities = await getOpacities(page1, '.sz-first-load-target');
    console.log(`  At ${t}ms: opacities = [${opacities.join(', ')}]`);
    results.push(`Masterlist @${t}ms: [${opacities.join(', ')}]`);
  }

  await screenshot(page1, 'masterlist-3s');

  // Check if numbers are visible
  const tileTexts = await page1.$$eval('.summary-value', els => els.map(el => el.textContent.trim()));
  console.log(`  Tile values: [${tileTexts.join(', ')}]`);
  results.push(`Masterlist tile values: [${tileTexts.join(', ')}]`);

  await context1.close();

  // Test b: Fresh context, open /isf.html
  console.log('\n=== Test b: Fresh context, open /isf.html ===');
  const context2 = await browser.newContext();
  const page2 = await context2.newPage();

  await page2.goto('http://localhost:8787/isf.html', { waitUntil: 'networkidle' });

  for (const t of times) {
    await page2.waitForTimeout(t);
    const opacities = await getOpacities(page2, '.sz-first-load-target');
    console.log(`  At ${t}ms: opacities = [${opacities.join(', ')}]`);
    results.push(`ISF @${t}ms: [${opacities.join(', ')}]`);
  }

  await screenshot(page2, 'isf-3s');

  const statTexts = await page2.$$eval('.stat-value', els => els.map(el => el.textContent.trim()));
  console.log(`  Stat values: [${statTexts.join(', ')}]`);
  results.push(`ISF stat values: [${statTexts.join(', ')}]`);

  await context2.close();

  // Test c: Same context navigation - / -> /isf.html -> /
  console.log('\n=== Test c: Same context navigation ===');
  const context3 = await browser.newContext();
  const page3 = await context3.newPage();

  // First load /
  await page3.goto('http://localhost:8787/', { waitUntil: 'networkidle' });
  await page3.waitForTimeout(3000);

  // Navigate to /isf.html
  await page3.goto('http://localhost:8787/isf.html', { waitUntil: 'networkidle' });
  await page3.waitForTimeout(100);
  let opacities = await getOpacities(page3, '.sz-first-load-target');
  console.log(`  ISF at 100ms (second page): opacities = [${opacities.join(', ')}]`);
  results.push(`ISF second load @100ms: [${opacities.join(', ')}]`);

  // Check if count-up happened (values should be final immediately)
  const statTexts2 = await page3.$$eval('.stat-value', els => els.map(el => el.textContent.trim()));
  console.log(`  ISF stat values (second load): [${statTexts2.join(', ')}]`);

  // Navigate back to /
  await page3.goto('http://localhost:8787/', { waitUntil: 'networkidle' });
  await page3.waitForTimeout(100);
  opacities = await getOpacities(page3, '.sz-first-load-target');
  console.log(`  Masterlist at 100ms (third load): opacities = [${opacities.join(', ')}]`);
  results.push(`Masterlist third load @100ms: [${opacities.join(', ')}]`);

  const tileTexts2 = await page3.$$eval('.summary-value', els => els.map(el => el.textContent.trim()));
  console.log(`  Masterlist tile values (third load): [${tileTexts2.join(', ')}]`);

  await context3.close();

  // Test d: New context plays again
  console.log('\n=== Test d: New context plays again ===');
  const context4 = await browser.newContext();
  const page4 = await context4.newPage();

  await page4.goto('http://localhost:8787/', { waitUntil: 'networkidle' });

  // Check at early time - should be animating (opacity < 1 for some)
  await page4.waitForTimeout(200);
  opacities = await getOpacities(page4, '.sz-first-load-target');
  console.log(`  New context at 200ms: opacities = [${opacities.join(', ')}]`);
  results.push(`New context @200ms: [${opacities.join(', ')}]`);

  await page4.waitForTimeout(3000);
  opacities = await getOpacities(page4, '.sz-first-load-target');
  console.log(`  New context at 3000ms: opacities = [${opacities.join(', ')}]`);
  results.push(`New context @3000ms: [${opacities.join(', ')}]`);

  await context4.close();

  // Test e: prefers-reduced-motion
  console.log('\n=== Test e: prefers-reduced-motion ===');
  const context5 = await browser.newContext({ reducedMotion: 'reduce' });
  const page5 = await context5.newPage();

  await page5.goto('http://localhost:8787/', { waitUntil: 'networkidle' });
  await page5.waitForTimeout(100);
  opacities = await getOpacities(page5, '.sz-first-load-target');
  console.log(`  Reduced motion at 100ms: opacities = [${opacities.join(', ')}]`);
  results.push(`Reduced motion @100ms: [${opacities.join(', ')}]`);

  const tileTexts3 = await page5.$$eval('.summary-value', els => els.map(el => el.textContent.trim()));
  console.log(`  Tile values (reduced motion): [${tileTexts3.join(', ')}]`);

  // Check no animations running
  const animations = await page5.evaluate(() => {
    return document.getAnimations().filter(a => a.playState === 'running').length;
  });
  console.log(`  Running animations: ${animations}`);
  results.push(`Reduced motion running animations: ${animations}`);

  await context5.close();

  // Test f: No console errors, no horizontal scroll at 390px
  console.log('\n=== Test f: No errors, no horizontal scroll ===');
  const context6 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page6 = await context6.newPage();

  const consoleErrors = [];
  page6.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page6.on('pageerror', err => {
    consoleErrors.push(err.message);
  });

  await page6.goto('http://localhost:8787/', { waitUntil: 'networkidle' });
  await page6.waitForTimeout(1000);

  // Check horizontal scroll
  const hasHorizontalScroll = await page6.evaluate(() => {
    return document.documentElement.scrollWidth > document.documentElement.clientWidth;
  });
  console.log(`  Horizontal scroll at 390px: ${hasHorizontalScroll}`);
  results.push(`Horizontal scroll at 390px: ${hasHorizontalScroll}`);

  console.log(`  Console errors: ${consoleErrors.length}`);
  if (consoleErrors.length > 0) {
    consoleErrors.forEach(e => console.log(`    - ${e}`));
  }
  results.push(`Console errors: ${consoleErrors.length}`);

  await context6.close();

  await browser.close();

  // Print summary
  console.log('\n=== SUMMARY ===');
  results.forEach(r => console.log(r));

  // Save results
  fs.writeFileSync('test-results.txt', results.join('\n'));
  console.log('\nResults saved to test-results.txt');
}

runTests().catch(console.error);