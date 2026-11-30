import request from 'supertest';
import { createApp } from '../../src/app';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { connectTestDatabase, disconnectTestDatabase } from '../helpers/database';

const app = createApp();

beforeAll(async () => {
  await connectTestDatabase();
  await seedLocations();
});
afterAll(disconnectTestDatabase);

describe('API conventions', () => {
  it('describes the API at /api/v1', async () => {
    const res = await request(app).get('/api/v1').expect(200);
    expect(res.body).toEqual({ success: true, data: expect.objectContaining({ apiVersion: 'v1' }) });
  });

  it('returns the standard error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist').expect(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: expect.any(String), requestId: expect.any(String) },
    });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('rejects malformed JSON bodies', async () => {
    const res = await request(app)
      .post('/api/v1/countries')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('reuses a well-formed incoming request id and replaces a malformed one', async () => {
    const reused = await request(app).get('/health/live').set('X-Request-Id', 'abc12345-trace');
    expect(reused.headers['x-request-id']).toBe('abc12345-trace');
    const replaced = await request(app).get('/health/live').set('X-Request-Id', '<script>');
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('security headers and CORS', () => {
  it('sets secure headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/countries');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('allows the configured frontend origin only', async () => {
    const allowed = await request(app).get('/api/v1/countries').set('Origin', 'http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const blocked = await request(app).get('/api/v1/countries').set('Origin', 'https://evil.example');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limiting', () => {
  const limitedApp = createApp({ rateLimit: { windowMs: 60_000, limit: 2 } });

  it('returns 429 with the standard error envelope once the limit is exceeded', async () => {
    await request(limitedApp).get('/api/v1/countries').expect(200);
    await request(limitedApp).get('/api/v1/countries').expect(200);
    const res = await request(limitedApp).get('/api/v1/countries').expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['ratelimit-policy']).toBeDefined();
  });

  it('exempts requests carrying the internal API key, but not a wrong key', async () => {
    const internal = createApp({ rateLimit: { windowMs: 60_000, limit: 1 } });
    for (let i = 0; i < 3; i += 1) {
      await request(internal)
        .get('/api/v1/countries')
        .set('x-internal-api-key', 'test-internal-api-key-0123456789abcdef')
        .expect(200);
    }
    await request(internal).get('/api/v1/countries').set('x-internal-api-key', 'wrong').expect(200);
    await request(internal).get('/api/v1/countries').set('x-internal-api-key', 'wrong').expect(429);
  });
});
