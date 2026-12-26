select * 
from schema_tables t
left join projects p
on t.project_id = p.project_id;