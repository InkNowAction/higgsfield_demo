import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

// Browser for the audits: pass a path as the last argument, or let this find Edge/Chrome in the usual places.
const CANDIDATES = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

export function findBrowser(explicit) {
  return [explicit, ...CANDIDATES].filter(Boolean).find((candidate) => existsSync(candidate)) || null;
}

export async function launch(explicit) {
  const executablePath = findBrowser(explicit);
  if (!executablePath) {
    throw new Error('Browser not found. Pass the path to Edge or Chrome as the last argument.');
  }
  return puppeteer.launch({ executablePath, headless: true, args: ['--no-first-run', '--disable-extensions'] });
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
