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
  temporary = new MemoryProjects();      // replaced in task 3
  async list() { return this.temporary.list(); }
  async create(name) { return this.temporary.create(name); }
  async load(id) { return this.temporary.load(id); }
  async save(id, snapshot) { return this.temporary.save(id, snapshot); }
}