// Local store: every device keeps a complete copy in IndexedDB. Records carry
// `updated` (ms since epoch, the merge key), `dirty` (1 = not yet uploaded) and
// `etag` (the OneDrive version last seen for this record).
(function () {
  const db = new Dexie('notecompanion');
  db.version(1).stores({
    notebooks: 'id, updated, deleted, dirty, order',
    sections: 'id, notebookId, updated, deleted, dirty, order',
    pages: 'id, sectionId, notebookId, inbox, updated, deleted, dirty, title, *tags',
    assets: 'id, updated, deleted, dirty',
    meta: 'key'
  });
  db.version(2).stores({
    notebooks: 'id, updated, deleted, dirty, order',
    sections: 'id, notebookId, updated, deleted, dirty, order',
    pages: 'id, sectionId, notebookId, inbox, updated, deleted, dirty, title, *tags',
    assets: 'id, updated, deleted, dirty',
    versions: 'id, pageId, updated, deleted, dirty',
    meta: 'key'
  });
  // `shift` is device-only: never synced, never backed up, purged after 7 days unless kept.
  db.version(3).stores({
    notebooks: 'id, updated, deleted, dirty, order',
    sections: 'id, notebookId, updated, deleted, dirty, order',
    pages: 'id, sectionId, notebookId, inbox, updated, deleted, dirty, title, *tags',
    assets: 'id, updated, deleted, dirty',
    versions: 'id, pageId, updated, deleted, dirty',
    meta: 'key',
    shift: 'id, mode, status, created'
  });

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  }));
  const now = () => Date.now();

  const meta = {
    async get(key, fallback) { const r = await db.meta.get(key); return r ? r.value : fallback; },
    async set(key, value) { await db.meta.put({ key, value }); }
  };

  async function deviceName() {
    let d = await meta.get('device');
    if (!d) {
      const ua = navigator.userAgent;
      const kind = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad'
        : /iPhone/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Device';
      d = kind + '-' + Math.random().toString(36).slice(2, 6);
      await meta.set('device', d);
    }
    return d;
  }

  const stamp = (rec) => Object.assign(rec, { updated: now(), dirty: 1 });

  const notebooks = {
    all: () => db.notebooks.where('deleted').equals(0).and((n) => !n.archived).sortBy('order'),
    archived: () => db.notebooks.where('deleted').equals(0).and((n) => !!n.archived).sortBy('order'),
    get: (id) => db.notebooks.get(id),
    async create(name) {
      const order = (await db.notebooks.count()) + 1;
      const rec = { id: uuid(), name, order, created: now(), deleted: 0, etag: null };
      await db.notebooks.put(stamp(rec)); return rec;
    },
    async update(id, patch) { await db.notebooks.update(id, stamp(Object.assign({}, patch))); },
    async remove(id) {
      const secs = await db.sections.where('notebookId').equals(id).toArray();
      for (const s of secs) await sections.remove(s.id);
      await db.notebooks.update(id, stamp({ deleted: 1 }));
    }
  };

  const sections = {
    forNotebook: (notebookId) => db.sections.where('notebookId').equals(notebookId).and((s) => !s.deleted).sortBy('order'),
    get: (id) => db.sections.get(id),
    async create(notebookId, name) {
      const order = (await db.sections.where('notebookId').equals(notebookId).count()) + 1;
      const rec = { id: uuid(), notebookId, name, order, created: now(), deleted: 0, etag: null };
      await db.sections.put(stamp(rec)); return rec;
    },
    async update(id, patch) { await db.sections.update(id, stamp(Object.assign({}, patch))); },
    // Fold one section into another: its pages move across (a Category property naming the old section follows), then it goes.
    async merge(fromId, intoId) {
      const from = await db.sections.get(fromId), into = await db.sections.get(intoId);
      if (!from || !into || fromId === intoId) return 0;
      const pgs = (await db.pages.where('sectionId').equals(fromId).toArray()).filter((p) => !p.deleted);
      let order = now();
      for (const p of pgs) {
        const props = (p.props || []).map((x) => (x.k === 'Category' && x.v === from.name ? { k: x.k, v: into.name } : x));
        await pages.update(p.id, { sectionId: intoId, notebookId: into.notebookId, inbox: 0, props, order: order++ });
      }
      await db.sections.update(fromId, stamp({ deleted: 1 }));
      return pgs.length;
    },
    async remove(id) {
      const pgs = await db.pages.where('sectionId').equals(id).toArray();
      for (const p of pgs) if (!p.deleted) await pages.remove(p.id);
      await db.sections.update(id, stamp({ deleted: 1 }));
    }
  };

  // The first edit since a page last matched OneDrive keeps that matching version beside it as `base` (this device only),
  // so if another device edited the page too, sync can tell who changed what and merge them (js/merge.js).
  const edit = (id, patch) => db.transaction('rw', db.pages, async () => {
    const cur = await db.pages.get(id); if (!cur) return;
    const next = stamp(Object.assign({}, patch));
    if (!cur.dirty && cur.etag) { const b = Object.assign({}, cur); delete b.base; delete b.dirty; delete b.etag; delete b.synced; next.base = b; }
    await db.pages.update(id, next);
  });
  // Every live page without its (heavy) text, kept in memory between screens: enough for counts, lists and app tiles.
  // Dexie's hooks drop it whenever any page changes; `forgetLite` is for changes made in another window.
  const HEAVY = ['html', 'md', 'ink', 'annots', 'base', 'thumb'];
  let lite = null, liteTurn = 0;
  const forgetLite = () => { lite = null; liteTurn++; };
  for (const h of ['creating', 'updating', 'deleting']) db.pages.hook(h, forgetLite);
  const readLite = () => {
    if (lite) return lite;
    const turn = liteTurn, out = [];
    const job = db.pages.where('deleted').equals(0).each((p) => { if (p.kind === 'app') { out.push(p); return; } const q = {}; for (const k in p) if (!HEAVY.includes(k)) q[k] = p[k]; out.push(q); }).then(() => { if (turn !== liteTurn) lite = null; return out; });
    lite = job; job.catch(() => { lite = null; });
    return job;
  };
  const pages = {
    lite: async () => (await readLite()).slice(), forgetLite,
    get: (id) => db.pages.get(id),
    inbox: () => db.pages.where('inbox').equals(1).and((p) => !p.deleted).reverse().sortBy('updated'),
    forSection: (sectionId) => db.pages.where('sectionId').equals(sectionId).and((p) => !p.deleted).sortBy('title'),
    live: () => db.pages.where('deleted').equals(0).toArray(),
    recent: (n) => db.pages.where('deleted').equals(0).reverse().sortBy('updated').then((a) => a.slice(0, n)),
    byTitle: async (title) => (await db.pages.where('title').equalsIgnoreCase(title).and((p) => !p.deleted).first()),
    async create(fields) {
      const rec = Object.assign({
        id: uuid(), notebookId: null, sectionId: null, inbox: 0, title: '', md: '', html: '', mode: 'wysiwyg',
        tags: [], kind: 'note', assetId: null, pinned: 0, created: now(), order: now(), deleted: 0, etag: null
      }, fields);
      await db.pages.put(stamp(rec)); return rec;
    },
    async update(id, patch) { await edit(id, patch); },
    async remove(id) {
      // To the bin. Its file (a scan, a PDF) stays until the bin lets go of it, so restoring brings everything back.
      await edit(id, { deleted: 1, deletedAt: now() });
    },
    binned: () => db.pages.where('deleted').equals(1).toArray(),
    // Back where it was; its section and notebook come back too if they went.
    async restore(id) {
      const p = await db.pages.get(id); if (!p) return null;
      const s = p.sectionId ? await db.sections.get(p.sectionId) : null, n = p.notebookId ? await db.notebooks.get(p.notebookId) : null;
      const patch = { deleted: 0, deletedAt: null };
      if (!p.inbox && (!s || !n)) Object.assign(patch, { inbox: 1, sectionId: null, notebookId: null });
      if (p.inbox !== 1 && s && n) { if (n.deleted) await db.notebooks.update(n.id, stamp({ deleted: 0 })); if (s.deleted) await db.sections.update(s.id, stamp({ deleted: 0 })); }
      if (p.assetId) { const a = await db.assets.get(p.assetId); if (a && a.deleted && a.blob) await db.assets.update(a.id, stamp({ deleted: 0 })); }
      await edit(id, patch); return Object.assign(p, patch);
    },
    async tags() {
      const all = await pages.live(); const set = new Map();
      for (const p of all) for (const t of (p.tags || [])) set.set(t, (set.get(t) || 0) + 1);
      return [...set.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ tag: t, n }));
    }
  };

  const assets = {
    get: (id) => db.assets.get(id),
    async create(blob, name) {
      const rec = { id: uuid(), name: name || 'file', mime: blob.type || 'application/octet-stream', size: blob.size, blob, created: now(), deleted: 0, etag: null, downloaded: 1 };
      await db.assets.put(stamp(rec)); return rec;
    },
    async remove(id) { await db.assets.update(id, stamp({ deleted: 1, blob: null })); }
  };

  const versions = {
    forPage: (pageId) => db.versions.where('pageId').equals(pageId).and((v) => !v.deleted).reverse().sortBy('updated'),
    async add(page) {
      const rec = { id: uuid(), pageId: page.id, title: page.title || '', html: page.html || '', props: page.props || [], created: now(), deleted: 0, etag: null };
      await db.versions.put(stamp(rec));
      // keep the newest 20 per page
      const all = await versions.forPage(page.id);
      for (const old of all.slice(20)) await db.versions.update(old.id, stamp({ deleted: 1, html: '' }));
      return rec;
    }
  };

  async function pendingCount() {
    const [a, b, c, d, e] = await Promise.all([db.notebooks.where('dirty').equals(1).count(), db.sections.where('dirty').equals(1).count(), db.pages.where('dirty').equals(1).count(), db.assets.where('dirty').equals(1).count(), db.versions.where('dirty').equals(1).count()]);
    return a + b + c + d + e;
  }

  async function exportAll() {
    const [nb, sc, pg] = await Promise.all([db.notebooks.toArray(), db.sections.toArray(), db.pages.toArray()]);
    return { exported: new Date().toISOString(), notebooks: nb, sections: sc, pages: pg };
  }

  window.NCDB = { db, uuid, now, meta, deviceName, notebooks, sections, pages, assets, versions, pendingCount, exportAll };
})();
