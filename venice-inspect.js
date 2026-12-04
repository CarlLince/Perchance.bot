const playwright = require('playwright');
const { addExtra } = require('playwright-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');

const chromium = addExtra(playwright.chromium);
chromium.use(StealthPlugin());

const TARGET_URL = process.env.VENICE_WEB_URL || 'https://venice.ai/chat';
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

    context.on('response', (res) => {
      const status = res.status();
      const url = res.url();
      if (status >= 400 || url.includes('/api/') || url.includes('image') || url.includes('generate')) {
        console.log(`[NET] ${status} ${res.request().method()} | ${url}`);
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(60000);

    console.log('Abriendo:', TARGET_URL);
    await page.goto(TARGET_URL, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});

    for (let i = 1; i <= 5; i++) {
      await page.waitForTimeout(3000);
      const len = await page.evaluate(() =>
        (document.body && document.body.innerText ? document.body.innerText : '').trim().length
      );
      console.log(`Espera ${i * 3}s -> largo texto: ${len}`);
      if (len > 0) break;
    }

    const domInfo = await page.evaluate(() => {
      const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
      const inputs = [...document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]')].map((el) => ({
        tag: el.tagName.toLowerCase(),
        placeholder: el.getAttribute('placeholder') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        role: el.getAttribute('role') || '',
      }));
      const buttons = [...document.querySelectorAll('button, a')].map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40),
        ariaLabel: el.getAttribute('aria-label') || '',
        href: el.getAttribute('href') || '',
      })).filter((b) => b.text || b.ariaLabel || b.href.includes('image'));

      return {
        url: location.href,
        textSample: text.slice(0, 300),
        inputs,
        buttons: buttons.slice(0, 25),
      };
    });

    console.log('DOM Info:', JSON.stringify(domInfo, null, 2));
  } finally {
    await browser.close();
  }
})();
