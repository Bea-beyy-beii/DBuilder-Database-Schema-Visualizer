// Projects: which one is open, saving it, and moving between them. No interface code in here.
import { account, SavedProjects } from './backend.js';
import { dialectOf } from './database.js';

const EMPTY = { tables: [], boxes: {}, rows: {} };

// Everything needed to rebuild a project, as plain data:
//   tables: [{ name, columns: [{ name, type, pk, notnull }], keys: [{ from, table, to }] }]
//   boxes:  { tableName: { x, y, width, height, note } }
//   rows:   { tableName: [{ columnName: text }] }
export async function takeSnapshot(database) {
  const tables = (await database.tables()).map(t => ({
    name: t.name,
    columns: t.columns.map(c => ({ name: c.name, type: c.type, pk: Boolean(c.pk), notnull: Boolean(c.notnull) })),
    keys: t.keys.map(k => ({ from: k.from, table: k.table, to: k.to }))
  }));
  const boxes = {}, rows = {};
  for (const t of tables) {
    const { x, y, width, height, note } = database.boxes[t.name] ?? {};
    boxes[t.name] = { x, y, width, height, note };
    rows[t.name] = await database.data(t);
  }
  return structuredClone({ tables, boxes, rows });
}

// Keeps projects until the page is refreshed. Used when nobody is logged in.
export class MemoryProjects {
  items = [];
  async list() { return this.items.map(({ id, name, engine }) => ({ id, name, engine })); }
  async create(name) {
    const item = { id: crypto.randomUUID(), name, engine: 'sqlite', snapshot: EMPTY };
    this.items.unshift(item);
    return { id: item.id, name, engine: item.engine };
  }
  async setEngine(id, engine) { this.items.find(p => p.id === id).engine = engine; }
  async load(id) { return structuredClone(this.items.find(p => p.id === id).snapshot); }
  async save(id, snapshot) { this.items.find(p => p.id === id).snapshot = snapshot; }
}

export class ProjectManager {
  // databaseFor(engine) returns that engine's database, loading it if needed
  constructor(workspace, onUpdate, databaseFor) {
    Object.assign(this, { workspace, onUpdate, databaseFor, store: new MemoryProjects(), user: null,
      projects: [], current: null, state: 'idle', dirty: false });
    this.queue = Promise.resolve();
  }
  // Runs one task at a time, so a save never overlaps with opening another project
  run(task) {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {}).then(() => this.onUpdate());
    return result;
  }

  // ---- Saving ----
  changed() {
    if (!this.current) return this.onUpdate();
    this.dirty = true;
    this.state = 'saving';
    this.onUpdate();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(() => this.save()).catch(() => {}), 800);
  }
  async save() {
    clearTimeout(this.timer);
    if (!this.current || !this.dirty) return;
    this.dirty = false;
    try {
      await this.store.save(this.current.id, await takeSnapshot(this.workspace.database));
      await this.keepEngine(this.current);
      if (!this.dirty) this.state = 'saved';        // nothing new changed meanwhile
    } catch (error) {
      this.dirty = true;
      this.state = 'failed';
      throw new Error('Could not save the project: ' + error.message);
    }
  }

  // Remembers the engine in use, so the project opens with it next time
  async keepEngine(project) {
    const engine = dialectOf(this.workspace.database);
    if (!engine || project.engine === engine) return;
    await this.store.setEngine(project.id, engine);
    project.engine = engine;
  }

  // ---- Opening and creating ----
  freeName(name, projects = this.projects) {
    const taken = n => projects.some(p => p.name.toLowerCase() === n.toLowerCase());
    let n = 2, free = name;
    while (taken(free)) free = `${name.slice(0, 24)} (${n++})`;
    return free;
  }
  async add(name) {
    const project = await this.store.create(name);
    this.projects = [project, ...this.projects];
    await this.keepEngine(project);
    return project;
  }
  // Tables drawn before any project was open get a project of their own, so they are never lost
  async keepLooseTables() {
    if (this.current || !this.workspace.tables.length) return;
    this.current = await this.add(this.freeName('Untitled project'));
    this.dirty = true;
  }
  async show(snapshot, project) {
    const database = project?.engine ? await this.databaseFor(project.engine) : this.workspace.database;
    this.current = null;               // if loading fails, nothing can be saved over a project
    try { await this.workspace.load(snapshot, database); }
    catch (error) {
      await this.workspace.load(EMPTY);  // leave nothing behind that looks like unsaved tables
      throw error;
    }
    this.current = project;
    this.dirty = false;
    this.state = 'saved';
  }
  async open(id) {
    if (this.current?.id === id) return;
    await this.keepLooseTables();
    await this.save();
    await this.show(await this.store.load(id), this.projects.find(p => p.id === id));
  }
  async create(name) {
    if (this.freeName(name) !== name) throw new Error('You already have a project with that name.');
    if (this.current) {
      await this.save();
      await this.show(EMPTY, await this.add(name));
    } else {                           // the tables already on screen become part of it
      this.current = await this.add(name);
      this.dirty = true;
      await this.save();
    }
  }

  // ---- Accounts ----
  // Switches to the user's saved projects and brings along the ones made before logging in
  async useAccount(user) {
    await this.keepLooseTables();
    await this.save();
    const guest = this.store, guestProjects = this.projects, open = this.current;
    const saved = new SavedProjects();
    let projects = await saved.list(), current = null;
    for (const p of [...guestProjects].reverse()) {
      const copy = await saved.create(this.freeName(p.name, projects));
      await saved.save(copy.id, await guest.load(p.id));
      await saved.setEngine(copy.id, p.engine);
      copy.engine = p.engine;
      projects = [copy, ...projects];
      if (p.id === open?.id) current = copy;
    }
    Object.assign(this, { store: saved, user, projects, current });
  }
  async restore() {
    const user = await account.currentUser();
    if (user) await this.useAccount(user);
  }
  async logOut() {
    await this.save();
    await account.logOut();
    Object.assign(this, { store: new MemoryProjects(), user: null, projects: [] });
    await this.show(EMPTY, null);
  }
}
