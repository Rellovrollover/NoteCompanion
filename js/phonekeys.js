// iPhone / iPad: Return makes the new line the keyboard's own way, so the next letter starts as a capital.
// TinyMCE normally builds the new paragraph itself and cancels the key, which leaves the iOS keyboard not knowing
// a new line has begun: it stays in lower case (and autocorrect can lose track). In ordinary lines, headings and
// list items the browser's own Return is used instead, then tidied to match what TinyMCE would have made.
// (Tables, code, toggles and empty list items — Return there ends the list — still go through TinyMCE.)
(function () {
  const IOS = /iP(hone|od|ad)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function attach(ed) {
    if (!IOS) return;
    let menuOpen = false, pending = null;
    ed.on('AutocompleterStart AutocompleterUpdate', () => { menuOpen = true; });
    ed.on('AutocompleterEnd', () => { menuOpen = false; });
    // New lines the browser makes are <p>, as TinyMCE's are (the default would be <div>).
    ed.on('init', () => { try { ed.getDoc().execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* older WebKit */ } });

    function plainLine() {
      const rng = ed.selection.getRng(); if (!rng.collapsed) return false;
      const body = ed.getBody(), dom = ed.dom;
      const blk = dom.getParent(rng.startContainer, (n) => n.nodeType === 1 && dom.isBlock(n), body);
      if (!blk || blk === body) return false;
      if (dom.getParent(blk, 'table,pre,details,summary,figure,dl,[contenteditable="false"]', body)) return false;
      if (blk.nodeName === 'P') return !dom.getParent(blk.parentNode, 'li', body);
      if (/^H[1-6]$/.test(blk.nodeName)) return !dom.isEmpty(blk);
      if (blk.nodeName === 'LI') return !dom.isEmpty(blk) && !blk.querySelector('ul,ol,p,div,table');
      return false;
    }

    ed.on('keydown', (e) => {
      if (e.key !== 'Enter' || e.keyCode === 229 || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || (e.isDefaultPrevented ? e.isDefaultPrevented() : e.defaultPrevented) || menuOpen) return;
      if (!plainLine()) return;
      const um = ed.undoManager; if (um.typing) um.typing = false; um.add();
      const body = ed.getBody(), was = body.innerHTML;
      clearTimeout(pending && pending.t);
      pending = { lis: new Set(body.querySelectorAll('li')), t: setTimeout(() => {
        // The browser didn't make a new line after all: let TinyMCE do it.
        if (pending && body.innerHTML === was) { pending = null; ed.undoManager.transact(() => ed.execCommand('mceInsertNewLine', false, {})); }
        pending = null;
      }, 250) };
      e.stopImmediatePropagation(); // skip TinyMCE's Enter handling, but don't cancel the key
    }, true);

    ed.on('input', (e) => {
      if (!pending || (e.inputType && !/^insert(Paragraph|LineBreak)$/.test(e.inputType))) return;
      const before = pending.lis; clearTimeout(pending.t); pending = null;
      tidy(before);
    });

    function tidy(before) {
      const body = ed.getBody(), dom = ed.dom;
      const stray = [...body.children].filter((d) => d.nodeName === 'DIV' && !d.attributes.length);
      if (stray.length) { const bm = ed.selection.getBookmark(2, true); for (const d of stray) dom.rename(d, 'p'); ed.selection.moveToBookmark(bm); }
      // A new list item starts unticked, without the previous one's due date or priority.
      for (const li of body.querySelectorAll('li')) {
        if (before.has(li)) continue;
        if (li.hasAttribute('data-todo')) li.setAttribute('data-todo', '');
        for (const a of ['data-done', 'data-due', 'data-pri', 'data-added']) li.removeAttribute(a);
      }
      const cur = dom.getParent(ed.selection.getNode(), (n) => n.nodeType === 1 && dom.isBlock(n), body);
      if (cur && cur.id && body.querySelectorAll('[id="' + cur.id.replace(/"/g, '') + '"]').length > 1) cur.removeAttribute('id');
      ed.undoManager.add(); ed.nodeChanged();
    }
  }
  window.NCPhoneKeys = { attach, IOS };
})();
