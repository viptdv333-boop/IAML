import { validate, v, paging, idParam } from '../lib/validate.js';
import { ValidationError, conflict, notFound } from '../errors.js';
import { audit } from '../lib/audit.js';

const HISTORY_ENTRY = v.object({
  name: v.str({ max: 300 }),
  start_year: v.int({ min: 1900, max: 9999 }),
  end_year: v.int({ min: 1900, max: 9999 }).optional(null),
  details: v.str({ max: 2000, multiline: true }).optional(''),
});
const FORM = {
  first_name: v.name(), last_name: v.name(), birth_date: v.str({ max: 10 }),
  education_entries: v.array(HISTORY_ENTRY, { min: 1, max: 30 }), has_degree: v.bool(),
  degree: v.str({ max: 500 }).optional(''),
  work_entries: v.array(HISTORY_ENTRY, { min: 1, max: 30 }),
};
const FIELDS = 'id, first_name, last_name, birth_date::text, education, education_entries, has_degree, degree, work_history, work_entries, status, review_note, submitted_at, reviewed_at';
const historyText = (entries) => entries.map((entry) => `${entry.start_year}–${entry.end_year ?? 'present'} ${entry.name}${entry.details ? ` — ${entry.details}` : ''}`).join('\n');

export default async function membershipRoutes(app) {
  const { db } = app;
  app.get('/api/me/membership', { preHandler: app.requireUser }, async (req) => ({
    application: await db.one(`select ${FIELDS} from membership_applications where user_id=$1`, [req.user.id]),
  }));
  app.post('/api/me/membership', { preHandler: app.requireUser }, async (req, reply) => {
    const data = validate(FORM, req.body);
    const date = new Date(`${data.birth_date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.birth_date) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== data.birth_date || data.birth_date < '1900-01-01' || date > new Date()) {
      throw new ValidationError({ birth_date: 'Enter a valid date of birth.' });
    }
    if (data.has_degree && !data.degree) throw new ValidationError({ degree: 'Specify your academic degree.' });
    if (!data.has_degree) data.degree = '';
    const currentYear = new Date().getUTCFullYear();
    for (const key of ['education_entries', 'work_entries']) {
      for (const entry of data[key]) {
        if (entry.start_year < date.getUTCFullYear() || entry.start_year > currentYear ||
            (entry.end_year !== null && (entry.end_year < entry.start_year || entry.end_year > currentYear))) {
          throw new ValidationError({ [key]: 'Check the start and end years. Leave the end year empty for a current place.' });
        }
      }
    }
    const application = await db.tx(async (tx) => {
      await tx.one('select id from users where id=$1 for update', [req.user.id]);
      const previous = await tx.one('select status from membership_applications where user_id=$1 for update', [req.user.id]);
      if (previous && previous.status !== 'rejected') throw conflict('An application is already pending or approved.');
      return tx.one(`insert into membership_applications (user_id, first_name, last_name, birth_date, education, has_degree, degree, work_history, education_entries, work_entries)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        on conflict (user_id) do update set first_name=excluded.first_name, last_name=excluded.last_name,
          birth_date=excluded.birth_date, education=excluded.education, has_degree=excluded.has_degree,
          degree=excluded.degree, work_history=excluded.work_history, education_entries=excluded.education_entries,
          work_entries=excluded.work_entries, status='pending', review_note='',
          reviewed_by=null, reviewed_at=null, submitted_at=now()
        returning ${FIELDS}`, [req.user.id, data.first_name, data.last_name, data.birth_date,
          historyText(data.education_entries), data.has_degree, data.degree, historyText(data.work_entries),
          JSON.stringify(data.education_entries), JSON.stringify(data.work_entries)]);
    });
    return reply.code(201).send({ application });
  });
  app.get('/api/admin/membership', { preHandler: app.requireAdmin }, async (req) => {
    const { limit, offset } = paging(req.query, { max: 100, def: 30 });
    const items = await db.many(`select a.*, a.birth_date::text as birth_date, u.email from membership_applications a
      join users u on u.id=a.user_id order by (a.status='pending') desc, a.submitted_at desc, a.id desc limit $1 offset $2`, [limit, offset]);
    const total = await db.one('select count(*)::int as n from membership_applications');
    return { items, total: total.n };
  });
  app.post('/api/admin/membership/:id/review', { preHandler: app.requireAdmin }, async (req) => {
    const id = idParam(req.params.id);
    const data = validate({ status: v.enum(['approved', 'rejected']), review_note: v.str({ max: 2000, multiline: true }).optional('') }, req.body);
    const application = await db.tx(async (tx) => {
      const row = await tx.one('select id, status from membership_applications where id=$1 for update', [id]);
      if (!row) throw notFound();
      if (row.status !== 'pending') throw conflict('This application has already been reviewed.');
      const result = await tx.one(`update membership_applications set status=$2, review_note=$3,
        reviewed_by=$4, reviewed_at=now() where id=$1 returning ${FIELDS}`, [id, data.status, data.review_note, req.user.id]);
      await audit(tx, req.user.id, 'review', 'membership_application', id, { status: data.status });
      return result;
    });
    return { application };
  });
}
