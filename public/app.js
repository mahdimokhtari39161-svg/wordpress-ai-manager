const $ = (selector) => document.querySelector(selector);
const state = {
  token: sessionStorage.getItem("wpai_admin_token") || "",
  messages: [],
  article: null,
  latestAudit: null
};

const pageTitles = {
  overview: "نمای کلی",
  assistant: "دستیار هوشمند",
  seo: "بررسی سئو",
  articles: "تولید مقاله",
  content: "مدیریت محتوا",
  media: "تصاویر و گالری",
  products: "محصولات و قیمت",
  orders: "سفارش‌ها",
  inquiries: "استعلام‌ها و مشتریان",
  activity: "سوابق و بازگردانی",
  reports: "گزارش گوگل",
  settings: "اتصال‌ها و تنظیمات"
};

function toast(message) {
  const box = $("#toast");
  box.textContent = message;
  box.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => box.classList.remove("show"), 2800);
}

async function api(path, options = {}, admin = true) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (admin && state.token) headers.Authorization = "Bearer " + state.token;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.details || data.error || "درخواست ناموفق بود.");
    error.status = response.status;
    error.serverError = data.error || "";
    error.details = data.details || "";
    throw error;
  }
  return data;
}

function setStatus(id, detailId, ready, readyText, missingText) {
  $(id).textContent = ready ? readyText : missingText;
  $(id).style.color = ready ? "#249b71" : "#c18439";
  $(detailId).textContent = ready ? "پیکربندی شده" : "نیازمند تنظیم";
}

async function loadHealth() {
  try {
    const health = await api("/api/health", {}, false);
    setStatus("#groq-status", "#groq-detail", health.groqConfigured, "متصل", "تنظیم نشده");
    setStatus("#wp-status", "#wp-detail", health.wordpressConfigured, "آماده اتصال", "تنظیم نشده");
    setStatus("#admin-status", "#admin-detail", health.adminConfigured, "فعال", "تنظیم نشده");
    $("#daily-status").textContent = health.dailyAuditEnabled ? "فعال" : "خاموش";
    $("#daily-status").style.color = health.dailyAuditEnabled ? "#249b71" : "#c18439";
    $("#daily-detail").textContent = "زمان‌بندی سرور";
    $("#health-updated").textContent = "آخرین بررسی: " + new Date().toLocaleTimeString("fa-IR");
  } catch {
    toast("دریافت وضعیت سرور ناموفق بود.");
  }
}

async function validateToken(token) {
  const previous = state.token;
  state.token = token;
  try {
    await api("/api/admin/status");
    sessionStorage.setItem("wpai_admin_token", token);
    $("#login-overlay").classList.add("hidden");
    $("#login-error").textContent = "";
    await loadHealth();
    return true;
  } catch (error) {
    state.token = previous;
    $("#login-error").textContent = error.message || "توکن معتبر نیست.";
    return false;
  }
}

function showLogin() {
  $("#login-overlay").classList.remove("hidden");
}

function navigate(view) {
  if (!pageTitles[view]) return;
  document.querySelectorAll(".view").forEach(section => section.classList.toggle("active", section.id === "view-" + view));
  document.querySelectorAll(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.view === view));
  $("#page-title").textContent = pageTitles[view];
}

function appendMessage(role, text) {
  const wrapper = document.createElement("div");
  wrapper.className = "message " + role;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = role === "assistant" ? "AI" : "من";
  const content = document.createElement("div");
  content.className = "message-content";
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  const small = document.createElement("small");
  small.textContent = role === "assistant" ? "دستیار هوشمند" : "شما";
  content.append(paragraph, small);
  wrapper.append(avatar, content);
  $("#chat-messages").append(wrapper);
  $("#chat-messages").scrollTop = $("#chat-messages").scrollHeight;
}

async function sendChat(event) {
  event.preventDefault();
  const input = $("#chat-input");
  const message = input.value.trim();
  if (!message) return;
  input.value = "";
  state.messages.push({ role: "user", content: message });
  appendMessage("user", message);
  const submit = $("#chat-form button");
  submit.disabled = true;
  try {
    const result = await api("/api/admin/chat", {
      method: "POST",
      body: JSON.stringify({ messages: state.messages })
    });
    state.messages.push({ role: "assistant", content: result.answer });
    appendMessage("assistant", result.answer);
  } catch (error) {
    appendMessage("assistant", "خطا: " + error.message);
  } finally {
    submit.disabled = false;
    input.focus();
  }
}

function stripMarkup(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

async function generateArticle(event) {
  event.preventDefault();
  const button = $("#generate-article");
  const topic = $("#article-topic").value.trim();
  if (!topic) return;
  button.disabled = true;
  button.textContent = "در حال تولید...";
  try {
    const result = await api("/api/admin/articles/generate", {
      method: "POST",
      body: JSON.stringify({
        topic,
        keywords: $("#article-keywords").value,
        language: $("#article-language").value,
        audience: $("#article-audience").value
      })
    });
    state.article = result.article;
    const preview = $("#article-preview");
    preview.replaceChildren();
    const box = document.createElement("div");
    box.className = "preview-filled";
    const title = document.createElement("h3");
    title.textContent = result.article.title;
    const excerpt = document.createElement("p");
    excerpt.className = "article-excerpt";
    excerpt.textContent = result.article.excerpt || "خلاصه مقاله تولید نشده است.";
    const body = document.createElement("p");
    body.textContent = stripMarkup(result.article.content_html).slice(0, 900) + "…";
    const save = document.createElement("button");
    save.className = "button button-primary button-wide";
    save.textContent = "ذخیره به‌صورت پیش‌نویس در وردپرس";
    save.addEventListener("click", saveArticleDraft);
    box.append(title, excerpt, body, save);
    preview.append(box);
    toast("مقاله تولید شد؛ قبل از ذخیره آن را بازبینی کن.");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "✦ تولید مقاله";
  }
}

async function saveArticleDraft() {
  if (!state.article) return;
  try {
    const result = await api("/api/admin/articles/save-draft", {
      method: "POST",
      body: JSON.stringify(state.article)
    });
    toast(result.message || "پیش‌نویس ذخیره شد.");
  } catch (error) {
    toast(error.message);
  }
}

function renderAudit(report) {
  state.latestAudit = report;
  const summary = $("#seo-summary");
  summary.replaceChildren();
  const cards = document.createElement("div");
  cards.className = "seo-cards";
  [
    ["صفحات بررسی‌شده", report.scanned],
    ["صفحات قابل دسترسی", report.checked],
    ["موارد نیازمند توجه", report.issueCount]
  ].forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "seo-card";
    const span = document.createElement("span");
    span.textContent = label;
    const strong = document.createElement("strong");
    strong.textContent = String(value);
    card.append(span, strong);
    cards.append(card);
  });
  summary.append(cards);

  const tbody = $("#seo-rows");
  tbody.replaceChildren();
  if (!report.pages.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.className = "table-empty";
    cell.textContent = "صفحه منتشرشده‌ای برای بررسی پیدا نشد.";
    row.append(cell);
    tbody.append(row);
    return;
  }
  report.pages.forEach(page => {
    const row = document.createElement("tr");
    const titleCell = document.createElement("td");
    titleCell.textContent = page.title || "بدون عنوان";
    const urlCell = document.createElement("td");
    const link = document.createElement("a");
    link.href = page.url || "#";
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = page.url || "—";
    urlCell.append(link);
    const issuesCell = document.createElement("td");
    if (page.issues?.length) {
      const list = document.createElement("ul");
      list.className = "issue-list";
      page.issues.forEach(issue => {
        const item = document.createElement("li");
        item.textContent = issue;
        list.append(item);
      });
      issuesCell.append(list);
    } else {
      issuesCell.textContent = "مورد مشخصی در بررسی اولیه پیدا نشد.";
    }
    row.append(titleCell, urlCell, issuesCell);
    tbody.append(row);
  });
}

async function runSeo() {
  const button = $("#run-seo");
  button.disabled = true;
  button.textContent = "در حال بررسی...";
  try {
    const report = await api("/api/admin/seo/audit", { method: "POST", body: "{}" });
    renderAudit(report);
    toast("گزارش بررسی سئو آماده شد.");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "اجرای بررسی سئو";
  }
}

async function testWordPress() {
  const button = $("#test-wordpress");
  const result = $("#wp-test-result");
  button.disabled = true;
  result.textContent = "در حال آزمایش اتصال...";
  result.style.whiteSpace = "pre-line";
  try {
    const data = await api("/api/admin/wordpress/test", { method: "POST", body: "{}" });
    result.textContent = "اتصال موفق · کاربر: " + data.username;
    result.style.color = "#249b71";
    toast("اتصال وردپرس موفق بود.");
    await loadHealth();
  } catch (error) {
    const lines = [
      error.serverError || "آزمایش اتصال وردپرس ناموفق بود.",
      "وضعیت HTTP پنل: " + (error.status || "نامشخص"),
      error.details || error.message || "سرور جزئیات بیشتری ارسال نکرده است."
    ];
    result.textContent = lines.join("\n");
    result.style.color = "#c18439";
  } finally {
    button.disabled = false;
  }
}

document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.view)));
document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.go)));
$("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  await validateToken($("#admin-token").value.trim());
  button.disabled = false;
});
$("#logout").addEventListener("click", () => {
  sessionStorage.removeItem("wpai_admin_token");
  state.token = "";
  showLogin();
});
$("#refresh-status").addEventListener("click", loadHealth);
$("#chat-form").addEventListener("submit", sendChat);
$("#clear-chat").addEventListener("click", () => {
  state.messages = [];
  $("#chat-messages").replaceChildren();
  appendMessage("assistant", "گفتگوی جدید شروع شد. چه کاری برای سایت انجام بدهم؟");
});
$("#article-form").addEventListener("submit", generateArticle);
$("#run-seo").addEventListener("click", runSeo);
$("#test-wordpress").addEventListener("click", testWordPress);

$("#today-label").textContent = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(new Date());
loadHealth();
if (state.token) validateToken(state.token);
else showLogin();
