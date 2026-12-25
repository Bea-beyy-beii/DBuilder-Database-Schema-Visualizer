// The log in / sign up pop-up. It only collects the inputs; backend.js does the real work.
import { account } from './backend.js';
import { replay } from './ui.js';
const $ = id => document.getElementById(id);

const TEXT = {
  login: { title: 'Log in', intro: 'Welcome back. Log in to open your saved projects.', swap: 'New here? Sign up' },
  signup: { title: 'Sign up', intro: 'Create an account to save your projects.', swap: 'Already have an account? Log in' }
};

export class AuthDialog {
  // onUser(user) runs after a successful log in or sign up
  constructor(onUser) {
    this.dialog = $('auth');
    this.onUser = onUser;
    $('auth-close').onclick = () => this.close();
    $('auth-swap').onclick = () => this.setMode(this.mode === 'login' ? 'signup' : 'login');
    $('auth-peek').onclick = () => {
      const show = $('auth-password').type === 'password';
      $('auth-password').type = show ? 'text' : 'password';
      $('auth-peek').textContent = show ? 'Hide' : 'Show';
      $('auth-peek').setAttribute('aria-pressed', show);
    };
    this.dialog.onclick = e => { if (e.target === this.dialog) this.close(); };    // clicked outside the box
    this.dialog.oncancel = e => { e.preventDefault(); this.close(); };             // Escape key
    $('auth-form').onsubmit = e => { e.preventDefault(); this.submit(); };
    $('auth-practice').hidden = account.connected;
  }
  open(mode = 'login') {
    this.setMode(mode);
    this.dialog.classList.remove('closing');
    this.dialog.showModal();
    $('auth-email').focus();
  }
  close() {
    if (this.busy || !this.dialog.open) return;
    const finish = () => { this.dialog.classList.remove('closing'); this.dialog.close(); $('auth-form').reset(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    this.dialog.classList.add('closing');
    setTimeout(finish, 180);           // as long as the closing animation in auth.css
  }
  setMode(mode) {
    this.mode = mode;
    $('auth-title').textContent = $('auth-submit').textContent = TEXT[mode].title;
    $('auth-intro').textContent = TEXT[mode].intro;
    $('auth-swap').textContent = TEXT[mode].swap;
    $('username-row').classList.toggle('open', mode === 'signup');
    $('auth-username').disabled = mode === 'login';
    $('auth-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    this.say('');
  }
  say(text, isError = false) {
    $('auth-message').textContent = text;
    $('auth-message').classList.toggle('error', isError);
    if (isError) replay($('auth-box'), 'shake');
  }
  async submit() {
    if (this.busy) return;
    const username = $('auth-username').value.trim(), email = $('auth-email').value.trim().toLowerCase();
    const password = $('auth-password').value;
    if (this.mode === 'signup' && !username) return this.say('Enter a username.', true);
    this.busy = $('auth-submit').disabled = true;
    $('auth-submit').classList.add('busy');
    let user = null;
    try {
      user = this.mode === 'signup' ? await account.signUp({ username, email, password })
        : await account.logIn({ email, password });
      if (user) await this.onUser(user);
      else {
        this.setMode('login');
        this.say('Almost done. Check your email to confirm your account, then log in.');
      }
    } catch (error) {
      user = null;
      this.say(error.message, true);
    }
    this.busy = $('auth-submit').disabled = false;
    $('auth-submit').classList.remove('busy');
    if (user) this.close();
  }
}
