// Small helpers for building interface pieces
const ICONS = {
  note: '<path d="M6 3h8l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M8 7h3M8 11h7M8 15h7"/>',
  code: '<path d="M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  back: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
}

export function element(tag, className = '', text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

// Marks one button of a .segments group as active and slides the highlight to it
export function selectSegment(group, button) {
  const buttons = [...group.querySelectorAll('button')];
  buttons.forEach(b => {
    b.classList.toggle('active', b === button);
    b.setAttribute('aria-pressed', b === button);
  });
  group.style.setProperty('--count', buttons.length);
  group.style.setProperty('--index', buttons.indexOf(button));
  group.classList.add('ready');
}

// Restarts a CSS animation that is triggered by a class
export function replay(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}
