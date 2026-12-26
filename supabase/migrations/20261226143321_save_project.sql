create or replace function save_project(p_project_id int, p_snapshot jsonb)
returns void
language plpgsql
as $$
begin
  -- 1. Remove the old version
  delete from schema_tables where project_id = p_project_id;

  -- 2. Add every table
  insert into schema_tables (table_name, position_x, position_y, width, height, note, project_id)
  select
    t ->> 'name',
    (p_snapshot -> 'boxes' -> (t ->> 'name') ->> 'x')::real,
    (p_snapshot -> 'boxes' -> (t ->> 'name') ->> 'y')::real,
    (p_snapshot -> 'boxes' -> (t ->> 'name') ->> 'width')::real,
    (p_snapshot -> 'boxes' -> (t ->> 'name') ->> 'height')::real,
    p_snapshot -> 'boxes' -> (t ->> 'name') ->> 'note',
    p_project_id
  from jsonb_array_elements(p_snapshot -> 'tables') as t;

  -- 3. Add every field
  insert into fields (field_name, field_type, is_pk, is_not_null, table_id)
  select
    c ->> 'name',
    c ->> 'type',
    (c ->> 'pk')::boolean,
    (c ->> 'notnull')::boolean,
    st.table_id
  from jsonb_array_elements(p_snapshot -> 'tables') as t
  cross join jsonb_array_elements(t -> 'columns') as c
  join schema_tables st
    on st.table_name = t ->> 'name'
    and st.project_id = p_project_id;


  -- 4. Connect the foreign keys
  update fields as child
  set fk_referenced_field_id = parent.field_id
  from jsonb_array_elements(p_snapshot -> 'tables') as t
  cross join jsonb_array_elements(t -> 'keys') as k
  join schema_tables ct
    on ct.table_name = t ->> 'name' and ct.project_id = p_project_id
  join schema_tables pt
    on lower(pt.table_name) = lower(k ->> 'table') and pt.project_id = p_project_id
  join fields parent
    on parent.table_id = pt.table_id
    and (lower(parent.field_name) = lower(k ->> 'to')
      or (k ->> 'to' is null and parent.is_pk))
  where child.table_id = ct.table_id
    and lower(child.field_name) = lower(k ->> 'from');
end;
$$;