create table backups (
  id integer primary key autoincrement,
  created_at text not null,
  kind text not null,        -- 'auto' | 'manual' | 'pre-restore'
  revision integer not null,
  size integer not null,     -- bytes of state_json
  created_by text not null,
  state_json text not null
);
create index idx_backups_created_at on backups(created_at);
