# Bea's Random Learnings

Little database things I picked up while building DBuilder.

## Composite types (PostgreSQL)

**In one line:** a composite type is like a struct. It groups several values into one type that I can reuse.

An enum also makes my own type, but it's different:

- **Enum:** *one of these*. One value from a fixed list.
- **Composite:** *all of these together*. Several values in one group.

### Make it and use it

```sql
create type address as (street text, city text, zip varchar(10));

create table libraries (
  id int primary key,
  location address
);
```

### Insert

```sql
-- all the parts, in order
insert into libraries (id, location)
values (1, row('12 Main St', 'Manila', '1000'));

-- only some parts, the rest become NULL
insert into libraries (id, location.street, location.city)
values (2, '5 Rizal Ave', 'Cebu');
```

### Read and update

Reading needs parentheses. Right after `set`, there are none.

```sql
select (location).city from libraries;
select id from libraries where (location).city = 'Manila';

update libraries set location.city = 'Davao' where id = 1;
```

### Composite or separate columns?

Use **separate columns** by default. They're easier to search, make required (`not null`) and connect with foreign keys.

Ask: *will I ever search, require or connect one part by itself?* If yes, use separate columns.

### Good to know

- SQLite and MySQL don't have composite types. Use separate columns, another table or JSON.
- PostgreSQL makes a composite type for every table, with the same name as the table.
- To clean up, drop the table before the type: `drop table libraries;` then `drop type address;`

## The `real` data type

**In one line:** `real` stores decimal numbers **approximately**. It *is* a floating-point type, and it's fine when a tiny rounding error doesn't matter.

It keeps only about 6 digits accurately, so long numbers get rounded:

```sql
select 1234567.89::real;            -- 1.2345679e+06, which is 1234567.9: the last digit is lost
select 1234567.89::numeric(10, 2);  -- 1234567.89, exact
```

| Type | Accuracy | Use it for |
|---|---|---|
| `real` | about 6 digits | positions, sizes, temperature, sensor readings |
| `double precision` | about 15 digits | coordinates on a map, scientific values |
| `numeric(10, 2)` | exact | money, grades, anything that must add up perfectly |

**In DBuilder:** `position_x`, `position_y`, `width` and `height` are `real`. Nobody notices if a table is off by 0.0001 of a pixel.

**Never use `real` for money**, and avoid checking it with `=`, because two values that look the same can differ slightly.

## `unique (column_1, column_2)`

**In one line:** the **combination** must be unique, not each column by itself. It works with two or more columns.

```sql
create table projects (
  project_name varchar(30) not null,
  user_id int not null,
  unique (project_name, user_id)
);
```

| project_name | user_id | Allowed? |
|---|---|---|
| School | 1 | Yes |
| School | 2 | Yes, a different user |
| Library | 1 | Yes, a different name |
| School | 1 | **No**, this pair already exists |

So two users can both have a "School" project, but one user can't have two.

Compare: `project_name varchar(30) unique` would let only **one** person in the whole app use the name "School".

### With three or more columns

A row is rejected only when **every** column matches. So adding a column makes the rule *looser*, not stricter.

```sql
create table bookings (
  id int primary key,
  room varchar(20) not null,
  day date not null,
  time_slot varchar(20) not null,
  unique (room, day, time_slot)
);
```

Room A can be booked twice on the same day, but not for the same time slot.

### In SQLite and MySQL

The same `unique (...)` works inside `create table` in all three engines. Adding it **later** is different:

- **PostgreSQL and MySQL:** `alter table bookings add unique (room, day, time_slot);`
- **SQLite:** can't add it to an existing table, so make a unique index. This works in all three:
  `create unique index one_booking on bookings (room, day, time_slot);`

Good to know: `NULL` doesn't count as equal to another `NULL`, so rows with a `NULL` in one of the columns can repeat (in all three engines). Add `not null` to prevent that.

## `on delete cascade` vs `on delete set null`

**In one line:** both decide what happens to the **child rows** when the **parent row** they point to is deleted. (Whole rows, not just fields.)

- **`cascade`:** the child rows are deleted too.
- **`set null`:** the child rows stay, but their foreign key becomes `NULL`.

Ask: *does the child still make sense without its parent?*

| Parent deleted | Child | Makes sense alone? | Use |
|---|---|---|---|
| Project | its tables | No | `cascade` |
| Order | its order items | No | `cascade` |
| Post | its comments | No | `cascade` |
| Department | its employees | Yes, they still work there | `set null` |
| Category | its products | Yes, just uncategorized | `set null` |

```sql
create table departments (id int primary key, name text);

create table employees (
  id int primary key,
  name text,
  department_id int references departments (id) on delete set null
);

create table orders (id int primary key);

create table order_items (
  id int primary key,
  product text,
  order_id int not null references orders (id) on delete cascade
);
```

**In DBuilder:**

- Deleting a project deletes its tables, and then their fields. Cascade keeps going down the chain.
- `fk_referenced_field_id` uses `set null`: if the field it points to is deleted, my field stays and just isn't a foreign key anymore.

Good to know:

- `set null` needs a column that can be empty, so don't combine it with `not null`.
- If I write neither, PostgreSQL refuses to delete a parent that still has children. That's the safest choice when deleting by accident would be bad.

## Supabase CLI and Docker

**Supabase CLI:** the tool I use from the terminal to manage my database. It lets me:

1. write each change as a **migration** file
2. **track** those files with git, so there's a history of every change
3. **test** them on my own computer first
4. **push** them to the hosted (remote) project once they work

If I changed the hosted database directly, a mistake would affect the real data, and there would be no record of what I changed.

**Docker:** runs programs in containers, which are small isolated environments. The CLI uses it to run a full copy of Supabase on my computer: database, login, dashboard and all.

The CLI needs Docker only for that local copy. Pushing to the hosted project works without it.

```
write migration  ->  test locally (Docker)  ->  commit to git  ->  push to hosted
```

## Supabase commands

Most database commands use my **local** database unless I add `--remote`. *(Checked with CLI version 3.8.0. Older versions work differently, so add `--help` to any command to check.)*

### Set up once

| Command | What it does |
|---|---|
| `npx supabase login` | Connects the CLI to my Supabase account |
| `npx supabase link --project-ref <ref>` | Connects this folder to my hosted project |

### Every time I work

| Command | What it does |
|---|---|
| `npx supabase start` | Starts local Supabase (open Docker Desktop first) |
| `npx supabase status` | Shows local addresses and keys |
| `npx supabase stop` | Stops it and keeps my local data |

### Changing the database

| Command | What it does |
|---|---|
| `npx supabase migration new <name>` | Makes an empty migration file |
| `npx supabase db push` | Runs new migrations on my **local** database |
| `npx supabase migration list` | Shows which migrations have run |
| `npx supabase db reset` | **Deletes all local data** and runs every migration again |
| `npx supabase db push --remote --dry-run` | Shows what would run on the hosted project, changes nothing |
| `npx supabase db push --remote` | Runs new migrations on the **hosted** project |

### My steps for every change

1. `npx supabase start`
2. `npx supabase migration new add_something`
3. Write the SQL in the new file in `supabase/migrations`
4. `npx supabase db push`, then test it at http://127.0.0.1:54323
5. `git add supabase`, then `git commit -m "Add something"`, then `git push`
6. `npx supabase db push --remote --dry-run` and read the list
7. `npx supabase db push --remote`

### Be careful

- **Never run `db reset --remote`.** It wipes the hosted database.
- Don't edit a migration that has already run. Make a new one instead.
- Never commit keys, passwords or `.env` files.
