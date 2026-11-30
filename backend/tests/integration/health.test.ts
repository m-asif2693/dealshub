import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectTestDatabase, disconnectTestDatabase } from '../helpers/database';

const app = createApp();

beforeAll(connectTestDatabase);
afterAll(disconnectTestDatabase);

describe('GET /health/live', () => {
  it('reports the process as alive without touching dependencies', async () => {
    const res = await request(app).get('/health/live').expect(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok', version: 'development' } });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toEqual(expect.any(String));
  });
});

describe('GET /health/ready', () => {
  it('is ready while MongoDB is reachable and reports Redis as not configured', async () => {
    const res = await request(app).get('/health/ready').expect(200);
    expect(res.body.data).toMatchObject({
      status: 'ok',
      checks: {
        mongodb: { status: 'up', latencyMs: expect.any(Number) },
        redis: { status: 'not_configured' },
        worker: { status: 'unknown', lastHeartbeatAt: null },
      },
    });
  });

  it('returns 503 when MongoDB is unavailable', async () => {
    await mongoose.disconnect();
    const res = await request(app).get('/health/ready').expect(503);
    expect(res.body.data.status).toBe('unavailable');
    expect(res.body.data.checks.mongodb.status).toBe('down');
  });
});
