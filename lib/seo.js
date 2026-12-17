const { getPublishedPosts } = require("./wordpress");

function stripTags(value = "") {
  return String(value).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

function findMeta(html, name) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const nameMatch = tag.match(/(?:name|property)=["']([^"']+)["']/i);
    if (!nameMatch || nameMatch[1].toLowerCase() !== name.toLowerCase()) continue;
    const contentMatch = tag.match(/content=["']([^"']*)["']/i);
    if (contentMatch) return contentMatch[1].trim();
  }
  return "";
}

async function inspectPage(post) {
  const link = String(post.link || "");
  let requestedUrl;
  try { requestedUrl = new URL(link); } catch { requestedUrl = null; }
  let configuredOrigin = "";
  try { configuredOrigin = new URL(process.env.WP_SITE_URL).origin; } catch { configuredOrigin = ""; }
  if (!requestedUrl || !configuredOrigin || requestedUrl.origin !== configuredOrigin || !["https:", "http:"].includes(requestedUrl.protocol)) {
    return { id: post.id, title: stripTags(post.title?.rendered), url: link, status: "error", issues: ["URL نامعتبر است."] };
  }

  try {
    const response = await fetch(link, {
      headers: { "User-Agent": "WordPressAIManager-SEOBot/0.1 (+site-owner-authorized-audit)" },
      redirect: "manual",
      signal: AbortSignal.timeout(15000)
    });
    const html = await response.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = stripTags(titleMatch?.[1] || "");
    const description = findMeta(html, "description");
    const h1Count = (html.match(/<h1\b/gi) || []).length;
    const imageTags = html.match(/<img\b[^>]*>/gi) || [];
    const imagesMissingAlt = imageTags.filter(tag => !/\balt\s*=\s*["'][^"']*["']/i.test(tag)).length;
    const issues = [];

    if (!response.ok) issues.push("صفحه با وضعیت HTTP " + response.status + " پاسخ داد.");
    if (!title) issues.push("تگ title پیدا نشد.");
    else if (title.length < 20 || title.length > 65) issues.push("طول عنوان صفحه خارج از بازه پیشنهادی ۲۰ تا ۶۵ کاراکتر است.");
    if (!description) issues.push("توضیحات متا پیدا نشد.");
    else if (description.length < 70 || description.length > 170) issues.push("طول توضیحات متا خارج از بازه پیشنهادی ۷۰ تا ۱۷۰ کاراکتر است.");
    if (h1Count === 0) issues.push("تگ H1 پیدا نشد.");
    if (h1Count > 1) issues.push("بیش از یک H1 در صفحه وجود دارد.");
    if (imagesMissingAlt > 0) issues.push(imagesMissingAlt + " تصویر بدون ویژگی alt شناسایی شد.");

    return {
      id: post.id,
      title: title || stripTags(post.title?.rendered),
      url: response.url || link,
      httpStatus: response.status,
      issues,
      checked: true
    };
  } catch (error) {
    return {
      id: post.id,
      title: stripTags(post.title?.rendered),
      url: link,
      status: "error",
      issues: ["بررسی صفحه ناموفق بود: " + error.message]
    };
  }
}

async function runSeoAudit() {
  const posts = await getPublishedPosts(20);
  const pages = [];
  for (let i = 0; i < posts.length; i += 4) {
    const batch = await Promise.all(posts.slice(i, i + 4).map(inspectPage));
    pages.push(...batch);
  }

  const issueCount = pages.reduce((sum, page) => sum + (page.issues?.length || 0), 0);
  const checkedCount = pages.filter(page => page.checked).length;
  return {
    createdAt: new Date().toISOString(),
    scanned: pages.length,
    checked: checkedCount,
    issueCount,
    pages
  };
}

module.exports = { runSeoAudit };
