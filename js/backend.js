// ============================================================================
//  YOUR DATABASE WORK GOES HERE
//  This is a stand-in, so the interface can be tried before Supabase is
//  connected. It keeps everything in memory and forgets it on refresh.
//  Replace the body of each function with a Supabase call. Keep the names and
//  what they return, and nothing else in the app has to change.
//  If something goes wrong, throw new Error('a message the user can read').
// ============================================================================
import { MemoryProjects } from './projects.js';

const users = new Map();        // stand-in only: email -> { username, email, projects }
let signedIn = null;

const publicUser = user => user && { username: user.username, email: user.email };

export const account = {
  connected: false,             // change to true once Supabase is connected

  // Returns { username, email }, or null if the user must confirm their email first
  async signUp({ username, email, password }) {
    if (users.has(email)) throw new Error('That email already has an account. Log in instead.');
    if ([...users.values()].some(u => u.username === username)) throw new Error('That username is taken.');
    users.set(email, signedIn = { username, email, projects: new MemoryProjects() });
    return publicUser(signedIn);
  },

  // Returns { username, email }
  async logIn({ email, password }) {
    if (!users.has(email)) throw new Error('No account with that email yet. Sign up first.');
    signedIn = users.get(email);
    return publicUser(signedIn);
  },

  async logOut() { signedIn = null; },

  // Called when the page opens. Returns { username, email }, or null if nobody is logged in
  async currentUser() { return publicUser(signedIn); }
};

// The projects of the logged-in user. See takeSnapshot() in projects.js for what a snapshot holds.
export class SavedProjects {
  async list() { return signedIn.projects.list(); }                    // [{ id, name }, ...]
  async create(name) { return signedIn.projects.create(name); }        // { id, name }
  async load(id) { return signedIn.projects.load(id); }                // a snapshot
  async save(id, snapshot) { return signedIn.projects.save(id, snapshot); }
}
