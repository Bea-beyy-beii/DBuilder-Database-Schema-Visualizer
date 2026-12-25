create table profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  username varchar(30) not null unique
);

create table projects (
  project_id int generated always as identity primary key,
  project_name varchar(30) not null,
  user_id uuid not null default auth.uid() references profiles (user_id) on delete cascade,
  unique (project_name, user_id)
);

create table schema_tables (
  table_id int generated always as identity primary key,
  table_name varchar(30) not null,
  height real,
  width real,
  position_x real,
  position_y real,
  project_id int not null references projects (project_id) on delete cascade,
  unique (table_name, project_id)
);

create table fields (
  field_id int generated always as identity primary key,
  field_name varchar(30) not null,
  field_type varchar(300) not null,
  is_unique boolean not null default false,
  is_not_null boolean not null default false,
  is_pk boolean not null default false,
  default_value varchar(50),
  check_condition varchar(50),
  fk_referenced_field_id int references fields (field_id) on delete set null,
  table_id int not null references schema_tables (table_id) on delete cascade,
  unique (table_id, field_name)
);

-- Row Level Security
alter table profiles enable row level security;
alter table projects enable row level security;
alter table schema_tables enable row level security;
alter table fields enable row level security;

create policy "own profile" on profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own projects" on projects for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own tables" on schema_tables for all to authenticated
  using (project_id in (select project_id from projects))
  with check (project_id in (select project_id from projects));
create policy "own fields" on fields for all to authenticated
  using (table_id in (select table_id from schema_tables))
  with check (table_id in (select table_id from schema_tables));

-- API access for signed-in users only
grant select, insert, update, delete on profiles, projects, schema_tables, fields to authenticated;