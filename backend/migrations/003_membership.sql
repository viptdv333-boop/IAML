alter table users drop constraint users_workplace_check;
alter table users add constraint users_workplace_check check (char_length(btrim(workplace)) <= 200);

create table membership_applications (
  id bigserial primary key,
  user_id uuid not null unique references users(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  birth_date date not null,
  education text not null,
  has_degree boolean not null,
  degree text not null default '',
  work_history text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text not null default '',
  reviewed_by uuid references users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index membership_pending on membership_applications (status, submitted_at);
