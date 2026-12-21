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

async function wpRequest(path, options = {}) {
  const config = getWordPressConfig();
  let response;

  if (config.bridgeToken) {
    const form = new URLSearchParams({
      action: "wam_secure_bridge",
      token: config.bridgeToken,
      route: "/wp/v2/" + path.replace(/^\//, ""),
      method: options.method || "GET",
      body: options.body ? JSON.stringify(options.body) : ""
    });
    response = await fetch(config.ajaxUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(25000)
    });
  } else {
    response = await fetch(config.baseUrl + "/wp-json/wp/v2/" + path.replace(/^\//, ""), {
      method: options.method || "GET",
      headers: {
        "Authorization": config.authorization,
        "Accept": "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(25000)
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
    const payload = await wpRequest("users/me?context=edit");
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

async function getPublishedPosts(limit = 20) {
  const perPage = Math.max(1, Math.min(Number(limit) || 20, 50));
  const fields = "_fields=id,date,slug,status,link,title,excerpt,content";
  const [posts, pages] = await Promise.all([
    wpRequest("posts?status=publish&per_page=" + perPage + "&" + fields),
    wpRequest("pages?status=publish&per_page=" + perPage + "&" + fields)
  ]);

  // The REST index supplied for newsunstone.ir exposes both /posts and /pages.
  // Read only published content and merge it for the assistant's site knowledge.
  return [
    ...posts.map(item => ({ ...item, _contentType: "post" })),
    ...pages.map(item => ({ ...item, _contentType: "page" }))
  ]
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    .slice(0, perPage);
}

async function createDraftPost({ title, content, excerpt = "" }) {
  if (!title || !content) {
    const error = new Error("A title and article content are required.");
    error.status = 400;
    throw error;
  }
  return wpRequest("posts", {
    method: "POST",
    body: {
      title: String(title).slice(0, 180),
      content: String(content),
      excerpt: String(excerpt).slice(0, 500),
      status: "draft"
    }
  });
}

module.exports = { testWordPressConnection, getPublishedPosts, createDraftPost };
