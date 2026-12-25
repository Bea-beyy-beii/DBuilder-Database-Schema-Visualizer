// One class per database. They share the same methods, so Workspace works with any of them.
const PGLITE = 'https://cdn.jsdelivr.net/npm/@electric-sql/pglite@0.5.17/dist/index.js';
const MARIADB = '../vendor/mariadb/index.mjs';
const format = (fields, rows) => [fields, ...rows.map(r => fields.map(f => r[f]))].map(r => r.join(' | ')).join('\n');

class SchemaDatabase {
  boxes = {};                              // table positions for this database
  quote(name) { return '"' + name.replaceAll('"', '""') + '"'; }
  literal(text) { return "'" + text.replaceAll("'", "''") + "'"; }
  selectText(table, type = 'TEXT') {       // every value as text, so any database can read it
    const columns = table.columns.map(c => `CAST(${this.quote(c.name)} AS ${type}) AS ${this.quote(c.name)}`);
    return `SELECT ${columns.join(', ')} FROM ${this.quote(table.name)}`;
  }
  async resetCounter() {}
  group(columns, keys) {
    const tables = {};
    for (const c of columns) (tables[c.tbl] ??= { name: c.tbl, columns: [], keys: [] }).columns.push(c);
    for (const k of keys) tables[k.tbl]?.keys.push(k);
    return Object.values(tables);
  }
  async createTable(name) { await this.run(`CREATE TABLE ${this.quote(name)} (${this.idColumn})`); }
  async addColumn(table, text) { await this.run(`ALTER TABLE ${this.quote(table)} ADD COLUMN ${text}`); }
  async dropTable(name) { await this.run(`DROP TABLE ${this.quote(name)}`); }
  async connect(from, to) {
    const target = (await this.tables()).find(t => t.name === to.table).columns.find(c => c.name === to.column);
    if (!target.pk) throw new Error('Drop onto a primary key column.');
    await this.addForeignKey(from, to);
  }
  async addForeignKey(from, to) {
    const q = n => this.quote(n);
    await this.run(`ALTER TABLE ${q(from.table)} ADD FOREIGN KEY (${q(from.column)}) REFERENCES ${q(to.table)} (${q(to.column)})`);
  }
}

export class SQLiteDatabase extends SchemaDatabase {
  idColumn = 'id INTEGER PRIMARY KEY';
  static async create() {
    const SQL = await initSqlJs({ locateFile: f => 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/' + f });
    return Object.assign(new SQLiteDatabase(), { db: new SQL.Database() });
  }
  rows(query, params = []) {
    const statement = this.db.prepare(query);
    statement.bind(params);
    const result = [];
    while (statement.step()) result.push(statement.getAsObject());
    statement.free();
    return result;
  }
  async data(table) { return this.rows(this.selectText(table)); }
  async clear() {
    this.db.exec('PRAGMA foreign_keys = OFF');
    for (const t of await this.tables()) this.db.exec(`DROP TABLE ${this.quote(t.name)}`);
  }
  async tables() {
    return this.rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .map(({ name }) => ({ name,
        columns: this.rows(`PRAGMA table_info(${this.quote(name)})`),
        keys: this.rows(`PRAGMA foreign_key_list(${this.quote(name)})`) }));
  }
  async run(sql) {
    sql = sql.replace(/\bRENAME\s+TABLE\s+([^\s;,]+)\s+TO\s+([^\s;,]+)/gi, 'ALTER TABLE $1 RENAME TO $2');
    return this.db.exec(sql).map(r => [r.columns, ...r.values].map(v => v.join(' | ')).join('\n')).join('\n\n') || 'Done.';
  }
  async dropTable(name) {
    const child = (await this.tables()).find(t => t.name !== name &&
      t.keys.some(k => k.table.toLowerCase() === name.toLowerCase()));
    if (child) throw new Error(`${child.name} still references ${name}. Delete ${child.name} first.`);
    await super.dropTable(name);
  }
  // SQLite can't add a foreign key with ALTER TABLE, so the table is rebuilt
  async addForeignKey(from, to) {
    const q = n => this.quote(n);
    const find = type => this.rows('SELECT sql FROM sqlite_master WHERE type=? AND tbl_name=? AND sql IS NOT NULL', [type, from.table]);
    const sql = find('table')[0].sql;
    const end = sql.lastIndexOf(')');
    const rebuilt = (sql.slice(0, end) +
      `\n, FOREIGN KEY (${q(from.column)}) REFERENCES ${q(to.table)} (${q(to.column)})` + sql.slice(end))
      .replace(/^CREATE TABLE\s+("[^"]+"|[^\s(]+)/i, 'CREATE TABLE _rebuild');
    const indexes = find('index').map(i => i.sql + ';').join('');
    try {
      this.db.exec(`BEGIN; ${rebuilt}; INSERT INTO _rebuild SELECT * FROM ${q(from.table)};
        DROP TABLE ${q(from.table)}; ALTER TABLE _rebuild RENAME TO ${q(from.table)}; ${indexes} COMMIT;`);
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

export class PostgresDatabase extends SchemaDatabase {
  idColumn = 'id SERIAL PRIMARY KEY';
  static async create() {
    const { PGlite } = await import(PGLITE);
    return Object.assign(new PostgresDatabase(), { db: await PGlite.create() });
  }
  async data(table) { return (await this.db.query(this.selectText(table))).rows; }
  async clear() {
    for (const t of await this.tables()) await this.db.exec(`DROP TABLE IF EXISTS ${this.quote(t.name)} CASCADE`);
  }
  async resetCounter(table, column) {     // so new IDs continue after the copied ones
    const name = this.quote(table);
    await this.db.query(`SELECT setval(pg_get_serial_sequence(${this.literal(name)}, ${this.literal(column)}), MAX(${this.quote(column)})) FROM ${name}`);
  }
  async run(sql) {
    const results = await this.db.exec(sql);
    return results.filter(r => r.fields.length).map(r => format(r.fields.map(f => f.name), r.rows)).join('\n\n') || 'Done.';
  }
  async tables() {
    const columns = await this.db.query(`SELECT t.relname AS tbl, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
      a.attnotnull AS "notnull",
      EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = t.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)) AS pk
      FROM pg_class t JOIN pg_attribute a ON a.attrelid = t.oid
      WHERE t.relnamespace = 'public'::regnamespace AND t.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY t.oid, a.attnum`);
    const keys = await this.db.query(`SELECT t.relname AS tbl, a.attname AS "from", r.relname AS "table", b.attname AS "to"
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_class r ON r.oid = c.confrelid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
      JOIN pg_attribute b ON b.attrelid = r.oid AND b.attnum = c.confkey[1]
      WHERE c.contype = 'f' AND t.relnamespace = 'public'::regnamespace`);
    return this.group(columns.rows, keys.rows);
  }
}

export class MySQLDatabase extends SchemaDatabase {     // powered by MariaDB
  idColumn = 'id INT AUTO_INCREMENT PRIMARY KEY';
  quote(name) { return '`' + name.replaceAll('`', '``') + '`'; }
  literal(text) { return super.literal(text.replaceAll('\\', '\\\\')); }
  async data(table) { return this.db.query(this.selectText(table, 'CHAR')); }
  async clear() {
    this.db.exec('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of await this.tables()) this.db.exec(`DROP TABLE ${this.quote(t.name)}`);
    this.db.exec('SET FOREIGN_KEY_CHECKS = 1');
  }
  static async create() {
    if (globalThis.crossOriginIsolated === false) throw new Error('Start the app with "python serve.py" instead of Live Server.');
    const { Lite4MariaDB } = await import(MARIADB);
    const db = await Lite4MariaDB.create();
    db.exec('CREATE DATABASE IF NOT EXISTS practice');
    db.exec('USE practice');
    return Object.assign(new MySQLDatabase(), { db });
  }
  async run(sql) {
    return this.db.execMulti(sql).filter(r => r.fields).map(r => format(r.fields, r.rows)).join('\n\n') || 'Done.';
  }
  async tables() {
    const columns = this.db.query(`SELECT TABLE_NAME AS tbl, COLUMN_NAME AS name, COLUMN_TYPE AS type, COLUMN_KEY = 'PRI' AS pk, IS_NULLABLE = 'NO' AS \`notnull\`
      FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`);
    const keys = this.db.query(`SELECT TABLE_NAME AS tbl, COLUMN_NAME AS \`from\`, REFERENCED_TABLE_NAME AS \`table\`,
      REFERENCED_COLUMN_NAME AS \`to\` FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`);
    return this.group(columns, keys);
  }
}

// ---- Carrying your tables over when you switch databases ----
function convertType(type, target, isKey) {
  const t = (type || 'text').toLowerCase();
  const size = t.match(/\(([\d, ]+)\)/)?.[1];
  if (/bool|tinyint\(1\)/.test(t)) return 'BOOLEAN';
  if (/bigint/.test(t)) return 'BIGINT';
  if (/int|serial/.test(t)) return 'INT';
  if (/char/.test(t) && size) return `VARCHAR(${size})`;
  if (/char|text|clob/.test(t)) return isKey && target instanceof MySQLDatabase ? 'VARCHAR(255)' : 'TEXT';
  if (/real|floa|doub/.test(t)) return 'DOUBLE PRECISION';
  if (/dec|numeric/.test(t)) return size ? `NUMERIC(${size})` : 'NUMERIC';
  if (/timestamp|datetime/.test(t)) return target instanceof PostgresDatabase ? 'TIMESTAMP' : 'DATETIME';
  if (/date/.test(t)) return 'DATE';
  if (/time/.test(t)) return 'TIME';
  return 'TEXT';
}

// The lines inside CREATE TABLE ( ... ), written for the target database
function columnLines(table, target, quote) {
  const primary = table.columns.filter(c => c.pk);
  let auto = null;                         // the column that numbers itself, if there is one
  const columns = table.columns.map(c => {
    const isKey = c.pk || table.keys.some(k => k.from === c.name);
    c.newType = convertType(c.type, target, isKey);
    if (c.pk && primary.length === 1 && /INT$/.test(c.newType)) {
      auto = c.name;
      return `${quote(c.name)} ${target.idColumn.replace('id ', '')}`;
    }
    return `${quote(c.name)} ${c.newType}${c.notnull ? ' NOT NULL' : ''}`;
  });
  if (primary.length && !auto) columns.push(`PRIMARY KEY (${primary.map(c => quote(c.name)).join(', ')})`);
  return { columns, auto };
}
function keyTarget(key, tables) {
  const parent = tables.find(t => t.name.toLowerCase() === key.table.toLowerCase());
  return { parent, to: key.to ?? parent?.columns.find(c => c.pk)?.name };
}

// ---- Showing the same table in each database's syntax ----
export const DIALECTS = {                  // never connected, only used to write SQL
  sqlite: { label: 'SQLite', database: new SQLiteDatabase() },
  postgres: { label: 'Postgres', database: new PostgresDatabase() },
  mysql: { label: 'MySQL', database: new MySQLDatabase() }
};
export const dialectOf = database => Object.keys(DIALECTS).find(k => database?.constructor === DIALECTS[k].database.constructor);

const RESERVED = /^(all|and|as|check|column|create|default|delete|desc|from|group|index|insert|key|limit|not|null|order|primary|references|select|set|table|to|union|unique|update|user|values|where)$/;
export function createTableSql(table, tables, dialect) {
  const target = DIALECTS[dialect].database;
  const q = name => /^[a-z_][a-z0-9_]*$/.test(name) && !RESERVED.test(name) ? name : target.quote(name);
  const lines = columnLines(structuredClone(table), target, q).columns
    .map(line => dialect === 'mysql' ? line : line.replace(/ INT\b/, ' INTEGER'));     // the usual spelling there
  for (const key of table.keys) {
    const { parent, to } = keyTarget(key, tables);
    if (parent && to) lines.push(`FOREIGN KEY (${q(key.from)})\n    REFERENCES ${q(parent.name)} (${q(to)})`);
  }
  return `CREATE TABLE ${q(table.name)} (\n  ${lines.join(',\n  ')}\n);`;
}

// Lets a saved project be copied into a database, as if it were a database itself
export class SnapshotSource {
  constructor({ tables, boxes, rows }) { Object.assign(this, { saved: tables, boxes: boxes ?? {}, savedRows: rows ?? {} }); }
  async tables() { return structuredClone(this.saved); }
  async data(table) { return this.savedRows[table.name] ?? []; }
}

export async function copyDatabase(source, target) {
  const tables = await source.tables();
  await target.clear();
  const q = name => target.quote(name);

  // 1. Tables and rows first, foreign keys after, so the order never matters
  for (const table of tables) {
    const { columns, auto } = columnLines(table, target, q);
    await target.run(`CREATE TABLE ${q(table.name)} (${columns.join(', ')})`);

    for (const row of await source.data(table)) {
      const values = table.columns.map(c => {
        const value = row[c.name];
        if (value === null) return 'NULL';
        if (c.newType === 'BOOLEAN') return ['1', 't', 'true'].includes(String(value).toLowerCase()) ? 'TRUE' : 'FALSE';
        return target.literal(String(value));
      });
      await target.run(`INSERT INTO ${q(table.name)} (${table.columns.map(c => q(c.name)).join(', ')}) VALUES (${values.join(', ')})`);
    }
    if (auto) await target.resetCounter(table.name, auto);
  }
  // 2. Foreign keys
  for (const table of tables) {
    for (const key of table.keys) {
      const { parent, to } = keyTarget(key, tables);
      if (parent && to) await target.addForeignKey({ table: table.name, column: key.from }, { table: parent.name, column: to });
    }
  }
  target.boxes = structuredClone(source.boxes);
}