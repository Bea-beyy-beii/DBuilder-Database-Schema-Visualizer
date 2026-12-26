alter table schema_tables
    add column note text;

create type engine as enum ('mysql', 'postgres', 'sqlite');

alter table projects
    add column engine_used engine not null default 'sqlite';