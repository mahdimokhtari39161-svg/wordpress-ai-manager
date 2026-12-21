function getWordPressConfig() {
  const site = process.env.WP_SITE_URL;
  const username = process.env.WP_USERNAME;
  const password = process.env.WP_APPLICATION_PASSWORD;
  const bridgeToken = process.env.WP_BRIDGE_TOKEN;

  if (!site || (!bridgeToken && (!username || !password))) {
    const error = new Error("WordPress connection is not configured. Set WP_SITE_URL and either WP_BRIDGE_TOKEN or WP_USERNAME/WP_APPLICATION_PASSWORD.");
    error.status = 503;
    throw error;
  }

  let parsed;
  try { parsed = new URL(site); }
  catch {
    const error = new Error("WP_SITE_URL is not a valid URL.");
    error.status = 400;
    throw error;
  }

  if (!["https:", "http:"].includes(parsed.protocol)) {
    const error = new Error("WordPress URL must use HTTP or HTTPS.");
    error.status = 400;
    throw error;
  }
  if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") {
    const error = new Error("HTTPS is required for the WordPress connection in production.");
    error.status = 400;
    throw error;
  }

  return {
    baseUrl: parsed.origin,
    ajaxUrl: parsed.origin + "/wp-admin/admin-ajax.php",
    bridgeToken: bridgeToken || "",
    authorization: username && password
      ? "Basic " + Buffer.from(username + ":" + password.replace(/\s+/g, "")).toString("base64")
      : ""
  };
}

function normalizeRoute(path) {
  const clean = String(path || "").replace(/^\/+/, "");
  if (/^(wp\/v2|wc\/v3|wam\/v1)\//.test(clean)) return "/" + clean;
  return "/wp/v2/" + clean;
}

async function wpRequest(path, options = {}) {
  const config = getWordPressConfig();
  const route = normalizeRoute(path);
  const method = String(options.method || "GET").toUpperCase();
  let response;

  if (config.bridgeToken) {
    const form = new URLSearchParams({
      action: "wam_secure_bridge",
      token: config.bridgeToken,
      route,
      method,
      body: options.body ? JSON.stringify(options.body) : ""
    });
    response = await fetch(config.ajaxUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(options.timeout || 30000)
    });
  } else {
    response = await fetch(config.baseUrl + "/wp-json" + route, {
      method,
      headers: {
        "Authorization": config.authorization,
        "Accept": "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeout || 30000)
    });
  }

  const text = await response.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; }
  catch { payload = { message: text.slice(0, 1000) }; }

  if (config.bridgeToken && payload && typeof payload.success === "boolean") {
    if (!payload.success) {
      const error = new Error(payload.data?.message || "WordPress secure bridge returned status " + response.status);
      error.status = response.status === 401 || response.status === 403 ? 502 : response.status;
      error.code = payload.data?.code || "WAM_BRIDGE_ERROR";
      throw error;
    }
    return payload.data;
  }

  if (!response.ok) {
    const error = new Error(payload?.message || "WordPress API returned status " + response.status);
    error.status = response.status === 401 || response.status === 403 ? 502 : response.status;
    error.code = payload?.code || "WORDPRESS_API_ERROR";
    throw error;
  }
  return payload;
}

async function testWordPressConnection() {
  const config = getWordPressConfig();
  const endpoint = config.bridgeToken
    ? config.ajaxUrl + " (secure bridge)"
    : config.baseUrl + "/wp-json/wp/v2/users/me?context=edit";

  try {
    const payload = await wpRequest("wp/v2/users/me?context=edit");
    return {
      connected: true,
      username: payload.slug || payload.name || "WordPress user",
      roles: payload.roles || [],
      method: config.bridgeToken ? "secure-bridge" : "application-password"
    };
  } catch (cause) {
    const error = new Error(
      "اتصال وردپرس ناموفق بود.\n" +
      "نشانی: " + endpoint + "\n" +
      "شرح: " + (cause?.message || "خطای نامشخص")
    );
    error.status = 502;
    error.code = cause?.code || "WORDPRESS_CONNECTION_FAILED";
    throw error;
  }
}

function clampPage(value) {
  return Math.max(1, Math.min(Number(value) || 1, 1000));
}

function clampPerPage(value, max = 50) {
  return Math.max(1, Math.min(Number(value) || 20, max));
}

async function getPublishedPosts(limit = 20) {
  const perPage = clampPerPage(limit, 50);
  const fields = "_fields=id,date,slug,status,link,title,excerpt,content";
  const [posts, pages] = await Promise.all([
    wpRequest("wp/v2/posts?status=publish&per_page=" + perPage + "&" + fields),
    wpRequest("wp/v2/pages?status=publish&per_page=" + perPage + "&" + fields)
  ]);
  return [
    ...posts.map(item => ({ ...item, _contentType: "post" })),
    ...pages.map(item => ({ ...item, _contentType: "page" }))
  ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, perPage);
}

async function listContent({ type = "posts", search = "", status = "any", page = 1, perPage = 20 } = {}) {
  if (!["posts", "pages"].includes(type)) throw Object.assign(new Error("نوع محتوا معتبر نیست."), { status: 400 });
  const params = new URLSearchParams({
    context: "edit",
    per_page: String(clampPerPage(perPage, 50)),
    page: String(clampPage(page)),
    orderby: "modified",
    order: "desc",
    _fields: "id,date,modified,slug,status,link,title,excerpt,content,featured_media"
  });
  if (search) params.set("search", String(search).slice(0, 120));
  if (status !== "any") params.set("status", status);
  else params.set("status", "publish,draft,pending,private,future");
  return wpRequest("wp/v2/" + type + "?" + params.toString());
}

async function createContent(type, data) {
  if (!["posts", "pages"].includes(type)) throw Object.assign(new Error("نوع محتوا معتبر نیست."), { status: 400 });
  if (!data || !String(data.title || "").trim()) throw Object.assign(new Error("عنوان محتوا الزامی است."), { status: 400 });
  return wpRequest("wp/v2/" + type, {
    method: "POST",
    body: {
      title: String(data.title).slice(0, 180),
      content: String(data.content || ""),
      excerpt: String(data.excerpt || "").slice(0, 1000),
      status: data.status === "publish" && data.confirmPublish === true ? "publish" : (["draft", "pending", "private"].includes(data.status) ? data.status : "draft"),
      ...(data.slug ? { slug: String(data.slug).slice(0, 180) } : {}),
      ...(Number(data.featured_media) > 0 ? { featured_media: Number(data.featured_media) } : {})
    }
  });
}

async function updateContent(type, id, data) {
  if (!["posts", "pages"].includes(type) || !Number.isInteger(Number(id)) || Number(id) < 1) {
    throw Object.assign(new Error("شناسه محتوا معتبر نیست."), { status: 400 });
  }
  const body = {};
  for (const key of ["title", "content", "excerpt", "slug", "status", "featured_media"]) {
    if (Object.prototype.hasOwnProperty.call(data || {}, key)) body[key] = data[key];
  }
  if (!Object.keys(body).length) throw Object.assign(new Error("هیچ تغییری برای ذخیره ارسال نشده است."), { status: 400 });
  if (body.title) body.title = String(body.title).slice(0, 180);
  if (body.excerpt) body.excerpt = String(body.excerpt).slice(0, 1000);
  if (body.featured_media !== undefined) body.featured_media = Math.max(0, Number(body.featured_media) || 0);
  return wpRequest("wp/v2/" + type + "/" + Number(id), { method: "POST", body });
}

async function updateSeoMeta(id, meta) {
  return wpRequest("wam/v1/seo/" + Number(id), { method: "POST", body: meta });
}

async function listMedia({ search = "", page = 1, perPage = 24 } = {}) {
  const params = new URLSearchParams({
    context: "edit", per_page: String(clampPerPage(perPage, 50)), page: String(clampPage(page)),
    media_type: "image", _fields: "id,date,slug,source_url,alt_text,media_details,mime_type,title"
  });
  if (search) params.set("search", String(search).slice(0, 120));
  return wpRequest("wp/v2/media?" + params.toString());
}

async function uploadMedia({ filename, mimeType, dataBase64, altText = "" }) {
  if (!/^(image\/jpeg|image\/png|image\/webp|image\/gif)$/.test(String(mimeType || ""))) {
    throw Object.assign(new Error("فرمت تصویر پشتیبانی نمی‌شود."), { status: 415 });
  }
  if (!dataBase64 || String(dataBase64).length > 9000000) {
    throw Object.assign(new Error("حجم تصویر بیش از حد مجاز است."), { status: 413 });
  }
  return wpRequest("wam/v1/media", {
    method: "POST",
    body: { filename: String(filename || "image").slice(0, 180), mime_type: mimeType, data_base64: dataBase64, alt_text: String(altText || "").slice(0, 300) },
    timeout: 60000
  });
}

async function listProductCategories({ search = "", perPage = 100 } = {}) {
  const params = new URLSearchParams({ per_page: String(clampPerPage(perPage, 100)), hide_empty: "false" });
  if (search) params.set("search", String(search).slice(0, 100));
  return wpRequest("wc/v3/products/categories?" + params.toString());
}

async function listProducts({ search = "", page = 1, perPage = 20, status = "" } = {}) {
  const params = new URLSearchParams({
    per_page: String(clampPerPage(perPage, 50)), page: String(clampPage(page)),
    orderby: "date", order: "desc"
  });
  if (search) params.set("search", String(search).slice(0, 120));
  if (status) params.set("status", status);
  return wpRequest("wc/v3/products?" + params.toString());
}

async function createProduct(data) {
  const name = String(data?.name || "").trim();
  if (!name) throw Object.assign(new Error("نام محصول الزامی است."), { status: 400 });
  const body = {
    name: name.slice(0, 180),
    type: ["simple", "variable", "grouped", "external"].includes(data.type) ? data.type : "simple",
    status: data.status === "publish" ? "draft" : "draft",
    description: String(data.description || ""),
    short_description: String(data.short_description || ""),
    regular_price: data.regular_price === "" ? "" : String(data.regular_price || ""),
    sale_price: data.sale_price === "" ? "" : String(data.sale_price || ""),
    catalog_visibility: ["visible", "catalog", "search", "hidden"].includes(data.catalog_visibility) ? data.catalog_visibility : "visible",
    manage_stock: Boolean(data.manage_stock),
    stock_status: ["instock", "outofstock", "onbackorder"].includes(data.stock_status) ? data.stock_status : "instock",
    ...(data.manage_stock ? { stock_quantity: Math.max(0, Number(data.stock_quantity) || 0) } : {}),
    ...(Array.isArray(data.images) && data.images.length
      ? { images: data.images.map(image => ({ id: Number(image.id) })).filter(image => image.id > 0) }
      : (Number(data.featured_media) > 0 ? { images: [{ id: Number(data.featured_media) }] } : {}))
  };
  if (data.categories) body.categories = data.categories;
  if (data.attributes) body.attributes = data.attributes;
  if (data.dimensions) body.dimensions = {
    length: String(data.dimensions.length || ""),
    width: String(data.dimensions.width || ""),
    height: String(data.dimensions.height || "")
  };
  return wpRequest("wc/v3/products", { method: "POST", body });
}

async function updateProduct(id, data) {
  const productId = Number(id);
  if (!Number.isInteger(productId) || productId < 1) throw Object.assign(new Error("شناسه محصول معتبر نیست."), { status: 400 });
  const allowed = ["name", "description", "short_description", "regular_price", "sale_price", "status", "catalog_visibility", "manage_stock", "stock_quantity", "stock_status", "categories", "images", "attributes", "dimensions"];
  const body = {};
  for (const key of allowed) if (Object.prototype.hasOwnProperty.call(data || {}, key)) body[key] = data[key];
  if (!Object.keys(body).length) throw Object.assign(new Error("تغییری برای ذخیره وجود ندارد."), { status: 400 });
  if (body.status === "publish" && data.confirmPublish !== true) {
    throw Object.assign(new Error("برای انتشار محصول باید تأیید انتشار صریح ارسال شود."), { status: 400 });
  }
  delete body.confirmPublish;
  return wpRequest("wc/v3/products/" + productId, { method: "PUT", body });
}

async function listOrders({ search = "", page = 1, perPage = 20, status = "" } = {}) {
  const params = new URLSearchParams({ per_page: String(clampPerPage(perPage, 50)), page: String(clampPage(page)), orderby: "date", order: "desc" });
  if (search) params.set("search", String(search).slice(0, 100));
  if (status) params.set("status", status);
  return wpRequest("wc/v3/orders?" + params.toString());
}

async function updateOrderStatus(id, status) {
  const allowed = ["pending", "processing", "on-hold", "completed", "cancelled", "refunded", "failed"];
  if (!allowed.includes(status)) throw Object.assign(new Error("وضعیت سفارش معتبر نیست."), { status: 400 });
  return wpRequest("wc/v3/orders/" + Number(id), { method: "PUT", body: { status } });
}

async function listCustomers({ search = "", page = 1, perPage = 20 } = {}) {
  const params = new URLSearchParams({ per_page: String(clampPerPage(perPage, 50)), page: String(clampPage(page)) });
  if (search) params.set("search", String(search).slice(0, 100));
  return wpRequest("wc/v3/customers?" + params.toString());
}

async function getWooSummary() {
  const [products, orders] = await Promise.all([
    wpRequest("wc/v3/reports/products/totals"),
    wpRequest("wc/v3/reports/orders/totals")
  ]);
  return { products, orders };
}

async function updateMedia(id, data) {
  const mediaId = Number(id);
  if (!Number.isInteger(mediaId) || mediaId < 1) throw Object.assign(new Error("شناسه تصویر معتبر نیست."), { status: 400 });
  return wpRequest("wam/v1/media/" + mediaId, {
    method: "POST",
    body: {
      ...(Object.prototype.hasOwnProperty.call(data || {}, "altText") ? { alt_text: String(data.altText).slice(0, 300) } : {}),
      ...(Object.prototype.hasOwnProperty.call(data || {}, "title") ? { title: String(data.title).slice(0, 180) } : {})
    }
  });
}

async function updateInquiryStatus(id, status) {
  const allowed = ["new", "contacted", "quoted", "closed"];
  if (!allowed.includes(status)) throw Object.assign(new Error("وضعیت استعلام معتبر نیست."), { status: 400 });
  return wpRequest("wam/v1/inquiries/" + encodeURIComponent(String(id)), { method: "POST", body: { status } });
}

async function getInquiries() {
  const result = await wpRequest("wam/v1/inquiries");
  return result.inquiries || [];
}

async function getActivity() {
  const result = await wpRequest("wam/v1/activity");
  return result.activity || [];
}

async function getBackups() {
  const result = await wpRequest("wam/v1/backups");
  return result.backups || [];
}

async function restoreBackup(id) {
  return wpRequest("wam/v1/backups/" + encodeURIComponent(String(id)) + "/restore", { method: "POST", body: {} });
}

module.exports = {
  wpRequest, testWordPressConnection, getPublishedPosts, listContent, createContent, updateContent, updateSeoMeta,
  listMedia, uploadMedia, updateMedia, listProducts, listProductCategories, createProduct, updateProduct, listOrders, updateOrderStatus,
  listCustomers, getWooSummary, getInquiries, getActivity, getBackups, restoreBackup
};
