import assert from 'node:assert/strict';

// Check the packaged renderer against the dispatch input, independently of Vite.
export async function checkPricing(page, capture) {
  const expected = process.env.OPENTV_EXPECT_PRICING;
  if (expected === undefined) return; // Local smoke runs may omit the candidate configuration.
  assert.match(expected, /^(true|false)$/);
  const enabled = expected === 'true';
  const pricing = '[data-testid="nav-pricing"]';
  const legacy = '[data-testid="sidebar-pricing-btn"]';
  await page.waitForSelector(`${pricing}, ${legacy}`);
  assert.equal(Boolean(await page.$(pricing)), enabled, 'Packaged Pricing entry differs from enable_pricing');
  assert.equal(Boolean(await page.$(legacy)), !enabled, 'Unexpected membership entry');
  if (enabled) {
    await page.click(pricing);
    await page.waitForSelector('.tv-pricing');
    assert.equal(new URL(page.url()).pathname, '/pricing');
  }
  await capture?.();
  if (enabled) {
    await page.click('[data-testid="nav-home"]');
    await page.waitForSelector('[data-testid="home-view"]');
  }
}
