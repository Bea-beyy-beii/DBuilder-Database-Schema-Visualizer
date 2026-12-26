import { supabase } from './supabase.js';

export const account = {
  connected: true,

  // Returns { username, email }, or null if the user must confirm their email first
  async signUp({ username, email, password }) {
    const { data, error } = await supabase.auth.signUp({
      email: email,
      password: password,
      options: { data: { username: username } }
    });
    if (error) throw new Error(error.message);
    if (!data.session) return null;      // they must confirm their email first
    return { username, email };
  },

  // Returns { username, email }
  async logIn({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });
    if (error) throw new Error(error.message);
    return { username: data.user.user_metadata.username, email: data.user.email };
  },

  async logOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
  },

  // Called when the page opens. Returns { username, email }, or null if nobody is logged in
  async currentUser() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error(error.message);
    const user = data.session?.user;
    if (!user) return null;
    return { username: user.user_metadata.username, email: user.email };
  }
};

// The projects of the logged-in user. See takeSnapshot() in projects.js for what a snapshot holds.
export class SavedProjects {

  // Returns [{ id, name, engine }, ...], newest first
  async list() {
    const { data, error } = await supabase
      .from('projects')
      .select('project_id, project_name, engine_used')
      .order('project_id', { ascending: false });
    if (error) throw new Error(error.message);
    return data.map(row => ({ id: row.project_id, name: row.project_name, engine: row.engine_used }));
  }

  // Returns { id, name, engine }
  async create(name) {
    const { data, error } = await supabase
      .from('projects')
      .insert({ project_name: name })
      .select('project_id, project_name, engine_used')
      .single();
    if (error) throw new Error(error.message);
    return { id: data.project_id, name: data.project_name, engine: data.engine_used };
  }

  // Remembers which engine a project uses
  async setEngine(id, engine) {
    const { error } = await supabase
      .from('projects')
      .update({ engine_used: engine })
      .eq('project_id', id);
    if (error) throw new Error(error.message);
  }

  // Returns a snapshot: { tables, boxes, rows }
  async load(id) {
    const { data, error } = await supabase
      .from('schema_tables')
      .select(`table_name, position_x, position_y, width, height, note,
        fields (field_id, field_name, field_type, is_pk, is_not_null, fk_referenced_field_id)`)
      .eq('project_id', id)
      .order('table_id')
      .order('field_id', { referencedTable: 'fields' });
    if (error) throw new Error(error.message);

    // Look up any field by its ID, to turn foreign keys back into names
    const targets = {};
    for (const t of data)
      for (const f of t.fields) targets[f.field_id] = { table: t.table_name, to: f.field_name };

    const tables = data.map(t => ({
      name: t.table_name,
      columns: t.fields.map(f => ({
        name: f.field_name, type: f.field_type, pk: f.is_pk, notnull: f.is_not_null
      })),
      keys: t.fields
        .filter(f => f.fk_referenced_field_id)
        .map(f => ({ from: f.field_name, ...targets[f.fk_referenced_field_id] }))
    }));

    const boxes = {};
    for (const t of data)
      boxes[t.table_name] = { x: t.position_x, y: t.position_y, width: t.width, height: t.height, note: t.note };

    return { tables, boxes, rows: {} };
  }

  async save(id, snapshot) {
    const { error } = await supabase.rpc('save_project', {
      p_project_id: id,
      p_snapshot: snapshot
    });
    if (error) throw new Error(error.message);
  }
}