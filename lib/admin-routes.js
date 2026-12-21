const {
  listContent, createContent, updateContent, updateSeoMeta, listMedia, uploadMedia, updateMedia,
  listProducts, listProductCategories, createProduct, updateProduct, listOrders, updateOrderStatus, listCustomers,
  getInquiries, updateInquiryStatus, getActivity, getBackups, restoreBackup
} = require("./wordpress");
const { getConfig: getGscConfig, querySearchConsole } = require("./search-console");
const { createAssistantPlan, executeAssistantAction } = require("./assistant-actions");

function registerAdminRoutes(app, { sanitizeHtml }) {
  app.get("/api/admin/content", async (req, res, next) => {
    try {
      const type = req.query.type === "pages" ? "pages" : "posts";
      const items = await listContent({
        type,
        search: String(req.query.search || ""),
        status: String(req.query.status || "any"),
        page: req.query.page,
        perPage: req.query.perPage
      });
      res.json({ items, type });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/content/:type/:id", async (req, res, next) => {
    try {
      const type = req.params.type === "pages" ? "pages" : "posts";
      if (!["posts", "pages"].includes(req.params.type)) return res.status(400).json({ error: "نوع محتوا معتبر نیست." });
      const item = await require("./wordpress").wpRequest("wp/v2/" + type + "/" + Number(req.params.id) + "?context=edit");
      res.json({ item });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/content/:type", async (req, res, next) => {
    try {
      const type = req.params.type === "pages" ? "pages" : "posts";
      if (!["posts", "pages"].includes(req.params.type)) return res.status(400).json({ error: "نوع محتوا معتبر نیست." });
      if (req.body?.status === "publish" && req.body?.confirmPublish !== true) return res.status(400).json({ error: "برای انتشار محتوای تازه باید تأیید انتشار را صریحاً اعلام کنی." });
      const content = sanitizeHtml(String(req.body?.content || ""), {
        allowedTags: ["h1","h2","h3","h4","p","ul","ol","li","strong","em","a","blockquote","br","figure","img"],
        allowedAttributes: { a: ["href","title"], img: ["src","alt","width","height"], figure: ["class"] },
        allowedSchemes: ["http","https","mailto"]
      });
      const item = await createContent(type, { ...req.body, content });
      if (req.body?.seo && typeof req.body.seo === "object" && item?.id) {
        await updateSeoMeta(item.id, req.body.seo);
      }
      const message = item?.status === "publish" ? "محتوا منتشر شد." : "محتوا به‌صورت پیش‌نویس ذخیره شد.";
      res.status(201).json({ saved: true, item, message });
    } catch (error) { next(error); }
  });

  app.put("/api/admin/content/:type/:id", async (req, res, next) => {
    try {
      if (!["posts", "pages"].includes(req.params.type)) return res.status(400).json({ error: "نوع محتوا معتبر نیست." });
      const body = { ...req.body };
      if (body.status === "publish" && body.confirmPublish !== true) return res.status(400).json({ error: "برای انتشار محتوا باید تأیید انتشار را صریحاً اعلام کنی." });
      if (Object.prototype.hasOwnProperty.call(body, "content")) {
        body.content = sanitizeHtml(String(body.content || ""), {
          allowedTags: ["h1","h2","h3","h4","p","ul","ol","li","strong","em","a","blockquote","br","figure","img"],
          allowedAttributes: { a: ["href","title"], img: ["src","alt","width","height"], figure: ["class"] },
          allowedSchemes: ["http","https","mailto"]
        });
      }
      const item = await updateContent(req.params.type, req.params.id, body);
      if (body.seo && typeof body.seo === "object") await updateSeoMeta(req.params.id, body.seo);
      res.json({ saved: true, item, message: "تغییرات محتوا ذخیره شد." });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/content/:type/:id/seo", async (req, res, next) => {
    try {
      if (!["posts", "pages"].includes(req.params.type)) return res.status(400).json({ error: "نوع محتوا معتبر نیست." });
      const saved = await updateSeoMeta(req.params.id, {
        rank_math_title: String(req.body?.title || "").slice(0, 180),
        rank_math_description: String(req.body?.description || "").slice(0, 320),
        rank_math_focus_keyword: String(req.body?.focusKeyword || "").slice(0, 120)
      });
      res.json({ saved: true, meta: saved });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/media", async (req, res, next) => {
    try {
      const items = await listMedia({ search: req.query.search, page: req.query.page, perPage: req.query.perPage });
      res.json({ items });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/media/upload", async (req, res, next) => {
    try {
      const item = await uploadMedia({
        filename: req.body?.filename,
        mimeType: req.body?.mimeType,
        dataBase64: req.body?.dataBase64,
        altText: req.body?.altText
      });
      res.status(201).json({ uploaded: true, item });
    } catch (error) { next(error); }
  });

  app.put("/api/admin/media/:id", async (req, res, next) => {
    try {
      const item = await updateMedia(req.params.id, { altText: req.body?.altText, title: req.body?.title });
      res.json({ saved: true, item });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/product-categories", async (_req, res, next) => {
    try { res.json({ items: await listProductCategories() }); } catch (error) { next(error); }
  });

  app.get("/api/admin/products", async (req, res, next) => {
    try {
      const items = await listProducts({ search: req.query.search, page: req.query.page, perPage: req.query.perPage, status: req.query.status });
      res.json({ items });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/products", async (req, res, next) => {
    try {
      const item = await createProduct(req.body || {});
      res.status(201).json({ saved: true, item, message: "محصول به‌صورت پیش‌نویس ایجاد شد." });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/products/:id/seo", async (req, res, next) => {
    try {
      const saved = await updateSeoMeta(req.params.id, {
        rank_math_title: String(req.body?.title || "").slice(0, 180),
        rank_math_description: String(req.body?.description || "").slice(0, 320),
        rank_math_focus_keyword: String(req.body?.focusKeyword || "").slice(0, 120)
      });
      res.json({ saved: true, meta: saved });
    } catch (error) { next(error); }
  });

  app.put("/api/admin/products/:id", async (req, res, next) => {
    try {
      const item = await updateProduct(req.params.id, req.body || {});
      res.json({ saved: true, item, message: "محصول به‌روزرسانی شد." });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/orders", async (req, res, next) => {
    try {
      const items = await listOrders({ search: req.query.search, page: req.query.page, perPage: req.query.perPage, status: req.query.status });
      res.json({ items });
    } catch (error) { next(error); }
  });

  app.put("/api/admin/orders/:id/status", async (req, res, next) => {
    try {
      const item = await updateOrderStatus(req.params.id, String(req.body?.status || ""));
      res.json({ saved: true, item, message: "وضعیت سفارش به‌روزرسانی شد." });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/customers", async (req, res, next) => {
    try {
      const items = await listCustomers({ search: req.query.search, page: req.query.page, perPage: req.query.perPage });
      res.json({ items });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/inquiries", async (_req, res, next) => {
    try { res.json({ items: await getInquiries() }); } catch (error) { next(error); }
  });

  app.put("/api/admin/inquiries/:id/status", async (req, res, next) => {
    try {
      const result = await updateInquiryStatus(req.params.id, String(req.body?.status || ""));
      res.json({ saved: true, result });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/activity", async (_req, res, next) => {
    try { res.json({ items: await getActivity() }); } catch (error) { next(error); }
  });

  app.get("/api/admin/backups", async (_req, res, next) => {
    try { res.json({ items: await getBackups() }); } catch (error) { next(error); }
  });

  app.post("/api/admin/backups/:id/restore", async (req, res, next) => {
    try { res.json(await restoreBackup(req.params.id)); } catch (error) { next(error); }
  });

  app.post("/api/admin/assistant/plan", async (req, res, next) => {
    try {
      const plan = await createAssistantPlan(req.body?.instruction);
      res.json(plan);
    } catch (error) { next(error); }
  });

  app.post("/api/admin/assistant/execute", async (req, res, next) => {
    try {
      const action = req.body?.action;
      const result = await executeAssistantAction(action, sanitizeHtml);
      res.json(result);
    } catch (error) { next(error); }
  });

  app.get("/api/admin/gsc/status", (_req, res) => {
    const config = getGscConfig();
    res.json({
      configured: config.configured,
      siteUrl: config.configured ? config.siteUrl : null,
      requiredVariables: config.configured ? [] : ["GSC_CLIENT_ID","GSC_CLIENT_SECRET","GSC_REFRESH_TOKEN","GSC_SITE_URL"]
    });
  });

  app.get("/api/admin/gsc/performance", async (req, res, next) => {
    try {
      const days = Math.max(7, Math.min(Number(req.query.days) || 28, 90));
      const end = new Date();
      end.setDate(end.getDate() - 3);
      const start = new Date(end);
      start.setDate(start.getDate() - days + 1);
      const iso = value => value.toISOString().slice(0, 10);
      res.json(await querySearchConsole({ startDate: iso(start), endDate: iso(end), dimensions: ["query","page"], rowLimit: 100 }));
    } catch (error) { next(error); }
  });
}

module.exports = { registerAdminRoutes };
