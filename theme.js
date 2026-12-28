// Resolve the theme before the stylesheet loads, including on a hard refresh.
(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const key = root.hasAttribute('data-browser-demo') ? 'chedboard.demo.appearance' : 'chedboard.appearance';
  const modes = ['dark', 'light', 'system'];

  function apply(mode) {
    const selection = modes.includes(mode) ? mode : 'dark';
    const dark = selection === 'system' ? system.matches : selection === 'dark';
    root.dataset.appearance = selection;
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#111213' : '#f8f9fc';
    document.dispatchEvent(new Event('themechange'));
  }

  window.setAppearance = mode => {
    if (!modes.includes(mode)) return;
    apply(mode);
    try { localStorage.setItem(key, mode); } catch {}
  };
  system.addEventListener('change', () => {
    if (root.dataset.appearance === 'system') apply('system');
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
  let saved;
  try { saved=localStorage.getItem(key); } catch {}
  apply(saved);
})();
