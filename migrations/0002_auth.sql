create table admins (
  id integer primary key autoincrement,
  username text not null unique collate nocase,
  password_hash text not null,
  password_salt text not null,
  iterations integer not null,
  created_at text not null
);

create table sessions (
  token_hash text primary key,
  admin_id integer not null references admins(id) on delete cascade,
  created_at text not null,
  expires_at text not null
);

create table login_attempts (
  id integer primary key autoincrement,
  ip text not null,
  at text not null
);

create index idx_sessions_expires_at on sessions(expires_at);
create index idx_login_attempts_ip_at on login_attempts(ip, at);
