(() => {
  const $ = (selector) => document.querySelector(selector);
  const el = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value && typeof value === "object" && value.nodeType) node.append(value);
    else if (value !== undefined && value !== null) node.textContent = String(value);
    return node;
  };
  const state = { contentType: "posts", selectedProduct: null, mediaTarget: "product", categories: [], pendingAction: null };

  async function managerApi(path, options = {}) {
    const token = sessionStorage.getItem("wpai_admin_token") || "";
    const headers = { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(options.headers || {}) };
    const response = await fetch(path, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.details || data.error || "درخواست ناموفق بود.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showError(container, message) {
    container.replaceChildren(el("p", "inline-error", message));
  }

  function renderCommandPlan(plan) {
    const box = $("#command-plan");
    box.replaceChildren();
    state.pendingAction = plan?.ready ? plan : null;
    $("#execute-command").disabled = !plan?.ready;
    if (!plan?.ready) {
      box.append(el("p", "command-clarification", plan?.clarification || "برای این دستور به اطلاعات دقیق‌تری نیاز دارم."));
      return;
    }
    const labels = {
      create_article_draft: "ساخت مقاله پیش‌نویس",
      update_article: "ویرایش مقاله یا برگه",
      create_product_draft: "ساخت محصول پیش‌نویس",
      update_product: "ویرایش محصول و قیمت",
      update_seo: "به‌روزرسانی سئو"
    };
    box.append(el("strong", "command-summary", plan.summary || "پیشنهاد آماده است."));
    box.append(el("span", "command-action-type", labels[plan.action?.type] || plan.action?.type || "عملیات پیشنهادی"));
    const preview = el("pre", "command-fields");
    const fields = plan.action?.fields || {};
    const safeFields = { ...fields };
    if (safeFields.content_html) {
      safeFields.content_preview = String(safeFields.content_html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 900);
      delete safeFields.content_html;
    }
    preview.textContent = JSON.stringify(safeFields, null, 2).slice(0, 5000);
    box.append(preview);
    box.append(el("p", "form-help", "این فقط پیش‌نمایش است. برای اعمال، دکمه «تأیید و اجرای تغییر» را بزن."));
  }

  async function planCommand(event) {
    event.preventDefault();
    const instruction = $("#command-input").value.trim();
    if (!instruction) return;
    const button = $("#plan-command");
    button.disabled = true;
    button.textContent = "در حال تحلیل...";
    $("#execute-command").disabled = true;
    state.pendingAction = null;
    $("#command-plan").replaceChildren(el("p", "form-help", "در حال بررسی نوشته‌ها و محصولات و ساخت پیشنهاد..."));
    try {
      const plan = await managerApi("/api/admin/assistant/plan", {
        method: "POST",
        body: JSON.stringify({ instruction })
      });
      renderCommandPlan(plan);
    } catch (error) {
      $("#command-plan").replaceChildren(el("p", "inline-error", error.message));
    } finally {
      button.disabled = false;
      button.textContent = "تحلیل دستور و آماده‌سازی پیشنهاد";
    }
  }

  async function executeCommand() {
    const plan = state.pendingAction;
    if (!plan?.ready) return;
    let warning = "عملیات زیر انجام شود؟\n\n" + plan.summary;
    if (["update_article", "update_product", "update_seo"].includes(plan.action?.type)) {
      warning += "\n\nتوجه: این تغییر ممکن است بلافاصله روی محتوای منتشرشده یا صفحه محصول سایت اعمال شود.";
    } else {
      warning += "\n\nمورد جدید فقط به‌صورت پیش‌نویس ساخته خواهد شد.";
    }
    if (!window.confirm(warning)) return;
    const button = $("#execute-command");
    button.disabled = true;
    button.textContent = "در حال اجرا...";
    try {
      const result = await managerApi("/api/admin/assistant/execute", {
        method: "POST",
        body: JSON.stringify({ action: plan.action })
      });
      state.pendingAction = null;
      $("#command-plan").replaceChildren(
        el("strong", "command-summary", result.message || "عملیات با موفقیت انجام شد."),
        el("p", "form-help", result.id ? "شناسه ثبت‌شده: " + result.id : "عملیات ثبت شد.")
      );
      $("#command-input").value = "";
      await Promise.all([loadContentQuietly(), loadProductsQuietly()]);
      window.alert(result.message || "عملیات با موفقیت انجام شد.");
    } catch (error) {
      window.alert("اجرای عملیات ناموفق بود: " + error.message);
      button.disabled = false;
    } finally {
      button.textContent = "تأیید و اجرای تغییر";
    }
  }

  async function loadContentQuietly() {
    try { await loadContent(); } catch { /* The manager view may not be open. */ }
  }

  async function loadProductsQuietly() {
    try { await loadProducts(); } catch { /* The manager view may not be open. */ }
  }


  function openView(name) {
    const button = document.querySelector('[data-view="' + name + '"]');
    if (button) button.click();
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("fa-IR");
  }

  function resetContentEditor() {
    $("#content-id").value = "";
    $("#content-title").value = "";
    $("#content-body").value = "";
    $("#content-excerpt").value = "";
    $("#content-slug").value = "";
    $("#content-state").value = "draft";
    $("#content-featured").value = "";
    $("#content-seo-title").value = "";
    $("#content-seo-description").value = "";
    $("#content-seo-keyword").value = "";
    $("#content-editor-title").textContent = "محتوای جدید";
  }

  function fillContentEditor(item) {
    $("#content-id").value = item.id;
    $("#content-title").value = item.title?.raw || item.title?.rendered || "";
    $("#content-body").value = item.content?.raw || item.content?.rendered || "";
    $("#content-excerpt").value = item.excerpt?.raw || item.excerpt?.rendered || "";
    $("#content-slug").value = item.slug || "";
    $("#content-state").value = item.status || "draft";
    $("#content-featured").value = item.featured_media || "";
    $("#content-seo-title").value = item.meta?._rank_math_title || "";
    $("#content-seo-description").value = item.meta?._rank_math_description || "";
    $("#content-seo-keyword").value = item.meta?._rank_math_focus_keyword || "";
    $("#content-editor-title").textContent = "ویرایش " + (item.type === "page" ? "برگه" : "مقاله") + " شماره " + item.id;
  }

  async function loadContent() {
    const list = $("#content-list");
    list.textContent = "در حال دریافت محتوا...";
    const type = $("#content-type").value;
    state.contentType = type;
    try {
      const query = new URLSearchParams({
        type,
        search: $("#content-search").value.trim(),
        status: $("#content-status").value,
        perPage: "50"
      });
      const result = await managerApi("/api/admin/content?" + query.toString());
      list.replaceChildren();
      if (!result.items?.length) {
        list.append(el("p", "form-help", "محتوایی با این فیلتر پیدا نشد."));
        return;
      }
      result.items.forEach(item => {
        const button = el("button", "manager-list-item");
        const title = el("strong", "", item.title?.rendered || "بدون عنوان");
        const meta = el("small", "", (item.status || "") + " · " + formatDate(item.modified || item.date));
        button.append(title, meta);
        button.addEventListener("click", async () => {
          try {
            const detail = await managerApi("/api/admin/content/" + type + "/" + item.id);
            fillContentEditor({ ...detail.item, type: type === "pages" ? "page" : "post" });
          } catch (error) { showError(list, error.message); }
        });
        list.append(button);
      });
    } catch (error) {
      showError(list, "دریافت محتوا ناموفق بود: " + error.message);
    }
  }

  async function saveContent(event) {
    event.preventDefault();
    const id = $("#content-id").value;
    const type = $("#content-type").value;
    const status = $("#content-state").value;
    if (status === "publish" && !window.confirm("مطمئنی این محتوا همین حالا در سایت منتشر شود؟")) return;
    const body = {
      title: $("#content-title").value.trim(),
      content: $("#content-body").value,
      excerpt: $("#content-excerpt").value,
      slug: $("#content-slug").value,
      status,
      featured_media: Number($("#content-featured").value) || 0,
      seo: {
        rank_math_title: $("#content-seo-title").value,
        rank_math_description: $("#content-seo-description").value,
        rank_math_focus_keyword: $("#content-seo-keyword").value
      },
      confirmPublish: status === "publish"
    };
    if (!body.title) return window.alert("عنوان را وارد کن.");
    const preview = "عنوان: " + body.title + "\nوضعیت: " + status + "\nحجم متن: " + body.content.length + " نویسه\n\nتغییرات ذخیره شوند؟";
    if (!window.confirm(preview)) return;
    const endpoint = id
      ? "/api/admin/content/" + type + "/" + id
      : "/api/admin/content/" + type;
    try {
      const result = await managerApi(endpoint, {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body)
      });
      window.alert(result.message || "محتوا ذخیره شد.");
      if (result.item?.id) $("#content-id").value = result.item.id;
      await loadContent();
    } catch (error) {
      window.alert("ذخیره محتوا ناموفق بود: " + error.message);
    }
  }

  function resetProductEditor() {
    state.selectedProduct = null;
    $("#product-id").value = "";
    $("#product-name").value = "";
    $("#product-description").value = "";
    $("#product-short-description").value = "";
    $("#product-categories").selectedIndex = -1;
    ["#product-stone-type","#product-color","#product-finish","#product-thickness","#product-usage","#product-length","#product-width","#product-height"].forEach(selector => { $(selector).value = ""; });
    $("#product-regular-price").value = "";
    $("#product-sale-price").value = "";
    $("#product-stock").value = "";
    $("#product-stock-status").value = "instock";
    $("#product-status").value = "draft";
    $("#product-image-id").value = "";
    $("#product-gallery-ids").value = "";
    $("#product-price-unit").value = "";
    $("#product-seo-title").value = "";
    $("#product-seo-description").value = "";
    $("#product-seo-keyword").value = "";
    $("#product-confirm-publish").checked = false;
    $("#product-editor-title").textContent = "محصول جدید (پیش‌نویس)";
  }

  function fillProductEditor(item) {
    state.selectedProduct = item;
    $("#product-id").value = item.id;
    $("#product-name").value = item.name || "";
    $("#product-description").value = item.description || "";
    $("#product-short-description").value = item.short_description || "";
    const selectedCategoryIds = new Set((item.categories || []).map(category => Number(category.id)));
    Array.from($("#product-categories").options).forEach(option => { option.selected = selectedCategoryIds.has(Number(option.value)); });
    const attribute = name => item.attributes?.find(value => value.name === name)?.options?.[0] || "";
    $("#product-stone-type").value = attribute("نوع سنگ");
    $("#product-color").value = attribute("رنگ");
    $("#product-finish").value = attribute("نوع پرداخت");
    $("#product-thickness").value = attribute("ضخامت");
    $("#product-usage").value = attribute("کاربرد");
    $("#product-length").value = item.dimensions?.length || "";
    $("#product-width").value = item.dimensions?.width || "";
    $("#product-height").value = item.dimensions?.height || "";
    $("#product-regular-price").value = item.regular_price || "";
    $("#product-sale-price").value = item.sale_price || "";
    $("#product-stock").value = item.stock_quantity ?? "";
    $("#product-stock-status").value = item.stock_status || "instock";
    $("#product-status").value = item.status || "draft";
    $("#product-image-id").value = item.images?.[0]?.id || "";
    $("#product-gallery-ids").value = (item.images || []).slice(1).map(image => image.id).join(", ");
    $("#product-price-unit").value = attribute("واحد فروش");
    const rankMeta = key => item.meta_data?.find(meta => meta.key === key)?.value || "";
    $("#product-seo-title").value = rankMeta("_rank_math_title");
    $("#product-seo-description").value = rankMeta("_rank_math_description");
    $("#product-seo-keyword").value = rankMeta("_rank_math_focus_keyword");
    $("#product-confirm-publish").checked = false;
    $("#product-editor-title").textContent = "ویرایش محصول شماره " + item.id;
  }

  async function loadProductCategories() {
    try {
      const result = await managerApi("/api/admin/product-categories");
      state.categories = result.items || [];
      const select = $("#product-categories");
      const selected = new Set(Array.from(select.selectedOptions).map(option => Number(option.value)));
      select.replaceChildren();
      state.categories.forEach(category => {
        const option = el("option", "", category.name);
        option.value = category.id;
        option.selected = selected.has(Number(category.id));
        select.append(option);
      });
    } catch (error) {
      $("#product-categories").replaceChildren(el("option", "", "دسته‌بندی در دسترس نیست"));
    }
  }

  async function loadProducts() {
    const list = $("#product-list");
    list.textContent = "در حال دریافت محصولات...";
    try {
      await loadProductCategories();
      const query = new URLSearchParams({ search: $("#product-search").value.trim(), perPage: "50" });
      const result = await managerApi("/api/admin/products?" + query.toString());
      list.replaceChildren();
      if (!result.items?.length) return list.append(el("p", "form-help", "محصولی پیدا نشد."));
      result.items.forEach(item => {
        const button = el("button", "product-list-item");
        if (item.images?.[0]?.src) {
          const image = el("img", "product-thumb");
          image.src = item.images[0].src;
          image.alt = item.images[0].alt || item.name || "";
          button.append(image);
        }
        const details = el("span", "product-list-details");
        details.append(el("strong", "", item.name));
        details.append(el("small", "", "قیمت: " + (item.price || "تعیین نشده") + " · " + item.status));
        button.append(details);
        button.addEventListener("click", () => fillProductEditor(item));
        list.append(button);
      });
    } catch (error) {
      showError(list, "دریافت محصولات ناموفق بود. مطمئن شو ووکامرس فعال است و پل امن به‌روز شده: " + error.message);
    }
  }

  async function saveProduct(event) {
    event.preventDefault();
    const id = $("#product-id").value;
    const status = $("#product-status").value;
    const confirmPublish = $("#product-confirm-publish").checked;
    if (status === "publish" && !confirmPublish) {
      window.alert("برای انتشار محصول، گزینه تأیید انتشار را علامت بزن.");
      return;
    }
    const body = {
      name: $("#product-name").value.trim(),
      description: $("#product-description").value,
      short_description: $("#product-short-description").value,
      regular_price: $("#product-regular-price").value.trim(),
      sale_price: $("#product-sale-price").value.trim(),
      manage_stock: $("#product-stock").value !== "",
      stock_quantity: Number($("#product-stock").value) || 0,
      stock_status: $("#product-stock-status").value,
      status,
      confirmPublish,
      images: (() => {
        const ids = ($("#product-gallery-ids").value.match(/\d+/g) || []).map(Number).filter(value => Number.isSafeInteger(value) && value > 0);
        const featured = Number($("#product-image-id").value);
        const unique = [...new Set([featured, ...ids].filter(value => Number.isSafeInteger(value) && value > 0))];
        return unique.map((id, index) => ({ id, ...(index === 0 ? { position: 0 } : {}) }));
      })(),
      categories: Array.from($("#product-categories").selectedOptions).map(option => ({ id: Number(option.value) })),
      attributes: [
        ["نوع سنگ", $("#product-stone-type").value],
        ["رنگ", $("#product-color").value],
        ["نوع پرداخت", $("#product-finish").value],
        ["ضخامت", $("#product-thickness").value],
        ["کاربرد", $("#product-usage").value],
        ["واحد فروش", $("#product-price-unit").value]
      ].filter(([, value]) => value.trim()).map(([name, value]) => ({ name, options: [value.trim()], visible: true, variation: false })),
      dimensions: {
        length: $("#product-length").value.trim(),
        width: $("#product-width").value.trim(),
        height: $("#product-height").value.trim()
      }
    };
    if (!body.name) return window.alert("نام محصول را وارد کن.");
    const amount = "نام: " + body.name + "\nقیمت عادی: " + (body.regular_price || "ثبت نشده") +
      "\nقیمت تخفیفی: " + (body.sale_price || "ندارد") + "\nوضعیت: " + status +
      "\n\nتغییرات محصول ذخیره شوند؟";
    if (!window.confirm(amount)) return;
    try {
      const result = await managerApi(id ? "/api/admin/products/" + id : "/api/admin/products", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(id ? body : { ...body, status: "draft" })
      });
      const savedProduct = result.item;
      if (savedProduct?.id) {
        const seo = {
          title: $("#product-seo-title").value.trim(),
          description: $("#product-seo-description").value.trim(),
          focusKeyword: $("#product-seo-keyword").value.trim()
        };
        if (seo.title || seo.description || seo.focusKeyword) {
          await managerApi("/api/admin/products/" + savedProduct.id + "/seo", { method: "POST", body: JSON.stringify(seo) });
        }
        state.selectedProduct = savedProduct;
        $("#product-id").value = savedProduct.id;
        $("#product-editor-title").textContent = "ویرایش محصول شماره " + savedProduct.id;
        if (savedProduct.status) $("#product-status").value = savedProduct.status;
      }
      window.alert(result.message || "محصول ذخیره شد.");
      await loadProducts();
    } catch (error) {
      window.alert("ذخیره محصول ناموفق بود: " + error.message);
    }
  }

  async function loadMedia() {
    const grid = $("#media-grid");
    grid.textContent = "در حال دریافت تصاویر...";
    try {
      const query = new URLSearchParams({ search: $("#media-search").value.trim(), perPage: "48" });
      const result = await managerApi("/api/admin/media?" + query.toString());
      grid.replaceChildren();
      if (!result.items?.length) return grid.append(el("p", "form-help", "تصویری پیدا نشد."));
      result.items.forEach(item => {
        const card = el("article", "media-card");
        const image = el("img", "");
        image.src = item.source_url;
        image.alt = item.alt_text || item.title?.rendered || "";
        const caption = el("div", "media-caption");
        caption.append(el("strong", "", item.title?.rendered || ("تصویر " + item.id)));
        caption.append(el("small", "", "شناسه: " + item.id));
        const altInput = el("input", "media-alt-input");
        altInput.value = item.alt_text || "";
        altInput.placeholder = "متن جایگزین تصویر";
        const saveAlt = el("button", "button button-outline", "ذخیره عنوان و alt");
        saveAlt.type = "button";
        saveAlt.addEventListener("click", async () => {
          try {
            await managerApi("/api/admin/media/" + item.id, { method: "PUT", body: JSON.stringify({ title: item.title?.rendered || "", altText: altInput.value }) });
            window.alert("اطلاعات تصویر ذخیره شد.");
          } catch (error) { window.alert(error.message); }
        });
        const choose = el("button", "button button-outline", "انتخاب تصویر");
        choose.type = "button";
        choose.addEventListener("click", () => {
          if (state.mediaTarget === "content") {
            $("#content-featured").value = item.id;
            openView("content");
          } else {
            const currentIds = ($("#product-gallery-ids").value.match(/\d+/g) || []).map(Number);
            const featuredId = Number($("#product-image-id").value);
            if (!featuredId) $("#product-image-id").value = item.id;
            const nextIds = [...new Set([...currentIds, item.id].filter(value => value !== Number($("#product-image-id").value)))];
            $("#product-gallery-ids").value = nextIds.join(", ");
            openView("products");
          }
          window.alert("شناسه تصویر " + item.id + " انتخاب شد. برای ثبت نهایی، فرم مربوطه را ذخیره کن.");
        });
        card.append(image, caption, altInput, saveAlt, choose);
        grid.append(card);
      });
    } catch (error) { showError(grid, "دریافت کتابخانه تصاویر ناموفق بود: " + error.message); }
  }

  async function uploadMedia(event) {
    event.preventDefault();
    const file = $("#media-file").files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return window.alert("حجم تصویر باید حداکثر ۵ مگابایت باشد.");
    const button = event.currentTarget.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "در حال بارگذاری...";
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("خواندن فایل ناموفق بود."));
        reader.readAsDataURL(file);
      });
      const dataBase64 = String(dataUrl).split(",")[1];
      const result = await managerApi("/api/admin/media/upload", {
        method: "POST",
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type,
          dataBase64,
          altText: $("#media-alt").value.trim()
        })
      });
      window.alert("تصویر با شناسه " + result.item.id + " بارگذاری شد.");
      event.currentTarget.reset();
      await loadMedia();
    } catch (error) {
      window.alert("بارگذاری تصویر ناموفق بود: " + error.message);
    } finally {
      button.disabled = false;
      button.textContent = "بارگذاری تصویر";
    }
  }

  function renderOrders(items) {
    const body = $("#orders-body");
    body.replaceChildren();
    if (!items.length) return body.append(el("tr", "", el("td", "table-empty", "سفارشی وجود ندارد.")));
    items.forEach(item => {
      const row = el("tr");
      const customer = [item.billing?.first_name, item.billing?.last_name].filter(Boolean).join(" ") || item.billing?.email || "—";
      const values = [ "#" + item.number, customer, (item.total || "0") + " " + (item.currency || ""), formatDate(item.date_created) ];
      values.forEach(value => row.append(el("td", "", value)));
      row.append(el("td", "", item.status));
      const actionCell = el("td");
      const select = el("select");
      ["pending","processing","on-hold","completed","cancelled","refunded","failed"].forEach(status => {
        const option = el("option", "", status);
        option.value = status;
        if (status === item.status) option.selected = true;
        select.append(option);
      });
      const save = el("button", "button button-outline", "تغییر");
      save.addEventListener("click", async () => {
        if (!window.confirm("وضعیت سفارش #" + item.number + " به " + select.value + " تغییر کند؟")) return;
        try {
          await managerApi("/api/admin/orders/" + item.id + "/status", { method: "PUT", body: JSON.stringify({ status: select.value }) });
          window.alert("وضعیت سفارش به‌روزرسانی شد.");
          await loadOrders();
        } catch (error) { window.alert(error.message); }
      });
      actionCell.append(select, save);
      row.append(actionCell);
      body.append(row);
    });
  }

  async function loadOrders() {
    const body = $("#orders-body");
    body.replaceChildren(el("tr", "", el("td", "table-empty", "در حال دریافت سفارش‌ها...")));
    try {
      const query = new URLSearchParams({ status: $("#order-status").value, search: $("#order-search").value.trim(), perPage: "50" });
      const result = await managerApi("/api/admin/orders?" + query.toString());
      renderOrders(result.items || []);
    } catch (error) {
      body.replaceChildren(el("tr", "", el("td", "table-empty", "دریافت سفارش‌ها ناموفق بود. بررسی کن ووکامرس فعال باشد: " + error.message)));
    }
  }

  async function loadInquiries() {
    const body = $("#inquiries-body");
    body.replaceChildren(el("tr", "", el("td", "table-empty", "در حال دریافت استعلام‌ها...")));
    try {
      const result = await managerApi("/api/admin/inquiries");
      body.replaceChildren();
      if (!result.items?.length) return body.append(el("tr", "", el("td", "table-empty", "هنوز استعلامی دریافت نشده است.")));
      result.items.forEach(item => {
        const row = el("tr");
        [formatDate(item.date), item.name, [item.phone,item.email].filter(Boolean).join(" · "), item.product || "—", item.message].forEach(value => row.append(el("td", "", value)));
        const statusCell = el("td");
        const status = el("select");
        [["new","جدید"],["contacted","تماس گرفته شد"],["quoted","قیمت ارسال شد"],["closed","بسته شد"]].forEach(([value,label]) => {
          const option = el("option", "", label); option.value = value; if ((item.status || "new") === value) option.selected = true; status.append(option);
        });
        const save = el("button", "button button-outline", "ذخیره");
        save.addEventListener("click", async () => {
          try { await managerApi("/api/admin/inquiries/" + encodeURIComponent(item.id) + "/status", { method:"PUT", body:JSON.stringify({status:status.value}) }); window.alert("وضعیت استعلام ثبت شد."); }
          catch(error) { window.alert(error.message); }
        });
        statusCell.append(status, save); row.append(statusCell); body.append(row);
      });
    } catch (error) { body.replaceChildren(el("tr", "", el("td", "table-empty", error.message))); }
  }

  async function loadCustomers() {
    const body = $("#customers-body");
    body.replaceChildren(el("tr", "", el("td", "table-empty", "در حال دریافت مشتریان...")));
    try {
      const result = await managerApi("/api/admin/customers?perPage=50");
      body.replaceChildren();
      if (!result.items?.length) return body.append(el("tr", "", el("td", "table-empty", "مشتری‌ای پیدا نشد.")));
      result.items.forEach(item => {
        const row = el("tr");
        [item.first_name + " " + item.last_name, item.email, item.billing?.phone || "—", item.billing?.city || "—"]
          .forEach(value => row.append(el("td", "", value)));
        body.append(row);
      });
    } catch (error) { body.replaceChildren(el("tr", "", el("td", "table-empty", "دریافت مشتریان ناموفق بود: " + error.message))); }
  }

  async function loadActivity() {
    const activity = $("#activity-list");
    const backups = $("#backup-list");
    activity.textContent = "در حال دریافت سوابق...";
    backups.textContent = "در حال دریافت نسخه‌ها...";
    try {
      const [a, b] = await Promise.all([managerApi("/api/admin/activity"), managerApi("/api/admin/backups")]);
      activity.replaceChildren();
      if (!a.items?.length) activity.append(el("p", "form-help", "هنوز عملیاتی ثبت نشده است."));
      (a.items || []).forEach(item => {
        const row = el("div", "activity-row");
        row.append(el("strong", "", item.method + " · " + item.status));
        row.append(el("small", "", item.route + " · " + formatDate(item.date)));
        activity.append(row);
      });
      backups.replaceChildren();
      if (!b.items?.length) backups.append(el("p", "form-help", "هنوز نسخه پشتیبانی ثبت نشده است."));
      (b.items || []).forEach(item => {
        const row = el("div", "activity-row");
        row.append(el("strong", "", item.route));
        row.append(el("small", "", formatDate(item.date)));
        const restore = el("button", "button button-outline", "بازگردانی");
        restore.disabled = !/\/(wp\/v2\/(posts|pages)|wc\/v3\/products|wam\/v1\/seo)\//.test(item.route || "");
        restore.addEventListener("click", async () => {
          if (!window.confirm("نسخه قبلی این محتوا جایگزین نسخه فعلی شود؟")) return;
          try {
            await managerApi("/api/admin/backups/" + encodeURIComponent(item.id) + "/restore", { method: "POST", body: "{}" });
            window.alert("محتوا بازگردانی شد.");
            await loadActivity();
          } catch (error) { window.alert("بازگردانی ناموفق بود: " + error.message); }
        });
        row.append(restore);
        backups.append(row);
      });
    } catch (error) {
      showError(activity, "دریافت سوابق ناموفق بود: " + error.message);
      showError(backups, error.message);
    }
  }

  async function loadGscStatus() {
    const box = $("#gsc-status");
    try {
      const data = await managerApi("/api/admin/gsc/status");
      box.replaceChildren(el("b", "", data.configured ? "Google Search Console متصل است" : "اتصال Google Search Console تنظیم نشده است"));
      const message = data.configured
        ? "سایت متصل: " + data.siteUrl
        : "برای فعال‌سازی، دسترسی حساب Google و این متغیرها در Environment سرویس لازم است: " + (data.requiredVariables || []).join("، ");
      box.append(el("p", "", message));
    } catch (error) { showError(box, error.message); }
  }

  async function loadGsc() {
    const body = $("#gsc-body");
    body.replaceChildren(el("tr", "", el("td", "table-empty", "در حال دریافت گزارش گوگل...")));
    await loadGscStatus();
    try {
      const result = await managerApi("/api/admin/gsc/performance?days=28");
      body.replaceChildren();
      if (!result.rows?.length) return body.append(el("tr", "", el("td", "table-empty", "در این بازه داده‌ای برنگشت.")));
      result.rows.forEach(item => {
        const row = el("tr");
        [item.keys?.[0] || "—", item.keys?.[1] || "—", Math.round(item.clicks || 0), Math.round(item.impressions || 0),
          ((item.ctr || 0) * 100).toFixed(1) + "%", Number(item.position || 0).toFixed(1)]
          .forEach(value => row.append(el("td", "", value)));
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren(el("tr", "", el("td", "table-empty", "گزارش دریافت نشد: " + error.message)));
    }
  }

  function bind() {
    $("#load-content").addEventListener("click", loadContent);
    $("#content-type").addEventListener("change", loadContent);
    $("#new-content").addEventListener("click", resetContentEditor);
    $("#content-editor").addEventListener("submit", saveContent);
    $("#load-media").addEventListener("click", loadMedia);
    $("#media-upload-form").addEventListener("submit", uploadMedia);
    $("#new-product").addEventListener("click", resetProductEditor);
    $("#load-products").addEventListener("click", loadProducts);
    $("#product-editor").addEventListener("submit", saveProduct);
    $("#open-media-for-product").addEventListener("click", () => { state.mediaTarget = "product"; openView("media"); loadMedia(); });
    $("#open-media-for-content").addEventListener("click", () => { state.mediaTarget = "content"; openView("media"); loadMedia(); });
    $("#load-orders").addEventListener("click", loadOrders);
    $("#order-status").addEventListener("change", loadOrders);
    $("#load-inquiries").addEventListener("click", loadInquiries);
    $("#load-customers").addEventListener("click", loadCustomers);
    $("#load-activity").addEventListener("click", loadActivity);
    $("#load-gsc").addEventListener("click", loadGsc);
    $("#command-form").addEventListener("submit", planCommand);
    $("#execute-command").addEventListener("click", executeCommand);
    document.querySelectorAll('[data-view="content"]').forEach(button => button.addEventListener("click", () => { if (!$("#content-list").dataset.loaded) { loadContent(); $("#content-list").dataset.loaded = "1"; } }));
    document.querySelectorAll('[data-view="media"]').forEach(button => button.addEventListener("click", () => { loadMedia(); }));
    document.querySelectorAll('[data-view="products"]').forEach(button => button.addEventListener("click", () => { loadProducts(); }));
    document.querySelectorAll('[data-view="orders"]').forEach(button => button.addEventListener("click", loadOrders));
    document.querySelectorAll('[data-view="inquiries"]').forEach(button => button.addEventListener("click", loadInquiries));
    document.querySelectorAll('[data-view="activity"]').forEach(button => button.addEventListener("click", loadActivity));
    document.querySelectorAll('[data-view="reports"]').forEach(button => button.addEventListener("click", loadGscStatus));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
