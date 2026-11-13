/**
 * `/__yard/page.js`: the one script Yard adds to a page it serves (docs/public/features/pages.md). It talks to the
 * Pages tab around the frame by `postMessage` only, and only with Yard's web origin:
 *
 * - out: `ready` and `size` (the page's full height), `pick` (a click while pinning, or a text selection: where, as
 *   0–1 of the page's full width and height, the selected words and a CSS path of the element), `pin` (a pin clicked);
 * - in: `pin-mode` (clicks pin instead of acting), `pins` (numbered pins to draw), `scroll` (to a place), `compare`
 *   (the older version's HTML: blocks added since are marked green, changed ones yellow with the removed words struck
 *   through; null takes the marks away).
 *
 * The page's own scripts run beside it and could post the same messages: nothing the Pages tab does with them is more
 * than drawing a pin or opening a comment box.
 */

const SCRIPT = String.raw`(function () {
  "use strict";
  var ORIGIN = __ORIGIN__;
  if (window.parent === window) return;
  var send = function (msg) { msg.yard = "page"; try { window.parent.postMessage(msg, ORIGIN); } catch (e) {} };
  var doc = document.documentElement;
  var full = function () { return { w: Math.max(doc.scrollWidth, 1), h: Math.max(doc.scrollHeight, 1) }; };
  var pinning = false;
  var host = null, layer = null;

  function overlay() {
    if (layer) return layer;
    host = document.createElement("yard-pins");
    host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647";
    var root = host.attachShadow ? host.attachShadow({ mode: "closed" }) : host;
    var style = document.createElement("style");
    style.textContent = ".pin{position:absolute;transform:translate(-50%,-50%);width:24px;height:24px;border-radius:12px;border:2px solid #fff;background:#a17c00;color:#fff;font:600 12px/20px system-ui,sans-serif;text-align:center;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.35);padding:0}.pin.on{background:#5b7a00;outline:3px solid rgba(91,122,0,.35)}.pin:focus-visible{outline:3px solid #2563eb}";
    root.appendChild(style);
    layer = document.createElement("div");
    root.appendChild(layer);
    document.body.appendChild(host);
    return layer;
  }

  function cssPath(el) {
    var parts = [];
    while (el && el.nodeType === 1 && el !== document.body && parts.length < 8) {
      var name = el.nodeName.toLowerCase();
      if (el.id) { parts.unshift(name + "#" + CSS.escape(el.id)); break; }
      var i = 1, sib = el;
      while ((sib = sib.previousElementSibling)) if (sib.nodeName === el.nodeName) i++;
      parts.unshift(name + ":nth-of-type(" + i + ")");
      el = el.parentElement;
    }
    return parts.join(" > ").slice(0, 500);
  }

  function pick(x, y, el, quote) {
    var f = full();
    send({ type: "pick", x: Math.min(1, Math.max(0, x / f.w)), y: Math.min(1, Math.max(0, y / f.h)), selector: el ? cssPath(el) : "", quote: (quote || "").replace(/\s+/g, " ").trim().slice(0, 300) });
  }

  document.addEventListener("click", function (e) {
    if (!pinning) return;
    e.preventDefault();
    e.stopPropagation();
    pick(e.pageX, e.pageY, e.target, "");
  }, true);

  document.addEventListener("mouseup", function () {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    var text = sel.toString();
    if (!text.trim()) return;
    var rect = sel.getRangeAt(0).getBoundingClientRect();
    var el = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    pick(rect.left + window.scrollX + rect.width / 2, rect.top + window.scrollY, el, text);
  });

  var BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,tr,pre,blockquote,dd,dt,figcaption";
  var words = function (t) { return (t || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean); };
  var norm = function (w) { return w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""); };
  var marked = [];
  function unmark() {
    marked.forEach(function (m) { m.el.style.background = m.bg; m.el.innerHTML = m.html; m.el.removeAttribute("data-yard-change"); });
    marked = [];
  }
  function leaves(root) {
    return Array.prototype.filter.call(root.querySelectorAll(BLOCKS), function (el) { return !el.querySelector(BLOCKS) && el.textContent.trim(); });
  }
  function overlap(a, b) {
    var set = {}, same = 0;
    b.forEach(function (w) { var k = norm(w); set[k] = (set[k] || 0) + 1; });
    a.forEach(function (w) { var k = norm(w); if (set[k]) { set[k]--; same++; } });
    return (2 * same) / Math.max(a.length + b.length, 1);
  }
  var parse = function (html) { return leaves(new DOMParser().parseFromString(html, "text/html")).map(function (el) { return words(el.textContent); }); };
  var key = function (w) { return w.map(norm).join(" "); };
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /**
   * Marks what changed from the older version. With both saved versions (\`nowHtml\`), they are compared with each
   * other and only the blocks that changed between them are marked on the live page: text the page's own scripts
   * wrote is no change of the file.
   */
  function compare(oldHtml, nowHtml) {
    unmark();
    if (oldHtml == null) return;
    var old = parse(oldHtml);
    var oldText = {};
    old.forEach(function (w) { oldText[key(w)] = true; });
    var changedNow = null;
    if (nowHtml != null) {
      changedNow = {};
      parse(nowHtml).forEach(function (w) { if (!oldText[key(w)]) changedNow[key(w)] = true; });
    }
    leaves(document).forEach(function (el) {
      var now = words(el.textContent);
      if (oldText[key(now)]) return;
      if (changedNow && !changedNow[key(now)]) return;
      var best = null, score = 0;
      old.forEach(function (w) { var s = overlap(now, w); if (s > score) { score = s; best = w; } });
      var entry = { el: el, bg: el.style.background, html: el.innerHTML };
      marked.push(entry);
      if (best && score >= 0.35) {
        var nowKeys = now.map(norm), bestKeys = best.map(norm);
        var gone = best.filter(function (w) { return nowKeys.indexOf(norm(w)) < 0; });
        var fresh = now.filter(function (w) { return bestKeys.indexOf(norm(w)) < 0; });
        el.setAttribute("data-yard-change", "changed");
        el.style.background = "rgba(250,204,21,.22)";
        if (el.nodeName !== "TR" && el.children.length === 0) {
          el.innerHTML = (gone.length ? '<del style="color:#b42318;text-decoration:line-through">' + esc(gone.join(" ")) + "</del> " : "") + now.map(function (w) { return fresh.indexOf(w) >= 0 ? '<ins style="background:rgba(34,197,94,.28);text-decoration:none">' + esc(w) + "</ins>" : esc(w); }).join(" ");
        }
      } else {
        el.setAttribute("data-yard-change", "added");
        el.style.background = "rgba(34,197,94,.18)";
      }
    });
    send({ type: "compared", changed: marked.length });
  }

  window.addEventListener("message", function (e) {
    if (e.source !== window.parent || e.origin !== ORIGIN || !e.data || e.data.yard !== "host") return;
    var m = e.data;
    if (m.type === "pin-mode") { pinning = !!m.on; doc.style.cursor = pinning ? "crosshair" : ""; }
    else if (m.type === "scroll") { var f = full(); window.scrollTo({ top: Math.max(0, m.y * f.h - window.innerHeight / 3), behavior: "smooth" }); }
    else if (m.type === "compare") compare(m.old, m.now);
    else if (m.type === "pins") {
      var box = overlay(), f2 = full();
      box.textContent = "";
      (m.pins || []).forEach(function (p) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "pin" + (p.active ? " on" : "");
        b.textContent = String(p.n);
        b.setAttribute("aria-label", "Comment " + p.n);
        b.style.left = (p.x * f2.w) + "px";
        b.style.top = (p.y * f2.h) + "px";
        b.addEventListener("click", function (ev) { ev.preventDefault(); ev.stopPropagation(); send({ type: "pin", id: p.id }); });
        box.appendChild(b);
      });
    }
  });

  var last = 0;
  var report = function () { var h = full().h; if (h !== last) { last = h; send({ type: "size", height: h }); } };
  if (window.ResizeObserver) new ResizeObserver(report).observe(doc);
  window.addEventListener("load", report);
  send({ type: "ready", height: full().h });
})();`;

/** The script, for pages framed by Yard's web app at `webOrigin`. */
export function pageScript(webOrigin: string): string {
	return SCRIPT.replace("__ORIGIN__", JSON.stringify(webOrigin));
}
