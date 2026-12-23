// Drawing and interactions. Points are screen positions: {x, y}.
const $ = id => document.getElementById(id);
const rect = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

export class Workspace {
  constructor() {
    this.database = null;
    this.tables = [];
    this.boxes = {};                 // table name -> {x, y, width, height}
    this.pan = { x: 0, y: 0 };
    this.zoom = 1;
    this.drag = null;                // one pointer (mouse or one hand)
    this.frame = null;               // two hands
    this.board = $('board'); this.world = $('world'); this.ghost = $('ghost'); this.trash = $('trash'); this.map = $('map');
  }
  say(text) { $('message').textContent = text; }

  // Runs a database action, shows the result, then redraws
  async attempt(action) {
    try {
      this.say(await action() || 'Done.');
      this.markChanged();
    } catch (error) { this.say('Error: ' + error.message); }
    await this.refresh();
  }
  // Animation only for now. Call your real database save from here later.
  markChanged() {
    const sync = $('sync');
    sync.classList.add('syncing');
    $('sync-text').textContent = 'Syncing changes...';
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      sync.classList.remove('syncing');
      $('sync-text').textContent = 'Schema saved';
    }, 1200);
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
    this.tables.forEach((t, i) => this.boxes[t.name] ??= { x: 30 + (i % 3) * 250, y: 90 + Math.floor(i / 3) * 220 });
    this.render();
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
    if (el.tagName === 'BUTTON') return el.click();
    const card = el.closest('.table');
    // Only empty space pans, so grabbing a table always moves just that table
    if (shift && !card) this.drag = { kind: 'pan', start: point, origin: { ...this.pan } };
    else if (el.dataset.linkable && !shift) this.drag = { kind: 'link', from: { table: card.dataset.name, column: el.dataset.column } };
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
  release(point) {
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'move' && this.overTrash(point)) {
      this.boxes[d.name] = d.origin;          // stays put if the delete is refused
      this.deleteTable(d.name);
    } else if (d.kind === 'move') {
      if (point.x !== d.start.x || point.y !== d.start.y) this.markChanged();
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
    const card = [middle, a, b].map(p => document.elementFromPoint(p.x, p.y)?.closest('.table')).find(Boolean);
    this.frame = { span: rect(a, b), box: rect(a, b), name: card?.dataset.name,
      size: card && { width: card.offsetWidth, height: card.offsetHeight } };
  }
  updateFrame(a, b) {
    const f = this.frame;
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
    const b = this.bounds(), w = this.board.clientWidth, h = this.board.clientHeight;
    this.zoomTo(Math.min(1, (w - 80) / b.width, (h - 200) / b.height),
      { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: w / 2, y: h / 2 });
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
    this.zoomTo(this.zoom, target, { x: this.board.clientWidth / 2, y: this.board.clientHeight / 2 });
  }

  // ---- Drawing ----
  updateCard(name) {
    const card = [...this.world.querySelectorAll('.table')].find(c => c.dataset.name === name);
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
  element(tag, className, text = '') {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }
  card(table) {
    const { x, y, width, height } = this.boxes[table.name];
    const card = this.element('div', 'table');
    card.dataset.name = table.name;
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
    if (width) card.style.width = width + 'px';
    if (height) card.style.minHeight = height + 'px';
    card.append(this.element('h3', '', table.name));
    for (const c of table.columns) {
      const foreign = table.keys.some(k => k.from === c.name);
      const row = this.element('div', 'col', `${c.name} : ${c.type}${c.pk ? ' (PK)' : ''}${foreign ? ' (FK)' : ''}`);
      row.dataset.column = c.name;
      if (!c.pk && !foreign) row.dataset.linkable = 'yes';    // other rows move the table
      card.append(row);
    }
    const input = this.element('input', '');
    input.placeholder = 'name TYPE, then Enter';
    input.onkeydown = e => {
      if (e.key === 'Enter' && input.value.trim()) this.attempt(() => this.database.addColumn(table.name, input.value));
    };
    card.append(input);
    return card;
  }
  render() {
    this.world.querySelectorAll('.table').forEach(el => el.remove());
    this.world.append(...this.tables.map(t => this.card(t)));
    this.drawLines();
    this.drawMap();
  }
  drawLines() {
    const cards = [...this.world.querySelectorAll('.table')];
    const row = (table, column) => {
      const card = cards.find(c => c.dataset.name.toLowerCase() === table.toLowerCase());
      const all = [...(card?.querySelectorAll('.col') ?? [])];
      return all.find(r => !column || r.dataset.column.toLowerCase() === column.toLowerCase())?.getBoundingClientRect();
    };
    const o = this.world.getBoundingClientRect();
    $('lines').innerHTML = this.tables.flatMap(t => t.keys.map(k => {
      const a = row(t.name, k.from), b = row(k.table, k.to);
      return a && b ? `<line x1="${(a.right - o.left) / this.zoom}" y1="${(a.top + a.height / 2 - o.top) / this.zoom}"
        x2="${(b.left - o.left) / this.zoom}" y2="${(b.top + b.height / 2 - o.top) / this.zoom}" stroke="#ffd166" stroke-width="2"/>` : '';
    })).join('');
  }
}