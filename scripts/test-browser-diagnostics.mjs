// Loaded only by CI test workers. Capture the last rendered state before
// test cleanup closes Chromium, including assertion and selector failures.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const dir = process.env.OPENTV_TEST_ARTIFACTS;
mkdirSync(dir, { recursive: true });
const launch = puppeteer.launch.bind(puppeteer);
let sequence = 0;
puppeteer.launch = async options => {
  const browser = await launch(options);
  const close = browser.close.bind(browser);
  browser.close = async () => {
    try {
      for (const page of await browser.pages()) {
        if (page.url() === 'about:blank') continue;
        await page.screenshot({ path: join(dir, `${process.pid}-${++sequence}.png`) });
      }
    } catch (error) {
      console.warn('Unable to capture browser state:', error.message);
    } finally {
      await close();
    }
  };
  return browser;
};
