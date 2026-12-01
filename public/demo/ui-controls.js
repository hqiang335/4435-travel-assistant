export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  unlock: 'M7 10V7a5 5 0 0 1 9.7-1.7M5 10h14v11H5zM12 14v3',
  stay: 'M3 19V7m18 12V9a2 2 0 0 0-2-2h-7v6M3 13h18M3 17h18M5 9h4v3H5z',
  meal: 'M5 3v6a3 3 0 0 0 6 0V3M8 3v18m12 0V3c-4 1-5 5-5 10h5',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  sparkle: 'M12 3c1 5.5 3.5 8 9 9-5.5 1-8 3.5-9 9-1-5.5-3.5-8-9-9 5.5-1 8-3.5 9-9Z',
  arrow: 'M7 17 17 7M7 7h10v10', chevron: 'm9 5 7 7-7 7', down: 'm6 9 6 6 6-6',
  list: 'M8 5h12M8 12h12M8 19h12M3 5h.01M3 12h.01M3 19h.01',
  map: 'm9 18-6 3V6l6-3 6 3 6-3v15l-6 3-6-3ZM9 3v15m6-12v15',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  wallet: 'M3 7h18v14H3V7Zm0 0V4l15-2v5m-3 7h6M17 14h.01',
  clock: 'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'm6 6 12 12M6 18 18 6',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0', check: 'm5 12 4 4L19 6',
  lock: 'M6 10h12v11H6V10Zm3 0V6a3 3 0 0 1 6 0v4',
  undo: 'M3 9h11a6 6 0 0 1 0 12h-2M3 9l5-5M3 9l5 5', redo: 'M21 9H10a6 6 0 0 0 0 12h2M21 9l-5-5M21 9l-5 5',
  edit: 'm15 4 5 5-11 11H4v-5L15 4Z', overview: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  locate: 'M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0M12 12h.01',
  walk: 'M13 3h.01M8 22l3-9 3 3v6m-9-9 4-5h4l4 6h4M11 8l-1 6',
  bike: 'M9 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Zm13 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5.5 16l4-7 4 7h-8l10-7M7.5 7h3m4-3h2l2 12',
  bus: 'M5 16h14V5H5v11Zm0 0v4m14-4v4M5 10h14M8 14h.01M16 14h.01',
  car: 'm5 7 2-4h10l2 4M3 7h18v11H3V7Zm2 11v3m14-3v3M6 14h.01M18 14h.01',
  up: 'm6 15 6-6 6 6', info: 'M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  refresh: 'M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
};
export function icon(name) {
  const content = name === 'more' ? '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>' : `<path d="${paths[name] || paths.info}"/>`;
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;
}
export function button(action, label, content, cls = '', id = '', extra = '') {
  return `<button type="button" data-action="${action}" aria-label="${esc(label)}" class="${cls}"${id ? ` data-id="${esc(id)}"` : ''} ${extra}>${content}</button>`;
}
