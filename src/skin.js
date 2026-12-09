/* Looks: "Forge" (default) and its faction palettes, or "Classic". The pick is remembered on this PC.
 * The Forge looks are dark-only; with the Light theme (or System on a light Windows) the Classic look shows.
 */
(function () {
  'use strict';
  const KEY = 'ledger-skin';
  const SKINS = [['forge', 'Forge'], ['caldari', 'Caldari'], ['gallente', 'Gallente'], ['minmatar', 'Minmatar'], ['amarr', 'Amarr'], ['classic', 'Classic']];
  // the scene art behind each tab
  const SCENE = { mvb: 'opportunities', shop: 'procurement', rx: 'materials', steps: 'quote', tree: 'reprocessing', fits: 'hangar',
    picks: 'market', make: 'research', fac: 'overview', sync: 'cache' };
  const root = document.documentElement;
  const get = () => { try { return localStorage.getItem(KEY) || 'forge'; } catch (e) { return 'forge'; } };
  const darkQ = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;

  function apply() {
    const s = get(), t = root.getAttribute('data-theme');
    const dark = t === 'dark' || (!t && (!darkQ || darkQ.matches));
    root.setAttribute('data-skin', s);
    root.classList.toggle('skin-on', s !== 'classic' && dark);
    const sel = document.getElementById('desk-skin'); if (sel && sel.value !== s) sel.value = s;
  }
  function scene() {
    const b = document.querySelector('[data-act="tab"][aria-selected="true"]');
    const v = (b && SCENE[b.dataset.k]) || 'overview';
    if (root.getAttribute('data-scene') !== v) root.setAttribute('data-scene', v);
  }

  function addPicker() {
    const bar = document.getElementById('desk-bar');
    if (!bar) return false;
    if (document.getElementById('desk-skin')) return true;
    const sel = document.createElement('select');
    sel.id = 'desk-skin'; sel.title = 'The app’s look. The Forge looks show with the Dark theme.';
    sel.innerHTML = SKINS.map(([k, l]) => `<option value="${k}">${l} look</option>`).join('');
    sel.style.cssText = 'font:inherit;padding:2px 6px;border-radius:4px;border:1px solid var(--line,#25313c);background:transparent;color:inherit;cursor:pointer';
    sel.addEventListener('change', () => { try { localStorage.setItem(KEY, sel.value); } catch (e) { /* private window */ } apply(); });
    const theme = bar.querySelector('[data-d="theme"]');
    bar.insertBefore(sel, theme || null);
    sel.value = get();
    return true;
  }

  apply(); scene();
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (darkQ && darkQ.addEventListener) darkQ.addEventListener('change', apply);
  const boot = () => {
    const t = setInterval(() => { if (addPicker()) clearInterval(t); }, 400);
    const app = document.getElementById('app');
    if (app) new MutationObserver(scene).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
    scene();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.ledgerSkin = { apply, skins: SKINS.map((s) => s[0]) };
})();
