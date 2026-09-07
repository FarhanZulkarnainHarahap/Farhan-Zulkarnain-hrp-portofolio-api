const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = 'kinetic-local-guard-test-only';
process.env.DATABASE_URL = 'postgresql://qa:qa@127.0.0.1:9/qa';
process.env.DIRECT_URL = process.env.DATABASE_URL;
const jwt = require('jsonwebtoken');
const { verifyToken } = require('../dist/src/middleware/auth-middleware');
const routers = [
  ['documents', require('../dist/src/routers/documentRoutes').default],
  ['projects', require('../dist/src/routers/portfolioRoutes').default],
];
for (const [resource, router] of routers) {
  test(`${resource} deletion rejects missing, invalid, and non-admin credentials before the controller`, async () => {
    const route = router.stack.find(layer => layer.route?.path === '/:id' && layer.route.methods.delete).route;
    const handlers = route.stack.filter(layer => layer.method === 'delete').map(layer => layer.handle);
    assert.equal(handlers.length, 3);
    assert.equal(handlers[0], verifyToken);
    for (const [cookie, expected] of [[undefined, 401], ['invalid', 403], [jwt.sign({ role: 'USER' }, process.env.JWT_SECRET), 403]]) {
      const req = { cookies: { accessToken: cookie } };
      let status = 0; let controllerReached = false;
      const res = { status(value) { status = value; return this; }, json() { return this; } };
      handlers[0](req, res, () => { void handlers[1](req, res, () => { controllerReached = true; }); });
      assert.equal(status, expected);
      assert.equal(controllerReached, false);
    }
    const adminReq = { cookies: { accessToken: jwt.sign({ role: 'ADMIN' }, process.env.JWT_SECRET) } };
    let authorized = false;
    handlers[0](adminReq, {}, () => { void handlers[1](adminReq, {}, () => { authorized = true; }); });
    assert.equal(authorized, true);
  });
}
