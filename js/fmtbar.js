// Phones and tablets: a formatting bar that stays just above the keyboard for as long as you're typing in a note —
// like Notes and OneNote — instead of buttons that only appear once text is selected. Tapping it never takes the
// keyboard or the selection away from the note.
(function () {
  const ICON = {
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    ul: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="18" r="1.2"/>',
    ol: '<path d="M10 6h11M10 12h11M10 18h11M3.5 4.5 5 4v5M3.5 15.5c.5-1 2.5-1 2.5.4 0 1-2.5 2-2.5 3.1H6"/>',
    todo: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="m8 12 3 3 5-6"/>',
    out: '<path d="M21 6H11M21 12H11M21 18H11M7 8l-4 4 4 4"/>', ind: '<path d="M21 6H11M21 12H11M21 18H11M3 8l4 4-4 4"/>',
    link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M3.5 15h17M10 4.5v15"/>', hide: '<path d="M4 5h16v9H4zM8 11h8M9 19l3 2 3-2"/>'
  };
  const svg = (k) => '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[k] + '</svg>';
  let seenKeys = false;
  function attach(ed, opts) {
    const bar = document.createElement('div'); bar.className = 'fmtbar'; bar.hidden = true; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Formatting');
    const row = document.createElement('div'); row.className = 'fmtrow'; bar.append(row);
    const watched = [];
    const btn = (label, html, run, on, cls) => {
      const b = document.createElement('button'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = html; if (cls) b.className = cls;
      b.addEventListener('click', () => { run(); paint(); }); if (on) watched.push([b, on]); return b;
    };
    const cmd = (c, v) => () => ed.execCommand(c, false, v);
    const fmt = (f) => () => ed.formatter.match(f);
    const near = (sel) => ed.dom.getParent(ed.selection.getNode(), sel);
    const heading = () => { const now = near('h1,h2,h3'); const next = !now ? 'h2' : now.nodeName === 'H2' ? 'h3' : 'p'; ed.execCommand('FormatBlock', false, next); };
    const paintText = (name, colour) => { const same = ed.formatter.match(name, { value: colour }); ed.execCommand(same ? 'mceRemoveTextcolor' : 'mceApplyTextcolor', name, same ? undefined : colour); };
    // Cut / Copy / Paste lead the bar whenever text is selected (Apple's own bubble works as usual too).
    const clip = document.createElement('div'); clip.className = 'fmt-clip'; clip.hidden = true;
    const act = (name) => () => { ed.focus(); let ok = false; try { ok = ed.getDoc().execCommand(name); } catch (e) { /* not allowed */ } if (ok) { if (name === 'cut') { ed.undoManager.add(); ed.dispatch('input'); } opts.toast(name === 'cut' ? 'Cut' : 'Copied'); } else opts.toast('Couldn\u2019t ' + name + ' \u2014 hold the text and use the phone\u2019s menu'); };
    const paste = async () => {
      const bm = ed.selection.getBookmark(2, true); let html = '', text = '';
      try {
        const items = await navigator.clipboard.read();
        for (const it of items) { if (it.types.includes('text/html')) html = await (await it.getType('text/html')).text(); if (it.types.includes('text/plain')) text = await (await it.getType('text/plain')).text(); }
      } catch (e) { return; } // you said no to Apple's Paste prompt
      if (ed.removed || (!html && !text)) return;
      ed.focus(); ed.selection.moveToBookmark(bm); ed.execCommand('mceInsertClipboardContent', false, html ? { html } : { text });
    };
    clip.append(btn('Cut', 'Cut', act('cut')), btn('Copy', 'Copy', act('copy')), btn('Paste', 'Paste', paste));
    // The full toolbar (fonts, alignment, callouts, pictures…) is tucked away on a phone; this shows it at the top of the note.
    const more = () => { const f = ed.iframeElement, was = f.getBoundingClientRect().top; document.body.classList.toggle('more-tools'); ed.dispatch('ResizeContent'); window.scrollBy(0, f.getBoundingClientRect().top - was); };
    row.append(clip,
      btn('Bold', '<b>B</b>', cmd('Bold'), fmt('bold')), btn('Italic', '<i>I</i>', cmd('Italic'), fmt('italic')), btn('Underline', '<u>U</u>', cmd('Underline'), fmt('underline')),
      btn('Highlight', '<span class="fmt-hl">A</span>', () => paintText('hilitecolor', '#fff2a8')), btn('Red text', '<span class="fmt-red">A</span>', () => paintText('forecolor', '#c0392b')),
      btn('Heading', '<b class="fmt-h">H</b>', heading, () => !!near('h1,h2,h3')),
      btn('Bullets', svg('ul'), cmd('InsertUnorderedList'), () => { const l = near('ul,ol'); return !!l && l.nodeName === 'UL' && !near('li[data-todo]'); }),
      btn('Numbers', svg('ol'), cmd('InsertOrderedList'), () => { const l = near('ul,ol'); return !!l && l.nodeName === 'OL'; }),
      btn('To-do', svg('todo'), () => opts.todo(ed), () => !!near('li[data-todo]')),
      btn('Indent', svg('ind'), cmd('Indent')), btn('Outdent', svg('out'), cmd('Outdent')),
      btn('Undo', svg('undo'), cmd('Undo')), btn('Redo', svg('redo'), cmd('Redo')),
      btn('Link', svg('link'), cmd('mceLink')), btn('Table', svg('table'), () => ed.execCommand('mceInsertTable', false, { rows: 2, columns: 2 })),
      ...(opts.compact() ? [btn('More tools', '<span class="fmt-more">More</span>', more, () => document.body.classList.contains('more-tools'))] : []));
    bar.append(btn('Hide keyboard', svg('hide'), () => { ed.getBody().blur(); if (document.activeElement) document.activeElement.blur(); }, null, 'fmt-done'));
    // Keep the caret, the selection and the keyboard: the note must not lose focus to a button.
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    bar.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); });
    document.body.append(bar);
    let raf = 0; const paint = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (bar.hidden || ed.removed) return; const some = !ed.selection.isCollapsed(); if (clip.hidden === some) { clip.hidden = !some; if (some) row.scrollLeft = 0; } for (const [b, on] of watched) { let v = false; try { v = on(); } catch (e) { /* mid-edit */ } b.classList.toggle('on', v); } }); };
    let gone = 0;
    // Once this phone's on-screen keyboard has been seen, the bar comes and goes with it: with the keyboard down the
    // bottom tabs are back, even if the note still has the cursor. (With a real keyboard attached it just stays.)
    const vv = window.visualViewport, up = () => !!vv && window.innerHeight - vv.height > 120;
    const follow = () => { if (ed.removed || !opts.compact()) return; if (up()) { seenKeys = true; if (ed.hasFocus()) show(); } else if (seenKeys && !bar.hidden) { clearTimeout(gone); gone = setTimeout(() => { if (!up()) { bar.hidden = true; document.body.classList.remove('typing-note'); opts.place(); } }, 250); } };
    if (vv) { vv.addEventListener('resize', follow); ed.on('remove', () => vv.removeEventListener('resize', follow)); }
    const show = () => { clearTimeout(gone); if (bar.hidden) { bar.hidden = false; document.body.classList.add('typing-note'); } opts.place(); paint(); };
    const hide = () => { clearTimeout(gone); gone = setTimeout(() => { bar.hidden = true; document.body.classList.remove('typing-note'); }, 120); };
    // The line being typed on is kept clear of the bar and the keyboard. Only ever moves when it would be covered.
    let cf = 0; const clear = () => { cancelAnimationFrame(cf); cf = requestAnimationFrame(() => {
      if (bar.hidden || ed.removed) return;
      const r = ed.selection.getRng(); if (!r.collapsed) return; // selecting: leave the page still
      let box = r.getClientRects()[0]; if (!box) { const n = r.startContainer.nodeType === 1 ? (r.startContainer.childNodes[r.startOffset] || r.startContainer) : r.startContainer.parentNode; box = n.getBoundingClientRect && n.getBoundingClientRect(); }
      if (!box) return;
      const bottom = ed.iframeElement.getBoundingClientRect().top + Math.min(box.bottom, box.top + 40), over = bottom - (bar.getBoundingClientRect().top - 10);
      if (over > 0) window.scrollBy(0, Math.ceil(over));
    }); };
    ed.on('focus', () => { show(); setTimeout(clear, 350); setTimeout(follow, 900); }); ed.on('blur', hide);
    ed.on('NodeChange', paint); ed.on('input', clear);
    ed.on('remove', () => { document.body.classList.remove('more-tools'); clearTimeout(gone); bar.remove(); document.body.classList.remove('typing-note'); });
  }
  window.NCFmtBar = { attach };
})();
