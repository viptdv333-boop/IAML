import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import { startApp, resetDb, createUser, loginAs, client, PASSWORD, lastCode } from './helpers.js';
let ctx;
before(async () => { ctx = await startApp(); });
after(async () => { await ctx?.close(); });
beforeEach(async () => { await resetDb(ctx.db); });
const form = {
  first_name: 'Ada', last_name: 'Lovelace', birth_date: '1990-12-10',
  education_entries: [{ name: 'University', start_year: 2008, end_year: 2013, details: 'Linguistics' }], has_degree: true, degree: 'PhD',
  work_entries: [{ name: 'University', start_year: 2015, end_year: 2020, details: 'Researcher' }, { name: 'Institute', start_year: 2020, end_year: null, details: 'Lecturer' }],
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
  const res = await c.post('/api/me/membership', { ...form, education_entries: [{ name: 'Another university', start_year: 2008, end_year: 2014, details: 'Updated education' }] });
  assert.equal(res.status, 201);
  assert.equal(res.body.application.review_note, '');
  await a.post(`/api/admin/membership/${id}/review`, { status: 'approved' });
  assert.equal((await c.post('/api/me/membership', form)).status, 409);
  assert.equal((await c.get('/api/me/membership')).body.application.status, 'approved');
});
test('dates, degree and required questionnaire fields are validated', async () => {
  const c = await loginAs(ctx.app, await createUser(ctx.db));
  for (const changes of [{ birth_date: '2001-02-29' }, { birth_date: '2999-01-01' }, { degree: '' }, { education_entries: [] }, { work_entries: [] }]) {
    assert.equal((await c.post('/api/me/membership', { ...form, ...changes })).status, 400);
  }
  assert.equal((await c.post('/api/me/membership', { ...form, has_degree: false, degree: '' })).status, 201);
});


test('study and employment years are required and ordered, current places have no end year', async () => {
  const c = await loginAs(ctx.app, await createUser(ctx.db));
  for (const key of ['education_entries', 'work_entries']) {
    for (const entry of [
      { name: 'Institute' },
      { name: 'Institute', start_year: 2020, end_year: 2010 },
      { name: 'Institute', start_year: 9999, end_year: null },
      { name: 'Institute', start_year: 2000, end_year: 9999 },
      { name: 'Institute', start_year: 1980, end_year: 2000 },
      { name: '', start_year: 2000, end_year: 2005 },
    ]) assert.equal((await c.post('/api/me/membership', { ...form, [key]: [entry] })).status, 400);
  }
  const res = await c.post('/api/me/membership', form);
  assert.equal(res.status, 201);
  assert.deepEqual(res.body.application.work_entries, form.work_entries);
  assert.match(res.body.application.education, /2008–2013 University/);
  assert.equal(res.body.application.work_entries[1].end_year, null);
});

test('questionnaires submitted before structured histories remain readable', async () => {
  const u = await createUser(ctx.db), c = await loginAs(ctx.app, u);
  await ctx.db.query(`insert into membership_applications
    (user_id, first_name, last_name, birth_date, education, has_degree, work_history)
    values ($1,'Ada','Lovelace','1990-12-10','Previous education',false,'Previous work history')`, [u.id]);
  const res = await c.get('/api/me/membership');
  assert.equal(res.body.application.education, 'Previous education');
  assert.equal(res.body.application.work_history, 'Previous work history');
  assert.equal(res.body.application.education_entries, null);
});
