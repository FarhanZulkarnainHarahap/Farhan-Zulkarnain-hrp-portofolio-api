/**
 * Project gallery (Portfolio.images) against a real Postgres, with Cloudinary stubbed.
 * Needs a throwaway database that already has the schema, e.g. a local PGlite:
 *   npx pglite-server --port=5499 --max-connections=10
 *   (old schema + prisma/migrations/*_add_portfolio_images applied)
 *   TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5499/postgres?sslmode=disable" npm run test:images
 * Never point TEST_DATABASE_URL at production: the test creates and deletes rows.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  test('portfolio images (skipped: TEST_DATABASE_URL not set)', { skip: true }, () => {});
  return;
}
process.env.JWT_SECRET = 'kinetic-local-images-test-only';
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;

const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const cloudinary = require('../dist/src/configs/cloudinary').default;
const { prisma } = require('../dist/src/configs/prisma');
const router = require('../dist/src/routers/portfolioRoutes').default;

let uploads = 0;
cloudinary.uploader.upload = async () => {
  uploads += 1;
  return { secure_url: `https://res.cloudinary.com/demo/image/upload/v1/Porto/test-${uploads}.png`, width: 1600, height: 1000 };
};

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use('/api/portofolios', router);

let server;
let base;
const admin = `accessToken=${jwt.sign({ role: 'ADMIN' }, process.env.JWT_SECRET)}`;
const user = `accessToken=${jwt.sign({ role: 'USER' }, process.env.JWT_SECRET)}`;
const png = () => new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' });
const form = (fields, file = true) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  if (file) body.append('image', png(), 'shot.png');
  return body;
};
const call = async (path, init = {}, cookie = admin) => {
  const response = await fetch(`${base}${path}`, { ...init, headers: { cookie, ...(init.headers || {}) } });
  return { status: response.status, body: await response.json() };
};

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await prisma.portfolio.deleteMany({ where: { title: { startsWith: 'images-test' } } });
  await prisma.$disconnect();
  server.close();
});

let id;

test('create stores an optional gallery and defaults to an empty one', async () => {
  const plain = await call('/api/portofolios', { method: 'POST', body: form({ title: 'images-test plain', description: 'd' }) });
  assert.equal(plain.status, 201);
  assert.deepEqual(plain.body.data.images, []);

  const images = JSON.stringify([
    { url: 'https://res.cloudinary.com/demo/image/upload/a.png', alt: 'Dashboard', caption: 'Main view', width: 2400, height: 1500 },
    'https://res.cloudinary.com/demo/image/upload/b.png',
  ]);
  const created = await call('/api/portofolios', { method: 'POST', body: form({ title: 'images-test gallery', description: 'd', images }) });
  assert.equal(created.status, 201);
  id = created.body.data.id;
  assert.equal(created.body.data.images.length, 2);
  assert.deepEqual(created.body.data.images[0], {
    url: 'https://res.cloudinary.com/demo/image/upload/a.png', alt: 'Dashboard', caption: 'Main view', width: 2400, height: 1500,
  });
  assert.deepEqual(created.body.data.images[1], {
    url: 'https://res.cloudinary.com/demo/image/upload/b.png', alt: '', caption: null, width: null, height: null,
  });
});

test('public read returns the gallery', async () => {
  const response = await fetch(`${base}/api/portofolios`);
  const body = await response.json();
  assert.equal(body.data.find((project) => project.id === id).images.length, 2);
});

test('update without `images` keeps the gallery; with it, reorders, edits and removes', async () => {
  const kept = await call(`/api/portofolios/${id}`, { method: 'PUT', body: form({ title: 'images-test gallery', description: 'd2' }, false) });
  assert.equal(kept.status, 200);
  assert.equal(kept.body.data.images.length, 2);

  const images = JSON.stringify([{ url: 'https://res.cloudinary.com/demo/image/upload/b.png', alt: 'Upload', caption: 'Step 1' }]);
  const edited = await call(`/api/portofolios/${id}`, { method: 'PUT', body: form({ title: 'images-test gallery', description: 'd2', images }, false) });
  assert.equal(edited.status, 200);
  assert.deepEqual(edited.body.data.images, [
    { url: 'https://res.cloudinary.com/demo/image/upload/b.png', alt: 'Upload', caption: 'Step 1', width: null, height: null },
  ]);
});

test('invalid gallery input is rejected with 400 and changes nothing', async () => {
  for (const images of ['not json', '{"url":"https://x.test/a.png"}', '[{"url":"http://insecure.test/a.png"}]', '[{"alt":"no url"}]',
    JSON.stringify(Array.from({ length: 13 }, (_, i) => `https://res.cloudinary.com/demo/image/upload/${i}.png`))]) {
    const response = await call(`/api/portofolios/${id}`, { method: 'PUT', body: form({ title: 'images-test gallery', description: 'd3', images }, false) });
    assert.equal(response.status, 400, images);
  }
  const row = await prisma.portfolio.findUnique({ where: { id } });
  assert.equal(row.description, 'd2');
  assert.equal(row.images.length, 1);
});

test('POST /:id/images uploads one image and appends it with its size', async () => {
  const before = uploads;
  const added = await call(`/api/portofolios/${id}/images`, { method: 'POST', body: form({ alt: 'Grid', caption: 'Data grid' }) });
  assert.equal(added.status, 201);
  assert.equal(uploads, before + 1);
  assert.equal(added.body.data.images.length, 2);
  assert.deepEqual(added.body.image, {
    url: `https://res.cloudinary.com/demo/image/upload/v1/Porto/test-${uploads}.png`, alt: 'Grid', caption: 'Data grid', width: 1600, height: 1000,
  });
});

test('POST /:id/images: admin only, needs a file, known project, at most 12 images', async () => {
  assert.equal((await call(`/api/portofolios/${id}/images`, { method: 'POST', body: form({}) }, '')).status, 401);
  assert.equal((await call(`/api/portofolios/${id}/images`, { method: 'POST', body: form({}) }, user)).status, 403);
  assert.equal((await call(`/api/portofolios/${id}/images`, { method: 'POST', body: form({}, false) })).status, 400);
  assert.equal((await call('/api/portofolios/00000000-0000-0000-0000-000000000000/images', { method: 'POST', body: form({}) })).status, 404);

  const full = JSON.stringify(Array.from({ length: 12 }, (_, i) => `https://res.cloudinary.com/demo/image/upload/full-${i}.png`));
  await call(`/api/portofolios/${id}`, { method: 'PUT', body: form({ title: 'images-test gallery', description: 'd4', images: full }, false) });
  const before = uploads;
  const response = await call(`/api/portofolios/${id}/images`, { method: 'POST', body: form({}) });
  assert.equal(response.status, 400);
  assert.equal(uploads, before, 'nothing is uploaded when the gallery is full');
});
