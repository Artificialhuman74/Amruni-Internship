const { chromium } = require('playwright-core'),
  fs = require('fs'),
  assert = require('assert/strict');
assert.match(
  process.env.QA_PORT ?? '',
  /^\d+$/,
  'Run python scripts/browser_test.py',
);
const base = 'http://127.0.0.1:' + process.env.QA_PORT,
  phone = '9876543201';
async function api(url, data, token, method = data ? 'POST' : 'GET') {
  const r = await fetch(base + '/api' + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!r.ok)
    throw Error(url + ' ' + r.status + ' ' + (await r.text()).slice(0, 160));
  return r.json();
}
async function main() {
  const browser = await chromium.launch({
    channel: process.env.QA_BROWSER || 'msedge',
    headless: true,
  });
  try {
    await api('/auth/request-otp', { phone });
    const token = (await api('/auth/verify-otp', { phone, code: '123456' }))
      .token;
    await api(
      '/me',
      { name: 'QA Tester', isOnboarded: true, dob: '1995-01-01' },
      token,
      'PATCH',
    );
    const user = (await api('/me', null, token)).user;
    const errors = [];
    let patient;
    for (const app of ['patient', 'admin', 'doctor']) {
      const p = await browser.newPage({
        serviceWorkers: 'block',
        viewport: { width: 430, height: 860 },
      });
      p.setDefaultTimeout(12000);
      p.on('pageerror', (e) => errors.push(e.message));
      await p.route('**/*', async (r) => {
        const req = r.request(),
          url = new URL(req.url());
        if (url.pathname.startsWith('/api/')) {
          if (req.method() === 'OPTIONS')
            return r.fulfill({
              status: 204,
              headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Headers': '*',
                'Access-Control-Allow-Methods': '*',
              },
            });
          const response = await r.fetch({
            url: base + url.pathname + url.search,
            maxRedirects: 0,
          });
          return r.fulfill({
            response,
            headers: {
              ...response.headers(),
              'access-control-allow-origin': '*',
            },
          });
        }
        if (url.origin !== base) return r.abort();
        const file =
          'dist/' +
          app +
          '/' +
          (req.isNavigationRequest() ? 'index.html' : url.pathname.slice(1));
        return fs.existsSync(file) ? r.fulfill({ path: file }) : r.abort();
      });
      try {
        if (app === 'patient') {
          await p.addInitScript(
            ({ user, token }) => {
              localStorage.setItem('amruni_token', token);
              localStorage.setItem(
                'amruni_state',
                JSON.stringify({ user, auth: { isAuthenticated: true } }),
              );
            },
            { user, token },
          );
          await p.goto(base + '/settings');
          await p.getByText('Privacy policy', { exact: true }).click();
          await p.getByText('Back to settings', { exact: true }).click();
          for (const kind of ['rating', 'feedback']) {
            await p
              .getByText(kind === 'rating' ? 'Rate Amruni' : 'Send feedback', {
                exact: true,
              })
              .first()
              .click();
            if (kind === 'rating')
              await p.getByLabel('Rating', { exact: true }).selectOption('4');
            else
              await p
                .getByLabel('Feedback', { exact: true })
                .fill('QA response');
            const saved = p
              .waitForResponse(
                (r) =>
                  r.url().endsWith('/me/feedback/' + kind) &&
                  r.request().method() === 'PUT',
                { timeout: 15000 },
              )
              .catch(() => null);
            await p
              .getByRole('button', { name: 'Submit', exact: true })
              .click();
            assert.equal((await saved).status(), 200);
          }
          await p.getByText('Add contact', { exact: true }).click();
          await p.getByPlaceholder('Contact name').fill('QA Contact');
          await p.getByPlaceholder('+91 9876543210').fill('9876543202');
          await p.getByText('Save contact', { exact: true }).click();
          await p.getByLabel('Remove QA Contact').click();
          await p
            .getByLabel('Remove QA Contact')
            .waitFor({ state: 'detached' });
          assert.equal((await api('/me/sos/contacts', null, token)).length, 0);
          console.log('PASS add and remove emergency contact');
          console.log('PASS settings, privacy, feedback, rating');
          const doctor = (await api('/doctors', null, token)).find((d) =>
            d.name.includes('Ananya'),
          );
          await p.goto(base + '/doctor/' + doctor.id);
          await p.getByRole('button', { name: /Chat ·/ }).click();
          await p.getByText('Don’t share my history', { exact: true }).click();
          await p.getByRole('button', { name: /Continue to Pay/ }).click();
          await p.getByRole('button', { name: /^Pay ₹/ }).click();
          await p.waitForURL('**/waiting/*');
          const id = p.url().split('/').pop();
          await p.goto(base + '/consultation/' + id);
          await p.getByText('Consultation not completed').waitFor();
          assert.equal(
            (await api('/appointments/' + id, null, token)).status,
            'confirmed',
          );
          await p.goto(base + '/waiting/' + id);
          await p.evaluate(() => {
            window.open = () => null;
          });
          await p.locator('.btn-pulse-effect').click();
          await p.getByText(/Popup blocked/).waitFor();
          p.on('dialog', (d) => d.accept());
          await p.getByText('Cancel Appointment').click();
          await p.waitForURL('**/consult');
          assert.equal(
            (await api('/appointments/' + id, null, token)).status,
            'cancelled',
          );
          patient = p;
          const routes = [
            'home',
            'consult',
            'help',
            'track',
            'sos',
            'pcos-check',
            'settings',
            'care-activity',
            'medicines',
            'health-record',
            'camps',
            'journal',
            'community',
            'therapies',
            'insurance',
            'samadhana',
          ];
          for (const route of routes) {
            await p.goto(base + '/' + route);
            await p.waitForFunction(
              () =>
                document.querySelector('#root')?.innerText.trim().length > 10,
            );
            assert.equal(new URL(p.url()).pathname, '/' + route);
          }
          console.log('PASS', routes.length, 'patient route smoke checks');
          console.log(
            'PASS booking, mock payment, summary, blocked join, cancellation',
          );
        } else {
          await p.goto(base + '/');
          if (app === 'admin') {
            await p.locator('input[type=password]').fill('qa-local-only');
            await p.locator('button[type=submit]').first().click();
            await p
              .locator('input[type=password]')
              .waitFor({ state: 'hidden' });
          } else {
            await p.locator('#doctor-login-phone').fill('9876543210');
            await p.locator('button[type=submit]').click();
            await p.locator('#doctor-login-phone').waitFor({ state: 'hidden' });
            await p.locator('input').first().click();
            await p.keyboard.type('123456', { delay: 100 });
            await p.waitForURL('**/today');
            const doc = (await api('/doctors', null, token)).find((d) =>
              d.name.includes('Ananya'),
            );
            const booking = await api(
              '/bookings',
              { mode: 'chat', doctorId: doc.id },
              token,
            );
            assert.equal(booking.payment.provider, 'mock');
            const id = (
              await api(
                '/payments/' + booking.payment.paymentId + '/confirm',
                {},
                token,
              )
            ).appointmentId;
            await p.goto(base + '/record/' + id);
            await p.locator('#rec-dx').fill('QA record');
            await p
              .getByPlaceholder('Medicine', { exact: true })
              .first()
              .fill('QA only');
            const saved = p
              .waitForResponse(
                (r) =>
                  r.url().endsWith('/record') && r.request().method() === 'PUT',
                { timeout: 15000 },
              )
              .catch(() => null);
            await p.getByText('Save record', { exact: true }).click();
            assert.equal((await saved).status(), 200);
            console.log('PASS doctor record save');
            await patient.goto(base + '/consultation/' + id);
            await patient.getByText('View E-Prescription').click();
            const download = patient.waitForEvent('download');
            await patient.getByText('Download PDF', { exact: true }).click();
            assert.equal(
              fs
                .readFileSync(await (await download).path())
                .subarray(0, 4)
                .toString(),
              '%PDF',
            );
            await patient.getByLabel('4 stars').click();
            await patient.getByText('Submit Feedback').click();
            await patient.getByText('Thank you for your feedback!').waitFor();
            await patient.reload();
            await patient.getByText('Thank you for your feedback!').waitFor();
            console.log('PASS patient PDF and persistent consultation rating');
          }
          console.log('PASS', app, 'login');
        }
      } catch (e) {
        console.log(
          'FAIL',
          app,
          e.message.slice(0, 750),
          (await p.locator('body').innerText()).slice(-250),
        );
        process.exitCode = 1;
      }
      if (p === patient) continue;
      await p.unrouteAll({ behavior: 'wait' });
      await p.close();
    }
    if (patient) await patient.unrouteAll({ behavior: 'wait' });
    console.log('Runtime errors', errors.slice(0, 5));
    assert.equal(errors.length, 0);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e.message.split('\n')[0]);
  process.exitCode = 1;
});
