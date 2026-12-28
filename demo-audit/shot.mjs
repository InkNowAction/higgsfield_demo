// Full-page screenshot after scrolling the whole page, so reveal-on-scroll content is shown.
// Usage: node shot.mjs <page.html> <out.png> <width> <height> [browserPath]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, sleep } from './browser.mjs';

const [, , htmlPath, outFile, width, height, explicitBrowser] = process.argv;
const browser = await launch(explicitBrowser);
try {
  const page = await browser.newPage();
  await page.setViewport({ width: Number(width), height: Number(height), deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.resolve(htmlPath)).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.evaluate(async () => {
    for (const el of document.querySelectorAll('[data-reveal]:not(.is-in)')) {
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await sleep(1200);
  await page.screenshot({ path: outFile, fullPage: true });
  console.log('saved', outFile);
} finally {
  await browser.close();
}
