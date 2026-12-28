// Abrupt scroll jumps: nothing fully inside the viewport may stay hidden after each jump.
// "[full]" = failure (element fully in view but invisible). "[peek]" = only peeking at the bottom edge; it reveals on further scroll.
// Usage: node jump.mjs <page.html> [browserPath]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, sleep } from './browser.mjs';

const [, , htmlPath, explicitBrowser] = process.argv;
const browser = await launch(explicitBrowser);
try {
  for (const [width, height] of [[390, 844], [768, 1024], [1280, 800]]) {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(path.resolve(htmlPath)).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await sleep(700);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (const fraction of [1, 0.35, 0.65, 0.15, 0.5]) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), Math.round(max * fraction));
      await sleep(900);
      const hidden = await page.evaluate(() => {
        const found = [];
        for (const el of document.querySelectorAll('[data-reveal], .clip-text')) {
          const r = el.getBoundingClientRect();
          if (r.top >= innerHeight || r.bottom <= 0) continue;
          const style = getComputedStyle(el);
          if (parseFloat(style.opacity) < 0.99 || /100%/.test(style.clipPath)) {
            found.push((el.id || el.className) + (r.bottom <= innerHeight - 72 ? ' [full]' : ' [peek]'));
          }
        }
        return found;
      });
      const failures = hidden.filter((item) => item.endsWith('[full]'));
      const peeking = hidden.length - failures.length;
      console.log(width, 'x' + fraction, failures.length ? 'FALLO, oculto en pantalla: ' + failures.join(', ') : 'ok', peeking ? `(asoma en el borde inferior: ${peeking})` : '');
    }
    await page.close();
  }
} finally {
  await browser.close();
}
