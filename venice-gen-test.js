const fs = require('fs');
const path = require('path');
const playwright = require('playwright');
const { addExtra } = require('playwright-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');

const chromium = addExtra(playwright.chromium);
chromium.use(StealthPlugin());

const TARGET_URL = process.env.VENICE_WEB_URL || 'https://venice.ai/chat';
const PROMPT = process.argv.slice(2).join(' ') || 'Generate an image of a glowing red dragon over a mountain lake, digital art';
const OUTPUT_DIR = path.join(__dirname, 'output');
const EXECUTABLE_PATH = '/data/data/com.termux/files/usr/lib/chromium/chrome';

(async () => {
  const browser = await chromium.launch({
    executablePath: EXECUTABLE_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-zygote',
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });

    context.on('response', async (res) => {
      const status = res.status();
      const url = res.url();
      if (
        url.includes('outerface.venice.ai') ||
        url.includes('/api/') ||
        status === 401 ||
        status === 403 ||
        status === 429
      ) {
        let snippet = '';
        if (status >= 400) {
          snippet = await res.text().catch(() => '');
          snippet = ` | body=${snippet.replace(/\s+/g, ' ').slice(0, 180)}`;
        }
        console.log(`[NET] ${status} ${res.request().method()} | ${url}${snippet}`);
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(60000);

    console.log('Abriendo:', TARGET_URL);
    await page.goto(TARGET_URL, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(3000);

    const input = page.locator('textarea[aria-label="Chat message input"]').first();
    await input.waitFor({ state: 'visible', timeout: 20000 });
    await input.click();
    await input.fill(PROMPT);
    await page.waitForTimeout(500);
    await input.press('Enter');
    console.log('Prompt enviado con Enter, esperando respuesta...');

    for (let step = 1; step <= 10; step++) {
      await page.waitForTimeout(4000);
      const state = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll('img')]
          .map((img) => ({
            src: img.currentSrc || img.src || '',
            w: img.naturalWidth || 0,
            h: img.naturalHeight || 0,
          }))
          .filter((i) => i.w >= 256 && i.h >= 256);

        const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
        return { imgs, textTail: text.slice(-320) };
      });

      console.log(`[${step * 4}s] imgs>=256: ${state.imgs.length} | tail=${JSON.stringify(state.textTail)}`);

      if (state.imgs.length > 0) {
        console.log('Imágenes detectadas:', JSON.stringify(state.imgs, null, 2));
        break;
      }
    }
  } finally {
    await browser.close();
  }
})();
