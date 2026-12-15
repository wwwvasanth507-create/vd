import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createLocalAssets,
  createLocalD1,
  createLocalR2,
  loadCompiledWorker,
} from './local-cf-env.mjs';

let worker;
let tempDir;
let db;
let bucket;
let env;

function extractCookie(res) {
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

async function req(urlPath, init = {}, cookie = '') {
  const headers = new Headers(init.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  const request = new Request(`http://localhost:8787${urlPath}`, {
    ...init,
    headers,
  });
  return worker.fetch(request, env, {
    waitUntil: () => {},
    passThroughOnException: () => {},
  });
}

async function loginAs(username, password) {
  return req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, rememberMe: true }),
  });
}

test.before(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'vd-worker-test-'));
  worker = await loadCompiledWorker(
    process.cwd(),
    path.join(tempDir, 'worker-bundle.mjs'),
  );
  db = createLocalD1(':memory:');
  bucket = createLocalR2();
  env = {
    DB: db,
    BUCKET: bucket,
    ASSETS: createLocalAssets(path.join(process.cwd(), 'dist/client')),
  };
});

test.after(async () => {
  db?.close();
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

test('1. Unauthenticated auth status, security headers, and protected routes', async () => {
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');

  const statusRes = await req('/api/auth/status');
  const statusJson = await statusRes.json();
  assert.equal(statusJson.authenticated, false);
  assert.equal(statusJson.user, null);

  assert.equal((await req('/api/media')).status, 401);
  assert.equal((await req('/api/albums')).status, 401);
  assert.equal((await req('/api/users')).status, 401);
});

test('2. Seeded admin login (vasanth / vasanth@2008), rate limit, and discreet mode', async () => {
  // Wrong passwords trigger lockout after 6 tries
  for (let i = 0; i < 6; i++) {
    const bad = await loginAs('vasanth', 'wrong-pass');
    assert.equal(bad.status, 401);
  }
  const locked = await loginAs('vasanth', 'vasanth@2008');
  assert.equal(locked.status, 429);

  // Reset attempt counter to proceed cleanly
  await db.prepare('DELETE FROM auth_attempts').run();

  const adminLogin = await loginAs('Vasanth', 'vasanth@2008');
  assert.equal(adminLogin.status, 200);
  const adminJson = await adminLogin.json();
  assert.equal(adminJson.authenticated, true);
  assert.equal(adminJson.user.username, 'vasanth');
  assert.equal(adminJson.user.role, 'admin');
  const adminCookie = extractCookie(adminLogin);
  assert.ok(adminCookie.startsWith('vault_session='));

  // Enable discreet mode as admin
  const patchRes = await req(
    '/api/auth/settings',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vaultName: 'Secret Couple Club', discreetMode: true }),
    },
    adminCookie,
  );
  assert.equal(patchRes.status, 200);

  // Unauthenticated visitor sees generic vault name when discreetMode is on
  const unauthStatus = await req('/api/auth/status');
  const unauthJson = await unauthStatus.json();
  assert.equal(unauthJson.vault.vaultName, 'Private Sanctuary');
});

test('3. Admin creates unlimited Love IDs, enforces 403 for non-admins, changes passwords, and deletes IDs', async () => {
  const adminLogin = await loginAs('vasanth', 'vasanth@2008');
  const adminCookie = extractCookie(adminLogin);

  // Create first Love ID
  const c1 = await req(
    '/api/users',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'divya',
        displayName: 'Divya',
        password: 'divyaPassword1',
      }),
    },
    adminCookie,
  );
  assert.equal(c1.status, 201);
  const { user: divyaUser } = await c1.json();
  assert.equal(divyaUser.role, 'love');

  // Create second Love ID
  const c2 = await req(
    '/api/users',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'angel',
        displayName: 'Angel',
        password: 'angelPassword1',
      }),
    },
    adminCookie,
  );
  assert.equal(c2.status, 201);
  const { user: angelUser } = await c2.json();

  // Duplicate username rejected with 409
  const dup = await req(
    '/api/users',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'DIVYA',
        displayName: 'Dup',
        password: 'password123',
      }),
    },
    adminCookie,
  );
  assert.equal(dup.status, 409);

  // Love ID logs in
  const divyaLogin = await loginAs('divya', 'divyaPassword1');
  assert.equal(divyaLogin.status, 200);
  const divyaCookie = extractCookie(divyaLogin);

  // Non-admin Love ID is blocked from admin routes
  assert.equal((await req('/api/users', {}, divyaCookie)).status, 403);
  assert.equal(
    (
      await req(
        `/api/users/${angelUser.id}/password`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword: 'hacked' }),
        },
        divyaCookie,
      )
    ).status,
    403,
  );

  // Love ID uploads a photo
  const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
  const fd = new FormData();
  fd.append('file', new File([photoBytes], 'love-selfie.jpg', { type: 'image/jpeg' }));
  fd.append('caption', 'First selfie');
  const upRes = await req('/api/media/upload', { method: 'POST', body: fd }, divyaCookie);
  assert.equal(upRes.status, 201);
  const { item: divyaPhoto } = await upRes.json();
  assert.equal(divyaPhoto.uploadedByName, 'Divya');

  // Admin changes Divya's password and signs out her active session
  const resetDivya = await req(
    `/api/users/${divyaUser.id}/password`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword: 'divyaNewPassword99', signOutDevices: true }),
    },
    adminCookie,
  );
  assert.equal(resetDivya.status, 200);

  // Old cookie & old password no longer work
  assert.equal((await req('/api/media', {}, divyaCookie)).status, 401);
  assert.equal((await loginAs('divya', 'divyaPassword1')).status, 401);

  // New password works
  const divyaRelogin = await loginAs('divya', 'divyaNewPassword99');
  assert.equal(divyaRelogin.status, 200);

  // Admin changes Admin's own password (vasanth) via admin endpoint
  const listRes = await req('/api/users', {}, adminCookie);
  const { users: allUsers } = await listRes.json();
  const vasanthRow = allUsers.find((u) => u.username === 'vasanth');
  assert.ok(vasanthRow);

  const resetVasanth = await req(
    `/api/users/${vasanthRow.id}/password`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword: 'vasanthUpdated@2026' }),
    },
    adminCookie,
  );
  assert.equal(resetVasanth.status, 200);
  const newAdminCookie = extractCookie(resetVasanth);
  assert.ok(newAdminCookie);

  // Verify old admin password rejected and new admin password succeeds
  assert.equal((await loginAs('vasanth', 'vasanth@2008')).status, 401);
  assert.equal((await loginAs('vasanth', 'vasanthUpdated@2026')).status, 200);

  // Admin cannot delete self
  assert.equal(
    (await req(`/api/users/${vasanthRow.id}`, { method: 'DELETE' }, newAdminCookie)).status,
    400,
  );

  // Admin deletes Divya's ID; her uploaded photo remains safe in vault!
  const delDivya = await req(
    `/api/users/${divyaUser.id}`,
    { method: 'DELETE' },
    newAdminCookie,
  );
  assert.equal(delDivya.status, 200);
  assert.equal((await loginAs('divya', 'divyaNewPassword99')).status, 401);

  const mediaAfterDelete = await req('/api/media', {}, newAdminCookie);
  const mediaJson = await mediaAfterDelete.json();
  assert.equal(mediaJson.total, 1);
  assert.equal(mediaJson.items[0].id, divyaPhoto.id);
});

test('4. Multipart video upload, HTTP 206 Range streaming, download attachment, albums & trash', async () => {
  const adminLogin = await loginAs('vasanth', 'vasanthUpdated@2026');
  const cookie = extractCookie(adminLogin);

  const albumRes = await req(
    '/api/albums',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Road Trip', description: 'Videos & clips' }),
    },
    cookie,
  );
  assert.equal(albumRes.status, 201);
  const { album } = await albumRes.json();

  const part1 = new Uint8Array(64).fill(11);
  const part2 = new Uint8Array(36).fill(22);
  const fullVideo = new Uint8Array(100);
  fullVideo.set(part1, 0);
  fullVideo.set(part2, 64);

  const initRes = await req(
    '/api/media/multipart/init',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'our-trip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 100,
      }),
    },
    cookie,
  );
  assert.equal(initRes.status, 200);
  const { uploadId, mediaId } = await initRes.json();

  const p1 = await (
    await req(
      `/api/media/multipart/part?uploadId=${uploadId}&mediaId=${mediaId}&partNumber=1`,
      { method: 'PUT', body: part1 },
      cookie,
    )
  ).json();

  const p2 = await (
    await req(
      `/api/media/multipart/part?uploadId=${uploadId}&mediaId=${mediaId}&partNumber=2`,
      { method: 'PUT', body: part2 },
      cookie,
    )
  ).json();

  const completeFd = new FormData();
  completeFd.append(
    'metadata',
    JSON.stringify({
      uploadId,
      mediaId,
      fileName: 'our-trip.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 100,
      parts: [p1, p2],
      durationSec: 42.5,
      albumId: album.id,
    }),
  );

  const completeRes = await req(
    '/api/media/multipart/complete',
    { method: 'POST', body: completeFd },
    cookie,
  );
  assert.equal(completeRes.status, 201);
  const { item: videoItem } = await completeRes.json();
  assert.equal(videoItem.mediaType, 'video');

  // Download full original with attachment header
  const dlRes = await req(`/api/media/${videoItem.id}/file?download=1`, {}, cookie);
  assert.equal(dlRes.status, 200);
  assert.match(dlRes.headers.get('Content-Disposition') || '', /^attachment;/);
  assert.deepEqual(new Uint8Array(await dlRes.arrayBuffer()), fullVideo);

  // HTTP Range 206 streaming test
  const rangeRes = await req(
    `/api/media/${videoItem.id}/file`,
    { headers: { Range: 'bytes=60-79' } },
    cookie,
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('Content-Range'), 'bytes 60-79/100');
  assert.deepEqual(new Uint8Array(await rangeRes.arrayBuffer()), fullVideo.subarray(60, 80));

  // Unsatisfiable range -> 416
  assert.equal(
    (
      await req(
        `/api/media/${videoItem.id}/file`,
        { headers: { Range: 'bytes=500-600' } },
        cookie,
      )
    ).status,
    416,
  );

  // Trash & empty trash
  await req(
    '/api/media/bulk',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'trash', ids: [videoItem.id] }),
    },
    cookie,
  );

  const beforeR2Count = bucket._objects.size;
  await req('/api/media/empty-trash', { method: 'POST' }, cookie);
  assert.ok(bucket._objects.size < beforeR2Count);

  // Logout all devices invalidates current session cookie
  await req('/api/auth/logout-all', { method: 'POST' }, cookie);
  assert.equal((await req('/api/media', {}, cookie)).status, 401);
});

test('5. Worker serves built SPA, PWA manifest, icon, robots.txt, and SPA fallback', async () => {
  const htmlRes = await req('/');
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /<meta name="robots" content="noindex, nofollow, noarchive"/);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /viewport-fit=cover/);

  const spaRes = await req('/albums/our-trip');
  assert.equal(spaRes.status, 200);
  assert.match(await spaRes.text(), /<div id="root"><\/div>/);

  const manifestRes = await req('/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.display, 'standalone');

  const iconRes = await req('/icon.svg');
  assert.equal(iconRes.status, 200);
  assert.match(iconRes.headers.get('Content-Type') || '', /image\/svg\+xml/);

  const robotsRes = await req('/robots.txt');
  assert.equal(robotsRes.status, 200);
  assert.match(await robotsRes.text(), /Disallow: \//);
});
