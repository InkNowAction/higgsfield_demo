// Audit before delivering a one-page demo: overflow, tap targets, axe, menu, parallax, reduced motion, video, links, SEO and security.
// Usage: node audit.mjs <page.html> <outDir> [browserPath]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { launch, sleep } from './browser.mjs';

const [, , htmlPath, outDir, explicitBrowser] = process.argv;
const url = pathToFileURL(path.resolve(htmlPath)).href;
const html = readFileSync(htmlPath, 'utf8');
const axeSource = readFileSync(new URL('./node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
mkdirSync(outDir, { recursive: true });
const out = (name) => path.join(outDir, name);
const report = { file: htmlPath, bytes: Buffer.byteLength(html), viewports: [], axe: {}, links: [], linkChecks: [], static: {}, menu: {}, parallax: {}, reduced: {}, video: {}, errors: [] };

const browser = await launch(explicitBrowser);

async function open({ width, height, mobile = false, reduced = false }) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // Cancelled requests (net::ERR_ABORTED) happen when a page closes mid-download; they are counted apart from real failures
  const aborted = [];
  page.on('requestfailed', (r) => {
    const reason = r.failure()?.errorText || '';
    (reason === 'net::ERR_ABORTED' ? aborted : errors).push(reason + ' ' + r.url().slice(0, 80));
  });
  await page.evaluateOnNewDocument(() => {
    window.__cls = 0; window.__lcp = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
    try { new PerformanceObserver((l) => { const es = l.getEntries(); if (es.length) window.__lcp = es[es.length - 1].startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  });
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  if (reduced) {
    const cdp = await page.createCDPSession();
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  }
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return { page, errors, aborted };
}

async function sweep(page) {
  await page.evaluate(async () => {
    const h = document.documentElement.scrollHeight;
    for (let y = 0; y <= h; y += 300) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 30)); }
  });
  await sleep(1300);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(400);
}

// Anything the fast sweep skipped must still appear once it is brought into view
async function revealCheck(page) {
  return page.evaluate(async () => {
    const failed = [];
    for (const el of document.querySelectorAll('[data-reveal]')) {
      if (el.classList.contains('is-in')) continue;
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 250));
      if (!el.classList.contains('is-in')) failed.push(el.id || el.className || el.tagName);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 300));
    return failed;
  });
}

async function measure(page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    const vw = de.clientWidth;
    const clipped = (el) => { let p = el.parentElement; while (p && p !== document.body) { if (/hidden|clip|auto|scroll/.test(getComputedStyle(p).overflowX)) return true; p = p.parentElement; } return false; };
    const name = (el) => el.tagName.toLowerCase() + '.' + String(el.className.baseVal ?? el.className).trim().replace(/\s+/g, '.');
    const text = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const offenders = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if ((r.right > vw + 0.5 || r.left < -0.5) && !clipped(el)) offenders.push({ el: name(el), left: Math.round(r.left), right: Math.round(r.right), text: text(el) });
    }
    const targets = [...document.querySelectorAll('a[href], button')].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const box = (el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
    const small = targets.filter((el) => { const b = box(el); return b.w < 24 || b.h < 24; }).map((el) => ({ el: text(el), ...box(el) }));
    const under44 = targets.filter((el) => { const b = box(el); return b.w < 44 || b.h < 44; }).map((el) => ({ el: text(el), ...box(el) }));
    const clippedText = [...document.querySelectorAll('h1,h2,h3,p,a,dt,dd,figcaption,button,span')].filter((el) => !el.closest('.sr-only') && el.scrollWidth > el.clientWidth + 1).map(name);
    const v = document.querySelector('video');
    return {
      overflowX: de.scrollWidth - vw, scrollWidth: de.scrollWidth, pageHeight: de.scrollHeight,
      offenders: offenders.slice(0, 10), smallTargets: small, under44, clippedText: clippedText.slice(0, 10),
      revealNotIn: [...document.querySelectorAll('[data-reveal]')].filter((el) => !el.classList.contains('is-in')).length,
      hiddenInView: [...document.querySelectorAll('[data-reveal], .clip-text')].filter((el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 && parseFloat(getComputedStyle(el).opacity) < 0.99; }).length,
      inputFontSizes: [...document.querySelectorAll('input,textarea,select')].map((el) => getComputedStyle(el).fontSize),
      domNodes: document.querySelectorAll('*').length,
      video: v && { muted: v.muted, loop: v.loop, playsInline: v.playsInline, preload: v.preload, hasPoster: v.poster.length > 0, hasSource: !!(v.currentSrc || v.querySelector('source')), w: Math.round(v.getBoundingClientRect().width), h: Math.round(v.getBoundingClientRect().height) },
    };
  });
}

const videoState = (page) => page.evaluate(() => {
  const v = document.querySelector('video');
  const toggle = document.querySelector('[data-video-toggle]');
  const shown = !v.parentElement.parentElement.classList.contains('hero__media--fade') || v.classList.contains('is-live');
  return { paused: v.paused, ended: v.ended, loop: v.loop, shown, currentTime: Number(v.currentTime.toFixed(2)), readyState: v.readyState, size: [v.videoWidth, v.videoHeight], error: v.error ? v.error.code : null, label: toggle ? toggle.getAttribute('aria-label') : null };
});

async function runAxe(page) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async () => {
    const r = await axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => (Array.isArray(n.target) ? n.target.join(' ') : n.target) + ' | ' + n.html.slice(0, 90)) }));
  });
}

try {
  const views = [
    { name: '375', width: 375, height: 812, mobile: true, axe: false, shot: 'hero-375.png' },
    { name: '390', width: 390, height: 844, mobile: true, axe: true, shot: 'full-390.png', links: true },
    { name: '768', width: 768, height: 1024, mobile: false, axe: false, shot: null },
    { name: '1280', width: 1280, height: 800, mobile: false, axe: true, shot: 'full-1280.png' },
  ];
  for (const v of views) {
    const { page, errors, aborted } = await open(v);
    const timing = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
    await sweep(page);
    const m = await measure(page);
    const perf = await page.evaluate(() => ({ lcp: Math.round(window.__lcp), cls: Number(window.__cls.toFixed(4)), externalRequests: performance.getEntriesByType('resource').filter((r) => !r.name.startsWith(location.href.slice(0, location.href.lastIndexOf('/')))).length }));
    const item = { name: v.name, ...m, timing, perf, errors, cancelled: aborted.length };
    item.revealFailed = await revealCheck(page);
    if (v.links) {
      item.links = await page.evaluate(() => {
        const seen = new Map();
        for (const a of document.querySelectorAll('a[href]')) {
          const href = a.getAttribute('href');
          const key = href + '|' + (a.getAttribute('target') || '') + '|' + (a.getAttribute('rel') || '');
          if (!seen.has(key)) seen.set(key, { href: href.slice(0, 95), text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), target: a.getAttribute('target'), rel: a.getAttribute('rel'), anchorExists: href.startsWith('#') ? !!document.getElementById(href.slice(1)) : undefined });
        }
        return [...seen.values()];
      });
    }
    if (v.name === '1280') {
      // Parallax moves with transform only
      await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
      await sleep(350);
      report.parallax.transform = await page.evaluate(() => { const el = document.querySelector('[data-parallax]'); return el ? el.style.transform || '(none)' : null; });
      // Video: autoplay state and the pause/play control
      if (await page.evaluate(() => !!document.querySelector('video source, video[src]'))) {
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await sleep(1200);
        report.video.autoplay = await videoState(page);
        if (await page.evaluate(() => { const t = document.querySelector('[data-video-toggle]'); return !!t && !t.hidden && t.getClientRects().length > 0; })) {
          await page.click('[data-video-toggle]'); await sleep(400);
          report.video.afterPauseClick = await videoState(page);
          await page.click('[data-video-toggle]'); await sleep(900);
          report.video.afterPlayClick = await videoState(page);
          await sleep(6000);
          report.video.afterLoop = await videoState(page);
          await sleep(1500);
          report.video.settled = await videoState(page);
        }
      }
    }
    if (v.axe) report.axe[v.name] = await runAxe(page);
    if (v.name === '1280') await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    if (v.shot) await page.screenshot({ path: out(v.shot), fullPage: v.shot.startsWith('full') });
    if (v.name === '390') await page.screenshot({ path: out('hero-390.png') });
    report.viewports.push(item);
    await page.close();
  }

  // Keyboard: focus ring and the mobile menu (skipped when the page has no .menu-btn)
  {
    const k = await open({ width: 1280, height: 800 });
    await sleep(900);
    for (let i = 0; i < 3; i++) await k.page.keyboard.press('Tab');
    await k.page.screenshot({ path: out('focus-1280.png') });
    await k.page.close();

    const m = await open({ width: 390, height: 844, mobile: true });
    await sleep(900);
    if (!(await m.page.evaluate(() => !!document.querySelector('.menu-btn')))) {
      report.menu = 'skipped: no .menu-btn';
    } else {
      await m.page.focus('.menu-btn');
      await m.page.keyboard.press('Enter');
      await sleep(450);
      const openState = await m.page.evaluate(() => {
        const btn = document.querySelector('.menu-btn');
        const nav = document.getElementById(btn.getAttribute('aria-controls'));
        const r = nav.getBoundingClientRect();
        return { expanded: btn.getAttribute('aria-expanded'), visibility: getComputedStyle(nav).visibility, opacity: getComputedStyle(nav).opacity, focusOn: document.activeElement.textContent.trim(), left: Math.round(r.left), right: Math.round(r.right), vw: document.documentElement.clientWidth };
      });
      await m.page.screenshot({ path: out('menu-390.png') });
      await m.page.keyboard.press('Escape');
      await sleep(450);
      const closedState = await m.page.evaluate(() => { const btn = document.querySelector('.menu-btn'); return { expanded: btn.getAttribute('aria-expanded'), focusIsMenuBtn: document.activeElement === btn, visibility: getComputedStyle(document.getElementById(btn.getAttribute('aria-controls'))).visibility }; });
      report.menu = { openState, closedState, errors: m.errors };
    }
    await m.page.close();
  }

  // Reduced motion: no parallax, no video autoplay, content still appears
  {
    const r = await open({ width: 390, height: 844, mobile: true, reduced: true });
    await sleep(1200);
    const before = await r.page.evaluate(() => ({ matches: matchMedia('(prefers-reduced-motion: reduce)').matches, scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior }));
    const videoBefore = await r.page.evaluate(() => !!document.querySelector('video')) ? await videoState(r.page) : null;
    await r.page.evaluate(() => window.scrollTo({ top: 420, behavior: 'instant' }));
    await sleep(600);
    const after = await r.page.evaluate(() => ({
      parallaxTransform: (document.querySelector('[data-parallax]') || { style: {} }).style.transform || '(none)',
      hiddenInFull: [...document.querySelectorAll('[data-reveal], .clip-text')].filter((el) => { const b = el.getBoundingClientRect(); return b.bottom <= innerHeight - 72 && b.bottom > 0 && parseFloat(getComputedStyle(el).opacity) < 0.99; }).length,
    }));
    report.reduced = { before, videoBefore, after };
    await r.page.close();
  }

  // Static checks: SEO, security, video attributes
  const count = (re) => (html.match(new RegExp(re.source, 'gi')) || []).length;
  const meta = (n) => (html.match(new RegExp('<meta name="' + n + '" content="([^"]*)"')) || [])[1];
  report.static = {
    lang: (html.match(/<html[^>]*lang="([^"]+)"/) || [])[1],
    title: (html.match(/<title>([^<]*)<\/title>/) || [])[1],
    description: meta('description'),
    robots: meta('robots'),
    viewport: meta('viewport'),
    h1: count(/<h1[\s>]/), h2: count(/<h2[\s>]/), h3: count(/<h3[\s>]/),
    header: count(/<header[\s>]/), main: count(/<main[\s>]/), footer: count(/<footer[\s>]/), nav: count(/<nav[\s>]/),
    inlineHandlers: count(/\son[a-z]+="/), javascriptUrls: count(/javascript:/i), externalScripts: count(/<script[^>]+src=/),
    iframes: count(/<iframe/i), forms: count(/<form[\s>]/), evalLike: count(/\b(eval|new Function|document\.write|innerHTML)\s*[.(]/),
    cspMeta: /http-equiv="Content-Security-Policy"/.test(html), httpResources: count(/(src|href)="http:\/\//),
    keyLangPattern: count(/key=\{lang\}/),
    videoTag: ((html.match(/<video[^>]*>/) || [''])[0]).replace(/poster="[^"]{40,}"/, 'poster="[data]"').slice(0, 260),
    sources: count(/<source[\s>]/),
    externalLinks: [...new Set([...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, '&')))],
    externalMedia: [...new Set([...html.matchAll(/(?:src)="(https?:\/\/[^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, '&')))],
  };

  // External links and media resolve
  for (const u of [...report.static.externalLinks, ...report.static.externalMedia]) {
    try {
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 15000);
      const res = await fetch(u, { method: u.includes('google.com/maps') ? 'GET' : 'HEAD', redirect: 'follow', signal: ac.signal, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
      clearTimeout(t);
      report.linkChecks.push({ url: u.slice(0, 70), status: res.status, type: (res.headers.get('content-type') || '').slice(0, 40), bytes: res.headers.get('content-length') });
      await res.body?.cancel();
    } catch (e) { report.linkChecks.push({ url: u.slice(0, 70), error: e.message }); }
  }
} finally {
  await browser.close();
}

function summarize(r) {
  const list = (items) => `[${items.join(', ')}]`;
  const lines = [`Archivo: ${r.file} (${r.bytes} bytes)`];
  for (const v of r.viewports) {
    lines.push(`${v.name}px  overflow ${v.overflowX}px  alto ${v.pageHeight}px  fuera ${list(v.offenders.map((o) => o.el))}  <24px ${list(v.smallTargets.map((t) => t.el))}  <44px ${v.under44.length}  recortado ${list(v.clippedText)}  noRevela ${list(v.revealFailed)}  ocultosEnPantalla ${v.hiddenInView}  LCP ${v.perf.lcp}ms  CLS ${v.perf.cls}  peticionesExternas ${v.perf.externalRequests}  errores ${v.errors.length}  canceladas ${v.cancelled}`);
    if (v.errors.length) lines.push('   ' + v.errors.join(' | '));
  }
  for (const [width, violations] of Object.entries(r.axe)) {
    lines.push(`axe ${width}px: ${violations.length} violaciones` + (violations.length ? ' -> ' + violations.map((x) => `${x.id} (${x.impact}, ${x.nodes})`).join(', ') : ''));
  }
  lines.push(`Parallax tras 300px de scroll: ${r.parallax.transform}`);
  lines.push(typeof r.menu === 'string' ? `Menu: ${r.menu}` : `Menu: abre aria-expanded=${r.menu.openState.expanded}, foco en "${r.menu.openState.focusOn}", ancho ${r.menu.openState.left}-${r.menu.openState.right} de ${r.menu.openState.vw}px | Escape: aria-expanded=${r.menu.closedState.expanded}, foco vuelve=${r.menu.closedState.focusIsMenuBtn}`);
  lines.push(`Motion reducido: activado=${r.reduced.before.matches}, parallax=${r.reduced.after.parallaxTransform}, ocultos=${r.reduced.after.hiddenInFull}` + (r.reduced.videoBefore ? `, video pausado=${r.reduced.videoBefore.paused}` : ''));
  lines.push(r.video.autoplay
    ? `Video: autoreproduce pausado=${r.video.autoplay.paused}, t=${r.video.autoplay.currentTime}s, ${r.video.autoplay.size.join('x')}, bucle=${r.video.autoplay.loop}, visible=${r.video.autoplay.shown}, error=${r.video.autoplay.error} | pausa -> ${r.video.afterPauseClick?.paused} "${r.video.afterPauseClick?.label}" | play -> ${r.video.afterPlayClick?.paused} "${r.video.afterPlayClick?.label}" | tras 6s mas: t=${r.video.afterLoop?.currentTime}s terminado=${r.video.afterLoop?.ended} visible=${r.video.afterLoop?.shown} error=${r.video.afterLoop?.error} | 1.5s despues: t=${r.video.settled?.currentTime}s visible=${r.video.settled?.shown} error=${r.video.settled?.error}`
    : 'Video: sin fuente (solo poster)');
  const links = r.viewports.find((v) => v.links)?.links || [];
  lines.push(`Enlaces: ${links.length} unicos, anclasRotas ${list(links.filter((l) => l.anchorExists === false).map((l) => l.href))}, _blank sin noopener ${list(links.filter((l) => l.target === '_blank' && !/noopener/.test(l.rel || '')).map((l) => l.href))}`);
  for (const c of r.linkChecks) lines.push(`   ${c.url} -> ${c.status ?? c.error}${c.type ? ' (' + c.type + ')' : ''}${c.bytes ? ' ' + c.bytes + ' bytes' : ''}`);
  const s = r.static;
  lines.push(`SEO: lang=${s.lang}, title "${s.title}" (${[...s.title].length} caracteres), description ${s.description?.length} caracteres, robots=${s.robots}, viewport=${s.viewport}, h1=${s.h1} h2=${s.h2} h3=${s.h3}, header=${s.header} main=${s.main} footer=${s.footer} nav=${s.nav}`);
  lines.push(`Seguridad: handlersInline=${s.inlineHandlers}, javascript: ${s.javascriptUrls}, scriptsExternos=${s.externalScripts}, iframes=${s.iframes}, formularios=${s.forms}, eval-like=${s.evalLike}, CSP=${s.cspMeta}, recursos http=${s.httpResources}, key={lang}=${s.keyLangPattern}`);
  lines.push(`Video: ${s.videoTag.replace(/poster="[^"]*"/, 'poster="..."')}, <source> ${s.sources}`);
  lines.push(`Informe completo: ${path.join(outDir, 'report.json')}`);
  return lines.join('\n');
}

writeFileSync(out('report.json'), JSON.stringify(report, null, 1));
console.log(process.argv.includes('--json') ? JSON.stringify(report) : summarize(report));
