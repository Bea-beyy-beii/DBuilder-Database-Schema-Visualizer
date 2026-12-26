import { MemoryProjects } from './projects.js';
import { supabase } from './supabase.js';

export const account = {
  connected: false,             // change to true once Supabase is connected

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
  snapshots = new Map();      // temporary, replaced in task 4

  // Returns [{ id, name }, ...], newest first
  async list() {
    const { data, error } = await supabase
      .from('projects')
      .select('project_id, project_name')
      .order('project_id', { ascending: false });
    if (error) throw new Error(error.message);
    return data.map(row => ({ id: row.project_id, name: row.project_name }));
  }

  // Returns { id, name }
  async create(name) {
    const { data, error } = await supabase
      .from('projects')
      .insert({ project_name: name })
      .select('project_id, project_name')
      .single();
    if (error) throw new Error(error.message);
    return { id: data.project_id, name: data.project_name };
  }

  async load(id) { return this.snapshots.get(id) ?? { tables: [], boxes: {}, rows: {} }; }
  async save(id, snapshot) { this.snapshots.set(id, snapshot); }
}