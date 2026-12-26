// Drawing and interactions. Points are screen positions: {x, y}.
import { DIALECTS, dialectOf, createTableSql, copyDatabase, SnapshotSource } from './database.js';
import { element, icon, replay, selectSegment } from './ui.js';
const $ = id => document.getElementById(id);
const rect = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

export class Workspace {
  constructor() {
    this.database = null;
    this.tables = [];
    this.boxes = {};                 // table name -> {x, y, width, height, note, flipped, side, syntax}
    this.pan = { x: 0, y: 0 };
    this.zoom = 1;
    this.drag = null;                // one pointer (mouse or one hand)
    this.frame = null;               // two hands
    this.covered = 0;                // how much of the board's left side the sidebar hides
    this.seen = new Set();           // tables already drawn, so only new ones animate in
    this.onChange = () => {};        // called whenever there is something to save
    this.board = $('board'); this.world = $('world'); this.ghost = $('ghost'); this.trash = $('trash'); this.map = $('map');
  }
  say(text, isError = false) {
    $('message').textContent = text;
    $('message').classList.toggle('error', isError);
    replay($('message'), 'pop');
  }

  // Runs a database action, shows the result, then redraws
  async attempt(action) {
    let worked = false;
    try {
      this.say(await action() || 'Done.');
      worked = true;
    } catch (error) { this.say('Error: ' + error.message, true); }
    await this.refresh();
    if (worked) this.markChanged();        // after refresh, so the newest tables get saved
  }
  markChanged() { this.onChange(); }
  // Replaces everything on screen with a saved project
  async load(snapshot, database = this.database) {
    if (!database) throw new Error('No database is loaded yet.');
    this.seen.clear();
    await copyDatabase(new SnapshotSource(snapshot), database);
    await this.use(database);
  }
  async use(database) {
    this.cancel();
    this.database = database;
    this.boxes = database.boxes;
    this.tables = [];
    this.render();
    await this.refresh();
  }
  async refresh() {
    const database = this.database;
    if (!database) return;
    const tables = await database.tables();
    if (database !== this.database) return;     // switched while waiting
    this.tables = tables;
    // A renamed table keeps its old position and size
    const names = this.tables.map(t => t.name);
    const gone = Object.keys(this.boxes).filter(n => !names.includes(n));
    const added = names.filter(n => !this.boxes[n]);
    if (gone.length === 1 && added.length === 1) this.boxes[added[0]] = this.boxes[gone[0]];
    gone.forEach(n => delete this.boxes[n]);
    this.tables.forEach((t, i) => this.boxes[t.name] ??= this.freeSpot(i));
    this.render();
  }

  // Where a table made with SQL goes: in rows, clear of the sidebar and the mini-map
  freeSpot(i) {
    const space = window.innerWidth - 330 - 320;
    const columns = Math.max(1, Math.min(3, Math.floor((space + 40) / 250)));
    return { x: 330 + (i % columns) * 250, y: 160 + Math.floor(i / columns) * 220 };
  }
  createTable({ x, y, width, height }) {
    let n = 1;
    while (this.tables.some(t => t.name.toLowerCase() === 'table_' + n)) n++;
    const name = 'table_' + n;
    this.boxes[name] = { ...this.toWorld({ x, y }), width: width / this.zoom, height: height / this.zoom };
    this.attempt(() => this.database.createTable(name));
  }
  deleteTable(name) {
    this.attempt(async () => { await this.database.dropTable(name); delete this.boxes[name]; return 'Deleted ' + name; });
  }

  // ---- One pointer: move, connect, pan, create ----
  press(point, shift = false) {
    const el = document.elementFromPoint(point.x, point.y);
    if (!el) return;
    if (el === this.map) return this.jump(point);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return el.focus();
    const button = el.closest('button');
    if (button) return button.click();
    if (el.closest('.sql')) return;                // leave the SQL text free to select
    const card = el.closest('.table');
    // Only empty space pans, so grabbing a table always moves just that table
    if (shift && !card) this.drag = { kind: 'pan', start: point, origin: { ...this.pan } };
    else if (el.dataset.linkable && !shift) this.drag = { kind: 'link', start: point, from: { table: card.dataset.name, column: el.dataset.column } };
    else if (card) {
      const name = card.dataset.name;
      this.drag = { kind: 'move', start: point, name, origin: { ...this.boxes[name] } };
      this.trash.classList.add('show');
    }
    else if (el === this.board) this.drag = { kind: 'create', start: point };
  }
  move(point) {
    const d = this.drag;
    if (!d || d.kind === 'link') return;
    const dx = point.x - d.start?.x, dy = point.y - d.start?.y;
    if (d.kind === 'pan') {
      this.pan = { x: d.origin.x + dx, y: d.origin.y + dy };
      this.applyView();
    } else if (d.kind === 'move') {
      this.boxes[d.name] = { ...d.origin, x: d.origin.x + dx / this.zoom, y: d.origin.y + dy / this.zoom };
      this.trash.classList.toggle('hot', this.overTrash(point));
      this.updateCard(d.name);
    } else this.preview(rect(d.start, point));
  }
  // canFlip: whether letting go without moving counts as a click
  release(point, canFlip = true) {
    const d = this.drag;
    if (!d) return;
    const still = Math.hypot(point.x - d.start.x, point.y - d.start.y) < 6;
    if (still && (d.kind === 'move' || d.kind === 'link')) {      // a click, not a drag
      const name = d.name ?? d.from.table;
      if (d.kind === 'move') { this.boxes[name] = d.origin; this.updateCard(name); }
      if (canFlip) this.flip(name);
    } else if (d.kind === 'move' && this.overTrash(point)) {
      this.boxes[d.name] = d.origin;          // stays put if the delete is refused
      this.deleteTable(d.name);
    } else if (d.kind === 'move') {
      this.markChanged();
    } else if (d.kind === 'link') {
      const el = document.elementFromPoint(point.x, point.y);
      if (el?.dataset.column) {
        const to = { table: el.closest('.table').dataset.name, column: el.dataset.column };
        this.attempt(() => this.database.connect(d.from, to));
      }
    } else if (d.kind === 'create') {
      const box = rect(d.start, point);
      if (box.width > 80 && box.height > 50) this.createTable(box);
    }
    this.reset();
  }
  // Abandon a gesture, putting a moved table back
  cancel() {
    if (this.drag?.kind === 'move') this.boxes[this.drag.name] = this.drag.origin;
    this.reset();
    this.render();
  }
  reset() {
    this.drag = this.frame = null;
    this.ghost.style.display = 'none';
    this.trash.classList.remove('show', 'hot');
  }
  overTrash(p) {
    const t = this.trash.getBoundingClientRect();
    return Math.hypot(p.x - (t.left + t.width / 2), p.y - (t.top + t.height / 2)) < 70;
  }

  // ---- Two hands: resize a table, or create one ----
  startFrame(a, b) {
    this.cancel();
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const under = [middle, a, b].map(p => document.elementFromPoint(p.x, p.y));
    if (under[0]?.closest('.side, dialog')) return;       // the hands are over a panel
    const card = under.map(el => el?.closest('.table')).find(Boolean);
    this.frame = { span: rect(a, b), box: rect(a, b), name: card?.dataset.name,
      size: card && { width: card.offsetWidth, height: card.offsetHeight } };
  }
  updateFrame(a, b) {
    const f = this.frame;
    if (!f) return;
    f.box = rect(a, b);
    if (!f.name) return this.preview(f.box);
    Object.assign(this.boxes[f.name], {
      width: Math.max(150, f.size.width + (f.box.width - f.span.width) / this.zoom),
      height: Math.max(60, f.size.height + (f.box.height - f.span.height) / this.zoom) });
    this.updateCard(f.name);
  }
  endFrame() {
    const f = this.frame;
    if (f?.name) this.markChanged();                     // resized
    if (f && !f.name && f.box.width > 80 && f.box.height > 50) this.createTable(f.box);
    this.reset();
  }

  // ---- View: pan, zoom, grid and map ----
  toWorld(p) { return { x: (p.x - this.pan.x) / this.zoom, y: (p.y - this.pan.y) / this.zoom }; }
  applyView() {
    this.world.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
    this.board.style.backgroundSize = `${40 * this.zoom}px ${40 * this.zoom}px`;
    this.board.style.backgroundPosition = `${this.pan.x}px ${this.pan.y}px`;
    this.drawMap();
  }
  // Puts the world point "anchor" under the screen point "screen" at this zoom level
  zoomTo(zoom, anchor, screen) {
    this.zoom = Math.min(2.5, Math.max(0.2, zoom));
    this.pan = { x: screen.x - anchor.x * this.zoom, y: screen.y - anchor.y * this.zoom };
    this.applyView();
  }
  // The part of the board that the sidebar doesn't cover
  visible() {
    const left = this.covered, height = this.board.clientHeight;
    const width = Math.max(200, this.board.clientWidth - left);
    return { left, width, height, center: { x: left + width / 2, y: height / 2 } };
  }
  // Rectangle around every table, in world units
  bounds(extra = []) {
    const boxes = [...this.world.querySelectorAll('.table')].map(c =>
      ({ x: c.offsetLeft, y: c.offsetTop, width: c.offsetWidth, height: c.offsetHeight }));
    const all = [...boxes, ...extra];
    const x = Math.min(...all.map(b => b.x)), y = Math.min(...all.map(b => b.y));
    return { boxes, x, y, width: Math.max(...all.map(b => b.x + b.width)) - x,
      height: Math.max(...all.map(b => b.y + b.height)) - y };
  }
  showAll() {
    if (!this.tables.length) return this.zoomTo(1, { x: 0, y: 0 }, { x: 0, y: 0 });
    const b = this.bounds(), v = this.visible();
    this.zoomTo(Math.min(1, (v.width - 80) / b.width, (v.height - 200) / b.height),
      { x: b.x + b.width / 2, y: b.y + b.height / 2 }, v.center);
  }
  drawMap() {
    const pen = this.map.getContext('2d');
    const view = { ...this.toWorld({ x: 0, y: 0 }),
      width: this.board.clientWidth / this.zoom, height: this.board.clientHeight / this.zoom };
    const b = this.bounds([view]);
    const scale = Math.min(this.map.width / b.width, this.map.height / b.height);
    const draw = (kind, r) => pen[kind]((r.x - b.x) * scale, (r.y - b.y) * scale, r.width * scale, r.height * scale);
    pen.clearRect(0, 0, this.map.width, this.map.height);
    pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--line');
    b.boxes.forEach(r => draw('fillRect', r));
    pen.strokeStyle = '#ffffff';
    pen.lineWidth = 2;
    draw('strokeRect', view);                  // the part you are looking at
    this.mapView = { x: b.x, y: b.y, scale };
  }
  jump(point) {                                // click or pinch the map to go there
    const r = this.map.getBoundingClientRect(), m = this.mapView;
    const target = { x: m.x + (point.x - r.left) / m.scale, y: m.y + (point.y - r.top) / m.scale };
    this.zoomTo(this.zoom, target, this.visible().center);
  }

  // ---- Drawing ----
  updateCard(name) {
    const card = this.findCard(name);
    const { x, y, width, height } = this.boxes[name];
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
    if (width) card.style.width = width + 'px';
    if (height) card.style.minHeight = height + 'px';
    this.drawLines();
    this.drawMap();
  }
  preview({ x, y, width, height }) {
    const p = this.toWorld({ x, y });
    Object.assign(this.ghost.style, { display: 'block', left: p.x + 'px', top: p.y + 'px',
      width: width / this.zoom + 'px', height: height / this.zoom + 'px' });
  }
  findCard(name) { return [...this.world.querySelectorAll('.table')].find(c => c.dataset.name === name); }

  // Turns a table over: columns on the front, SQL and notes on the back
  flip(name) {
    const card = this.findCard(name), box = this.boxes[name];
    if (!card) return;
    box.flipped = !box.flipped;
    if (box.flipped) this.placeBack(card);
    card.classList.toggle('flipped', box.flipped);
  }
  // Highlights the table under a point and returns its name. No point: clears the highlight.
  aim(point) {
    const card = point && document.elementFromPoint(point.x, point.y)?.closest('.table');
    this.world.querySelectorAll('.table').forEach(c => c.classList.toggle('aimed', c === card));
    return card?.dataset.name;
  }
  // The back is wider than the front, so slide it sideways if a panel would cover it
  placeBack(card) {
    const v = this.visible(), half = card.querySelector('.back').offsetWidth / 2;
    const middle = card.offsetLeft + card.offsetWidth / 2;
    const min = this.toWorld({ x: v.left + 12, y: 0 }).x + half;
    const max = this.toWorld({ x: v.left + v.width - 12, y: 0 }).x - half;
    const wanted = Math.max(min, Math.min(max, middle));
    const reach = half + card.offsetWidth / 2 - 40;             // always stay on top of the table
    card.style.setProperty('--shift', Math.max(-reach, Math.min(reach, wanted - middle)) + 'px');
  }

  card(table) {
    const { x, y, width, height, flipped } = this.boxes[table.name];
    const card = element('div', 'table');
    card.dataset.name = table.name;
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
    if (width) card.style.width = width + 'px';
    if (height) card.style.minHeight = height + 'px';
    card.classList.toggle('flipped', Boolean(flipped));
    const inner = element('div', 'flip');
    inner.append(this.front(table), this.back(table));
    card.append(inner);
    return card;
  }
  title(table, label) {
    const title = element('h3', '', table.name);
    Object.assign(title, { tabIndex: 0, title: label });
    title.setAttribute('role', 'button');
    title.setAttribute('aria-label', `${table.name}: ${label}`);
    title.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      this.flip(table.name);
    };
    return title;
  }
  front(table) {
    const front = element('div', 'front');
    front.append(this.title(table, 'click to see its SQL and notes'));
    for (const c of table.columns) {
      const foreign = table.keys.some(k => k.from === c.name);
      const row = element('div', 'col', `${c.name} : ${c.type}${c.pk ? ' (PK)' : ''}${foreign ? ' (FK)' : ''}`);
      row.dataset.column = c.name;
      if (!c.pk && !foreign) row.dataset.linkable = 'yes';    // other rows move the table
      front.append(row);
    }
    const input = element('input');
    input.placeholder = 'name TYPE, then Enter';
    input.setAttribute('aria-label', 'Add a column to ' + table.name);
    input.onkeydown = e => {
      if (e.key === 'Enter' && input.value.trim()) this.attempt(() => this.database.addColumn(table.name, input.value));
    };
    front.append(input);
    return front;
  }
  back(table) {
    const box = this.boxes[table.name];
    const back = element('div', 'back'), bar = element('div', 'bar');
    const title = this.title(table, 'click to turn back');
    title.append(icon('back'));

    // SQL side: the same table in each database's syntax
    const sql = element('pre', 'sql');
    const syntax = element('div', 'segments syntax');
    const showSyntax = name => {
      sql.textContent = createTableSql(table, this.tables, name);
      selectSegment(syntax, syntax.querySelector(`[data-syntax="${name}"]`));
    };
    for (const [name, { label }] of Object.entries(DIALECTS)) {
      const button = element('button', '', label);
      button.dataset.syntax = name;
      button.onclick = () => { showSyntax(this.boxes[table.name].syntax = name); replay(sql, 'pop'); };
      syntax.append(button);
    }
    showSyntax(box.syntax ?? dialectOf(this.database));
    const hint = element('p', 'hint', 'UNIQUE, DEFAULT and CHECK are not shown yet.');

    // Notes side
    const note = element('textarea', 'note');
    note.placeholder = 'Write what you want to remember about this table';
    note.setAttribute('aria-label', 'Notes for ' + table.name);
    note.value = box.note ?? '';
    note.oninput = () => { this.boxes[table.name].note = note.value; this.markChanged(); };

    const sides = element('div', 'segments sides');
    const showSide = side => {
      back.dataset.side = side;
      selectSegment(sides, sides.querySelector(`[data-side="${side}"]`));
    };
    for (const [side, picture, label] of [['notes', 'note', 'Show notes'], ['sql', 'code', 'Show SQL']]) {
      const button = element('button');
      button.dataset.side = side;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.append(icon(picture));
      button.onclick = () => showSide(this.boxes[table.name].side = side);
      sides.append(button);
    }
    showSide(box.side ?? 'sql');

    bar.append(syntax, element('strong', 'notes-title', 'Notes'), sides);
    back.append(title, bar, sql, hint, note);
    return back;
  }
  render() {
    this.world.querySelectorAll('.table').forEach(el => el.remove());
    this.world.append(...this.tables.map(t => this.card(t)));
    let delay = 0;
    this.tables.forEach(t => {
      const card = this.findCard(t.name);
      if (!this.seen.has(t.name)) {                // new tables fade in one after another
        card.style.animationDelay = Math.min(delay++, 8) * 50 + 'ms';
        card.classList.add('new');
      }
      if (this.boxes[t.name].flipped) this.placeBack(card);
    });
    this.seen = new Set(this.tables.map(t => t.name));
    this.drawLines();
    this.drawMap();
  }
  drawLines() {
    const cards = [...this.world.querySelectorAll('.table')];
    // Measured inside the world, so flipping or zooming never bends a line
    const row = (table, column) => {
      const card = cards.find(c => c.dataset.name.toLowerCase() === table.toLowerCase());
      const all = [...(card?.querySelectorAll('.col') ?? [])];
      const found = all.find(r => !column || r.dataset.column.toLowerCase() === column.toLowerCase());
      return found && { left: card.offsetLeft, right: card.offsetLeft + card.offsetWidth,
        middle: card.offsetTop + found.offsetTop + found.offsetHeight / 2 };
    };
    $('lines').innerHTML = this.tables.flatMap(t => t.keys.map(k => {
      const a = row(t.name, k.from), b = row(k.table, k.to);
      return a && b ? `<line x1="${a.right}" y1="${a.middle}" x2="${b.left}" y2="${b.middle}" stroke-width="2"/>` : '';
    })).join('');
  }
}
