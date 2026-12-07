// GP Guide: quick reference over the "GP Guide" notebook — how things get done at the practice: referrals, bloods,
// imaging, prescribing, contacts, consultation tips. Each section is a topic and each page one entry, so it's
// organised like any notebook (drag pages between sections, reorder, pin to the top) and every entry is an ordinary
// note. This view is for looking things up fast: search, a topic filter, tap an entry to open it out. Phone numbers
// are tap-to-call here (only in this view; the notes themselves are unchanged).
(function () {
  const { notebooks, sections, pages } = window.NCDB;
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined) n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k !== null && k !== undefined) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const NB = 'GP Guide';
  const TOPICS = ['Practice & contacts', 'Bloods', 'Imaging & tests', 'Referrals', 'Prescribing', 'Clinic & admin', 'Consultation'];
  const orderOf = (q) => (q.order != null ? q.order : q.created || 0);
  const pinnedFirst = (a, b) => (b.pinned || 0) - (a.pinned || 0) || orderOf(a) - orderOf(b) || (a.title || '').localeCompare(b.title || '');
  const BLOCK_END = /<br\s*\/?>|<\/(p|li|h[1-6]|div|td|th|tr|blockquote)>/gi;
  const textOf = (html) => { const d = document.createElement('div'); d.innerHTML = String(html || '').replace(BLOCK_END, '$& '); return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function notebook() { return (await notebooks.all()).find((n) => n.name === NB) || (await notebooks.archived()).find((n) => n.name === NB) || null; }

  // UK phone numbers (and 111 / 999) become tap-to-call links.
  const PHONE = /(?:\+44\s?|\b0)\d(?:[\s-]?\d){8,9}\b|\b(?:111|999)\b/g;
  function callable(root) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
    while (walk.nextNode()) { const t = walk.currentNode; if (!t.parentElement.closest('a') && /\d{3}/.test(t.nodeValue)) hits.push(t); }
    for (const t of hits) {
      const s = t.nodeValue, frag = document.createDocumentFragment(); let m, last = 0, any = false;
      PHONE.lastIndex = 0;
      while ((m = PHONE.exec(s))) { any = true; frag.append(s.slice(last, m.index), el('a', { href: 'tel:' + m[0].replace(/[\s-]/g, ''), class: 'gd-tel' }, m[0])); last = m.index + m[0].length; }
      if (any) { frag.append(s.slice(last)); t.replaceWith(frag); }
    }
  }
  // Searching marks the words found.
  function mark(root, words) {
    if (!words.length) return;
    const re = new RegExp('(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
    while (walk.nextNode()) if (re.test(walk.currentNode.nodeValue)) hits.push(walk.currentNode);
    for (const t of hits) { const span = document.createElement('span'); span.innerHTML = esc(t.nodeValue).replace(re, '<mark>$1</mark>'); t.replaceWith(...span.childNodes); }
  }

  async function render(host, ui) {
    host.innerHTML = '';
    let nb = await notebook();
    if (!nb) {
      host.append(el('div', { class: 'panel' },
        el('p', {}, 'There’s no GP Guide notebook on this device yet. If you’ve just had one sent over, sync and it’ll appear; otherwise make an empty one with the usual topics.'),
        el('button', { class: 'btn primary', type: 'button', onclick: async (e) => { e.target.disabled = true; nb = await notebooks.create(NB); for (const t of TOPICS) await sections.create(nb.id, t); ui.changed && ui.changed(); render(host, ui); } }, 'Make the GP Guide notebook')));
      return;
    }
    const secs = await sections.forNotebook(nb.id);
    const all = (await pages.live()).filter((p) => p.notebookId === nb.id && p.kind !== 'app' && !p.deleted);
    const inSec = (s) => all.filter((p) => p.sectionId === s.id).sort(pinnedFirst);
    let q = '', topic = '';
    const open = new Set();
    try { topic = localStorage.getItem('nc-guide-topic') || ''; } catch (e) { /* private mode */ }
    if (topic && !secs.some((s) => s.id === topic)) topic = '';
    const remember = () => { try { localStorage.setItem('nc-guide-topic', topic); } catch (e) { /* private mode */ } };

    const wrap = el('div', { class: 'gd' }); host.append(wrap);
    const search = el('input', { class: 'searchbox', type: 'search', placeholder: 'Search the guide', 'aria-label': 'Search the GP Guide' });
    search.addEventListener('input', () => { q = search.value; drawBody(); });
    wrap.append(el('div', { class: 'gd-head' }, search,
      el('button', { class: 'btn small primary', type: 'button', onclick: () => editEntry() }, '+ Entry'),
      el('a', { class: 'btn small', href: '#nb/' + nb.id, title: 'Open the notebook to reorganise: drag entries between topics, reorder, pin' }, 'Notebook')));
    const chips = el('div', { class: 'tagchips gd-topics' }); wrap.append(chips);
    const body = el('div', { class: 'gd-body' }); wrap.append(body);

    function drawChips() {
      chips.replaceChildren(
        el('button', { class: 'chip' + (topic ? '' : ' on'), type: 'button', onclick: () => { topic = ''; remember(); drawChips(); drawBody(); } }, 'All'),
        ...secs.filter((s) => inSec(s).length).map((s) => el('button', { class: 'chip' + (topic === s.id ? ' on' : ''), type: 'button', onclick: () => { topic = topic === s.id ? '' : s.id; remember(); drawChips(); drawBody(); } },
          s.name + ' ', el('span', { class: 'sec-count' }, String(inSec(s).length)))));
    }
    function card(p, expand, words) {
      const d = el('details', { class: 'gd-card' + (p.pinned ? ' pinned' : '') });
      if (expand || open.has(p.id)) d.open = true;
      d.addEventListener('toggle', () => { if (d.open) open.add(p.id); else open.delete(p.id); });
      const peek = textOf(p.html);
      const title = el('b', {}, p.pinned ? el('span', { class: 'gd-pin', title: 'Pinned' }, '★ ') : null, p.title || 'Untitled');
      const content = el('div', { class: 'gd-content', html: p.html || '<p class="sub">Nothing written yet.</p>' });
      callable(content); mark(title, words); mark(content, words);
      d.append(el('summary', {}, title, el('span', { class: 'gd-peek' }, peek.slice(0, 140))),
        content,
        el('div', { class: 'gd-foot' }, el('a', { class: 'btn small', href: '#page/' + p.id }, 'Open note'),
          el('button', { class: 'btn small', type: 'button', onclick: () => editEntry(p) }, 'Edit')));
      return d;
    }
    function drawBody() {
      body.innerHTML = '';
      const words = q.trim().toLowerCase().split(/\s+/).filter((w) => w.length > 1);
      const hit = (p) => { const hay = ((p.title || '') + ' ' + textOf(p.html) + ' ' + (p.tags || []).join(' ')).toLowerCase(); return words.every((w) => hay.includes(w)); };
      let shown = 0;
      for (const s of secs) {
        if (topic && s.id !== topic && !words.length) continue;
        const rows = inSec(s).filter((p) => !words.length || hit(p));
        if (!rows.length) continue;
        shown += rows.length;
        // A search or a single topic opens the entries out; the full list stays as titles to scan.
        const expand = !!words.length || !!topic;
        body.append(el('section', { class: 'gd-sec' }, el('h3', { class: 'gd-sec-h' }, s.name), ...rows.map((p) => card(p, expand, words))));
      }
      if (!shown) body.append(el('p', { class: 'sub' }, words.length ? 'Nothing matches “' + q.trim() + '”.' : 'Nothing here yet — add an entry with + Entry.'));
    }

    // Add or edit an entry: a title, its topic, and the details one line each (each line becomes a bullet).
    // Entries with richer formatting (tables, pictures, bold) are edited in the note so nothing is lost.
    function editEntry(p) {
      const rich = p && /<(table|img|strong|b|em|i|a|h[1-6]|ol|blockquote)\b/i.test(p.html || '');
      if (rich) { ui.go('#page/' + p.id); return; }
      const lines = p ? (() => { const d = document.createElement('div'); d.innerHTML = String(p.html || '').replace(BLOCK_END, '$&\n'); return (d.textContent || '').split('\n').map((x) => x.trim()).filter(Boolean); })() : [];
      return ui.sheet((box, close) => {
        const title = el('input', { type: 'text', value: p ? p.title || '' : '', placeholder: 'e.g. Chest X-ray' });
        const sel = el('select', {}, ...secs.map((s) => el('option', { value: s.id, selected: (p ? p.sectionId : topic) === s.id ? '' : null }, s.name)), el('option', { value: '+' }, '+ New topic…'));
        const details = el('textarea', { rows: '7', placeholder: 'One point per line, e.g.\nWalk-in, no appointment\nYork Centre, Smithdown Road' }); details.value = lines.join('\n');
        const pin = el('input', { type: 'checkbox', checked: p && p.pinned ? '' : null });
        box.append(el('h2', {}, p ? 'Edit entry' : 'New entry'),
          el('label', { class: 'shift-field' }, el('span', {}, 'Title'), title),
          el('label', { class: 'shift-field' }, el('span', {}, 'Topic'), sel),
          el('label', { class: 'shift-field' }, el('span', {}, 'Details'), details),
          el('label', { class: 'fm-toggle' }, pin, el('span', {}, 'Pin to the top of its topic')),
          el('div', { class: 'actions' },
            p ? el('button', { class: 'btn danger', type: 'button', onclick: async () => { if (!(await ui.confirm('Delete “' + (p.title || 'this entry') + '”?', 'You can undo straight after.'))) return; close(); await pages.remove(p.id); ui.changed && ui.changed(); render(host, ui); ui.toast('Deleted', { label: 'Undo', fn: async () => { await pages.update(p.id, { deleted: 0 }); ui.changed && ui.changed(); render(host, ui); } }); } }, 'Delete') : null,
            el('span', { class: 'spacer' }),
            el('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
            el('button', { class: 'btn primary', type: 'button', onclick: async () => {
              const t = title.value.trim(); if (!t) { title.focus(); return; }
              let secId = sel.value;
              if (secId === '+') { const n = await ui.ask('New topic', 'e.g. Home visits'); if (!n) return; const s = await sections.create(nb.id, n.trim()); secId = s.id; }
              const pts = details.value.split('\n').map((x) => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
              const html = pts.length > 1 ? '<ul>' + pts.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : pts.length ? '<p>' + esc(pts[0]) + '</p>' : '<p></p>';
              const fields = { title: t, html, sectionId: secId, pinned: pin.checked ? 1 : 0 };
              close();
              if (p) await pages.update(p.id, fields);
              else await pages.create(Object.assign({ notebookId: nb.id, inbox: 0, ptype: 'guide', props: [], tags: [] }, fields));
              ui.changed && ui.changed(); ui.toast(p ? 'Saved' : 'Added to ' + ((secs.find((s) => s.id === secId) || {}).name || 'the guide'));
              render(host, ui);
            } }, p ? 'Save' : 'Add')));
      });
    }
    drawChips(); drawBody();
  }
  async function count() { const nb = await notebook(); if (!nb) return 0; return (await pages.live()).filter((p) => p.notebookId === nb.id && p.kind !== 'app' && !p.deleted).length; }
  window.NCGuide = { render, count, NB };
})();
