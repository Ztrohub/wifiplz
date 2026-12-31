// API tests against a real PostgreSQL. They run when TEST_DATABASE_URL is set, for example:
//   docker run -d --name wifiplz-test-db -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=wifiplz_test -p 127.0.0.1:55432:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://test:test@127.0.0.1:55432/wifiplz_test npm test
// All players and locations in that database are deleted first, so its name must contain "test".
import { after, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const url = process.env.TEST_DATABASE_URL;
if (url && !new URL(url).pathname.includes('test')) throw new Error('TEST_DATABASE_URL must point to a database with "test" in its name.');
const opts = { skip: url ? false : 'TEST_DATABASE_URL is not set' };

let base, server, pool, initDb, region, otherCity;

// One player: a device id and a login token.
async function call(player, method, path, body) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      'X-Device-Id': player?.device || 'device-anonymous',
      ...(player?.token ? { Authorization: `Bearer ${player.token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function guest() {
  const device = randomBytes(12).toString('hex');
  const res = await call({ device }, 'POST', '/auth/guest', { deviceId: device });
  assert.equal(res.status, 200);
  return { device, token: res.body.token, id: res.body.user.id };
}
let n = 0;
const share = (player, extra = {}) =>
  call(player, 'POST', '/posts', { locationName: `Cafe ${++n}`, ssid: 'Guest', password: 'secret-1', region, ...extra });
const onlyPost = async (player, locationId) => (await call(player, 'GET', `/locations/${locationId}`)).body.posts[0];
const vote = (player, postId, value) => call(player, 'POST', `/posts/${postId}/vote`, { value });

before(async () => {
  if (!url) return;
  Object.assign(process.env, { DATABASE_URL: url, PGSSL: 'false', APP_SECRET: 'test-secret', JWT_SECRET: 'test-jwt', GOOGLE_CLIENT_ID: 'test-client', ADMIN_EMAILS: '', TURNSTILE_SECRET_KEY: '' });
  ({ pool, initDb } = await import('../src/db.js'));
  const { app } = await import('../src/app.js');
  await initDb();
  await pool.query('TRUNCATE users, locations CASCADE');
  const { rows } = await pool.query('SELECT id AS "cityId", state_id AS "stateId", country_id AS "countryId" FROM geo_cities WHERE state_id = (SELECT state_id FROM geo_cities GROUP BY state_id HAVING COUNT(*) > 5 LIMIT 1) ORDER BY id LIMIT 2');
  [region, otherCity] = rows;
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (!url) return;
  server.close();
  server.closeAllConnections();
  await pool.end();
});

test('a guest keeps the same account on the same device', opts, async () => {
  const a = await guest();
  const again = await call(a, 'POST', '/auth/guest', { deviceId: a.device });
  assert.equal(again.body.user.id, a.id);
  assert.equal((await call(null, 'GET', '/me')).status, 401);
  assert.equal((await call({ ...a, token: 'bad' }, 'GET', '/me')).status, 401);
});

test('a shared password is stored, shown and gives EXP', opts, async () => {
  const a = await guest();
  const res = await share(a, { address: '12 Market Square' });
  assert.equal(res.status, 201);
  assert.equal(res.body.newAchievements[0].code, 'first_post');
  const post = await onlyPost(a, res.body.locationId);
  assert.equal(post.password, 'secret-1');
  assert.equal(post.security, 'wpa');
  assert.deepEqual([post.up, post.down, post.confirmedAt], [1, 0, null]);
  assert.equal((await call(a, 'GET', '/me')).body.exp, 30);
});

test('the same name in another city is another location', opts, async () => {
  const a = await guest();
  const one = await share(a, { locationName: 'Starbucks' });
  const same = await share(a, { locationName: ' STARBUCKS ', password: 'other' });
  const other = await share(a, { locationName: 'Starbucks', region: otherCity });
  assert.equal(same.body.locationId, one.body.locationId);
  assert.equal(other.status, 201);
  assert.notEqual(other.body.locationId, one.body.locationId);
  const similar = await call(a, 'GET', `/locations/similar?name=Starbucks&countryId=${region.countryId}`);
  assert.equal(similar.body.locations.length, 2);
  assert.ok(similar.body.locations[0].city);
});

test('a correction cannot merge two locations with the same name', opts, async () => {
  const a = await guest();
  const b = await guest();
  const one = await share(a, { locationName: 'Twin' });
  await share(a, { locationName: 'Twin', region: otherCity });
  const res = await call(b, 'POST', `/locations/${one.body.locationId}/addresses`, { address: '1 Other Street', region: otherCity });
  assert.equal(res.status, 201);
  assert.equal((await call(a, 'GET', `/locations/${one.body.locationId}`)).body.location.region.cityId, region.cityId);
});

test('a taken-down location cannot return under a wider region', opts, async () => {
  const a = await guest();
  const one = await share(a, { locationName: 'Closed Shop' });
  await pool.query('UPDATE locations SET taken_down_at = now() WHERE id = $1', [one.body.locationId]);
  assert.equal((await share(a, { locationName: 'Closed Shop', password: 'x' })).status, 403);
  assert.equal((await share(a, { locationName: 'Closed Shop', region: { countryId: region.countryId } })).status, 403);
  assert.equal((await share(a, { locationName: 'Closed Shop', region: otherCity })).status, 201);
});

test('one account has one vote, whatever device id it sends', opts, async () => {
  const [author, voter] = [await guest(), await guest()];
  const { postId, locationId } = (await share(author)).body;
  assert.equal((await vote(voter, postId, 1)).body.up, 2);
  for (let i = 0; i < 3; i++) assert.equal((await vote({ ...voter, device: `forged-device-${i}` }, postId, 1)).body.up, 2);
  const seen = await onlyPost({ ...voter, device: 'another-phone-1' }, locationId);
  assert.equal(seen.myVote, 1);
  assert.ok(seen.confirmedAt);
  const down = await vote(voter, postId, -1);
  assert.deepEqual([down.body.up, down.body.down], [1, 1]);
  assert.equal((await vote({ ...voter, device: 'another-phone-1' }, postId, 0)).body.down, 0);
  assert.equal((await vote(author, postId, 1)).status, 403);
  const both = await Promise.all([1, 2, 3, 4].map((i) => vote({ ...voter, device: `parallel-dev-${i}` }, postId, 1)));
  assert.ok(both.every((r) => r.status === 200));
  assert.equal((await onlyPost(voter, locationId)).up, 2);
});

test('editing a password starts the votes again, saving it unchanged does not', opts, async () => {
  const [author, voter] = [await guest(), await guest()];
  const { postId, locationId } = (await share(author)).body;
  await vote(voter, postId, 1);
  const same = await call(author, 'PATCH', `/posts/${postId}`, { ssid: 'Guest', password: 'secret-1' });
  assert.equal(same.body.votesReset, false);
  assert.equal((await onlyPost(author, locationId)).up, 2);
  assert.equal((await call(voter, 'PATCH', `/posts/${postId}`, { ssid: 'Guest', password: 'hijack' })).status, 403);
  const edit = await call(author, 'PATCH', `/posts/${postId}`, { ssid: 'Guest', password: 'secret-2' });
  assert.equal(edit.body.votesReset, true);
  const post = await onlyPost(voter, locationId);
  assert.deepEqual([post.password, post.up, post.myVote, post.confirmedAt], ['secret-2', 1, null, null]);
  assert.ok(post.changedAt);
});

test('open, login-page and enterprise networks', opts, async () => {
  const a = await guest();
  const open = await share(a, { security: 'open', password: '' });
  assert.equal(open.status, 201);
  assert.deepEqual([(await onlyPost(a, open.body.locationId)).password, (await onlyPost(a, open.body.locationId)).security], ['', 'open']);
  assert.equal((await share(a, { password: '' })).status, 400);
  assert.equal((await share(a, { security: 'enterprise' })).status, 400);
  assert.equal((await share(a, { security: 'telepathy' })).status, 400);
  const ent = await share(a, { security: 'enterprise', username: 'visitor' });
  assert.equal((await onlyPost(a, ent.body.locationId)).username, 'visitor');
  // An older app edits without sending `security`: the type is kept.
  await call(a, 'PATCH', `/posts/${ent.body.postId}`, { ssid: 'Guest', password: 'new', usesUsername: true, username: 'visitor' });
  assert.equal((await onlyPost(a, ent.body.locationId)).security, 'enterprise');
});

test('failed shares do not use up the hourly limit', opts, async () => {
  const a = await guest();
  for (let i = 0; i < 12; i++) assert.equal((await share(a, { password: '' })).status, 400);
  for (let i = 0; i < 10; i++) assert.equal((await share(a)).status, 201);
  assert.equal((await share(a)).status, 429);
});

test('lists come in pages when a limit is given', opts, async () => {
  const a = await guest();
  let id;
  for (let i = 0; i < 5; i++) id = (await share(a, { locationName: 'Paged', password: `p${i}` })).body.locationId;
  const page = (q) => call(a, 'GET', `/locations/${id}?sort=latest${q}`).then((r) => r.body);
  const [first, last, all] = [await page('&limit=2'), await page('&limit=2&offset=4'), await page('')];
  assert.deepEqual([first.posts.length, first.total, last.posts.length, all.posts.length], [2, 5, 1, 5]);
  assert.equal(first.posts[0].id, all.posts[0].id);
  assert.equal(last.posts[0].id, all.posts[4].id);
  const mine = (await call(a, 'GET', '/me/posts?limit=3')).body;
  assert.deepEqual([mine.posts.length, mine.total], [3, 5]);
  assert.equal((await call(null, 'GET', `/users/${a.id}?limit=1`)).body.posts.length, 1);
});

test('Google sign-in merges a guest without double or own votes', opts, async () => {
  const { OAuth2Client } = await import('google-auth-library');
  const payload = { sub: 'google-1', name: 'Ana', email: 'ana@example.com', email_verified: true };
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken }) => {
    if (idToken !== 'good') throw new Error('bad token');
    return { getPayload: () => payload };
  });
  const first = await guest();
  assert.equal((await call(first, 'POST', '/auth/google', { credential: 'bad' })).status, 401);
  const google = { device: first.device, token: (await call(first, 'POST', '/auth/google', { credential: 'good' })).body.token };
  const [second, author] = [await guest(), await guest()];
  const theirs = (await share(author)).body;
  const guestPost = (await share(second)).body;
  await vote(google, theirs.postId, 1);
  await vote(second, theirs.postId, -1);
  await vote(google, guestPost.postId, 1);
  const merged = await call(second, 'POST', '/auth/google', { credential: 'good' });
  assert.equal(merged.status, 200);
  assert.equal(merged.body.stats.posts, 1);
  const a = await onlyPost(null, theirs.locationId);
  assert.deepEqual([a.up, a.down], [2, 0]);
  assert.equal((await onlyPost(null, guestPost.locationId)).up, 1);
});

test('an older database is upgraded without losing locations', opts, async () => {
  const [author, voter] = [await guest(), await guest()];
  const { postId, locationId } = (await share(author)).body;
  await pool.query('DROP INDEX votes_post_user_idx');
  await pool.query("INSERT INTO votes (post_id, user_id, device_id, value, created_at) VALUES ($1, $2, 'old-phone', 1, now() - interval '2 days'), ($1, $2, 'new-phone', -1, now())", [postId, voter.id]);
  const before = (await pool.query('SELECT COUNT(*)::int AS n FROM locations')).rows[0].n;
  await initDb();
  await initDb();
  const post = await onlyPost(voter, locationId);
  assert.deepEqual([post.up, post.down, post.myVote], [1, 1, -1]);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM locations')).rows[0].n, before);
});
