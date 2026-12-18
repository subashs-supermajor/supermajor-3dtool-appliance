// The API against an in-memory stand-in for S3. Never touches the real bucket:
// every AWS setting is overridden before the server is loaded.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sha256 = (data, encoding = 'hex') => createHash('sha256').update(data).digest(encoding);
const objects = new Map(); // key → { body, headers, etag }
let beforeIndexWrite = null;

const fakeS3 = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const key = decodeURIComponent(new URL(req.url, 'http://s3').pathname).split('/').slice(2).join('/');
  const found = objects.get(key);
  if (req.method === 'PUT') {
    if (key === 'projects/index.json' && beforeIndexWrite) {
      const change = beforeIndexWrite;
      beforeIndexWrite = null;
      change();
    }
    const current = objects.get(key);
    if ((req.headers['if-match'] && req.headers['if-match'] !== current?.etag) || (req.headers['if-none-match'] && current)) {
      return res.writeHead(412).end('<Error><Code>PreconditionFailed</Code></Error>');
    }
    const body = Buffer.concat(chunks);
    const checksum = req.headers['x-amz-checksum-sha256'];
    if (checksum && checksum !== sha256(body, 'base64')) return res.writeHead(400).end('<Error><Code>BadDigest</Code></Error>');
    objects.set(key, { body, headers: req.headers, etag: `"${randomBytes(8).toString('hex')}"` });
    return res.writeHead(200).end();
  }
  if (!found) return res.writeHead(404).end(req.method === 'HEAD' ? '' : '<Error><Code>NoSuchKey</Code></Error>');
  res.writeHead(200, { ETag: found.etag, ...(found.headers['x-amz-meta-sha256'] ? { 'x-amz-meta-sha256': found.headers['x-amz-meta-sha256'] } : {}) });
  res.end(req.method === 'HEAD' ? undefined : found.body);
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const dataDir = mkdtempSync(join(tmpdir(), 'sm-api-'));
let api, server, accounts, auth;
const PASSWORD = 'correct horse battery';

before(async () => {
  const s3Url = await listen(fakeS3);
  Object.assign(process.env, {
    AWS_ENDPOINT_URL: s3Url,
    AWS_ENDPOINT_URL_S3: s3Url,
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    AWS_REGION: 'eu-north-1',
    S3_BUCKET: 'test-bucket',
    S3_PUBLIC_BASE_URL: 'https://files.test',
    DATA_DIR: dataDir,
    ACCOUNTS_FILE: join(dataDir, 'accounts.json'),
    AUTH_ACCOUNTS: '',
    AUTH_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: 'our-client-id',
    ALLOWED_ORIGINS: '',
    VERCEL: '1', // only so that loading the server doesn't open its own port
  });
  accounts = await import('../accounts.js');
  auth = await import('../auth.js');
  const { default: app } = await import('../index.js');
  server = createServer(app);
  api = await listen(server);
  await accounts.createAccount({ email: 'boss@x.com', password: PASSWORD, role: 'SUPER_ADMIN' });
  await accounts.createAccount({ email: 'admin@x.com', password: PASSWORD, role: 'ADMIN' });
  await accounts.createAccount({ email: 'ann@x.com', password: PASSWORD });
  await accounts.createAccount({ email: 'bob@gmail.com' });
});
after(() => {
  server?.close();
  fakeS3.close();
  rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => objects.clear());

const cookieFor = (email) => `sm_session=${auth.createSessionToken(accounts.findAccountByEmail(email), 60)}`;
const call = (path, { as, json, method = json === undefined ? 'GET' : 'POST', headers = {}, body } = {}) =>
  fetch(api + path, {
    method,
    headers: {
      'X-Requested-With': 'supermajor',
      ...(as ? { Cookie: cookieFor(as) } : {}),
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: json === undefined ? body : JSON.stringify(json),
  });

const project = (over = {}) => ({
  schema: 'supermajor.project.v1',
  name: 'Chair',
  projectSlug: 'chair',
  ownerUsername: 'ann',
  revision: 1,
  models: [{ id: 'm1', assets: { base: { url: 'https://files.test/a.glb' } } }],
  ...over,
});
const readObject = (key) => JSON.parse(objects.get(key).body.toString());
const GLB = Buffer.concat([Buffer.from('glTF'), randomBytes(64)]);
const uploadFile = (key, content, { as = 'ann@x.com', hash = sha256(content), type = 'text/html' } = {}) => {
  const form = new FormData();
  form.append('key', key);
  form.append('hash', hash);
  form.append('contentType', type);
  form.append('file', new Blob([content], { type }), 'f');
  return call('/api/publish/p1/asset', { as, method: 'POST', body: form });
};

test('writing needs a sign-in', async () => {
  for (const path of ['/api/publish/p1', '/api/publish/p1/asset', '/api/publish/p1/upload-link', '/api/workspace-settings', '/api/accounts', '/api/auth/password']) {
    assert.equal((await call(path, { json: {} })).status, 401, path);
  }
  for (const path of ['/api/accounts', '/api/diagnostics', '/api/workspace-settings?workspaceId=x', '/api/auth/me']) {
    assert.equal((await call(path)).status, 401, path);
  }
  assert.equal(objects.size, 0);
});

test('another website cannot use a signed-in visitor', async () => {
  const res = await call('/api/publish/p1', { as: 'ann@x.com', json: project(), headers: { 'X-Requested-With': '' } });
  assert.equal(res.status, 403);
});

test('password sign-in gives a working, script-proof cookie', async () => {
  const res = await call('/api/auth/login', { json: { email: ' Ann@X.com ', password: PASSWORD } });
  assert.equal(res.status, 200);
  const { account } = await res.json();
  assert.equal(account.username, 'ann');
  assert.equal(account.passwordHash, undefined);
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.equal((await call('/api/auth/me', { headers: { Cookie: cookie.split(';')[0] } })).status, 200);
});

test('wrong passwords and Google-only accounts are refused alike', async () => {
  const answers = [];
  for (const [email, password] of [['ann@x.com', 'wrong'], ['bob@gmail.com', '']]) {
    const res = await call('/api/auth/login', { json: { email, password } });
    assert.equal(res.status, 401);
    answers.push(await res.text());
  }
  assert.equal(new Set(answers).size, 1);
});

test('an email without an account is told one must be created', async () => {
  const res = await call('/api/auth/login', { json: { email: 'nobody@x.com', password: PASSWORD } });
  assert.equal(res.status, 403);
  const { code, error } = await res.json();
  assert.equal(code, 'NO_ACCOUNT');
  assert.match(error, /nobody@x\.com.*Create the account first/);
});

test('a new person can create a regular account and then sign in', async () => {
  const signUp = (json) => call('/api/auth/signup', { json });
  assert.equal((await signUp({ email: 'fresh@x.com', password: 'short' })).status, 400);
  assert.equal((await signUp({ email: 'fresh@x.com' })).status, 400);
  assert.equal((await signUp({ email: 'Fresh@x.com', password: PASSWORD, role: 'SUPER_ADMIN' })).status, 201);
  assert.equal((await signUp({ email: 'fresh@x.com', password: PASSWORD })).status, 409);
  const res = await call('/api/auth/login', { json: { email: 'fresh@x.com', password: PASSWORD } });
  assert.equal((await res.json()).account.role, 'USER');
  accounts.deleteAccount(accounts.findAccountByEmail('fresh@x.com').id);
});

test('forged, expired and outdated sessions are refused', async () => {
  const ann = accounts.findAccountByEmail('ann@x.com');
  const good = auth.createSessionToken(ann, 60);
  assert.equal(auth.readSessionToken(good).email, 'ann@x.com');
  const [body, signature] = good.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), exp: 9e9 })).toString('base64url');
  assert.equal(auth.readSessionToken(`${forged}.${signature}`), null);
  assert.equal(auth.readSessionToken('nonsense'), null);
  assert.equal(auth.readSessionToken(good, Date.now() + 61_000), null);

  const temp = await accounts.createAccount({ email: 'temp@x.com', password: PASSWORD });
  const token = auth.createSessionToken(temp, 60);
  await accounts.updateAccount(temp.id, { password: 'another password' });
  assert.equal(auth.readSessionToken(token), null);
  const fresh = auth.createSessionToken(accounts.findAccountById(temp.id), 60);
  await accounts.updateAccount(temp.id, { disabled: true });
  assert.equal(auth.readSessionToken(fresh), null);
  accounts.deleteAccount(temp.id);
});

test('Google sign-in: only tokens for this app, only known accounts', async (t) => {
  const realFetch = globalThis.fetch;
  let info;
  t.mock.method(globalThis, 'fetch', (url, options) =>
    String(url) === 'https://oauth2.googleapis.com/tokeninfo' ? Promise.resolve(Response.json(info)) : realFetch(url, options)
  );
  const login = async (next) => {
    info = next;
    return (await call('/api/auth/google', { json: { accessToken: 't' } })).status;
  };
  const ok = { aud: 'our-client-id', email: 'bob@gmail.com', email_verified: 'true' };
  assert.equal(await login(ok), 200);
  assert.equal(await login({ ...ok, aud: 'someone-elses-app' }), 401);
  assert.equal(await login({ ...ok, email_verified: 'false' }), 401);
  assert.equal(await login({ ...ok, email: 'stranger@gmail.com' }), 403);
});

test('a user publishes only into their own folder', async () => {
  assert.equal((await call('/api/publish/p1', { as: 'ann@x.com', json: project() })).status, 200);
  assert.equal(readObject('projects/index.json')['ann/chair'].pubKey, 'ann/chair');
  assert.equal((await call('/api/publish/p1', { as: 'bob@gmail.com', json: project() })).status, 403);
  assert.equal((await uploadFile('ann/chair/models/m/default.glb', GLB, { as: 'bob@gmail.com' })).status, 403);
  assert.equal((await call('/api/publish/p1', { as: 'boss@x.com', json: project({ revision: 2 }) })).status, 200);
  assert.equal(readObject('projects/index.json').__owners__['boss@x.com'], undefined);
});

test("publishing cannot take over another user's ids or short links", async () => {
  await call('/api/publish/p1', { as: 'ann@x.com', json: project() });
  const hostile = project({ ownerUsername: 'bob', revision: 99, models: [{ ...project().models[0], id: 'm1' }, { ...project().models[0], id: 'ann/chair' }, { ...project().models[0], id: '__owners__' }] });
  assert.equal((await call('/api/publish/p1', { as: 'bob@gmail.com', json: hostile })).status, 200);
  const index = readObject('projects/index.json');
  for (const key of ['p1', 'm1', 'chair', 'ann/chair']) assert.equal(index[key].pubKey, 'ann/chair', key);
  assert.equal(index['bob/chair'].pubKey, 'bob/chair');
  assert.equal(index.__owners__['ann@x.com'], 'ann');
});

test('two people publishing at the same moment both keep their link', async () => {
  await call('/api/publish/p1', { as: 'ann@x.com', json: project() });
  beforeIndexWrite = () => {
    const index = { ...readObject('projects/index.json'), 'cat/lamp': { pubKey: 'cat/lamp' } };
    objects.set('projects/index.json', { body: Buffer.from(JSON.stringify(index)), headers: {}, etag: '"changed"' });
  };
  assert.equal((await call('/api/publish/p2', { as: 'bob@gmail.com', json: project({ ownerUsername: 'bob' }) })).status, 200);
  const index = readObject('projects/index.json');
  assert.ok(index['ann/chair'] && index['bob/chair'] && index['cat/lamp']);
});

test('a damaged index is reported, not replaced', async () => {
  objects.set('projects/index.json', { body: Buffer.from('{"broken'), headers: {}, etag: '"1"' });
  assert.equal((await call('/api/publish/p1', { as: 'ann@x.com', json: project() })).status, 502);
  assert.equal(objects.get('projects/index.json').body.toString(), '{"broken');
});

test('hotspot links that run code are emptied, normal ones are kept', async () => {
  const links = ['javascript:alert(1)', ' JaVa\tScript:alert(1)', 'data:text/html,x', 'https://shop.com/a', 'mailto:a@b.c', 'tel:+123', '/about'];
  const models = [{ ...project().models[0], cfg: { hotspots: links.map((buttonUrl) => ({ buttonUrl })), variants: [{ cfg: { hotspots: [{ buttonUrl: links[0] }] } }] } }];
  await call('/api/publish/p1', { as: 'ann@x.com', json: project({ models }) });
  const { cfg } = readObject('ann/chair/project.json').models[0];
  assert.deepEqual(cfg.hotspots.map((h) => h.buttonUrl), ['', '', '', ...links.slice(3)]);
  assert.equal(cfg.variants[0].cfg.hotspots[0].buttonUrl, '');
});

test('uploads are stored by what they are, not by what the sender says', async () => {
  assert.equal((await uploadFile('ann/chair/models/m/default.glb', GLB)).status, 200);
  assert.equal(objects.get('ann/chair/models/m/default.glb').headers['content-type'], 'model/gltf-binary');
  assert.equal((await (await uploadFile('ann/chair/models/m/default.glb', GLB)).json()).skipped, true);
  assert.equal((await uploadFile('ann/chair/images/m/thumbnail.png', '<html><script>1</script></html>')).status, 415);
  assert.equal((await uploadFile('ann/chair/images/m/thumbnail.png', '<svg onload="x"></svg>')).status, 415);
  assert.equal((await uploadFile('ann/chair/models/m/default.glb', GLB, { hash: 'a'.repeat(64) })).status, 400);
  assert.equal((await uploadFile('projects/index.json', '{}', { as: 'boss@x.com' })).status, 400);
  assert.equal((await uploadFile('ann/chair/images/m/hotspots/h.svg', '<svg></svg>')).status, 200);
  assert.equal(objects.get('ann/chair/images/m/hotspots/h.svg').headers['content-disposition'], 'attachment');
});

test('a large model goes straight to the bucket with a one-file link', async () => {
  const key = 'ann/chair/models/m/default.glb';
  const ask = (over, as = 'ann@x.com') => call('/api/publish/p1/upload-link', { as, json: { key, hash: sha256(GLB), size: GLB.length, ...over } });
  const { upload, url } = await (await ask()).json();
  assert.equal(url, `https://files.test/${key}`);
  const signed = new URL(upload.url).searchParams.get('X-Amz-SignedHeaders').split(';');
  for (const h of ['content-length', 'content-type', 'x-amz-checksum-sha256', 'x-amz-meta-sha256']) assert.ok(signed.includes(h), h);
  assert.equal((await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: Buffer.from('other') })).status, 400);
  assert.equal((await fetch(upload.url, { method: 'PUT', headers: upload.headers, body: GLB })).status, 200);
  assert.equal((await (await ask()).json()).skipped, true);
  assert.equal((await ask({}, 'bob@gmail.com')).status, 403);
  assert.equal((await ask({ size: 300 * 1024 * 1024 })).status, 413);
  assert.equal((await ask({ key: 'ann/chair/images/m/hotspots/h.svg' })).status, 415);
});

test('settings: everyone has their own, and only admins change the shared rules', async () => {
  await call('/api/workspace-settings', { as: 'ann@x.com', json: { workspaceId: 'ann-old-id', workspaceName: 'Ann' } });
  const read = async (as) => (await (await call('/api/workspace-settings?workspaceId=ann-old-id', { as })).json()).workspaceName;
  assert.equal(await read('ann@x.com'), 'Ann');
  assert.equal(await read('bob@gmail.com'), '');
  const rules = { workspaceId: 'platform', maxFileSize: 60 };
  assert.equal((await call('/api/workspace-settings', { as: 'ann@x.com', json: rules })).status, 403);
  assert.equal((await (await call('/api/workspace-settings', { as: 'admin@x.com', json: rules })).json()).specRulesShared, true);
  assert.equal(readObject('projects/spec-rules.json').maxFileSize, 60);
  const shared = await (await call('/api/workspace-settings?workspaceId=platform')).json();
  assert.equal(shared.maxFileSize, 60);
  assert.equal(shared.apiKeys, undefined);
});

test('account management stays within what each role may do', async () => {
  const create = (as, json) => call('/api/accounts', { as, json });
  assert.equal((await create('ann@x.com', { email: 'n@x.com' })).status, 403);
  assert.equal((await create('admin@x.com', { email: 'n@x.com', role: 'SUPER_ADMIN' })).status, 403);
  const { account } = await (await create('admin@x.com', { email: 'new@x.com', password: PASSWORD })).json();
  const patch = (as, id, json) => call(`/api/accounts/${id}`, { as, json, method: 'PATCH' });
  assert.equal((await patch('admin@x.com', account.id, { role: 'ADMIN' })).status, 403);
  assert.equal((await patch('admin@x.com', account.id, { disabled: true })).status, 200);
  assert.equal((await call('/api/auth/login', { json: { email: 'new@x.com', password: PASSWORD } })).status, 401);
  // Someone an admin didn't create is out of reach.
  const id = (email) => accounts.findAccountByEmail(email).id;
  assert.equal((await patch('admin@x.com', id('ann@x.com'), { password: 'taken over!' })).status, 404);
  assert.equal((await patch('admin@x.com', id('boss@x.com'), { password: 'taken over!' })).status, 404);
  assert.equal((await patch('boss@x.com', id('boss@x.com'), { role: 'USER' })).status, 409);
  await assert.rejects(accounts.updateAccount(id('boss@x.com'), { disabled: true }), /last active Super Admin/);
  assert.equal((await call(`/api/accounts/${account.id}`, { as: 'admin@x.com', method: 'DELETE' })).status, 200);
});

test('a new account gets the folder it already owns, never someone else\'s', async () => {
  const index = { __owners__: { 'old@x.com': 'old-folder', 'other@y.com': 'sam' }, 'lee/table': { pubKey: 'lee/table' } };
  const username = async (email) => {
    const a = await accounts.createAccount({ email }, { index });
    accounts.deleteAccount(a.id);
    return a.username;
  };
  assert.equal(await username('old@x.com'), 'old-folder');
  assert.equal(await username('sam@x.com'), 'sam-2');
  assert.equal(await username('lee@x.com'), 'lee-2');
  assert.equal(await username('projects@x.com'), 'projects-2');
});

test('errors are short and do not reveal internals', async () => {
  const res = await call('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(await res.json()), ['error']);
  assert.deepEqual(await (await call('/api/health')).json(), { ok: true, configured: true });
  assert.equal((await call('/api/nope')).status, 404);
});

// Last: uses up this address's attempts.
test('password guessing is cut off', async () => {
  let status;
  for (let i = 0; i < 12; i++) status = (await call('/api/auth/login', { json: { email: 'ann@x.com', password: `guess${i}` } })).status;
  assert.equal(status, 429);
});
