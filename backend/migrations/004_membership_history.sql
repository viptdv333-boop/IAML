alter table membership_applications
  add column education_entries jsonb check (education_entries is null or jsonb_typeof(education_entries) = 'array'),
  add column work_entries jsonb check (work_entries is null or jsonb_typeof(work_entries) = 'array');
