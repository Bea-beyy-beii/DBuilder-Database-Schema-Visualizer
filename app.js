// Starts everything and connects the mouse, buttons and camera
import { SQLiteDatabase, PostgresDatabase, MySQLDatabase, copyDatabase } from './database.js';
import { Workspace } from './workspace.js';

const $ = id => document.getElementById(id);
const workspace = new Workspace();

// Each database is loaded the first time you pick it, then kept
const engines = { sqlite: SQLiteDatabase, postgres: PostgresDatabase, mysql: MySQLDatabase };
const loaded = {};
const buttons = [...document.querySelectorAll('[data-engine]')];

async function choose(name) {
  buttons.forEach(b => b.disabled = true);
  workspace.say('Loading ' + name + '...');
  try {
    loaded[name] ??= await engines[name].create();
    const source = workspace.database, target = loaded[name];
    if (source && source !== target) await copyDatabase(source, target);
    await workspace.use(target);
    buttons.forEach(b => b.classList.toggle('active', b.dataset.engine === name));
    workspace.say('Now using ' + name + '.');
  } catch (error) {
    workspace.say('Could not load ' + name + ': ' + error.message);
  }
  buttons.forEach(b => b.disabled = false);
}
buttons.forEach(b => b.onclick = () => choose(b.dataset.engine));

const point = e => ({ x: e.clientX, y: e.clientY });
workspace.board.onpointerdown = e => {
  if (!e.target.matches('input')) workspace.press(point(e), e.shiftKey);
};
window.onpointermove = e => workspace.move(point(e));
window.onpointerup = e => workspace.release(point(e));

$('run').onclick = () => workspace.attempt(() => workspace.database.run($('sql').value));
$('sql').onkeydown = e => { if (e.ctrlKey && e.key === 'Enter') $('run').click(); };

choose('sqlite');

$('grid').onclick = () => $('grid').classList.toggle('active', workspace.board.classList.toggle('grid'));
$('fit').onclick = () => workspace.showAll();
workspace.board.addEventListener('wheel', e => {      // mouse wheel zoom
  e.preventDefault();
  workspace.zoomTo(workspace.zoom * (e.deltaY < 0 ? 1.1 : 0.9), workspace.toWorld(point(e)), point(e));
}, { passive: false });
window.onresize = () => workspace.drawMap();

const themeButtons = [...document.querySelectorAll('[data-pick]')];
function setTheme(name) {
  document.documentElement.dataset.theme = name;
  themeButtons.forEach(b => b.classList.toggle('active', b.dataset.pick === name));
  try { localStorage.setItem('theme', name); } catch {}
  workspace.drawMap();
}
themeButtons.forEach(b => b.onclick = () => setTheme(b.dataset.pick));
let savedTheme = 'navy';
try { savedTheme = localStorage.getItem('theme') || 'navy'; } catch {}
setTheme(savedTheme);

let hands = null;          // the HandController, created once
let cameraOn = false;

$('camera').onclick = async () => {
  const button = $('camera');
  if (cameraOn) {
    hands.stop();
    cameraOn = false;
    button.textContent = 'Turn camera on';
    return;
  }
  button.disabled = true;
  button.textContent = 'Loading...';
  try {
    const { HandController } = await import('./hand.js');
    hands ??= new HandController(workspace, $('video'), $('cursor'));
    await hands.start();
    cameraOn = true;
    button.textContent = 'Turn camera off';
  } catch (error) {
    hands?.stop();
    button.textContent = 'Turn camera on';
    workspace.say('Camera failed: ' + error.message);
  }
  button.disabled = false;
};