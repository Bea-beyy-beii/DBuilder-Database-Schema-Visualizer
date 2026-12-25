// A side panel that slides over the workspace, so nothing under it moves
export class SlidingPanel {
  constructor(panel, showButton, workspace) {
    Object.assign(this, { panel, showButton, workspace });
    this.hideButton = panel.querySelector('[data-hide]');
    this.hideButton.onclick = () => { this.toggle(false); showButton.focus(); };
    showButton.onclick = () => { this.toggle(true); this.hideButton.focus(); };
    let saved = null;
    try { saved = localStorage.getItem('sidebar'); } catch {}
    this.toggle(saved ? saved === 'open' : window.innerWidth > 900, false);
  }
  toggle(open, remember = true) {
    this.panel.classList.toggle('closed', !open);
    this.showButton.classList.toggle('hidden', open);
    this.workspace.covered = open ? this.panel.offsetWidth : 0;
    if (remember) try { localStorage.setItem('sidebar', open ? 'open' : 'closed'); } catch {}
  }
}
