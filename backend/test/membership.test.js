import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import { startApp, resetDb, createUser, loginAs, client, PASSWORD, lastCode } from './helpers.js';
let ctx;
before(async () => { ctx = await startApp(); });
after(async () => { await ctx?.close(); });
beforeEach(async () => { await resetDb(ctx.db); });
const form = {
  first_name: 'Ada', last_name: 'Lovelace', birth_date: '1990-12-10',
  education: 'University, linguistics', has_degree: true, degree: 'PhD',
  work_history: '2015–2020 University, researcher\n2020–present Institute, lecturer',
};
test('open registration needs no workplace and confirmation creates a session', async () => {
  const c = client(ctx.app);
  assert.equal((await c.post('/api/auth/register', { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.org', password: PASSWORD })).status, 201);
  const code = await lastCode(ctx.db, 'ada@example.org');
  const res = await c.post('/api/auth/verify', { email: 'ada@example.org', password: PASSWORD, code });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.workplace, '');
  assert.equal((await c.get('/api/me/membership')).body.application, null);
});
test('application is private, one pending submission, admin reviews once', async () => {
  const user = await createUser(ctx.db), other = await createUser(ctx.db);
  const admin = await createUser(ctx.db, { role: 'admin' });
  const c = await loginAs(ctx.app, user), d = await loginAs(ctx.app, other), a = await loginAs(ctx.app, admin);
  assert.equal((await client(ctx.app).post('/api/me/membership', form)).status, 401);
  const results = await Promise.all([c.post('/api/me/membership', form), c.post('/api/me/membership', form)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const id = results.find(r => r.status === 201).body.application.id;
  assert.equal((await d.get('/api/me/membership')).body.application, null);
  assert.equal((await c.get('/api/admin/membership')).status, 403);
  assert.equal((await c.post(`/api/admin/membership/${id}/review`, { status: 'approved' })).status, 403);
  assert.equal((await a.get('/api/admin/membership')).body.items[0].email, user.email);
  const reviews = await Promise.all([
    a.post(`/api/admin/membership/${id}/review`, { status: 'approved', review_note: 'Welcome' }),
    a.post(`/api/admin/membership/${id}/review`, { status: 'rejected' }),
  ]);
  assert.deepEqual(reviews.map(r => r.status).sort(), [200, 409]);
  const app = (await c.get('/api/me/membership')).body.application;
  assert.ok(['approved', 'rejected'].includes(app.status));
  assert.equal((await ctx.db.one("select count(*)::int n from audit_log where entity='membership_application'")).n, 1);
  assert.equal((await ctx.db.one('select role from users where id=$1', [user.id])).role, 'member');
});
test('rejected applicants may resubmit, approved applicants cannot', async () => {
  const c = await loginAs(ctx.app, await createUser(ctx.db));
  const a = await loginAs(ctx.app, await createUser(ctx.db, { role: 'admin' }));
  const id = (await c.post('/api/me/membership', form)).body.application.id;
  await a.post(`/api/admin/membership/${id}/review`, { status: 'rejected', review_note: 'Please clarify education' });
  assert.equal((await c.get('/api/me/membership')).body.application.review_note, 'Please clarify education');
  const res = await c.post('/api/me/membership', { ...form, education: 'Updated education' });
  assert.equal(res.status, 201);
  assert.equal(res.body.application.review_note, '');
  await a.post(`/api/admin/membership/${id}/review`, { status: 'approved' });
  assert.equal((await c.post('/api/me/membership', form)).status, 409);
  assert.equal((await c.get('/api/me/membership')).body.application.status, 'approved');
});
test('dates, degree and required questionnaire fields are validated', async () => {
  const c = await loginAs(ctx.app, await createUser(ctx.db));
  for (const changes of [{ birth_date: '2001-02-29' }, { birth_date: '2999-01-01' }, { degree: '' }, { education: '' }, { work_history: '' }]) {
    assert.equal((await c.post('/api/me/membership', { ...form, ...changes })).status, 400);
  }
  assert.equal((await c.post('/api/me/membership', { ...form, has_degree: false, degree: '' })).status, 201);
});
