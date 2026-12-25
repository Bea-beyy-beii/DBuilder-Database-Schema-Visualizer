// A side panel that slides over the workspace. Used for the left sidebar and the right tools panel.
export class SlidingPanel {
  // side is 'left' or 'right'. The workspace is told how much of it the panel covers.
  constructor(panel, showButton, side, workspace) {
    Object.assign(this, { panel, showButton, side, workspace });
    this.hideButton = panel.querySelector('[data-hide]');
    this.hideButton.onclick = () => { this.toggle(false); showButton.focus(); };
    showButton.onclick = () => { this.toggle(true); this.hideButton.focus(); };
    let saved = null;
    try { saved = localStorage.getItem('panel-' + side); } catch {}
    this.toggle(saved ? saved === 'open' : window.innerWidth > 900, false);
  }
  toggle(open, remember = true) {
    this.panel.classList.toggle('closed', !open);
    this.showButton.classList.toggle('hidden', open);
    this.workspace.covered[this.side] = open ? this.panel.offsetWidth : 0;
    if (remember) try { localStorage.setItem('panel-' + this.side, open ? 'open' : 'closed'); } catch {}
  }
}
