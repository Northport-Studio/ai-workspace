/* Pane behaviour - no dependencies, no network. Everything is driven by data attributes; see README.md.
   Exposes window.Pane = { toast, openDialog, closeDialog, openMenu, closeMenus, icon, startEdit }. */
(function () {
  'use strict';
  var d = document, root = d.documentElement;
  var script = d.currentScript;
  var SPRITE = script && script.src ? script.src.replace(/web\/pane\.js(\?.*)?$/, 'assets/icons/icons.svg') : 'assets/icons/icons.svg';
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  function icon(name, cls) { return '<svg class="p-i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="' + SPRITE + '#i-' + name + '"/></svg>'; }
  function text(el) {
    if (!el) return '';
    if (el.dataset && el.dataset.label) return el.dataset.label;
    var l = el.querySelector('.p-mi-label, .p-row-title, .p-chip-title'); if (l) return l.textContent.trim();
    var c = el.cloneNode(true); $$('.p-shortcut, .p-mi-meta, .p-kbd, .p-sub-caret', c).forEach(function (n) { n.remove(); });
    return c.textContent.replace(/\s+/g, ' ').trim();
  }
  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }

  /* ---------------- positioning (menus, previews, tooltips) ---------------- */
  function place(el, rect, side, gap) {
    gap = gap == null ? 4 : gap;
    var vw = root.clientWidth, vh = root.clientHeight;
    el.style.left = '0px'; el.style.top = '0px';
    var w = el.offsetWidth, h = el.offsetHeight, x, y;
    if (side === 'right') {
      x = rect.right + gap; y = rect.top - 4;
      if (x + w > vw - 4) x = rect.left - w - gap;
      if (y + h > vh - 4) y = Math.max(4, vh - h - 4);
    } else if (side === 'point') {
      x = rect.left; y = rect.top;
      if (x + w > vw - 4) x = Math.max(4, x - w);
      if (y + h > vh - 4) y = Math.max(4, y - h);
    } else if (side === 'above-center' || side === 'below-center') {
      x = rect.left + rect.width / 2 - w / 2;
      y = side === 'above-center' ? rect.top - h - gap : rect.bottom + gap;
      if (y + h > vh - 4) y = rect.top - h - gap;
      if (y < 4) y = rect.bottom + gap;
    } else { // below, left aligned; flips above / right-aligned at the edges
      x = rect.left; y = rect.bottom + gap;
      if (el.dataset.align === 'end') x = rect.right - w;
      if (y + h > vh - 4 && rect.top - h - gap > 4) y = rect.top - h - gap;
    }
    x = Math.min(Math.max(4, x), vw - w - 4);
    el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(y) + 'px';
  }

  /* ---------------- menus ---------------- */
  var openMenus = [];
  function triggerFor(id) {
    var s = '[data-menu="' + id + '"], [data-submenu="' + id + '"], [data-combo="' + id + '"]';
    return $$(s).filter(function (t) { return t.hasAttribute('data-anchor'); })[0] || $(s);   // data-anchor picks which trigger a forced-open menu hangs from
  }
  function items(menu) { return $$('.p-mi', menu).filter(function (i) { return i.closest('.p-menu') === menu && i.getAttribute('aria-disabled') !== 'true' && visible(i); }); }
  function openMenu(menu, trigger, opts) {
    opts = opts || {};
    if (typeof menu === 'string') menu = d.getElementById(menu);
    if (!menu) return;
    var parentMenu = trigger && trigger.closest('.p-menu');
    if (!opts.keep) {
      if (parentMenu) openMenus.filter(function (m) { return m._parent === parentMenu && m !== menu; }).forEach(closeMenu);
      else openMenus.filter(function (m) { return m !== menu; }).forEach(closeMenu);
    }
    menu._parent = parentMenu || null; menu._trigger = trigger || null;
    menu.classList.add('is-open');
    if (openMenus.indexOf(menu) < 0) openMenus.push(menu);
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    reposition(menu, opts.point);
    if (opts.focus) { var f = items(menu)[0]; if (f) f.focus({ preventScroll: true }); }
  }
  function reposition(menu, point) {
    var t = menu._trigger;
    if (point) { menu._point = point; }
    if (menu._point) return place(menu, { left: menu._point[0], top: menu._point[1], right: menu._point[0], bottom: menu._point[1] }, 'point');
    if (!t) return;
    var anchor = t.closest('.p-split') && !t.closest('.p-menu') ? t.closest('.p-split') : (t.matches('input') ? (t.closest('.p-input') || t) : t);
    if (menu._parent) place(menu, t.getBoundingClientRect(), 'right', 2);
    else { if (anchor !== t && !menu.dataset.align) menu.dataset.align = 'start'; place(menu, anchor.getBoundingClientRect(), 'below', 4); }
  }
  function closeMenu(menu) {
    openMenus.filter(function (m) { return m._parent === menu; }).forEach(closeMenu);
    menu.classList.remove('is-open');
    if (menu._trigger) menu._trigger.setAttribute('aria-expanded', 'false');
    $$('.p-mi.is-hover', menu).forEach(function (i) { i.classList.remove('is-hover'); });
    openMenus = openMenus.filter(function (m) { return m !== menu; });
  }
  function closeMenus() { openMenus.slice().forEach(closeMenu); }
  function activate(item) {
    var menu = item.closest('.p-menu');
    var role = item.getAttribute('role');
    if (item.dataset.submenu) { openMenu(item.dataset.submenu, item, { focus: true }); return; }
    if (role === 'menuitemcheckbox') item.setAttribute('aria-checked', item.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    if (role === 'menuitemradio') {
      var g = item.dataset.group;
      $$('.p-mi[role="menuitemradio"]', menu).filter(function (i) { return i.closest('.p-menu') === menu && (i.dataset.group || '') === (g || ''); })
        .forEach(function (i) { i.setAttribute('aria-checked', i === item ? 'true' : 'false'); });
      var top = menu; while (top._parent) top = top._parent;
      var trig = top._trigger;
      if (trig && trig.classList.contains('p-select')) { var v = $('.p-select-value', trig); if (v) v.textContent = text(item); }
    }
    if (item.dataset.loc) setLocation(item);
    var topTrig = (function () { var m = menu; while (m && m._parent) m = m._parent; return m && m._trigger; })();
    if (topTrig && topTrig.matches('input[data-combo]')) { topTrig.value = text(item); }
    if (item.dataset.keepOpen == null) { closeMenus(); if (topTrig && topTrig.focus && !topTrig.matches('.p-mbtn')) topTrig.focus({ preventScroll: true }); }
    runActions(item);
  }
  function runActions(el) {
    if (el.dataset.dialog) openDialog(el.dataset.dialog);
    if (el.dataset.toast) toast({ kind: el.dataset.toastKind || 'success', text: el.dataset.toast, action: el.dataset.toastAction, undo: el.dataset.toastUndo });
    if (el.dataset.push) { var p = el.closest('.p-push'); if (p) p.classList.add('show-detail'); }
    if (el.hasAttribute('data-pop')) { var q = el.closest('.p-push'); if (q) q.classList.remove('show-detail'); }
    if (el.dataset.sheet) openSheet(el.dataset.sheet);
  }

  /* run location: items with data-loc="local|remote|web" data-label="Remote - box-eu-2" data-icon="server" */
  function setLocation(item) {
    var loc = item.dataset.loc, label = item.dataset.label || text(item), ic = item.dataset.icon;
    var changed = false;
    $$('.p-runloc').forEach(function (r) {
      if (r.dataset.loc !== loc || ($('.p-runloc-label', r) || {}).textContent !== label) changed = true;
      r.dataset.loc = loc;
      var l = $('.p-runloc-label', r); if (l) l.textContent = label;
      var u = $('.p-i use', r); if (u && ic) u.setAttribute('href', SPRITE + '#i-' + ic);
    });
    $$('.p-mi[data-loc][role="menuitemradio"]').forEach(function (i) { i.setAttribute('aria-checked', i.dataset.loc === loc && (i.dataset.label || text(i)) === label ? 'true' : 'false'); });
    if (changed && !item.dataset.toast) toast({ kind: 'info', icon: ic || 'server', text: 'Runs now on <b>' + label + '</b>' });
  }

  /* ---------------- dialogs + sheets ---------------- */
  var lastFocus = null;
  function openDialog(id, quiet) {
    var s = typeof id === 'string' ? d.getElementById(id) : id; if (!s) return;
    closeMenus();
    lastFocus = d.activeElement;
    s.classList.add('is-open');
    if (!quiet) { var f = $('[autofocus]', s) || $('.p-dialog-foot .p-btn', s) || $('input, button', s); if (f) setTimeout(function () { f.focus({ preventScroll: true }); }, 0); }
  }
  function closeDialog(s) {
    if (typeof s === 'string') s = d.getElementById(s);
    if (!s) return; s.classList.remove('is-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function openSheet(id) {
    var s = d.getElementById(id); if (!s) return;
    s.classList.add('is-open'); var sc = s.previousElementSibling;
    if (sc && sc.classList.contains('p-sheet-scrim')) sc.classList.add('is-open');
  }
  function closeSheet(s) {
    s.classList.remove('is-open'); var sc = s.previousElementSibling;
    if (sc && sc.classList.contains('p-sheet-scrim')) sc.classList.remove('is-open');
  }

  /* ---------------- toasts ---------------- */
  var KIND_ICON = { info: 'info', success: 'circle-check', warning: 'triangle-alert', danger: 'octagon-alert', delete: 'trash-2', neutral: 'info' };
  function toast(o) {
    if (typeof o === 'string') o = { text: o };
    var box = $('.p-toasts:not(.static)');
    if (!box) { box = d.createElement('div'); box.className = 'p-toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); d.body.appendChild(box); }
    var kind = o.kind || 'neutral', t = d.createElement('div');
    t.className = 'p-toast ' + (kind === 'delete' ? 'danger' : kind);
    t.innerHTML = icon(o.icon || KIND_ICON[kind] || 'info') + '<div class="p-toast-text">' + o.text + '</div>' +
      (o.action ? '<button class="p-toast-action">' + o.action + '</button>' : '') +
      '<button class="p-toast-close" aria-label="Dismiss">' + icon('x') + '</button>';
    box.appendChild(t);
    var timer, kill = function () { clearTimeout(timer); t.classList.add('is-leaving'); setTimeout(function () { t.remove(); }, 150); };
    timer = setTimeout(kill, o.timeout || 6000);
    t.addEventListener('mouseenter', function () { clearTimeout(timer); });
    t.addEventListener('mouseleave', function () { timer = setTimeout(kill, 2500); });
    $('.p-toast-close', t).onclick = kill;
    var a = $('.p-toast-action', t);
    if (a) a.onclick = function () { kill(); if (o.onAction) o.onAction(); else if (o.undo) toast({ kind: 'info', icon: 'undo-2', text: o.undo }); };
    return t;
  }

  /* ---------------- tooltips ---------------- */
  var tipEl = null, tipTimer = null;
  function showTip(el, stat) {
    var t = stat ? d.createElement('div') : (tipEl || (tipEl = d.body.appendChild(d.createElement('div'))));
    t.className = 'p-tooltip'; t.setAttribute('role', 'tooltip');
    t.innerHTML = el.dataset.tip + (el.dataset.tipKbd ? '<span class="p-shortcut">' + el.dataset.tipKbd + '</span>' : '');
    if (stat) d.body.appendChild(t);
    t.style.display = 'block';
    place(t, el.getBoundingClientRect(), el.dataset.tipSide === 'above' ? 'above-center' : 'below-center', 6);
    return t;
  }
  function hideTip() { clearTimeout(tipTimer); if (tipEl) tipEl.style.display = 'none'; }

  /* ---------------- previews ---------------- */
  var prevTimer = null, prevClose = null, openPreview = null;
  function showPreview(trigger, card) {
    if (openPreview && openPreview !== card) openPreview.classList.remove('is-open');
    card.classList.add('is-open'); openPreview = card; card._trigger = trigger;
    place(card, trigger.getBoundingClientRect(), 'below', 6);
  }
  function hidePreview() { if (openPreview) { openPreview.classList.remove('is-open'); openPreview = null; } }

  /* ---------------- inline edit ---------------- */
  function startEdit(el, opts) {
    if (el.classList.contains('is-editing')) return;
    el._orig = el.textContent;
    el.classList.add('is-editing');
    try { el.contentEditable = 'plaintext-only'; } catch (e) { el.contentEditable = 'true'; }
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.focus({ preventScroll: true });
    var r = d.createRange(), node = el.firstChild || el;
    var sel = opts && opts.selectBase && /\.[a-z0-9]+$/i.test(el._orig) ? el._orig.lastIndexOf('.') : el._orig.length;
    if (node.nodeType === 3) { r.setStart(node, 0); r.setEnd(node, Math.min(sel, node.length)); } else r.selectNodeContents(el);
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function endEdit(el, commit) {
    if (!el.classList.contains('is-editing')) return;
    el.classList.remove('is-editing'); el.removeAttribute('contenteditable');
    var v = el.textContent.replace(/\s+/g, ' ').trim();
    if (!commit || !v) el.textContent = el._orig; else { el.textContent = v; if (v !== el._orig) el.dispatchEvent(new CustomEvent('pane:edit', { bubbles: true, detail: { value: v, previous: el._orig } })); }
    window.getSelection().removeAllRanges();
    var scope = el.closest('[data-selectable]'); if (scope) scope.focus({ preventScroll: true });
  }

  /* ---------------- selection (lists, tables, trees) ---------------- */
  function selItems(scope) {
    return $$('.p-row, tbody tr', scope).filter(function (r) { return r.closest('[data-selectable]') === scope && !r.classList.contains('p-group-head') && !r.classList.contains('is-disabled') && visible(r); });
  }
  function setSel(scope, rows, anchor) {
    var all = $$('.p-row, tbody tr', scope).filter(function (r) { return r.closest('[data-selectable]') === scope; });
    all.forEach(function (r) {
      var on = rows.indexOf(r) >= 0; r.classList.toggle('is-selected', on); r.setAttribute('aria-selected', on ? 'true' : 'false');
      var cb = $('.p-check input', r); if (cb) cb.checked = on;
    });
    if (anchor !== undefined) scope._anchor = anchor;
    syncScope(scope);
  }
  function syncScope(scope) {
    var sel = selItems(scope).filter(function (r) { return r.classList.contains('is-selected'); });
    var total = selItems(scope).length;
    var head = $('[data-select-all]', scope) || $('thead .p-check input', scope);
    if (head) { head.checked = sel.length > 0 && sel.length === total; head.indeterminate = sel.length > 0 && sel.length < total; }
    var bar = scope.dataset.bulk && d.getElementById(scope.dataset.bulk);
    if (bar) {
      bar.hidden = sel.length < 2;
      $$('[data-bulk-count]', bar).forEach(function (c) { c.textContent = sel.length + ' selected'; });
    }
    var cnt = scope.dataset.countTarget && d.getElementById(scope.dataset.countTarget);
    if (cnt) cnt.textContent = sel.length ? sel.length + ' selected' : total + ' items';
  }
  function onRowClick(e, row, scope) {
    var list = selItems(scope), cur = list.filter(function (r) { return r.classList.contains('is-selected'); });
    var viaCheck = e.target.closest('.p-check');
    if (row.getAttribute('aria-expanded') != null && e.target.closest('.p-tw')) { toggleTree(row); return; }
    if (viaCheck) { // checkbox = toggle membership
      e.preventDefault();
      var next = cur.indexOf(row) >= 0 ? cur.filter(function (r) { return r !== row; }) : cur.concat(row);
      setSel(scope, next, row); return;
    }
    if (e.shiftKey && scope._anchor && list.indexOf(scope._anchor) >= 0) {
      var a = list.indexOf(scope._anchor), b = list.indexOf(row);
      setSel(scope, list.slice(Math.min(a, b), Math.max(a, b) + 1)); return;
    }
    if (e.metaKey || e.ctrlKey) { setSel(scope, cur.indexOf(row) >= 0 ? cur.filter(function (r) { return r !== row; }) : cur.concat(row), row); return; }
    var ed = e.target.closest('[data-inline-edit]');
    if (ed && cur.length === 1 && cur[0] === row && e.detail === 1) { setTimeout(function () { startEdit(ed, { selectBase: true }); }, 0); return; }
    setSel(scope, [row], row);
  }
  function toggleTree(row) { row.setAttribute('aria-expanded', row.getAttribute('aria-expanded') === 'true' ? 'false' : 'true'); }
  function onScopeKey(e, scope) {
    var list = selItems(scope); if (!list.length) return;
    var cur = list.filter(function (r) { return r.classList.contains('is-selected'); });
    var focusRow = scope._cursor && list.indexOf(scope._cursor) >= 0 ? scope._cursor : (cur[cur.length - 1] || null);
    var i = focusRow ? list.indexOf(focusRow) : -1, k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      var n = list[Math.max(0, Math.min(list.length - 1, i + (k === 'ArrowDown' ? 1 : -1)))] || list[0];
      scope._cursor = n;
      if (e.shiftKey && scope._anchor) { var a = list.indexOf(scope._anchor), b = list.indexOf(n); setSel(scope, list.slice(Math.min(a, b), Math.max(a, b) + 1)); }
      else setSel(scope, [n], n);
      n.scrollIntoView({ block: 'nearest' });
    } else if ((k === 'ArrowRight' || k === 'ArrowLeft') && focusRow && focusRow.getAttribute('aria-expanded') != null) {
      e.preventDefault(); focusRow.setAttribute('aria-expanded', k === 'ArrowRight' ? 'true' : 'false');
    } else if (k === 'a' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setSel(scope, list);
    } else if (k === 'Escape') { setSel(scope, []);
    } else if ((k === 'Enter' || k === 'F2') && cur.length === 1) {
      var ed = $('[data-inline-edit]', cur[0]); if (ed) { e.preventDefault(); startEdit(ed, { selectBase: true }); }
    } else if (k === ' ' && focusRow) { e.preventDefault(); setSel(scope, cur.indexOf(focusRow) >= 0 ? cur.filter(function (r) { return r !== focusRow; }) : cur.concat(focusRow)); }
  }
  function sortTable(th) {
    var table = th.closest('table'), idx = Array.prototype.indexOf.call(th.parentNode.children, th);
    var dir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
    $$('th[aria-sort]', table).forEach(function (h) { h.removeAttribute('aria-sort'); });
    th.setAttribute('aria-sort', dir);
    var tb = table.tBodies[0], rows = Array.prototype.slice.call(tb.rows);
    var val = function (r) {
      var c = r.cells[idx]; if (!c) return '';
      var v = c.dataset.v != null ? c.dataset.v : c.textContent.trim();
      var m = v.match(/^(-?[\d.,]+)\s*(B|KB|MB|GB|ms|s|%|pt)?$/i);
      if (m) { var mult = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, ms: 1, s: 1e3 }[(m[2] || '').toLowerCase()] || 1; return parseFloat(m[1].replace(/,/g, '')) * mult; }
      return v.toLowerCase();
    };
    rows.sort(function (a, b) { var x = val(a), y = val(b); var r = x > y ? 1 : x < y ? -1 : 0; return dir === 'ascending' ? r : -r; });
    rows.forEach(function (r) { tb.appendChild(r); });
  }

  /* ---------------- palette + combobox filtering ---------------- */
  function filterItems(container, q) {
    q = q.trim().toLowerCase(); var any = false;
    $$('.p-mi', container).forEach(function (i) { var hit = !q || text(i).toLowerCase().indexOf(q) >= 0 || (i.dataset.keywords || '').indexOf(q) >= 0; i.hidden = !hit; if (hit) any = true; });
    $$('.p-mhead', container).forEach(function (h) { var n = h.nextElementSibling, show = false; while (n && !n.classList.contains('p-mhead')) { if (n.classList.contains('p-mi') && !n.hidden) show = true; n = n.nextElementSibling; } h.hidden = !show; });
    $$('.p-msep', container).forEach(function (s) { s.hidden = !!q; });
    var empty = $('.p-palette-empty', container.closest('.p-palette') || container); if (empty) empty.hidden = any;
    return any;
  }
  function paletteMove(p, dir) {
    var list = $$('.p-palette-list .p-mi', p).filter(function (i) { return !i.hidden; });
    var cur = list.findIndex(function (i) { return i.classList.contains('is-active'); });
    list.forEach(function (i) { i.classList.remove('is-active'); });
    var n = list[dir === 0 ? 0 : Math.max(0, Math.min(list.length - 1, cur + dir))]; if (n) { n.classList.add('is-active'); n.scrollIntoView({ block: 'nearest' }); }
    return n;
  }

  /* ---------------- drag and drop ---------------- */
  var dragSrc = null;
  function objLabel(el) { return el.dataset.objLabel || text($('.p-chip-id', el)) || text(el); }
  function ensureHint(t) {
    if ($(':scope > .p-drop-hint', t)) return;
    var h = d.createElement('span'); h.className = 'p-drop-hint';
    h.innerHTML = icon(t.dataset.dropIcon || 'link') + (t.dataset.dropHint || ((t.dataset.dropVerb === 'Attached' ? 'Attach to ' : 'Link to ') + t.dataset.drop));
    t.appendChild(h);
  }

  /* ---------------- events ---------------- */
  d.addEventListener('click', function (e) {
    var t = e.target;
    var stc = t.closest('.p-toasts.static .p-toast-close, .p-toasts.static .p-toast-action'); if (stc) { var st = stc.closest('.p-toast'); st.classList.add('is-leaving'); setTimeout(function () { st.remove(); }, 150); if (stc.classList.contains('p-toast-action') && stc.dataset.undo) toast({ kind: 'info', icon: 'undo-2', text: stc.dataset.undo }); return; }
    var mi = t.closest('.p-mi');
    if (mi && mi.closest('.p-menu')) { e.preventDefault(); activate(mi); return; }
    if (mi && mi.closest('.p-sheet')) { var sh = mi.closest('.p-sheet'); closeSheet(sh); runActions(mi); return; }
    if (mi && mi.closest('.p-palette')) { var pal = mi.closest('.p-palette'); toast({ kind: 'info', icon: 'corner-down-left', text: 'Opened <b>' + text(mi) + '</b>' }); var sc = pal.closest('.p-scrim'); if (sc && !sc.hasAttribute('data-static')) closeDialog(sc); return; }
    var trig = t.closest('[data-menu]');
    if (trig && !t.closest('.p-menu')) {
      if (trig.matches('input')) return;
      var m = d.getElementById(trig.dataset.menu);
      if (m && m.classList.contains('is-open') && m._trigger === trig) closeMenu(m); else openMenu(m, trig);
      return;
    }
    if (!t.closest('.p-menu')) closeMenus();
    var close = t.closest('[data-close]');
    if (close) { var s = close.closest('.p-scrim'); if (s) closeDialog(s); var shx = close.closest('.p-sheet'); if (shx) closeSheet(shx); }
    if (t.classList.contains('p-scrim') && !t.hasAttribute('data-static')) closeDialog(t);
    if (t.classList.contains('p-sheet-scrim')) { var sn = t.nextElementSibling; if (sn) closeSheet(sn); }
    var act = t.closest('[data-dialog], [data-toast], [data-push], [data-pop], [data-sheet]');
    if (act && !act.closest('.p-menu')) runActions(act);
    var tg = t.closest('[data-theme-toggle]');
    if (tg) root.setAttribute('data-theme', root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    var seg = t.closest('.p-seg > button');
    if (seg) $$(':scope > button', seg.parentNode).forEach(function (b) { b.setAttribute('aria-pressed', b === seg ? 'true' : 'false'); b.classList.remove('on'); });
    var grp = t.closest('.p-btngroup[data-exclusive] > .p-btn');
    if (grp) $$(':scope > .p-btn', grp.parentNode).forEach(function (b) { b.setAttribute('aria-pressed', b === grp ? 'true' : 'false'); });
    var tog = t.closest('[data-toggle]');
    if (tog) tog.setAttribute('aria-pressed', tog.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
    var tab = t.closest('.p-tab, .p-doctab');
    if (tab && !t.closest('.p-ib')) {
      var tabs = $$(':scope > .p-tab, :scope > .p-doctab', tab.parentNode);
      tabs.forEach(function (x) { x.setAttribute('aria-selected', x === tab ? 'true' : 'false'); x.classList.remove('on'); var p = x.getAttribute('aria-controls'); if (p && d.getElementById(p)) d.getElementById(p).hidden = x !== tab; });
    }
    var th = t.closest('th[data-sort]'); if (th && !t.closest('.p-check')) sortTable(th);
    var nav = t.closest('.p-nav-item, .p-rail-btn, .p-tabbar-item');
    if (nav && !nav.hasAttribute('data-no-current')) {
      var group = nav.closest('.p-nav, .p-sidebar, .p-rail, .p-tabbar') || nav.parentNode;
      var cls = nav.classList.contains('p-nav-item') ? '.p-nav-item' : nav.classList.contains('p-rail-btn') ? '.p-rail-btn' : '.p-tabbar-item';
      $$(cls, group).forEach(function (n) { n.removeAttribute('aria-current'); n.classList.remove('is-current'); });
      nav.setAttribute('aria-current', 'page'); if (nav.tagName === 'A' && nav.getAttribute('href') === '#') e.preventDefault();
    }
    var tw = t.closest('.p-tw'); if (tw) { var tr = tw.closest('[aria-expanded]'); if (tr && !tr.closest('[data-selectable]')) toggleTree(tr); }
    var scope = t.closest('[data-selectable]');
    if (scope) {
      var row = t.closest('.p-row, tbody tr');
      if (row && row.closest('[data-selectable]') === scope && !t.closest('.p-inline.is-editing, .p-row-actions, a[href]:not([href="#"]), .p-ib, .p-btn')) onRowClick(e, row, scope);
      if (t.closest('[data-select-all], thead .p-check')) { e.preventDefault(); var all = selItems(scope); var none = all.every(function (r) { return r.classList.contains('is-selected'); }); setSel(scope, none ? [] : all); }
    }
    var ie = t.closest('[data-inline-edit]');
    if (ie && !ie.closest('[data-selectable]')) startEdit(ie);
  });
  d.addEventListener('dblclick', function (e) { var ie = e.target.closest('[data-inline-edit]'); if (ie) startEdit(ie, { selectBase: true }); });
  d.addEventListener('contextmenu', function (e) {
    var a = e.target.closest('[data-contextmenu]'); if (!a) return;
    e.preventDefault(); var m = d.getElementById(a.dataset.contextmenu);
    openMenu(m, null, { point: [e.clientX, e.clientY], focus: false }); m._trigger = null;
  });
  d.addEventListener('mousedown', function (e) {
    if (!e.target.closest('.p-menu, [data-menu]') && openMenus.length) closeMenus();
    if (!e.target.closest('.p-preview, [data-preview]')) hidePreview();
    hideTip();
    $$('.p-inline.is-editing').forEach(function (el) { if (!el.contains(e.target)) endEdit(el, true); });
  });
  d.addEventListener('mouseover', function (e) {
    var t = e.target;
    var mi = t.closest('.p-mi');
    if (mi && mi.closest('.p-menu')) {
      var menu = mi.closest('.p-menu');
      $$('.p-mi.is-hover', menu).forEach(function (i) { if (i !== mi) i.classList.remove('is-hover'); });
      if (mi.getAttribute('aria-disabled') !== 'true' && d.activeElement !== mi) mi.focus({ preventScroll: true });
      clearTimeout(menu._subTimer);
      menu._subTimer = setTimeout(function () {
        if (mi.dataset.submenu) openMenu(mi.dataset.submenu, mi);
        else openMenus.filter(function (m) { return m._parent === menu; }).forEach(closeMenu);
      }, 110);
    }
    if (mi && mi.closest('.p-palette')) { $$('.p-mi', mi.closest('.p-palette')).forEach(function (i) { i.classList.toggle('is-active', i === mi); }); }
    var mb = t.closest('.p-mbtn[data-menu]');
    if (mb && openMenus.some(function (m) { return m._trigger && m._trigger.classList.contains('p-mbtn') && m._trigger !== mb; })) openMenu(mb.dataset.menu, mb);
    var tip = t.closest('[data-tip]');
    if (tip && !tip._tipBound) { tip._tipBound = true; tip.addEventListener('mouseleave', function () { hideTip(); tip._tipBound = false; }, { once: true });
      clearTimeout(tipTimer); tipTimer = setTimeout(function () { showTip(tip); }, 450); }
    var pv = t.closest('[data-preview]');
    if (pv) { clearTimeout(prevClose); var card = d.getElementById(pv.dataset.preview);
      if (card && !(openPreview === card && card._trigger === pv)) { clearTimeout(prevTimer); prevTimer = setTimeout(function () { if (!dragSrc) showPreview(pv, card); }, 380); } }
    if (t.closest('.p-preview') && openPreview) clearTimeout(prevClose);
  });
  d.addEventListener('mouseout', function (e) {
    var from = e.target.closest('[data-preview], .p-preview'), to = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-preview], .p-preview');
    if (from && from !== to) { clearTimeout(prevTimer); if (!to) prevClose = setTimeout(function () { if (openPreview && !openPreview.hasAttribute('data-sticky')) hidePreview(); }, 220); }
  });
  d.addEventListener('focusin', function (e) {
    var tip = e.target.closest && e.target.closest('[data-tip]');
    if (tip && e.target.matches(':focus-visible')) { clearTimeout(tipTimer); tipTimer = setTimeout(function () { showTip(tip); }, 300); }
    var combo = e.target.closest && e.target.closest('input[data-combo]');
    if (combo) { openMenu(combo.dataset.combo, combo); filterItems(d.getElementById(combo.dataset.combo), ''); }
  });
  // a forced .is-focus scope gives up its focused look as soon as another scope takes real focus
  d.addEventListener('focusin', function (e) { var sc = e.target.closest && e.target.closest('[data-selectable]'); $$('[data-selectable].is-focus').forEach(function (o) { if (o !== sc) o.classList.remove('is-focus'); }); });
  d.addEventListener('focusout', function (e) { if (e.target.closest && e.target.closest('[data-tip]')) hideTip();
    var el = e.target.closest && e.target.closest('.p-inline.is-editing'); if (el) setTimeout(function () { if (d.activeElement !== el) endEdit(el, true); }, 0); });
  d.addEventListener('input', function (e) {
    var t = e.target;
    if (t.closest('.p-palette-input')) { var p = t.closest('.p-palette'); filterItems($('.p-palette-list', p), t.value); paletteMove(p, 0); }
    if (t.matches('input[data-combo]')) { var m = d.getElementById(t.dataset.combo); if (!m.classList.contains('is-open')) openMenu(m, t); filterItems(m, t.value); reposition(m); }
    if (t.matches('.p-menu-search input')) filterItems(t.closest('.p-menu'), t.value);
    if (t.matches('.p-range')) t.style.setProperty('--v', ((t.value - (t.min || 0)) / ((t.max || 100) - (t.min || 0)) * 100) + '%');
  });
  d.addEventListener('change', function (e) {
    var cb = e.target.closest('[data-selectable] .p-check input');
    if (cb) { var row = cb.closest('.p-row, tbody tr'); if (row) row.classList.toggle('is-selected', cb.checked); syncScope(cb.closest('[data-selectable]')); }
  });
  d.addEventListener('keydown', function (e) {
    var t = e.target, k = e.key;
    // inline edit
    if (t.classList && t.classList.contains('is-editing')) {
      if (k === 'Enter') { e.preventDefault(); endEdit(t, true); } else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(t, false); }
      return;
    }
    if (t.matches && t.matches('[data-inline-edit]') && (k === 'Enter' || k === 'F2') && !t.closest('[data-selectable]')) { e.preventDefault(); startEdit(t); return; }
    // palette
    var pal = t.closest && t.closest('.p-palette');
    if (pal) {
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); paletteMove(pal, k === 'ArrowDown' ? 1 : -1); return; }
      if (k === 'Enter') { var a = $('.p-mi.is-active', pal); if (a) { e.preventDefault(); a.click(); } return; }
    }
    // combobox
    if (t.matches && t.matches('input[data-combo]')) {
      var cm = d.getElementById(t.dataset.combo), its = items(cm), ci = its.findIndex(function (i) { return i.classList.contains('is-active'); });
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); if (!cm.classList.contains('is-open')) openMenu(cm, t); its.forEach(function (i) { i.classList.remove('is-active'); }); var n = its[Math.max(0, Math.min(its.length - 1, ci + (k === 'ArrowDown' ? 1 : -1)))]; if (n) n.classList.add('is-active'); return; }
      if (k === 'Enter' && ci >= 0) { e.preventDefault(); activate(its[ci]); its[ci].classList.remove('is-active'); return; }
      if (k === 'Escape') { closeMenu(cm); return; }
    }
    // menus
    var menu = t.closest && t.closest('.p-menu.is-open');
    if (menu) {
      var list = items(menu), i = list.indexOf(t.closest('.p-mi'));
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); var n2 = list[(i + (k === 'ArrowDown' ? 1 : -1) + list.length) % list.length]; if (n2) n2.focus({ preventScroll: true }); return; }
      if (k === 'Home' || k === 'End') { e.preventDefault(); list[k === 'Home' ? 0 : list.length - 1].focus(); return; }
      if (k === 'ArrowRight') { var it = t.closest('.p-mi'); if (it && it.dataset.submenu) { e.preventDefault(); openMenu(it.dataset.submenu, it, { focus: true }); }
        else if (!menu._parent && menu._trigger && menu._trigger.classList.contains('p-mbtn')) { var bs = $$('.p-mbtn[data-menu]', menu._trigger.parentNode), j = bs.indexOf(menu._trigger); var nb = bs[(j + 1) % bs.length]; openMenu(nb.dataset.menu, nb, { focus: true }); }
        return; }
      if (k === 'ArrowLeft') { if (menu._parent) { e.preventDefault(); var pi = menu._trigger; closeMenu(menu); if (pi) pi.focus({ preventScroll: true }); }
        else if (menu._trigger && menu._trigger.classList.contains('p-mbtn')) { var bs2 = $$('.p-mbtn[data-menu]', menu._trigger.parentNode), j2 = bs2.indexOf(menu._trigger); var pb = bs2[(j2 - 1 + bs2.length) % bs2.length]; openMenu(pb.dataset.menu, pb, { focus: true }); }
        return; }
      if (k === 'Enter' || k === ' ') { var it2 = t.closest('.p-mi'); if (it2) { e.preventDefault(); activate(it2); } return; }
      if (k === 'Escape' || k === 'Tab') { e.preventDefault(); var tr = menu._trigger; closeMenu(menu); if (tr && tr.focus) tr.focus({ preventScroll: true }); return; }
      if (k.length === 1) { var hit = list.filter(function (x) { return text(x).toLowerCase().indexOf(k.toLowerCase()) === 0; })[0]; if (hit) hit.focus(); return; }
    }
    // menu triggers by keyboard
    var trig = t.closest && t.closest('[data-menu]');
    if (trig && !trig.matches('input') && (k === 'ArrowDown' || k === 'Enter' || k === ' ')) { e.preventDefault(); openMenu(trig.dataset.menu, trig, { focus: true }); return; }
    if (k === 'Escape') {
      if (openMenus.length) { closeMenus(); return; }
      if (openPreview) { hidePreview(); return; }
      var sc = $$('.p-scrim.is-open').pop(); if (sc && !sc.hasAttribute('data-static')) { closeDialog(sc); return; }
      var sh = $('.p-sheet.is-open'); if (sh) { closeSheet(sh); return; }
    }
    if ((k === 'k' || k === 'K') && (e.metaKey || e.ctrlKey)) { var pd = $('[data-palette-dialog]'); if (pd) { e.preventDefault(); openDialog(pd); var inp = $('input', pd); if (inp) { inp.value = ''; filterItems($('.p-palette-list', pd), ''); paletteMove(pd, 0); setTimeout(function () { inp.focus(); }, 0); } } }
    var scope = t.closest && t.closest('[data-selectable]');
    if (scope && !t.matches('input, textarea, [contenteditable]')) onScopeKey(e, scope);
  });

  // drag and drop
  d.addEventListener('dragstart', function (e) {
    var src = e.target.closest && e.target.closest('[draggable="true"]'); if (!src) return;
    dragSrc = src; hidePreview(); hideTip();
    var label = objLabel(src);
    try { e.dataTransfer.setData('text/plain', label); e.dataTransfer.effectAllowed = 'copyLink'; } catch (x) {}
    setTimeout(function () { src.classList.add('is-dragging'); $$('[data-drop]').forEach(function (t) { if (!t.contains(src)) t.classList.add('is-armed'); }); }, 0);
  });
  d.addEventListener('dragover', function (e) {
    if (!dragSrc) return; var t = e.target.closest && e.target.closest('[data-drop]'); if (!t || t.contains(dragSrc)) return;
    e.preventDefault(); try { e.dataTransfer.dropEffect = 'link'; } catch (x) {}
    if (!t.classList.contains('is-over')) { $$('.p-drop.is-over, [data-drop].is-over').forEach(function (o) { if (o !== t && !o.hasAttribute('data-force')) o.classList.remove('is-over'); }); ensureHint(t); t.classList.add('is-over'); }
  });
  d.addEventListener('dragleave', function (e) {
    var t = e.target.closest && e.target.closest('[data-drop]'); if (!t) return;
    if (!e.relatedTarget || !t.contains(e.relatedTarget)) { if (!/over/.test(t.dataset.force || '')) t.classList.remove('is-over'); }
  });
  d.addEventListener('drop', function (e) {
    var t = e.target.closest && e.target.closest('[data-drop]'); if (!t || !dragSrc) return;
    e.preventDefault();
    var label = objLabel(dragSrc), verb = t.dataset.dropVerb || 'Linked';
    var holder = $('[data-drop-list]', t) || (t.hasAttribute('data-drop-list') ? t : null);
    var added = null;
    if (holder && dragSrc.classList.contains('p-chip')) { added = dragSrc.cloneNode(true); added.classList.remove('is-dragging', 'is-ghost', 'is-hover'); holder.appendChild(added); }
    toast({ kind: 'success', icon: t.dataset.dropIcon || 'link', text: verb + ' <b>' + label + '</b> to ' + t.dataset.drop, action: 'Undo',
      onAction: function () { if (added) added.remove(); toast({ kind: 'info', icon: 'undo-2', text: 'Removed link to ' + t.dataset.drop }); } });
    t.classList.remove('is-over');
  });
  d.addEventListener('dragend', function () {
    if (dragSrc) dragSrc.classList.remove('is-dragging'); dragSrc = null;
    $$('.is-armed').forEach(function (t) { t.classList.remove('is-armed'); });
    $$('[data-drop].is-over').forEach(function (t) { if (!/over/.test(t.dataset.force || '')) t.classList.remove('is-over'); });
  });
  window.addEventListener('resize', function () { openMenus.forEach(function (m) { reposition(m); }); hideTip(); });

  /* ---------------- static states for screenshots ---------------- */
  function applyStatic() {
    $$('[data-force]').forEach(function (el) {
      el.dataset.force.split(/\s+/).forEach(function (f) {
        if (f === 'tip') return;
        el.classList.add('is-' + f);
        if (f === 'over' && el.hasAttribute('data-drop')) ensureHint(el);
      });
    });
    $$('.p-range').forEach(function (r) { r.style.setProperty('--v', ((r.value - (r.min || 0)) / ((r.max || 100) - (r.min || 0)) * 100) + '%'); });
    $$('[data-selectable]').forEach(syncScope);
    $$('.p-scrim[data-open]').forEach(function (s) { openDialog(s, true); });
    $$('.p-sheet[data-open]').forEach(function (s) { openSheet(s.id); });
    openForcedMenus();
    $$('.p-preview[data-open]').forEach(function (c) { var tr = $('[data-preview="' + c.id + '"].is-hover') || $('[data-preview="' + c.id + '"]'); if (tr) showPreview(tr, c); else c.classList.add('is-open'); c.setAttribute('data-sticky', ''); });
    $$('[data-force~="tip"][data-tip]').forEach(function (el) { el._statTip = showTip(el, true); });
    $$('.p-palette').forEach(function (p) { var inp = $('.p-palette-input input', p); if (inp && inp.value) filterItems($('.p-palette-list', p), inp.value); if (!$('.p-mi.is-active', p)) paletteMove(p, 0); });
    $$('input[data-combo]').forEach(function (c) { if (c.value) filterItems(d.getElementById(c.dataset.combo), c.value); });
    var ed = $('[data-inline-edit][data-editing]'); if (ed) startEdit(ed, { selectBase: true });
  }
  function openForcedMenus() {
    var pending = $$('.p-menu[data-open]'), guard = 0;
    while (pending.length && guard++ < 10) {
      pending = pending.filter(function (m) {
        var tr = triggerFor(m.id), pm = tr && tr.closest('.p-menu');
        if (pm && !pm.classList.contains('is-open')) return true; // wait for parent
        if (m.dataset.at) {
          var anchor = $('[data-contextmenu="' + m.id + '"]'), r = anchor ? anchor.getBoundingClientRect() : { left: 0, top: 0 };
          var xy = m.dataset.at.split(','); openMenu(m, null, { keep: true, point: [r.left + +xy[0], r.top + +xy[1]] });
        } else openMenu(m, tr, { keep: true });
        return false;
      });
    }
  }
  function repositionStatic() {
    openMenus.forEach(function (m) { reposition(m); });
    if (openPreview && openPreview._trigger) place(openPreview, openPreview._trigger.getBoundingClientRect(), 'below', 6);
    $$('[data-force~="tip"][data-tip]').forEach(function (el) { if (el._statTip) place(el._statTip, el.getBoundingClientRect(), el.dataset.tipSide === 'above' ? 'above-center' : 'below-center', 6); });
  }
  /* ---------------- grid selection (thumbnail grids: .p-tiles, .p-jgrid) ----------------
     [data-selectable-grid] on the grid (give it tabindex="0"); items are .p-tile, .p-photo or [data-grid-item].
     Click = select one, Cmd+/Ctrl-click = toggle, Shift-click = range, the item's checkbox = toggle, Cmd+A = all,
     Escape = none, arrow keys move. data-bulk / data-count-target work as on lists (bare ids).
     A .p-jgrid-head checkbox selects its group. data-grid-open="<dialog id or url>" opens on double-click or Enter.
     .p-filmstrip > button: click marks it current and shows its picture in the .p-lb-img next to it. */
  var GRID_ITEM = '.p-tile, .p-photo, [data-grid-item]';
  function gridItems(g) { return $$(GRID_ITEM, g).filter(function (t) { return t.closest('[data-selectable-grid]') === g; }); }
  function gridSync(g) {
    var all = gridItems(g), sel = all.filter(function (t) { return t.classList.contains('is-selected'); });
    all.forEach(function (t) { var on = t.classList.contains('is-selected'); var cb = $('.p-check input', t); if (cb) cb.checked = on; t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    var c = g.dataset.countTarget && d.getElementById(g.dataset.countTarget); if (c) c.textContent = sel.length ? sel.length + ' selected' : all.length + ' items';
    var b = g.dataset.bulk && d.getElementById(g.dataset.bulk);
    if (b) { b.hidden = sel.length < 2; $$('[data-bulk-count]', b).forEach(function (n) { n.textContent = sel.length + ' selected'; }); }
  }
  function gridSet(g, rows, anchor) {
    gridItems(g).forEach(function (t) { t.classList.toggle('is-selected', rows.indexOf(t) >= 0); t.classList.remove('is-hover'); });
    if (anchor) g._anchor = anchor;
    gridSync(g);
  }
  function gridOpen(g) {
    var to = g.dataset.gridOpen; if (!to) return;
    if (d.getElementById(to)) openDialog(to); else location.href = to;
  }
  d.addEventListener('click', function (e) {
    var f = e.target.closest('.p-filmstrip > button');
    if (f) {
      $$(':scope > button', f.parentNode).forEach(function (b) { b.setAttribute('aria-current', b === f ? 'true' : 'false'); });
      var box = f.closest('.p-lb') || d, img = $('.p-lb-img', box), pic = $('svg:not(.p-i)', f), old = img && $(':scope > svg', img);
      if (old && pic) old.replaceWith(pic.cloneNode(true));
      var title = $('.p-lb-title', box); if (title && f.getAttribute('aria-label')) title.textContent = f.getAttribute('aria-label') + '.jpg';
      return;
    }
    var t = e.target.closest(GRID_ITEM), g = t && t.closest('[data-selectable-grid]');
    if (!g || e.target.closest('button, a[href], .p-photo-acts')) return;
    var all = gridItems(g), cur = all.filter(function (x) { return x.classList.contains('is-selected'); });
    if (e.target.closest('.p-check')) { e.preventDefault(); gridSet(g, cur.indexOf(t) >= 0 ? cur.filter(function (x) { return x !== t; }) : cur.concat(t), t); }
    else if (e.shiftKey && g._anchor && all.indexOf(g._anchor) >= 0) { var a = all.indexOf(g._anchor), z = all.indexOf(t); gridSet(g, all.slice(Math.min(a, z), Math.max(a, z) + 1)); }
    else if (e.metaKey || e.ctrlKey) gridSet(g, cur.indexOf(t) >= 0 ? cur.filter(function (x) { return x !== t; }) : cur.concat(t), t);
    else gridSet(g, [t], t);
    g._cursor = t;
  });
  d.addEventListener('dblclick', function (e) {
    var t = e.target.closest(GRID_ITEM), g = t && t.closest('[data-selectable-grid]'); if (g) gridOpen(g);
  });
  d.addEventListener('change', function (e) {
    var h = e.target.closest('.p-jgrid-head .p-check input'); if (!h) return;
    var g = h.closest('[data-selectable-grid]'); if (!g) return;
    for (var n = h.closest('.p-jgrid-head').nextElementSibling; n && !n.classList.contains('p-jgrid-head'); n = n.nextElementSibling)
      $$(GRID_ITEM, n).concat(n.matches(GRID_ITEM) ? [n] : []).forEach(function (p) { p.classList.toggle('is-selected', h.checked); });
    gridSync(g);
  });
  d.addEventListener('keydown', function (e) {
    var g = e.target.closest && e.target.closest('[data-selectable-grid]'); if (!g || e.target.closest('input, [contenteditable]')) return;
    var all = gridItems(g), k = e.key;
    if ((e.metaKey || e.ctrlKey) && k === 'a') { e.preventDefault(); gridSet(g, all); }
    else if (k === 'Escape') gridSet(g, []);
    else if (k === 'Enter') { e.preventDefault(); gridOpen(g); }
    else if (k === 'ArrowRight' || k === 'ArrowLeft') {
      e.preventDefault();
      var i = all.indexOf(g._cursor), n = all[Math.max(0, Math.min(all.length - 1, i + (k === 'ArrowRight' ? 1 : -1)))] || all[0];
      g._cursor = n; gridSet(g, [n], n); n.scrollIntoView({ block: 'nearest' });
    }
  });

  function init() {
    applyStatic();
    if (d.fonts && d.fonts.ready) d.fonts.ready.then(function () { repositionStatic(); setTimeout(repositionStatic, 60); });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init); else init();

  window.Pane = { toast: toast, openDialog: openDialog, closeDialog: closeDialog, openMenu: openMenu, closeMenus: closeMenus, icon: icon, startEdit: startEdit, openSheet: openSheet };
})();
