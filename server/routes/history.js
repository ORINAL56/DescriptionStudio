import express from 'express';

export function createHistoryRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const productId = req.query.product_id ? Number(req.query.product_id) : null;
    const pageId = req.query.page_id ? Number(req.query.page_id) : null;
    const q = String(req.query.q || '').trim().toLowerCase();

    const conditions = [];
    const params = [];
    if (productId) {
      conditions.push('h.product_id = ?');
      params.push(productId);
    }
    if (pageId) {
      conditions.push('h.page_id = ?');
      params.push(pageId);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT h.*, pr.name AS product_name, pg.name AS page_name, pg.accent_color
        FROM content_history h
        JOIN products pr ON pr.id = h.product_id
        JOIN pages pg ON pg.id = h.page_id
        ${where}
        ORDER BY h.created_at DESC, h.id DESC
      `)
      .all(...params);

    const filtered = q
      ? rows.filter((r) => `${r.product_name} ${r.header} ${r.angle} ${r.description_text}`.toLowerCase().includes(q))
      : rows;

    res.json(filtered);
  });

  router.get('/products', (req, res) => {
    const pageId = req.query.page_id ? Number(req.query.page_id) : null;
    const q = String(req.query.q || '').trim().toLowerCase();

    const products = db
      .prepare(`
        SELECT pr.*, pg.name AS default_page_name
        FROM products pr
        LEFT JOIN pages pg ON pg.id = pr.default_page_id
        ORDER BY pr.updated_at DESC
      `)
      .all();

    const enriched = [];
    for (const prod of products) {
      const histRows = db
        .prepare(`
          SELECT h.*, pg.name AS page_name, pg.accent_color
          FROM content_history h
          JOIN pages pg ON pg.id = h.page_id
          WHERE h.product_id = ?
          ORDER BY h.created_at DESC, h.id DESC
        `)
        .all(prod.id);

      const scoped = pageId ? histRows.filter((h) => h.page_id === pageId) : histRows;
      if (scoped.length === 0) continue;

      if (q) {
        const hay = `${prod.name} ${prod.category} ${scoped.map((h) => `${h.header} ${h.angle}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const uniqueAngles = [...new Set(scoped.map((h) => h.angle).filter(Boolean))];
      const uniquePages = [...new Map(scoped.map((h) => [h.page_id, { id: h.page_id, name: h.page_name, accent_color: h.accent_color }])).values()];

      enriched.push({
        product_id: prod.id,
        product_name: prod.name,
        category: prod.category,
        base_details: prod.base_details,
        total_posts: scoped.length,
        unique_angles: uniqueAngles,
        pages: uniquePages,
        latest_at: scoped[0].created_at,
        items: scoped,
      });
    }

    res.json(enriched);
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM content_history WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'ไม่พบรายการประวัติที่ต้องการลบ' });
    }
    db.prepare('DELETE FROM content_history WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  return router;
}
