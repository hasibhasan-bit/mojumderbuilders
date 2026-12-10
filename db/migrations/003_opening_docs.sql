create table if not exists opening_docs (
  id serial primary key,
  kind text not null,
  ref text unique,
  created_by int references users(id),
  created_at timestamptz not null default now()
);
