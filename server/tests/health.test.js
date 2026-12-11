import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';

describe('health foundation', () => {
  const app = createApp({ getDatabaseStatus: () => 'unavailable' });

  it('reports liveness independently of MongoDB', async () => {
    await request(app).get('/api/health').expect('Cache-Control', 'no-store').expect(200, { status: 'ok' });
  });

  it('reports a disconnected database as unavailable', async () => {
    await request(app).get('/api/ready').expect(503, { status: 'unavailable', database: 'unavailable' });
  });

  it('reports readiness when the database provider is connected', async () => {
    const readyApp = createApp({ getDatabaseStatus: () => 'connected' });
    await request(readyApp).get('/api/ready').expect(200, { status: 'ready', database: 'connected' });
  });

  it('returns JSON for unknown routes', async () => {
    await request(app).get('/api/missing').expect(404, {
      error: { code: 'NOT_FOUND', message: 'Route not found.' },
    });
  });

  it('rejects malformed JSON', async () => {
    await request(app).post('/api/missing').type('json').send('{').expect(400, {
      error: { code: 'INVALID_JSON', message: 'Malformed JSON body.' },
    });
  });

  it('rejects invalid environment values with a field name', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow('Invalid environment configuration: PORT');
  });
});

it('rejects a foreign Origin on writes even if fetch metadata is absent', async () => {
  const app = createApp({
    jwtSecret: 'unit-fixture-for-valid-origin-guard',
    getDatabaseStatus: () => 'connected',
    publicOrigin: 'https://nxttraceiq.example.test',
  });
  await request(app).post('/api/auth/login').set('Origin', 'https://foreign.example.test')
    .send({}).expect(403).expect(({ body }) => expect(body.error.code).toBe('CROSS_ORIGIN'));
  await request(app).post('/api/auth/login').set('Origin', 'https://nxttraceiq.example.test')
    .send({}).expect(400).expect(({ body }) => expect(body.error.code).toBe('INVALID_INPUT'));
});

it('accepts a canonical HTTPS deployment origin and rejects paths and insecure URLs', () => {
  expect(readConfig({ PUBLIC_ORIGIN: 'https://nxttraceiq.example.test' }).PUBLIC_ORIGIN).toBe('https://nxttraceiq.example.test');
  expect(() => readConfig({ PUBLIC_ORIGIN: 'https://nxttraceiq.example.test/path' })).toThrow('PUBLIC_ORIGIN');
  expect(() => readConfig({ PUBLIC_ORIGIN: 'http://nxttraceiq.example.test' })).toThrow('PUBLIC_ORIGIN');
});
