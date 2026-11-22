const { chromium } = require('playwright-core');

const BASE_URL = 'http://127.0.0.1:8787';
const ADMIN_USER = 'sparkzAdmin';
const ADMIN_PASS = 'test1234';

async function login(page) {
  await page.goto(`${BASE_URL}/login.html`, { waitUntil: 'networkidle' });
  await page.fill('#loginUsername', ADMIN_USER);
  await page.fill('#loginPassword', ADMIN_PASS);
  await page.click('#loginSubmit');
  await page.waitForURL(`${BASE_URL}/`, { timeout: 10000 });
  console.log('  Logged in ✓');
}

async function runTest(name, testFn) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  const logs = [];
  page.on('console', msg => {
    logs.push(`${msg.type()}: ${msg.text()}`);
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(err.message));
  try {
    await login(page);
    await testFn(page, errors);
    console.log(`✅ ${name} - PASSED`);
  } catch (e) {
    console.log(`❌ ${name} - FAILED: ${e.message}`);
    if (errors.length) console.log(`  Console errors: ${errors.join('; ')}`);
  } finally {
    logs.forEach(l => console.log(`  [log] ${l}`));
    await browser.close();
  }
}

async function checkStatBars(page, className, expectedCount, pageName, viewport) {
  const tiles = await page.$$(`.sk.${className}`);
  if (tiles.length !== expectedCount) {
    throw new Error(`${pageName} ${viewport}: Expected ${expectedCount} stat tiles, found ${tiles.length}`);
  }

  for (let i = 0; i < tiles.length; i++) {
    const innerBars = await tiles[i].$$('.sk');
    if (innerBars.length < 2) {
      throw new Error(`${pageName} ${viewport}: Stat tile ${i+1} has ${innerBars.length} shimmer bars, expected at least 2`);
    }
    const bar1Box = await innerBars[0].boundingBox();
    const bar2Box = await innerBars[1].boundingBox();
    if (!bar1Box || !bar2Box) {
      throw new Error(`${pageName} ${viewport}: Stat tile ${i+1} bars not rendered`);
    }
  }
  console.log(`  ${pageName} ${viewport}: All ${expectedCount} stat tiles have shimmer bars ✓`);
}

// Test Masterlist skeleton at 1280px and 390px
async function testMasterlistSkeleton(page, errors) {
  // Delay API to see skeleton - set up route BEFORE navigation
  await page.route('**/api/state', async route => {
    await new Promise(r => setTimeout(r, 3000));
    route.continue();
  });

  // Test at 1280px
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
  // Wait for skeleton to be injected
  await page.waitForFunction(() => {
    const skeleton = document.getElementById('masterlistSkeleton');
    return skeleton && !skeleton.classList.contains('d-none') && skeleton.innerHTML.trim().length > 0;
  }, { timeout: 5000 });

  await checkStatBars(page, 'sk-summary', 4, 'Masterlist', '1280px');

  // Test at 390px
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(100);

  await checkStatBars(page, 'sk-summary', 4, 'Masterlist', '390px');

  // Wait for load and verify no skeleton remains
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => {
    const skeleton = document.getElementById('masterlistSkeleton');
    return skeleton && skeleton.classList.contains('d-none');
  }, { timeout: 10000 });

  const contentVisible = await page.$eval('#masterlistContent', el => !el.classList.contains('d-none'));
  if (!contentVisible) throw new Error('Masterlist content not visible after load');
  console.log('  Masterlist: Content visible after load ✓');

  // Check count-up runs (stat values animated)
  const statValues = await page.$$('.summary-value');
  if (statValues.length !== 4) throw new Error('Masterlist: Expected 4 stat values');
  console.log('  Masterlist: Count-up elements present ✓');

  // Check no horizontal scroll at 390px
  const hasHScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (hasHScroll) throw new Error('Masterlist 390px: Horizontal scroll detected');
  console.log('  Masterlist 390px: No horizontal scroll ✓');

  if (errors.length > 0) throw new Error(`Console errors: ${errors.join('; ')}`);
  console.log('  Masterlist: Zero console errors ✓');
}

// Test ISF skeleton at 1280px and 390px
async function testISFSkeleton(page, errors) {
  // Delay API to see skeleton - set up route BEFORE navigation
  await page.route('**/api/state', async route => {
    await new Promise(r => setTimeout(r, 3000));
    route.continue();
  });

  // Test at 1280px
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE_URL}/isf.html`, { waitUntil: 'domcontentloaded' });
  // Wait for skeleton to be injected
  await page.waitForFunction(() => {
    const skeleton = document.getElementById('isfSkeleton');
    return skeleton && !skeleton.classList.contains('d-none') && skeleton.innerHTML.trim().length > 0;
  }, { timeout: 5000 });

  await checkStatBars(page, 'sk-stat', 5, 'ISF', '1280px');

  // Test at 390px
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(100);

  await checkStatBars(page, 'sk-stat', 5, 'ISF', '390px');

  // Wait for load and verify no skeleton remains
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => {
    const skeleton = document.getElementById('isfSkeleton');
    return skeleton && skeleton.classList.contains('d-none');
  }, { timeout: 10000 });

  const viewVisible = await page.$eval('#isfSheetView', el => !el.classList.contains('d-none')).catch(() => false);
  const emptyVisible = await page.$eval('#isfEmptyNoSheets', el => !el.classList.contains('d-none')).catch(() => false);
  if (!viewVisible && !emptyVisible) throw new Error('ISF: Neither view nor empty state visible after load');
  console.log('  ISF: Content visible after load ✓');

  // Check count-up runs (stat values animated)
  const statValues = await page.$$('.stat-value');
  if (statValues.length !== 5) throw new Error('ISF: Expected 5 stat values');
  console.log('  ISF: Count-up elements present ✓');

  // Check no horizontal scroll at 390px
  const hasHScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (hasHScroll) throw new Error('ISF 390px: Horizontal scroll detected');
  console.log('  ISF 390px: No horizontal scroll ✓');

  if (errors.length > 0) throw new Error(`Console errors: ${errors.join('; ')}`);
  console.log('  ISF: Zero console errors ✓');
}

async function main() {
  console.log('Running skeleton verification tests (3s API delay)...\n');

  await runTest('Masterlist skeleton (1280px & 390px)', testMasterlistSkeleton);
  await runTest('ISF skeleton (1280px & 390px)', testISFSkeleton);

  console.log('\nAll tests completed.');
}

main().catch(console.error);