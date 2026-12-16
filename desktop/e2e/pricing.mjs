import assert from 'node:assert/strict';

// Desktop candidates must open the standalone page without starting checkout.
export async function checkPricing(page, capture) {
  const pricing = '[data-testid="nav-pricing"]';
  await page.waitForSelector(`${pricing}, [data-testid="sidebar-pricing-btn"]`);
  assert.ok(await page.$(pricing), 'Desktop candidate is missing the Pricing entry');
  assert.equal(await page.$('[data-testid="sidebar-pricing-btn"]'), null, 'Unexpected legacy membership entry');
  await page.click(pricing);
  await page.waitForSelector('.tv-pricing');
  assert.equal(new URL(page.url()).pathname, '/pricing');
  await capture?.();
  await page.click('[data-testid="nav-home"]');
  await page.waitForSelector('[data-testid="home-view"]');
}
