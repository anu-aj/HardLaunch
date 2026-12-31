const { chromium, devices } = require('playwright');
const path = require('path');
// Usage: node e2e/web-flow.cjs <output-dir> [app-url]. Needs the API (HL_DEV_AUTH=true, demo
// profiles seeded) and the web build served at the app URL. See README.md.
const S = process.argv[2] || 'e2e-output';
const APP = process.argv[3] || 'http://localhost:8081';
require('fs').mkdirSync(path.join(S, 'shots'), { recursive: true });
const shot = (page, name) => page.screenshot({ path: path.join(S, 'shots', name + '.png') });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  const btn = (name) => page.getByRole('button', { name, exact: true });

  async function signIn(name) {
    await page.goto(APP + '/');
    await page.getByLabel('Test account name').fill(name);
    await btn('Continue').click();
  }
  async function signOut() {
    await page.getByRole('tab', { name: /You/ }).click();
    await btn('Sign out').click();
    await page.getByLabel('Test account name').waitFor();
  }

  // 1. A new person builds a long-term profile, including the quiz.
  await page.goto(APP + '/');
  await page.getByText('Meet the partner you want to grow with.').waitFor();
  await shot(page, '01-sign-in');
  await signIn('new-alex');
  const next = () => btn('Continue').click();
  await page.getByText('First, what should we call you?').waitFor();
  await page.getByLabel('First name').fill('Alex');
  await page.getByLabel('Age').fill('29');
  await shot(page, '02-about');
  await next();
  await page.getByText('How do you identify?').waitFor();
  await page.getByRole('radio', { name: 'Woman', exact: true }).click();
  await next();
  await page.getByText('Where are you based?').waitFor();
  await page.getByRole('radio', { name: 'Sydney' }).click();
  await next();
  await page.getByText('What do you do?').waitFor();
  await page.getByLabel('What you do').fill('Physiotherapist');
  await next();
  await page.getByText('Add a photo of you').waitFor();
  await page.getByRole('radio', { name: 'flower avatar' }).click();
  await btn('Use avatar').click();
  await page.getByText('What are you looking for?').waitFor();
  await page.getByRole('radio', { name: /Long-term relationship/ }).click();
  await next();
  await page.getByText('Who would you like to meet?').waitFor();
  await page.getByRole('checkbox', { name: 'Men', exact: true }).click();
  await next();
  await page.getByText('What do you love doing?').waitFor();
  for (const i of ['Cooking', 'Books', 'Outdoors']) await page.getByRole('checkbox', { name: i }).click();
  await next();
  await page.getByText('In your own words').waitFor();
  await page.getByRole('textbox', { name: /A life I/ }).fill('A home full of books and long weekend walks.');
  await next();
  await page.getByText('15 quick questions').waitFor();
  await btn('Start').click();
  for (let q = 0; q < 15; q++) {
    await page.getByText(new RegExp(`· ${q + 1} of 15$`)).waitFor();
    if (q === 3) await shot(page, '03-quiz');
    await page.getByRole('radio').nth(2).click();
    await page.waitForTimeout(300);
  }
  await next();
  await page.getByText('Ready to launch?').waitFor();
  await shot(page, '04-review');
  await btn('Launch my profile').click();
  await page.getByRole('heading', { name: 'This week' }).waitFor();
  await page.waitForTimeout(800);
  await shot(page, '05-alex-introductions');
  console.log('Alex introductions:', (await page.locator('[aria-label^="Open introduction to"]').count()));

  // 2. Zara and Ethan both say yes, then chat.
  await signOut();
  await signIn('demo-zara');
  await page.getByLabel('Open introduction to Ethan').click();
  await page.getByText('Why you were introduced', { exact: true }).waitFor();
  await shot(page, '06-match-detail');
  await page.getByRole('button', { name: /^I.d like to meet$/ }).click();
  await page.getByText(/You said you.d like to meet\./).waitFor();
  await page.goBack();
  await signOut();
  await signIn('demo-ethan');
  await page.getByLabel('Open introduction to Zara').click();
  await page.getByRole('button', { name: /^I.d like to meet$/ }).click();
  await btn('Message Zara').click();
  await page.getByLabel('Message', { exact: true }).fill('Hi Zara! Which book would you lend me first?');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('Which book would you lend me first?').waitFor();
  await page.goBack();
  await page.goBack();
  await signOut();
  await signIn('demo-zara');
  await page.getByRole('tab', { name: /Chats/ }).click();
  await page.getByLabel('Chat with Ethan').click();
  await page.getByText('Which book would you lend me first?').waitFor();
  await page.getByLabel('Message', { exact: true }).fill('The Remains of the Day. You?');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('The Remains of the Day. You?').waitFor();
  await shot(page, '07-chat');
  await page.goBack();

  // 3. Photo upload from the You tab.
  await page.getByRole('tab', { name: /You/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await btn('Add a photo').click();
  await (await chooser).setFiles(path.join(__dirname, 'photo.jpg'));
  await page.getByRole('button', { name: 'Change photo' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await shot(page, '08-you');

  // 4. Delete Alex's account.
  await signOut();
  await signIn('new-alex');
  await page.getByRole('tab', { name: /You/ }).click();
  await page.getByRole('button', { name: /^Delete my profile/ }).click();
  await page.getByLabel('Test account name').waitFor();
  console.log('Deleted Alex, back at sign-in');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No page errors');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
