create table if not exists discord_config (
  id integer primary key check (id = 1),
  webhook_url text not null default '',
  channel_label text not null default '',
  updated_at text not null,
  updated_by text not null
);
insert into discord_config (id, webhook_url, channel_label, updated_at, updated_by)
select 1, '', '', '', 'system'
where not exists (select 1 from discord_config where id = 1);
