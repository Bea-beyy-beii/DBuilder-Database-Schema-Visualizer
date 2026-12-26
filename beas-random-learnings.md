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
