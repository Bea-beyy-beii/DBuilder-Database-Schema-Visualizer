// Starts everything and connects the mouse, buttons, panels, projects and camera
import { SQLiteDatabase, PostgresDatabase, MySQLDatabase, copyDatabase, dialectOf } from './database.js';
import { Workspace } from './workspace.js';
import { ProjectManager } from './projects.js';
import { account } from './backend.js';
import { SlidingPanel } from './panel.js';
import { Sidebar } from './sidebar.js';
import { AuthDialog } from './auth-dialog.js';
import { SqlEditor } from './editor.js';

const $ = id => document.getElementById(id);
const workspace = new Workspace();

// ---- Sidebar ----
new SlidingPanel($('sidebar'), $('show-sidebar'), workspace);
requestAnimationFrame(() => document.body.classList.add('ready'));    // animate only after the first draw

// ---- Projects and account ----
const manager = new ProjectManager(workspace, update, databaseFor);
workspace.onChange = () => manager.changed();

// Runs a project or account action and shows the result. Returns whether it worked.
async function perform(action, done) {
  try {
    await manager.run(action);
    workspace.say(done);
    return true;
  } catch (error) {
    workspace.say('Error: ' + error.message, true);
    return false;
  }
}
const signIn = new AuthDialog(user => manager.run(async () => {
  try { await manager.useAccount(user); }
  catch (error) { await account.logOut(); throw error; }
}).then(() => workspace.say(`Welcome, ${user.username}!`)));

const sidebar = new Sidebar(manager, {
  create: name => perform(() => manager.create(name), `Created ${name}.`),
  open: id => perform(() => manager.open(id), 'Project opened.'),
  logIn: () => signIn.open(),
  logOut: () => perform(() => manager.logOut(), 'Logged out.')
});

function syncText() {
  if (manager.state === 'failed') return 'Not saved. Something went wrong.';
  if (!manager.current) return manager.user ? 'Not in a project yet' : 'Not saved. Log in to save.';
  if (manager.state === 'saving') return 'Syncing changes...';
  if (!manager.user) return 'Kept for this visit. Log in to save.';
  return account.connected ? 'Schema saved' : 'Practice mode: kept until you refresh';
}
function update() {
  sidebar.render();
  const saving = manager.current && manager.state === 'saving';
  $('sync').classList.toggle('syncing', Boolean(saving));
  $('sync').classList.toggle('unsaved', !saving && (!manager.current || manager.state === 'failed'));
  $('sync-text').textContent = syncText();
  const engine = dialectOf(workspace.database);
  buttons.forEach(b => {
    b.classList.toggle('active', b.dataset.engine === engine);
    b.setAttribute('aria-pressed', b.dataset.engine === engine);
  });
}

// ---- Databases ----
// Each database is loaded the first time you pick it, then kept
const engines = { sqlite: SQLiteDatabase, postgres: PostgresDatabase, mysql: MySQLDatabase };
const loaded = {};
const buttons = [...document.querySelectorAll('[data-engine]')];

async function databaseFor(name) {
  if (!loaded[name]) workspace.say('Loading ' + name + '...');
  return loaded[name] ??= await engines[name].create();
}
async function choose(name) {
  buttons.forEach(b => b.disabled = true);
  $('engines').classList.add('busy');
  workspace.say('Loading ' + name + '...');
  try {
    await manager.run(async () => {
      const source = workspace.database, target = await databaseFor(name);
      if (source === target) return;
      if (source) await copyDatabase(source, target);
      await workspace.use(target);
      manager.changed();                 // saves the engine and its column types
    });
    workspace.say('Now using ' + name + '.');
  } catch (error) {
    workspace.say('Could not load ' + name + ': ' + error.message, true);
  }
  $('engines').classList.remove('busy');
  buttons.forEach(b => b.disabled = false);
}
buttons.forEach(b => b.onclick = () => choose(b.dataset.engine));

// ---- Mouse ----
const point = e => ({ x: e.clientX, y: e.clientY });
workspace.board.onpointerdown = e => {
  // Inputs and buttons already handle the mouse by themselves
  if (!e.target.closest('input, textarea, button')) workspace.press(point(e), e.shiftKey);
};
window.onpointermove = e => workspace.move(point(e));
window.onpointerup = e => workspace.release(point(e));

$('run').onclick = async () => {
  $('run').classList.add('busy');
  await workspace.attempt(() => {
    if (!workspace.database) throw new Error('The database is still loading.');
    return workspace.database.run($('sql').value);
  });
  $('run').classList.remove('busy');
};
new SqlEditor($('sql'), $('sql-colors'));
$('sql').onkeydown = e => { if (e.ctrlKey && e.key === 'Enter') $('run').click(); };

// ---- View ----
$('grid').onclick = () => {
  const on = workspace.board.classList.toggle('grid');
  $('grid').classList.toggle('active', on);
  $('grid').setAttribute('aria-pressed', on);
};
$('fit').onclick = () => workspace.showAll();
workspace.board.addEventListener('wheel', e => {      // mouse wheel zoom
  if (e.target.closest('.sql, .note')) return;        // these scroll their own text
  e.preventDefault();
  workspace.zoomTo(workspace.zoom * (e.deltaY < 0 ? 1.1 : 0.9), workspace.toWorld(point(e)), point(e));
}, { passive: false });
window.onresize = () => workspace.drawMap();

const themeButtons = [...document.querySelectorAll('[data-pick]')];
function setTheme(name) {
  document.documentElement.dataset.theme = name;
  themeButtons.forEach(b => {
    b.classList.toggle('active', b.dataset.pick === name);
    b.setAttribute('aria-pressed', b.dataset.pick === name);
  });
  try { localStorage.setItem('theme', name); } catch {}
  workspace.drawMap();
}
themeButtons.forEach(b => b.onclick = () => setTheme(b.dataset.pick));
let savedTheme = 'navy';
try { savedTheme = localStorage.getItem('theme') || 'navy'; } catch {}
setTheme(savedTheme);

// ---- Camera ----
let hands = null;          // the HandController, created once
let cameraOn = false;

$('camera').onclick = async () => {
  const button = $('camera'), label = $('camera-text');
  if (cameraOn) {
    hands.stop();
    cameraOn = false;
    button.classList.remove('on');
    label.textContent = 'Turn camera on';
    return;
  }
  button.disabled = true;
  label.textContent = 'Loading...';
  try {
    const { HandController } = await import('./hand.js');
    hands ??= new HandController(workspace, $('video'), $('cursor'));
    await hands.start();
    cameraOn = true;
    button.classList.add('on');
    label.textContent = 'Turn camera off';
    workspace.say('Camera is on. To flip a table, hold a peace sign over it.');
  } catch (error) {
    hands?.stop();
    label.textContent = 'Turn camera on';
    workspace.say('Camera failed: ' + error.message, true);
  }
  button.disabled = false;
};

// ---- Start ----
update();
await choose('sqlite');
try { await manager.run(() => manager.restore()); }        // still logged in from last time?
catch (error) { workspace.say('Could not open your account: ' + error.message, true); }
