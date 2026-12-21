const { groqChat } = require("./groq");
const {
  listContent, listProducts, createContent, updateContent, createProduct, updateProduct, updateSeoMeta
} = require("./wordpress");

function plain(value, limit = 1200) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

function parseJson(text) {
  const fence = String.fromCharCode(96).repeat(3);
  const clean = String(text || "")
    .replace(new RegExp("^\\s*" + fence + "(?:json)?", "i"), "")
    .replace(new RegExp(fence + "\\s*$"), "")
    .trim();
  return JSON.parse(clean);
}

async function createAssistantPlan(request) {
  const instruction = String(request || "").trim().slice(0, 2000);
  if (!instruction) throw Object.assign(new Error("دستور را بنویس."), { status: 400 });

  const [posts, pages, products] = await Promise.all([
    listContent({ type: "posts", status: "any", perPage: 50 }),
    listContent({ type: "pages", status: "any", perPage: 50 }),
    listProducts({ perPage: 50 })
  ]);

  const postContext = posts.map(item => ({
    id: item.id, type: "posts", title: plain(item.title?.rendered || item.title?.raw, 180),
    status: item.status, excerpt: plain(item.excerpt?.rendered || item.excerpt?.raw, 350)
  }));
  const pageContext = pages.map(item => ({
    id: item.id, type: "pages", title: plain(item.title?.rendered || item.title?.raw, 180),
    status: item.status, excerpt: plain(item.excerpt?.rendered || item.excerpt?.raw, 350)
  }));
  const productContext = products.map(item => ({
    id: item.id, type: "product", name: plain(item.name, 180),
    status: item.status, price: item.price || "", regular_price: item.regular_price || "",
    sale_price: item.sale_price || "", stock_status: item.stock_status || "",
    categories: (item.categories || []).map(category => category.name).slice(0, 8)
  }));

  const prompt = [
    "تو برنامه‌ریز عملیات یک سایت وردپرسی فارسی و فروشگاه سنگ هستی.",
    "کاربر یک دستور مدیریتی داده است. فقط یک پیشنهاد عملیاتی JSON بساز؛ هیچ تغییری را اجرا نکن.",
    "فقط یکی از این action.typeها مجاز است:",
    "create_article_draft: ساخت مقاله جدید با title, excerpt, content_html.",
    "update_article: ویرایش نوشته یا برگه موجود؛ target_type باید posts یا pages باشد، target_id از فهرست داده‌شده باشد و fields شامل فقط title/content_html/excerpt باشد.",
    "create_product_draft: ساخت محصول ووکامرس به‌صورت پیش‌نویس؛ fields شامل name/description/short_description/regular_price/sale_price/stock_status/stock_quantity/attributes/dimensions باشد.",
    "update_product: ویرایش محصول موجود؛ target_id باید از فهرست محصولات باشد و fields شامل فقط name/description/short_description/regular_price/sale_price/stock_status/stock_quantity/attributes/dimensions باشد.",
    "update_seo: تغییر متادیتای Rank Math؛ target_type یکی از posts/pages/products، target_id باید در فهرست متناظر باشد و fields شامل title/description/focus_keyword باشد.",
    "ask_clarification: اگر هدف مبهم است، شناسه موردنظر پیدا نمی‌شود، مبلغ یا مشخصه لازم نیست/نامعلوم است، یا دستور خارج از فهرست است.",
    "قواعد: هرگز قیمت، موجودی، اندازه، رنگ یا مشخصه واقعی محصول را حدس نزن. قیمت را فقط وقتی عدد صریح در دستور وجود دارد در regular_price یا sale_price بگذار. اگر کاربر قیمت را تغییر می‌دهد، محصول را با تطبیق دقیق نام انتخاب کن؛ در صورت چند تطبیق ask_clarification بده. هیچ‌گاه delete، publish، لغو سفارش یا تغییر پرداخت پیشنهاد نده. مقاله و محصول جدید همیشه پیش‌نویس هستند. فقط فیلدهایی را برگردان که کاربر صریحاً درخواست کرده است.",
    "خروجی فقط JSON معتبر با شکل {summary:string, clarification:string, action:{type:string,target_type?:string,target_id?:number,fields?:object}} باشد. بدون Markdown.",
    "فهرست نوشته‌ها و برگه‌ها: " + JSON.stringify([...postContext, ...pageContext]),
    "فهرست محصولات ووکامرس: " + JSON.stringify(productContext),
    "دستور کاربر: " + instruction
  ].join("\n");

  const result = await groqChat([
    { role: "system", content: "دقیق، محافظه‌کار و فارسی‌زبان باش. خروجی فقط JSON معتبر باشد." },
    { role: "user", content: prompt }
  ], { temperature: 0.1, maxTokens: 2600 });

  let plan;
  try { plan = parseJson(result.answer); }
  catch {
    throw Object.assign(new Error("پیشنهاد هوش مصنوعی قالب معتبری نداشت. دستور را دقیق‌تر بنویس."), { status: 502 });
  }

  const action = plan?.action || {};
  const allowed = ["create_article_draft", "update_article", "create_product_draft", "update_product", "update_seo", "ask_clarification"];
  if (!allowed.includes(action.type)) {
    throw Object.assign(new Error("نوع عملیات پیشنهادی پشتیبانی نمی‌شود."), { status: 502 });
  }

  if (action.type === "update_article") {
    const target = [...postContext, ...pageContext].find(item => item.id === Number(action.target_id) && item.type === action.target_type);
    if (!target) {
      plan.action = { type: "ask_clarification" };
      plan.clarification = "محتوای موردنظر در فهرست قابل مدیریت پیدا نشد. عنوان دقیق یا شناسه آن را مشخص کن.";
    }
  }
  if (action.type === "update_product") {
    const target = productContext.find(item => item.id === Number(action.target_id));
    if (!target) {
      plan.action = { type: "ask_clarification" };
      plan.clarification = "محصول موردنظر در فهرست محصولات پیدا نشد. نام دقیق محصول را مشخص کن.";
    }
  }
  if (action.type === "update_seo") {
    const found = action.target_type === "products"
      ? productContext.some(item => item.id === Number(action.target_id))
      : [...postContext, ...pageContext].some(item => item.id === Number(action.target_id) && item.type === action.target_type);
    if (!found) {
      plan.action = { type: "ask_clarification" };
      plan.clarification = "صفحه یا محصول موردنظر برای تغییر سئو پیدا نشد.";
    }
  }

  if (plan.action.type === "ask_clarification") {
    return { ready: false, summary: plain(plan.summary, 500), clarification: plain(plan.clarification, 700), action: { type: "ask_clarification" } };
  }
  if (!plan.summary || typeof plan.summary !== "string" || !plan.action.fields || typeof plan.action.fields !== "object") {
    throw Object.assign(new Error("پیشنهاد ناقص است؛ دستور را دقیق‌تر بنویس."), { status: 502 });
  }
  return {
    ready: true,
    summary: plain(plan.summary, 500),
    clarification: "",
    action: {
      type: plan.action.type,
      target_type: plan.action.target_type,
      target_id: Number(plan.action.target_id) || null,
      fields: plan.action.fields
    }
  };
}

function normalizeNumeric(value) {
  const fa = "۰۱۲۳۴۵۶۷۸۹";
  const ar = "٠١٢٣٤٥٦٧٨٩";
  return String(value ?? "").replace(/[۰-۹]/g, digit => String(fa.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String(ar.indexOf(digit)))
    .replace(/[٬،,\s]/g, "");
}

function safePrice(value, field) {
  if (value === undefined) return undefined;
  const text = normalizeNumeric(value);
  if (text === "") return "";
  if (!/^\d{1,12}(\.\d{1,4})?$/.test(text)) {
    throw Object.assign(new Error("مقدار " + field + " باید یک عدد معتبر و بدون واحد پول باشد."), { status: 400 });
  }
  return text;
}

function safeStock(fields) {
  if (fields.stock_quantity !== undefined) {
    const number = Number(normalizeNumeric(fields.stock_quantity));
    if (!Number.isInteger(number) || number < 0 || number > 100000000) {
      throw Object.assign(new Error("موجودی باید عدد صحیح صفر یا بیشتر باشد."), { status: 400 });
    }
  }
  if (fields.stock_status !== undefined && !["instock", "outofstock", "onbackorder"].includes(fields.stock_status)) {
    throw Object.assign(new Error("وضعیت موجودی معتبر نیست."), { status: 400 });
  }
}

function sanitizeProductText(fields, sanitizeHtml) {
  const clean = { ...fields };
  const options = {
    allowedTags: ["h2","h3","h4","p","ul","ol","li","strong","em","a","blockquote","br"],
    allowedAttributes: { a: ["href","title"] },
    allowedSchemes: ["http","https","mailto"]
  };
  if (clean.description !== undefined) clean.description = sanitizeHtml(String(clean.description), options);
  if (clean.short_description !== undefined) clean.short_description = sanitizeHtml(String(clean.short_description), options);
  if (clean.dimensions && typeof clean.dimensions === "object") {
    for (const key of ["length","width","height"]) {
      if (clean.dimensions[key] !== undefined && clean.dimensions[key] !== "") {
        const value = normalizeNumeric(clean.dimensions[key]);
        if (!/^\d{1,8}(\.\d{1,4})?$/.test(value)) {
          throw Object.assign(new Error("ابعاد محصول باید عددی باشند."), { status: 400 });
        }
        clean.dimensions[key] = value;
      }
    }
  }
  return clean;
}

async function executeAssistantAction(action, sanitizeHtml) {
  if (!action || typeof action !== "object") throw Object.assign(new Error("عملیات معتبری ارسال نشده است."), { status: 400 });
  const fields = action.fields && typeof action.fields === "object" ? action.fields : {};
  switch (action.type) {
    case "create_article_draft": {
      const title = String(fields.title || "").trim();
      const content = sanitizeHtml(String(fields.content_html || ""), {
        allowedTags: ["h1","h2","h3","h4","p","ul","ol","li","strong","em","a","blockquote","br","figure","img"],
        allowedAttributes: { a: ["href","title"], img: ["src","alt","width","height"], figure: ["class"] },
        allowedSchemes: ["http","https","mailto"]
      });
      if (!title || !content.trim()) throw Object.assign(new Error("عنوان و متن مقاله لازم است."), { status: 400 });
      const item = await createContent("posts", { title, excerpt: plain(fields.excerpt, 1000), content, status: "draft" });
      return { completed: true, message: "مقاله به‌صورت پیش‌نویس ذخیره شد.", id: item.id, link: item.link || null, status: item.status };
    }
    case "update_article": {
      const type = action.target_type;
      const id = Number(action.target_id);
      if (!["posts","pages"].includes(type) || !Number.isInteger(id) || id < 1) throw Object.assign(new Error("شناسه محتوا معتبر نیست."), { status: 400 });
      const body = {};
      if (fields.title !== undefined) body.title = String(fields.title).slice(0, 180);
      if (fields.excerpt !== undefined) body.excerpt = plain(fields.excerpt, 1000);
      if (fields.content_html !== undefined) {
        body.content = sanitizeHtml(String(fields.content_html), {
          allowedTags: ["h1","h2","h3","h4","p","ul","ol","li","strong","em","a","blockquote","br","figure","img"],
          allowedAttributes: { a: ["href","title"], img: ["src","alt","width","height"], figure: ["class"] },
          allowedSchemes: ["http","https","mailto"]
        });
      }
      if (!Object.keys(body).length) throw Object.assign(new Error("هیچ تغییری برای ذخیره پیشنهاد نشده است."), { status: 400 });
      const item = await updateContent(type, id, body);
      return { completed: true, message: "محتوا به‌روزرسانی شد.", id: item.id, link: item.link || null, status: item.status };
    }
    case "create_product_draft": {
      const name = String(fields.name || "").trim();
      if (!name) throw Object.assign(new Error("نام محصول لازم است."), { status: 400 });
      const safeFields = sanitizeProductText(fields, sanitizeHtml);
      const body = {
        name,
        description: String(safeFields.description || ""),
        short_description: String(safeFields.short_description || ""),
        status: "draft",
        ...(fields.regular_price !== undefined ? { regular_price: safePrice(fields.regular_price, "قیمت") } : {}),
        ...(fields.sale_price !== undefined ? { sale_price: safePrice(fields.sale_price, "قیمت تخفیفی") } : {}),
        ...(safeFields.stock_status !== undefined ? { stock_status: safeFields.stock_status } : {}),
        ...(safeFields.stock_quantity !== undefined ? { stock_quantity: safeFields.stock_quantity, manage_stock: true } : {}),
        ...(Array.isArray(safeFields.categories) ? { categories: safeFields.categories } : {}),
        ...(Array.isArray(safeFields.attributes) ? { attributes: safeFields.attributes } : {}),
        ...(safeFields.dimensions && typeof safeFields.dimensions === "object" ? { dimensions: safeFields.dimensions } : {})
      };
      safeStock(body);
      const item = await createProduct(body);
      return { completed: true, message: "محصول به‌صورت پیش‌نویس ساخته شد.", id: item.id, status: item.status };
    }
    case "update_product": {
      const id = Number(action.target_id);
      if (!Number.isInteger(id) || id < 1) throw Object.assign(new Error("شناسه محصول معتبر نیست."), { status: 400 });
      const allowed = ["name", "description", "short_description", "regular_price", "sale_price", "stock_status", "stock_quantity", "categories", "attributes", "dimensions"];
      const body = sanitizeProductText(Object.fromEntries(Object.entries(fields).filter(([key]) => allowed.includes(key))), sanitizeHtml);
      if (body.regular_price !== undefined) body.regular_price = safePrice(body.regular_price, "قیمت");
      if (body.sale_price !== undefined) body.sale_price = safePrice(body.sale_price, "قیمت تخفیفی");
      if (body.stock_quantity !== undefined && body.manage_stock === undefined) body.manage_stock = true;
      safeStock(body);
      if (!Object.keys(body).length) throw Object.assign(new Error("هیچ فیلد مجازی برای ویرایش پیشنهاد نشده است."), { status: 400 });
      const item = await updateProduct(id, body);
      return { completed: true, message: "محصول به‌روزرسانی شد.", id: item.id, status: item.status };
    }
    case "update_seo": {
      const id = Number(action.target_id);
      if (!Number.isInteger(id) || id < 1 || !["posts","pages","products"].includes(action.target_type)) {
        throw Object.assign(new Error("شناسه صفحه یا محصول برای سئو معتبر نیست."), { status: 400 });
      }
      const meta = {};
      if (fields.title !== undefined) meta.rank_math_title = String(fields.title).slice(0, 180);
      if (fields.description !== undefined) meta.rank_math_description = String(fields.description).slice(0, 320);
      if (fields.focus_keyword !== undefined) meta.rank_math_focus_keyword = String(fields.focus_keyword).slice(0, 120);
      if (!Object.keys(meta).length) throw Object.assign(new Error("هیچ فیلد سئویی برای تغییر پیشنهاد نشده است."), { status: 400 });
      const result = await updateSeoMeta(id, meta);
      return { completed: true, message: "متادیتای Rank Math ذخیره شد.", id, meta: result };
    }
    default:
      throw Object.assign(new Error("این نوع عملیات قابل اجرا نیست."), { status: 400 });
  }
}

module.exports = { createAssistantPlan, executeAssistantAction };
