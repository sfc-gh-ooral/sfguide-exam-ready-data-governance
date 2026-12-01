// Captures landing-page screenshots (docs/images/*.png, 1440x900) and catalog cards
// (docs/catalog/*.jpg, 960x600) from the hosted example in docs/try/, which runs on the bundled
// synthetic sample. Run `npm run build:example` first, then serve the docs folder under the repo name:
//   mkdir -p /tmp/egov-site && ln -sfn "$PWD/docs" /tmp/egov-site/sfguide-exam-ready-data-governance
//   python3 -m http.server 8731 --bind 127.0.0.1 --directory /tmp/egov-site
//   node scripts/capture-screenshots.mjs [http://127.0.0.1:8731]
// Cards are scaled to 960x600 JPG with scripts/cards.py.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = `${process.argv[2] ?? 'http://127.0.0.1:8731'}/sfguide-exam-ready-data-governance/try`;
mkdirSync('docs/images', { recursive: true }); mkdirSync('/tmp/egov-cards', { recursive: true });
const b = await chromium.launch();

async function page(theme = 'light') {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript((t) => { localStorage.setItem('egov-theme', t); }, theme);
  return p;
}
const shot = async (p, name) => {
  await p.waitForTimeout(800);
  await p.screenshot({ path: `docs/images/${name}.png` });
  // Card source: the same view at 1200x750, scaled to 960x600 by cards.py.
  const v = p.viewportSize(); await p.setViewportSize({ width: 1200, height: 750 }); await p.waitForTimeout(600);
  await p.screenshot({ path: `/tmp/egov-cards/${name}.png` }); await p.setViewportSize(v);
};

let p = await page();
await p.goto(`${BASE}/`); await p.getByText('Column inventory').waitFor();
await shot(p, '01-inventory');
await p.goto(`${BASE}/?column=RAW.RAW_ACCOUNTS.LEGACY_REF`); await p.getByRole('button', { name: /Classify RAW.RAW_ACCOUNTS/ }).click();
await p.getByText('The classifier reads LEGACY_REF').waitFor({ timeout: 20000 });
await shot(p, '02-classify');
await p.keyboard.press('Escape');
await p.goto(`${BASE}/access/`); await p.getByText('How it got access').first().waitFor({ timeout: 20000 });
await shot(p, '03-who-sees-what');
await p.goto(`${BASE}/lineage/`); await p.getByText('Column lineage, report to source').waitFor();
await p.evaluate(() => window.scrollTo(0, 150));
await shot(p, '04-lineage');
await p.getByRole('button', { name: /Load reads/ }).click(); await p.getByText('Columns read').waitFor({ timeout: 20000 });
await p.getByText('Who read these tables').evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); });
await shot(p, '05-access-history');
await p.goto(`${BASE}/evidence/`); await p.getByRole('heading', { name: 'Filing-time checks' }).waitFor();
await p.evaluate(() => window.scrollTo(0, 150));
await shot(p, '06-evidence');
await p.getByRole('button', { name: /Draft the summary/ }).click(); await p.getByText('Remediation and next steps').waitFor({ timeout: 20000 });
await p.getByText('One-page summary for the examiner').evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); });
await shot(p, '07-summary');
await p.close();

p = await page('dark');
await p.goto(`${BASE}/access/`); await p.getByText('How it got access').first().waitFor({ timeout: 20000 });
await p.waitForTimeout(800); await p.screenshot({ path: 'docs/images/08-dark.png' });
await b.close();
console.log('screenshots written');
