// Search over every note that forgives typos. Notes are read once into a word list, then each letter typed is quick.
(function () {
  const strip = (p) => String(p.html || p.md || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const wordsOf = (s) => s.match(/[\p{L}\p{N}]+/gu) || [];
  let docs = new Map(), vocab = null, job = null;
  async function build() {
    const live = await window.NCDB.pages.live(), next = new Map(); let t = performance.now(), changed = live.length !== docs.size;
    for (const p of live) {
      const had = docs.get(p.id);
      if (had && had.p.updated === p.updated) { next.set(p.id, had); continue; }
      changed = true;
      const props = (p.props || []).map((x) => x.k + ' ' + x.v).join(' '), raw = (props ? props + ' ' : '') + strip(p), title = fold(p.title || '');
      let body = fold(raw); if (body.length !== raw.length) body = raw.toLowerCase();
      const lite = Object.assign({}, p); for (const k of ['html', 'md', 'ink', 'annots', 'base', 'thumb', 'appData']) delete lite[k];
      next.set(p.id, { p: lite, raw, body, title, tags: (p.tags || []).join(' '), words: new Set(wordsOf(title + ' ' + body)) });
      if (performance.now() - t > 12) { await new Promise((r) => setTimeout(r, 0)); t = performance.now(); }
    }
    docs = next;
    if (changed || !vocab) { vocab = new Map(); for (const d of docs.values()) for (const w of d.words) if (w.length > 3 && !/^\d+$/.test(w)) vocab.set(w, (vocab.get(w) || 0) + 1); }
  }
  const ready = () => (job = job || build().finally(() => { job = null; }));
  // Letters different, missing, extra or swapped round; gives up past `max`.
  function off(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let pp = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (pp && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1);
        cur.push(v); if (v < low) low = v;
      }
      if (low > max) return max + 1;
      pp = prev; prev = cur;
    }
    return prev[b.length];
  }
  function near(term) {
    if (term.length < 4 || /\d/.test(term)) return [];
    const max = term.length >= 8 ? 2 : 1, hits = [];
    for (const [w, n] of vocab) {
      if (w[0] !== term[0] && !(w[0] === term[1] && w[1] === term[0]) && w.slice(1) !== term.slice(1)) continue;
      let d = off(term, w, max);
      if (d > max && w.length > term.length) d = off(term, w.slice(0, term.length), Math.min(max, 1)) + 0.5; // still typing it
      if (d <= max + 0.5 && d > 0) hits.push({ w, d, n });
    }
    hits.sort((a, b) => a.d - b.d || b.n - a.n);
    return hits.filter((h) => h.d <= hits[0].d + 0.5).slice(0, 6);
  }
  // → { rows: [{ p, raw, idx }], marks: [words to highlight], meant: 'the spelling used instead' }
  function search(q, keep) {
    const terms = fold(q).split(/\s+/).filter(Boolean), marks = new Set(terms), meant = [], rows = [];
    const alts = terms.map((t) => { for (const d of docs.values()) if (d.title.includes(t) || d.body.includes(t) || d.tags.includes(t)) return []; const l = near(t); if (l.length) { meant.push(l[0].w); l.forEach((x) => marks.add(x.w)); } return l; });
    const phrase = terms.join(' ');
    for (const d of docs.values()) {
      if (keep && !keep(d.p)) continue;
      let got = 0, score = 0, idx = -1;
      terms.forEach((t, k) => {
        let s = 0; const seek = (w, f) => {
          const i = d.title.indexOf(w); if (i >= 0) s += (i === 0 || /[^\p{L}\p{N}]/u.test(d.title[i - 1]) ? 30 : 18) * f;
          if (d.tags.includes(w)) s += 12 * f;
          const j = d.body.indexOf(w); if (j >= 0) { s += (d.words.has(w) ? 6 : 4) * f; if (idx < 0) idx = j; }
        };
        seek(t, 1); for (const a of alts[k]) seek(a.w, 0.7 / (1 + a.d));
        if (s) { got++; score += s; }
      });
      if (!got) continue;
      if (terms.length > 1) { if (d.title.includes(phrase)) score += 40; const j = d.body.indexOf(phrase); if (j >= 0) { score += 15; idx = j; } }
      rows.push({ p: d.p, raw: d.raw, idx, got, score });
    }
    const most = rows.reduce((m, r) => Math.max(m, r.got), 0);
    const best = rows.filter((r) => r.got === most).sort((a, b) => b.score - a.score || (b.p.updated || 0) - (a.p.updated || 0));
    return { rows: best, marks: [...marks].filter(Boolean), meant: meant.length ? terms.map((t, k) => (alts[k].length ? alts[k][0].w : t)).join(' ') : '', partial: most < terms.length && most > 0 };
  }
  window.NCFind = { ready, search, all: (keep) => [...docs.values()].filter((d) => !keep || keep(d.p)).map((d) => ({ p: d.p, raw: d.raw, idx: -1 })).sort((a, b) => (b.p.updated || 0) - (a.p.updated || 0)), _near: near };
})();
