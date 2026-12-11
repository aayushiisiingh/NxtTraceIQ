import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, openDatabase } from '../../src/config/database.js';
import { User } from '../../src/models/user.js';

const secret = randomBytes(32).toString('hex');
const databaseName = `nxttraceiq_test_${randomUUID().replaceAll('-', '')}`;
const app = createApp({ jwtSecret: secret });
const password = 'a long test password';
const mongoUri = process.env.TEST_MONGODB_URI;
const sessionPath = '/api/auth/session';
const projectsPath = '/api/projects';

function register(email, name = 'Example Developer') {
  return request(app).post('/api/auth/register').send({ name, email, password });
}

function asUser() {
  return request.agent(app);
}

describe.skipIf(!mongoUri)('live account and project API', () => {
  beforeAll(async () => {
    await openDatabase(mongoUri, { dbName: databaseName });
    if (mongoose.connection.name !== databaseName) throw new Error('Unexpected test database.');
  }, 10000);

  afterAll(async () => {
    try {
      if (mongoose.connection.name === databaseName && mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await closeDatabase();
    }
  });

  it('reports live MongoDB readiness after a successful database ping', async () => {
    await expect(mongoose.connection.db.admin().ping()).resolves.toMatchObject({ ok: 1 });
    await request(app).get('/api/ready').expect(200, { status: 'ready', database: 'connected' });
  });

  it('registers a normalized account, stores a bcrypt hash and signs in with an HttpOnly cookie', async () => {
    const result = await register('  Dev@Example.test ').expect(201);
    expect(result.body.user).toEqual({ id: expect.any(String), name: 'Example Developer', email: 'dev@example.test' });
    expect(result.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Strict/);
    expect(result.body).not.toHaveProperty('token');
    const stored = await User.findById(result.body.user.id).select('+passwordHash');
    expect(stored.passwordHash).not.toBe(password);
    await expect(bcrypt.compare(password, stored.passwordHash)).resolves.toBe(true);
    const browser = asUser();
    await browser.post('/api/auth/login').send({ email: 'dev@example.test', password }).expect(200, result.body);
    await browser.get(sessionPath).expect(200, result.body);
    await browser.post('/api/auth/logout').send({}).expect(204);
    await browser.get(sessionPath).expect(401);
  }, 10000);

  it('rejects invalid credentials uniformly for unknown accounts and wrong passwords', async () => {
    await register('credentials@example.test').expect(201);
    for (const email of ['credentials@example.test', 'nonexistent@example.test']) {
      await request(app).post('/api/auth/login').send({ email, password: 'incorrect' }).expect(401, {
        error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' },
      });
    }
  });

  it('rejects duplicate registration, including simultaneous requests', async () => {
    const outcomes = await Promise.all([register('Race@example.test'), register('race@example.test')]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(outcomes.find(({ status }) => status === 409).body.error.code).toBe('EMAIL_IN_USE');
  });

  it('rejects missing, tampered and expired sessions', async () => {
    const owner = await register('session@example.test').expect(201);
    const cookie = owner.headers['set-cookie'][0].split(';')[0];
    const expired = jwt.sign({}, secret, {
      expiresIn: -1, subject: owner.body.user.id, issuer: 'nxttraceiq', audience: 'nxttraceiq-web',
    });
    await request(app).get(projectsPath).expect(401);
    await request(app).get(sessionPath).set('Cookie', `${cookie}0`).expect(401);
    await request(app).get(sessionPath).set('Cookie', `nxttraceiq_session=${expired}`).expect(401);
  });

  it('rejects invalid request bodies, bcrypt overflow and cross-origin writes', async () => {
    await request(app).post('/api/auth/register').send({ name: '', email: 'invalid', password: 'short' }).expect(400);
    await request(app).post('/api/auth/register').send({
      name: 'Long', email: 'overflow@example.test', password: '🙂'.repeat(19),
    }).expect(400);
    await request(app).post('/api/auth/login').type('form').send({ email: 'other@example.test' }).expect(415);
    await request(app).post('/api/auth/login').set('Sec-Fetch-Site', 'cross-site')
      .send({ email: 'other@example.test', password }).expect(403);
  });

  it('creates, lists, reads, edits, and deletes an owner project', async () => {
    const owner = asUser();
    await owner.post('/api/auth/register').send({ name: 'Owner', email: 'owner@example.test', password }).expect(201);
    const created = await owner.post(projectsPath).send({ name: '  Release workspace  ' }).expect(201);
    const { project } = created.body;
    const url = `${projectsPath}/${project.id}`;

    expect(project).toMatchObject({ name: 'Release workspace', role: 'owner', members: [] });
    await owner.get(projectsPath).expect(({ body }) => expect(body.projects.map(({ id }) => id)).toEqual([project.id]));
    await owner.get(url).expect(200, created.body);
    await owner.patch(url).send({ name: 'Updated', description: 'API context' }).expect(200)
      .expect(({ body }) => expect(body.project).toMatchObject({ name: 'Updated', description: 'API context' }));
    await owner.delete(url).send({}).expect(204);
    await owner.get(url).expect(404);
    await owner.get(projectsPath).expect(200, { projects: [] });
  });

  it('isolates projects and enforces reviewer, developer and owner permissions on every request', async () => {
    const owner = asUser();
    const member = asUser();
    await owner.post('/api/auth/register').send({ name: 'Owner', email: 'membership@example.test', password }).expect(201);
    const account = await member.post('/api/auth/register')
      .send({ name: 'Member', email: 'member@example.test', password }).expect(201);
    const { body } = await owner.post(projectsPath).send({ name: 'Private' }).expect(201);
    const url = `${projectsPath}/${body.project.id}`;
    const memberUrl = `${url}/members`;

    await member.get(projectsPath).expect(200, { projects: [] });
    await member.get(url).expect(404);
    await member.patch(url).send({ name: 'Unapproved' }).expect(404);
    await member.delete(url).send({}).expect(404);
    await member.put(memberUrl).send({ email: 'member@example.test', role: 'developer' }).expect(404);

    await owner.put(memberUrl).send({ email: 'member@example.test', role: 'reviewer' }).expect(200)
      .expect(({ body }) => expect(body.project.members[0]).toMatchObject({ id: account.body.user.id, role: 'reviewer' }));
    await member.get(projectsPath).expect(200)
      .expect(({ body }) => expect(body.projects[0].role).toBe('reviewer'));
    await member.get(url).expect(200)
      .expect(({ body }) => expect(body.project).not.toHaveProperty('members'));
    await member.patch(url).send({ name: 'Unapproved' }).expect(403);

    await owner.put(memberUrl).send({ email: 'member@example.test', role: 'developer' }).expect(200);
    await member.patch(url).send({ name: 'Developer update' }).expect(200);
    await member.put(memberUrl).send({ email: 'member@example.test', role: 'reviewer' }).expect(403);
    await member.delete(url).send({}).expect(403);
    await owner.delete(`${memberUrl}/${account.body.user.id}`).send({}).expect(200);
    await member.get(url).expect(404);
  });

  it('validates project fields, ID parameters and member roles', async () => {
    const owner = asUser();
    await owner.post('/api/auth/register').send({ name: 'Owner', email: 'validation@example.test', password }).expect(201);
    await owner.post(projectsPath).send({ name: ' ', owner: 'forged', members: {} }).expect(400);
    const { body } = await owner.post(projectsPath).send({ name: 'Valid' }).expect(201);
    const url = `${projectsPath}/${body.project.id}`;
    await owner.get(`${projectsPath}/bad-id`).expect(400);
    await owner.patch(url).send({}).expect(400);
    await owner.patch(url).send({ owner: 'forged' }).expect(400);
    await owner.put(`${url}/members`).send({ email: 'member@example.test', role: 'owner' }).expect(400);
  });
});
