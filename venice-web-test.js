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
      const headers = res.headers();
      const server = headers['server'] || '';
      const cfRay = headers['cf-ray'] || '';
      const xFrame = headers['x-frame-options'] || '';

      if (status === 403 || status === 429 || status >= 500 || cfRay || url.includes('challenge') || url.includes('image')) {
        console.log(
          `[NET] ${status} | ${url} | server=${server} cf-ray=${cfRay} x-frame=${xFrame}`
        );
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(60000);

    console.log('Abriendo:', TARGET_URL);
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(7000);

    const title = await page.title().catch(() => '');
    const finalUrl = page.url();
    const bodyText = await page.evaluate(() =>
      (document.body && document.body.innerText ? document.body.innerText : '')
        .replace(/\s+/g, ' ')
        .trim()
    );

    console.log('URL final:', finalUrl);
    console.log('Título:', JSON.stringify(title));
    console.log('Largo texto:', bodyText.length);
    console.log('Extracto texto:', JSON.stringify(bodyText.slice(0, 350)));
  } finally {
    await browser.close();
  }
})();
