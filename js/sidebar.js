// The left sidebar: projects, search, and the account button
import { element, icon } from './ui.js';
const $ = id => document.getElementById(id);

export class Sidebar {
  // actions: { create(name), open(id), logIn(), logOut() }
  constructor(manager, actions) {
    Object.assign(this, { manager, actions, shown: new Set() });
    $('search-toggle').onclick = () => {
      const open = this.reveal($('search-box'), $('search-toggle'));
      if (!open) $('search').value = '';
      this.render();
    };
    $('search').oninput = () => this.render();
    $('new-project').onclick = () => this.reveal($('new-form'), $('new-project'));
    $('new-form').onsubmit = async e => {
      e.preventDefault();
      const input = $('project-name'), name = input.value.trim();
      if (!name || !await actions.create(name)) return input.focus();
      input.value = '';
      this.reveal($('new-form'), $('new-project'), false);
    };
    $('login').onclick = () => actions.logIn();
    $('profile').onclick = () => this.menu(!$('account-menu').classList.contains('open'));
    $('logout').onclick = () => { this.menu(false); actions.logOut(); };
    document.addEventListener('pointerdown', e => { if (!e.target.closest('#account')) this.menu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.menu(false); });
  }
  // Slides a hidden row open or closed, and returns whether it is open
  reveal(row, button, open = !row.classList.contains('open')) {
    row.classList.toggle('open', open);
    button.setAttribute('aria-expanded', open);
    if (open) row.querySelector('input').focus();
    return open;
  }
  menu(open) {
    $('account-menu').classList.toggle('open', open);
    $('profile').setAttribute('aria-expanded', open);
  }
  render() {
    const { projects, current, user } = this.manager;
    const search = $('search').value.trim().toLowerCase();
    const found = projects.filter(p => p.name.toLowerCase().includes(search));
    $('projects').replaceChildren(...found.map(p => {
      const button = element('button', 'project');
      button.append(icon('folder'), element('span', '', p.name));
      button.title = p.name;
      button.classList.toggle('active', p.id === current?.id);
      button.setAttribute('aria-pressed', p.id === current?.id);
      if (!this.shown.has(p.id)) button.classList.add('new');
      button.onclick = () => this.actions.open(p.id);
      return button;
    }));
    this.shown = new Set(projects.map(p => p.id));
    $('no-projects').hidden = found.length > 0;
    $('no-projects-text').textContent = projects.length ? 'No projects match your search.'
      : user ? 'No projects yet. Create one to get started.'
      : 'No projects yet. Projects you create appear here for this visit only. Log in to save them.';
    $('guest-note').hidden = Boolean(user) || !projects.length;

    $('login').hidden = Boolean(user);
    $('profile').hidden = !user;
    $('avatar').textContent = user ? [...user.username][0].toUpperCase() : '';
    $('username').textContent = user?.username ?? '';
    $('account-email').textContent = user?.email ?? '';
  }
}
