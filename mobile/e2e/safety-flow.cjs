// Reports, moderation and verification end to end: the app, the moderator page, and back.
// Usage: node e2e/safety-flow.cjs <output-dir> [app-url] [api-url]. Same setup as web-flow.cjs,
// with HL_MODERATOR_SUBJECTS=moderator on the API.
const { chromium, devices } = require('playwright');
const path = require('path');
const S = process.argv[2] || 'e2e-output';
const APP = process.argv[3] || 'http://localhost:8081';
const API = process.argv[4] || 'http://localhost:8090';
require('fs').mkdirSync(path.join(S, 'shots'), { recursive: true });
const shot = (page, name) => page.screenshot({ path: path.join(S, 'shots', `safety-${name}.png`) });
const errors = [];

async function person(browser, name) {
  const page = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.goto(APP + '/');
  await page.getByLabel('Test account name').fill(name);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('heading', { name: 'This week' }).waitFor();
  return page;
}

async function moderatorPage(browser) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => errors.push(`admin: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.goto(API + '/admin');
  await page.getByLabel('Development account').fill('moderator');
  await page.getByRole('button', { name: 'Sign in (development)' }).click();
  return page;
}

(async () => {
  const browser = await chromium.launch();

  // 1. Zara reports Ethan from his introduction.
  const zara = await person(browser, 'demo-zara');
  await zara.getByLabel('Open introduction to Ethan').click();
  await zara.getByRole('button', { name: 'More options for Ethan' }).click();
  await zara.getByRole('button', { name: 'Report', exact: true }).click();
  await zara.getByText('What happened?').waitFor();
  const send = zara.getByRole('button', { name: 'Block and report' });
  if ((await send.getAttribute('aria-disabled')) !== 'true' && !(await send.isDisabled())) throw new Error('Report could be sent without a reason');
  await zara.getByText('Harassment, threats or hate').click();
  await zara.getByLabel(/Anything else we should know/).fill('Kept messaging after I said no.');
  await shot(zara, '1-report');
  await send.click();
  await zara.getByRole('heading', { name: 'This week' }).waitFor();
  if (await zara.getByLabel('Open introduction to Ethan').count()) throw new Error('Ethan still shown after report');
  console.log('Zara reported and blocked Ethan');

  // 2. A moderator reviews it and suspends Ethan for 7 days.
  const mod = await moderatorPage(browser);
  const card = mod.getByRole('article', { name: 'Report about Ethan' });
  await card.getByText('“Kept messaging after I said no.”').waitFor();
  await card.getByRole('button', { name: 'Review' }).click();
  await card.getByPlaceholder('Internal note for the audit trail').fill('Confirmed from the report.');
  await card.getByPlaceholder('Optional message shown to them in the app').fill('Please respect it when someone says no.');
  await card.locator('select').selectOption('7');
  await shot(mod, '2-moderator-review');
  await card.getByRole('button', { name: 'Suspend' }).click();
  await mod.getByText('Nothing here.').waitFor();
  console.log('Moderator suspended Ethan');

  // 3. Ethan sees that his account is paused, and why.
  const ethan = await person(browser, 'demo-ethan');
  await ethan.getByText('Your account is paused').waitFor();
  await ethan.getByText(/suspended until/).first().waitFor();
  await ethan.getByText('Please respect it when someone says no.').waitFor();
  await shot(ethan, '3-ethan-paused');
  console.log('Ethan sees the suspension');

  // 4. Chloe verifies her photo; a moderator approves; her profile see the badge.
  const chloe = await person(browser, 'demo-chloe');
  await chloe.getByRole('tab', { name: /You/ }).click();
  const chooser = chloe.waitForEvent('filechooser');
  await chloe.getByRole('button', { name: /Add a photo|Change photo/ }).click();
  await (await chooser).setFiles(path.join(__dirname, 'photo.jpg'));
  await chloe.getByRole('button', { name: 'Verify my photo' }).click({ timeout: 15000 });
  const pose = await chloe.getByText(/^(Hold|Touch|Give|Cover|Point)/).innerText();
  const selfie = chloe.waitForEvent('filechooser');
  await chloe.getByRole('button', { name: 'Take selfie' }).click();
  await (await selfie).setFiles(path.join(__dirname, 'photo.jpg'));
  await chloe.getByText('Your selfie is with our team.', { exact: false }).waitFor();
  console.log('Chloe sent a selfie for pose:', pose);

  await mod.getByRole('button', { name: /Verification/ }).click();
  const check = mod.getByRole('article', { name: 'Verification for Chloe' });
  await check.getByText(pose).waitFor();
  await shot(mod, '4-moderator-verification');
  await check.getByRole('button', { name: 'Same person: approve' }).click();
  await mod.getByText('No selfies waiting.').waitFor();

  // Development sign-in lasts until a reload, so sign in again to load the new state.
  const again = await person(browser, 'demo-chloe');
  await again.getByRole('tab', { name: /You/ }).click();
  await again.getByLabel('Verified').first().waitFor();
  if (await again.getByText('Get verified').count()) throw new Error('Verification card still shown');
  await shot(again, '5-chloe-verified');
  console.log('Chloe is verified');

  // 5. The metrics show the report and the verification.
  await mod.getByRole('button', { name: 'Metrics' }).click();
  await mod.getByText('Verified people').waitFor();
  await shot(mod, '6-metrics');

  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'No page errors');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
