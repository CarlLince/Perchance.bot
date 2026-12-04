const fs = require('fs');
const path = require('path');
const playwright = require('playwright');
const { addExtra } = require('playwright-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');

const chromium = addExtra(playwright.chromium);
chromium.use(StealthPlugin());

const TARGET_URL = process.env.VENICE_WEB_URL || 'https://venice.ai/chat';
const PROMPT =
  process.argv.slice(2).join(' ') ||
  'Generate an image of a glowing red dragon over a mountain lake, digital art';
const OUTPUT_DIR = path.join(__dirname, 'output');
const EXECUTABLE_PATH = '/data/data/com.termux/files/usr/lib/chromium/chrome';
const MIN_BYTES = 25 * 1024;

async function downloadImageFromPage(page, src) {
  return page.evaluate(async (imgSrc) => {
    const res = await fetch(imgSrc);
    if (!res.ok) {
      throw new Error(`No se pudo leer la imagen (${res.status})`);
    }
    const blob = await res.blob();
    const mime = blob.type || 'image/png';
    const ext = mime.split('/')[1]?.split('+')[0]?.replace('jpeg', 'jpg') || 'png';
    const buf = await blob.arrayBuffer();
    return {
      ext,
      bytes: Array.from(new Uint8Array(buf)),
    };
  }, src);
}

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
      if (status >= 400 || url.includes('/api/inference/')) {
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

    const beforeSrcs = new Set(
      await page.evaluate(() =>
        [...document.querySelectorAll('img')]
          .map((img) => img.currentSrc || img.src || '')
          .filter(Boolean)
      )
    );

    const input = page.locator('textarea[aria-label="Chat message input"]').first();
    await input.waitFor({ state: 'visible', timeout: 20000 });
    await input.click();
    await input.fill(PROMPT);
    await page.waitForTimeout(400);
    await input.press('Enter');
    console.log('Prompt enviado, esperando imagen...');

    let foundImage = null;
    for (let step = 1; step <= 15; step++) {
      await page.waitForTimeout(4000);
      const candidates = await page.evaluate((prevList) => {
        const prev = new Set(prevList);
        return [...document.querySelectorAll('img')]
          .map((img) => ({
            src: img.currentSrc || img.src || '',
            w: img.naturalWidth || 0,
            h: img.naturalHeight || 0,
            complete: Boolean(img.complete),
          }))
          .filter(
            (i) =>
              i.src &&
              !prev.has(i.src) &&
              i.complete &&
              i.w >= 256 &&
              i.h >= 256
          );
      }, [...beforeSrcs]);

      if (candidates.length > 0) {
        foundImage = candidates[candidates.length - 1];
        await page.waitForTimeout(1500);
        break;
      }
      console.log(`[${step * 4}s] Aún generando...`);
    }

    if (!foundImage) {
      console.log('No se detectó ninguna imagen nueva dentro del tiempo de espera.');
      return;
    }

    const downloaded = await downloadImageFromPage(page, foundImage.src);
    const buffer = Buffer.from(downloaded.bytes);

    if (buffer.length < MIN_BYTES) {
      console.log(`Imagen descartada por tamaño pequeño (${buffer.length} bytes).`);
      return;
    }

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const filePath = path.join(OUTPUT_DIR, `venice_${Date.now()}.${downloaded.ext}`);
    fs.writeFileSync(filePath, buffer);

    const kb = (buffer.length / 1024).toFixed(1);
    console.log(`Guardada: ${filePath} (${foundImage.w}x${foundImage.h}, ${kb} KB)`);
  } finally {
    await browser.close();
  }
})();
