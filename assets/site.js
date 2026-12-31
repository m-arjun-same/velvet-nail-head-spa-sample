/* Lumière Lashes site runtime: renders the page template and keeps it in sync with the page logic. No dependencies. */
(function () {
  var RX = /\{\{\s*([\w.$]+)\s*\}\}/g;
  var EVENTS = { onclick: 'click', onmouseenter: 'mouseenter', onsubmit: 'submit', onmouseleave: 'mouseleave', onchange: 'change', oninput: 'input' };

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (o) {
    var s = this.state;
    if (typeof o === 'function') o = o(s);
    for (var k in o) s[k] = o[k];
    if (this.__update) this.__update();
  };
  window.DCLogic = DCLogic;

  function lookup(path, scope) {
    var parts = path.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }

  function postForm(form) {
    var name = form.getAttribute('data-form');
    if (!name || location.protocol === 'file:') return;
    var fd = new FormData(form), body = new URLSearchParams();
    body.append('form-name', name);
    fd.forEach(function (v, k) { body.append(k, v); });
    try { fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() }); } catch (e) {}
  }

  // Build a live instance from template nodes. Returns {nodes, update(scope)}.
  function instantiate(tplNodes, ctx) {
    var doc = (tplNodes[0] && tplNodes[0].ownerDocument) || document;
    var frag = doc.createDocumentFragment();
    tplNodes.forEach(function (n) { frag.appendChild(n.cloneNode(true)); });
    var binds = [];
    walk(frag, binds, ctx);
    var nodes = Array.prototype.slice.call(frag.childNodes);
    return {
      frag: frag, nodes: nodes,
      update: function (scope) { for (var i = 0; i < binds.length; i++) binds[i](scope); },
      remove: function () { binds.forEach(function (b) { if (b.dispose) b.dispose(); }); nodes.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); }); }
    };
  }

  function blockBinding(el, binds, ctx, kind) {
    var anchor = document.createComment(kind);
    var tpl = Array.prototype.slice.call(el.childNodes);
    var key = (el.getAttribute(kind === 'if' ? 'value' : 'list') || '').replace(RX, '$1').trim();
    var alias = el.getAttribute('as');
    el.parentNode.replaceChild(anchor, el);
    if (kind === 'if') {
      var inst = null;
      var b = function (scope) {
        var on = !!lookup(key, scope);
        if (on && !inst) {
          inst = instantiate(tpl, ctx);
          inst.update(scope);
          anchor.parentNode.insertBefore(inst.frag, anchor.nextSibling);
        } else if (on) inst.update(scope);
        else if (!on && inst) { inst.remove(); inst = null; }
      };
      b.dispose = function () { if (inst) inst.remove(); inst = null; };
      binds.push(b);
    } else {
      var items = [];
      var f = function (scope) {
        var list = lookup(key, scope) || [];
        while (items.length > list.length) items.pop().remove();
        for (var i = 0; i < list.length; i++) {
          var sc = Object.create(scope); sc[alias] = list[i];
          if (!items[i]) {
            var it = instantiate(tpl, ctx); it.update(sc);
            var last = i ? items[i - 1].nodes[items[i - 1].nodes.length - 1] : anchor;
            last.parentNode.insertBefore(it.frag, last.nextSibling);
            items[i] = it;
          } else items[i].update(sc);
        }
      };
      f.dispose = function () { items.forEach(function (it) { it.remove(); }); items = []; };
      binds.push(f);
    }
  }

  function walk(root, binds, ctx) {
    var kids = Array.prototype.slice.call(root.childNodes);
    kids.forEach(function (n) {
      if (n.nodeType === 3) {
        var t = n.nodeValue;
        if (t.indexOf('{{') < 0) return;
        var parts = t.split(/(\{\{\s*[\w.$]+\s*\}\})/);
        var tn = document.createTextNode('');
        n.parentNode.replaceChild(tn, n);
        var last;
        binds.push(function (scope) {
          var out = parts.map(function (p) { var m = /^\{\{\s*([\w.$]+)\s*\}\}$/.exec(p); if (!m) return p; var v = lookup(m[1], scope); return v == null ? '' : String(v); }).join('');
          if (out !== last) { tn.nodeValue = out; last = out; }
        });
        return;
      }
      if (n.nodeType !== 1) return;
      var tag = n.tagName.toLowerCase();
      if (tag === 'sc-if') return blockBinding(n, binds, ctx, 'if');
      if (tag === 'sc-for') return blockBinding(n, binds, ctx, 'for');
      Array.prototype.slice.call(n.attributes).forEach(function (a) {
        var name = a.name, val = a.value;
        if (name.indexOf('hint-') === 0) { n.removeAttribute(name); return; }
        if (val.indexOf('{{') < 0) return;
        var ev = EVENTS[name.toLowerCase()];
        if (ev) {
          var key = val.replace(RX, '$1').trim();
          n.removeAttribute(name);
          var cur = { scope: null };
          n.addEventListener(ev, function (e) {
            var h = lookup(key, cur.scope);
            if (ev === 'submit') { e.preventDefault(); postForm(n); }
            if (typeof h === 'function') h(e);
          });
          binds.push(function (scope) { cur.scope = scope; });
          return;
        }
        var lastV;
        binds.push(function (scope) {
          var out = val.replace(RX, function (_, k) { var v = lookup(k, scope); return v == null ? '' : String(v); });
          if (out !== lastV) {
            if (name === 'value' && 'value' in n) n.value = out;
            n.setAttribute(name, out); lastV = out;
          }
        });
      });
      walk(n, binds, ctx);
    });
  }

  window.Site = {
    mount: function (Component) {
      var tplEl = document.getElementById('dc-tpl');
      var root = document.getElementById('dc-root');
      var comp = new Component({});
      var tpl = Array.prototype.slice.call(tplEl.content.childNodes);
      var inst = instantiate(tpl, comp);
      var queued = false;
      function run() { queued = false; inst.update(comp.renderVals()); }
      comp.__update = function () { if (!queued) { queued = true; Promise.resolve().then(run); } };
      inst.update(comp.renderVals());
      root.appendChild(inst.frag);
      if (comp.componentDidMount) comp.componentDidMount();
    }
  };
})();
