// Merging two edits of the same page made on different devices.
// `base` is the page as both devices last had it, so what each side changed is known:
//   · changed on one side only → that change is kept, wherever it is (a line, a list item, a table cell, a word)
//   · added on both sides → both kept, the earlier edit's first
//   · removed on one side, untouched on the other → removed; removed on one, edited on the other → the edit is kept
//   · the very same words changed on both → the later edit wins (the earlier version goes into the page's History)
(function () {
  const BOX = /^(UL|OL|TABLE|TBODY|THEAD|TFOOT|TR|DETAILS|BLOCKQUOTE|DIV)$/;
  const BLOCKS = 'ul,ol,table,p,div,h1,h2,h3,h4,h5,h6,blockquote,pre,details,li,tr';
  const parse = (html) => { const t = document.createElement('template'); t.innerHTML = String(html || ''); return t.content; };
  const kids = (n) => [...n.childNodes].filter((c) => !(c.nodeType === 3 && !c.nodeValue.trim()) && c.nodeType !== 8);
  const cache = new WeakMap();
  const memo = (n, k, f) => { let o = cache.get(n); if (!o) cache.set(n, o = {}); return k in o ? o[k] : (o[k] = f()); };
  const squash = (s) => s.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
  const key = (n) => memo(n, 'key', () => (n.nodeType === 3 ? n.nodeValue.replace(/\s+/g, ' ').trim() : squash(n.outerHTML)));
  const words = (n) => memo(n, 'words', () => key(n).replace(/<[^>]*>/g, n.nodeType === 1 && isBox(n) ? ' ' : '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const isBox = (n) => n.nodeType === 1 && (BOX.test(n.nodeName) || (/^(LI|TD|TH)$/.test(n.nodeName) && !!n.querySelector(BLOCKS)));
  function alike(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return 0;
    if (key(a) === key(b)) return 1;
    const x = words(a), y = words(b); if (!x.length && !y.length) return 0.3;
    const pool = new Map(); for (const w of x) pool.set(w, (pool.get(w) || 0) + 1);
    let n = 0; for (const w of y) if (pool.get(w)) { n++; pool.set(w, pool.get(w) - 1); }
    // Short lines need less in common; text added to a line still counts as the same line.
    return n ? Math.max(2 * n / (x.length + y.length), n / Math.min(x.length, y.length) * 0.8) * 0.99 : 0;
  }
  // Pair up two runs of lines in order: identical ones first of all, then ones that are clearly the same line edited.
  function pair(a, b, loose) {
    const out = []; let s = 0, ea = a.length, eb = b.length;
    while (s < ea && s < eb && key(a[s]) === key(b[s])) { out.push([s, s]); s++; }
    const tail = []; while (ea > s && eb > s && key(a[ea - 1]) === key(b[eb - 1])) { ea--; eb--; tail.push([ea, eb]); }
    const n = ea - s, m = eb - s;
    if (n && m) {
      const fuzzy = n * m <= 40000;
      const W = Array.from({ length: n + 1 }, () => new Float32Array(m + 1)), sim = (i, j) => { const x = a[s + i], y = b[s + j]; if (key(x) === key(y)) return 1; if (!loose || !fuzzy) return 0; const v = alike(x, y); return v >= (n === 1 && m === 1 ? 0.25 : 0.5) ? v * 0.9 : 0; };
      const S = Array.from({ length: n }, () => new Float32Array(m));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) { S[i][j] = sim(i, j); W[i][j] = Math.max(W[i + 1][j], W[i][j + 1], S[i][j] ? S[i][j] + W[i + 1][j + 1] : 0); }
      let i = 0, j = 0;
      while (i < n && j < m) { if (S[i][j] && Math.abs(W[i][j] - (S[i][j] + W[i + 1][j + 1])) < 1e-4) { out.push([s + i, s + j]); i++; j++; } else if (W[i + 1][j] >= W[i][j + 1]) i++; else j++; }
    }
    return out.concat(tail.reverse());
  }
  // The three-way walk, shared by lines and words. `both(o, x, y)` settles something changed on both sides.
  function walk(base, old, neu, loose, both, joinNew) {
    const mo = new Map(pair(base, old, loose)), mn = new Map(pair(base, neu, loose)), out = [];
    let i = 0, j = 0;
    const added = (x, y) => {
      if (!x.length || !y.length) { out.push(...x, ...y); return; }
      const m = pair(x, y, joinNew); let p = 0, q = 0;
      for (const [u, v] of m.concat([[x.length, y.length]])) { out.push(...x.slice(p, u), ...y.slice(q, v)); if (u < x.length) out.push(key(x[u]) === key(y[v]) ? y[v] : both(null, x[u], y[v])); p = u + 1; q = v + 1; }
    };
    for (let k = 0; k <= base.length; k++) {
      // everything new on either side before the next base line that a side still has
      const no = k < base.length ? mo.get(k) : old.length, nn = k < base.length ? mn.get(k) : neu.length;
      const x = no != null ? old.slice(i, no) : [], y = nn != null ? neu.slice(j, nn) : [];
      added(x, y); if (no != null) i = no; if (nn != null) j = nn;
      if (k === base.length) break;
      const o = base[k], a = no != null ? old[no] : null, b = nn != null ? neu[nn] : null;
      if (a) i++; if (b) j++;
      if (a && b) out.push(key(a) === key(b) || key(a) === key(o) ? b : key(b) === key(o) ? a : both(o, a, b));
      else if (a && key(a) !== key(o)) out.push(a);
      else if (b && key(b) !== key(o)) out.push(b);
    }
    return out;
  }
  // Words within a line, with formatting tags as words of their own. If the result isn't well formed, null.
  function mergeWords(o, a, b) {
    const cut = (n) => (n.innerHTML.match(/<[^>]+>|(?:&[a-z#0-9]+;|[^<\s&]|&)+|\s+/gi) || []);
    const run = (l) => l.map((v) => v);
    const O = run(cut(o)), A = run(cut(a)), B = run(cut(b));
    if (O.length * Math.max(A.length, B.length) > 4e6) return null;
    const lcs = (x, y) => { const n = x.length, m = y.length, W = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) W[i][j] = x[i] === y[j] ? W[i + 1][j + 1] + 1 : Math.max(W[i + 1][j], W[i][j + 1]); const r = new Array(n).fill(-1); let i = 0, j = 0; while (i < n && j < m) { if (x[i] === y[j]) { r[i++] = j++; } else if (W[i + 1][j] >= W[i][j + 1]) i++; else j++; } return r; };
    const ma = lcs(O, A), mb = lcs(O, B), out = []; let k = 0, i = 0, j = 0;
    while (k <= O.length) {
      let e = k; while (e < O.length && (ma[e] < 0 || mb[e] < 0)) e++; // next word all three still have
      const ea = e < O.length ? ma[e] : A.length, eb = e < O.length ? mb[e] : B.length;
      const was = O.slice(k, e).join(''), x = A.slice(i, ea).join(''), y = B.slice(j, eb).join('');
      if (x === y || x === was) out.push(y); else if (y === was) out.push(x);
      else if (!was.trim()) out.push(x, /\s$/.test(x) || /^\s/.test(y) || !x || !y ? '' : ' ', y); // both added here
      else out.push(y || x);                                                      // both changed it: the later one
      if (e < O.length) out.push(O[e]);
      k = e + 1; i = ea + 1; j = eb + 1;
    }
    const html = out.join(''), n = b.cloneNode(false); n.innerHTML = html;
    return squash(n.innerHTML) === squash(html) ? n : null;
  }
  function attrs(to, o, a, b) {
    for (const nm of new Set([...a.attributes, ...b.attributes].map((x) => x.name))) {
      const v = (n) => (n ? n.getAttribute(nm) : null), pick = v(b) === v(o) ? v(a) : v(b);
      if (pick == null) to.removeAttribute(nm); else to.setAttribute(nm, pick);
    }
    return to;
  }
  function mergeNode(o, a, b) { // a is the earlier edit, b the later
    if (a.nodeType !== 1 || b.nodeType !== 1) return b;
    const box = [o, a, b].some((n) => n && isBox(n));
    if (!o && !box) return b;
    let n;
    if (box) { n = b.cloneNode(false); n.append(...walk(o ? kids(o) : [], kids(a), kids(b), true, mergeNode, !o).map((x) => x.cloneNode(true))); }
    else if (o.innerHTML === a.innerHTML) n = b.cloneNode(true); else if (o.innerHTML === b.innerHTML) { n = b.cloneNode(false); n.innerHTML = a.innerHTML; }
    else n = mergeWords(o, a, b) || b.cloneNode(true);
    return attrs(n, o, a, b);
  }
  // base may be null (not known): then nothing is ever removed, and a line both have in different wording takes the later one.
  function html(base, older, newer) {
    if (older === newer) return newer;
    if (base != null) { if (older === base) return newer; if (newer === base) return older; }
    const box = document.createElement('div');
    box.append(...walk(base == null ? [] : kids(parse(base)), kids(parse(older)), kids(parse(newer)), true, mergeNode, base == null).map((n) => n.cloneNode(true)));
    return box.innerHTML;
  }
  const same = (x, y) => JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y);
  // Ink, PDF marks, tags, properties: item by item.
  function value(o, a, b) {
    if (same(a, b) || same(a, o)) return b; if (same(b, o)) return a;
    if (Array.isArray(a) && Array.isArray(b)) {
      const s = (l) => new Set((l || []).map((x) => JSON.stringify(x))), O = s(o), A = s(a), B = s(b);
      return b.filter((x) => { const j = JSON.stringify(x); return A.has(j) || !O.has(j); }).concat(a.filter((x) => { const j = JSON.stringify(x); return !O.has(j) && !B.has(j); }));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') { const r = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const v = value(o && o[k], a[k], b[k]); if (v !== undefined) r[k] = v; } return r; }
    return b;
  }
  const DEEP = new Set(['ink', 'annots', 'tags', 'props']);
  function page(base, older, newer) {
    const out = {};
    for (const k of new Set([...Object.keys(older), ...Object.keys(newer)])) {
      const o = base ? base[k] : undefined, a = older[k], b = newer[k];
      out[k] = k === 'html' ? html(base ? base.html || '' : null, a || '', b || '') : DEEP.has(k) ? value(o, a, b) : base && same(b, o) ? a : b;
      if (out[k] === undefined) delete out[k];
    }
    return out;
  }
  window.NCMerge = { html, page };
})();
