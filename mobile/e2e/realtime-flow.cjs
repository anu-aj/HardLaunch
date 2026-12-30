// Two people signed in at once: their screens update live, with no reloads.
// Usage: node e2e/realtime-flow.cjs <output-dir> [app-url]. Same setup as web-flow.cjs.
const { chromium, devices } = require('playwright');
const path = require('path');
const S = process.argv[2] || 'e2e-output';
const APP = process.argv[3] || 'http://localhost:8081';
require('fs').mkdirSync(path.join(S, 'shots'), { recursive: true });

async function person(browser, name) {
  const page = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(APP + '/');
  await page.getByLabel('Test account name').fill(name);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('heading', { name: 'This week' }).waitFor();
  return page;
}

async function timed(label, promise) {
  const start = Date.now();
  await promise;
  console.log(`${label}: ${Date.now() - start} ms`);
}

(async () => {
  const browser = await chromium.launch();
  const zara = await person(browser, 'demo-zara');
  const ethan = await person(browser, 'demo-ethan');
  const live = { timeout: 3000 };  // Live updates must arrive quickly; nothing here polls.
  // Screens underneath stay mounted (and update live too), so look inside the open chat.
  const inChat = (page, text) => page.getByLabel('Messages').getByText(text);

  // Zara says yes. Ethan's screen must not reveal it.
  await zara.getByLabel('Open introduction to Ethan').click();
  await zara.getByRole('button', { name: /^I.d like to meet$/ }).click();
  await zara.getByText(/You said you.d like to meet\./).waitFor();
  await ethan.waitForTimeout(1000);
  if (await ethan.getByText('You both want to meet').count()) throw new Error("Ethan saw Zara's yes early");

  // Ethan says yes: Zara's open screen switches to "Message Ethan" by itself.
  await ethan.getByLabel('Open introduction to Zara').click();
  await ethan.getByRole('button', { name: /^I.d like to meet$/ }).click();
  await timed('Zara sees it is mutual', zara.getByRole('button', { name: 'Message Ethan' }).waitFor(live));

  // Zara writes; Ethan is on his Chats tab and gets the badge and the message live.
  await zara.getByRole('button', { name: 'Message Ethan' }).click();
  await ethan.goBack();
  await ethan.getByRole('tab', { name: /Chats/ }).click();
  await zara.getByLabel('Message', { exact: true }).fill('Hi Ethan! Cooking this weekend?');
  await zara.getByRole('button', { name: 'Send' }).click();
  await timed('Ethan sees the message in his chat list', ethan.getByText('Hi Ethan! Cooking this weekend?').waitFor(live));
  await ethan.getByRole('tab', { name: /Chats.*1|1.*Chats/ }).waitFor(live);
  await ethan.screenshot({ path: path.join(S, 'shots', 'live-1-ethan-chats.png') });

  // Both in the chat: messages appear on the other screen without reloading.
  await ethan.getByLabel('Chat with Zara').click();
  await inChat(ethan, 'Hi Ethan! Cooking this weekend?').waitFor();
  await ethan.getByLabel('Message', { exact: true }).fill('Yes! Risotto. You?');
  await ethan.getByRole('button', { name: 'Send' }).click();
  await timed('Zara sees the reply', inChat(zara, 'Yes! Risotto. You?').waitFor(live));
  await zara.getByLabel('Message', { exact: true }).fill('Dumplings, if you help fold them.');
  await zara.getByRole('button', { name: 'Send' }).click();
  await timed('Ethan sees the next message', inChat(ethan, 'Dumplings, if you help fold them.').waitFor(live));
  await ethan.screenshot({ path: path.join(S, 'shots', 'live-2-ethan-chat.png') });
  // Messages sent within the same second still show in the order they were sent, on both screens.
  for (const page of [zara, ethan]) {
    const text = await page.getByLabel('Messages').innerText();
    const order = ['Hi Ethan! Cooking', 'Yes! Risotto', 'Dumplings, if you'].map((t) => text.indexOf(t));
    if (order.some((i) => i < 0) || order[0] > order[1] || order[1] > order[2]) throw new Error('Messages out of order');
  }
  await zara.screenshot({ path: path.join(S, 'shots', 'live-3-zara-chat.png') });
  // The badge clears once Ethan has opened the chat.
  if (await ethan.getByRole('tab', { name: /Chats.*1|1.*Chats/ }).count()) throw new Error('Unread badge did not clear');

  // Ethan blocks Zara: her open chat closes by itself.
  await ethan.goBack();
  await ethan.getByRole('tab', { name: /Introductions/ }).click();
  await ethan.getByLabel('Open introduction to Zara').click();
  await ethan.getByRole('button', { name: 'More options for Zara' }).click();
  await ethan.getByRole('button', { name: 'Block', exact: true }).click();
  await timed('Zara’s chat closes', zara.getByText(/This connection (has ended|is no longer active)/).waitFor(live));
  // Each message is shown once, even though it arrives both live and in the send reply.
  const copies = await inChat(zara, 'Dumplings, if you help fold them.').count();
  if (copies !== 1) throw new Error(`Message shown ${copies} times`);

  const errors = [...zara.errors, ...ethan.errors];
  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'No page errors');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
