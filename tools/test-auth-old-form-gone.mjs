// Owner 2026-12-12: the old "Log in or sign up" form is gone from auth.html. The email step is the website's
// sign-in page (stennisfy.com/signin.html) on every host; auth.html keeps the code and password steps only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../auth.html', import.meta.url), 'utf8');
for (const gone of ['Log in or sign up', 'stepEmail', 'Continue with email', 'Use phone instead', 'continueEmail', 'App Store'])
  assert.ok(!html.includes(gone), `"${gone}" is still in auth.html`);
// Owner 2026-12-12: "just a sign in page … no image right of it" — one centred column on every step, as stennisfy.com/signin.
for (const gone of ['class="panel"', 'Visualize the edge', 'panel-foot', "classList.toggle('is-code'"]) assert.ok(!html.includes(gone), `"${gone}" is still in auth.html`);
assert.ok(html.includes('<div class="wrap is-code">'), 'every step wears the sign-in page look');
// Owner 2026-12-12 ("check the actual website"): the steps look like stennisfy.com/signin — the app picture under the
// form, the website's blue pill button, 52px fields.
assert.ok(html.includes('<img class="signin-shot" src="assets/signin-board.jpg"'), 'the app picture under the form');
assert.match(html, /\.wrap\.is-code \.btn-solid\{[^}]*height:52px[^}]*background:var\(--signin\)/, 'the website’s button');
assert.match(readFileSync(new URL('../tokens.css', import.meta.url), 'utf8'), /--signin:\s*#3E7BFA;/);
assert.ok(html.includes('id="stepCode"'), 'the code step stays');
// Owner 2026-12-12: "remove the password step" — the page has one job, entering the code.
for (const gone of ['stepPassword', 'submitPassword', 'forgotPassword', 'togglePwMode', "'password'"]) assert.ok(!html.includes(gone), `"${gone}" is still in auth.html`);
// … "with the animation around the screen under": the website's curve, ball, rim light and halo.
for (const part of ['class="signin-curve"', 'class="signin-dot"', 'class="signin-halo"', 'class="signin-rim"', '@keyframes signin-light', '@keyframes signin-draw'])
  assert.ok(html.includes(part), part);
const line = html.match(/\n\s*var NEW_SIGNIN = [^\n]+;/);
assert.ok(line, 'NEW_SIGNIN');
const at = (hostname, host) => vm.runInNewContext(line[0] + ' NEW_SIGNIN', { location: { hostname, host } });
assert.equal(at('app.stennisfy.com', 'app.stennisfy.com'), 'https://stennisfy.com/');
assert.equal(at('localhost', 'localhost:8850'), '/www/');
assert.equal(at('localhost', 'localhost:8851'), 'https://stennisfy.com/', 'every other host goes to the real sign-in too');
assert.match(html, /if \(step === 'email'\)\{ location\.replace\(NEW_SIGNIN/, 'the email step always leaves for the sign-in page');
console.log('auth old form gone: ok');
