create table parcel_photos (
  order_code text primary key,
  mime text not null,
  size integer not null,
  width integer,
  height integer,
  data_b64 text not null,
  updated_at text not null,
  updated_by text not null
);
