create table app_state (
  id integer primary key check (id = 1),
  state_json text not null,
  revision integer not null,
  updated_at text not null,
  updated_by text not null
);
