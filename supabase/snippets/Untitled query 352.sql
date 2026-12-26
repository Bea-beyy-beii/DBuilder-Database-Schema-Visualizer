select table_name, column_name, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and column_name in ('note', 'engine_used');