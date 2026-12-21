function getConfig() {
  const values = {
    clientId: process.env.GSC_CLIENT_ID,
    clientSecret: process.env.GSC_CLIENT_SECRET,
    refreshToken: process.env.GSC_REFRESH_TOKEN,
    siteUrl: process.env.GSC_SITE_URL
  };
  return { ...values, configured: Object.values(values).every(Boolean) };
}

async function getAccessToken(config) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: "refresh_token"
    }),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.access_token) {
    const error = new Error(result.error_description || result.error || "تازه‌سازی دسترسی Google Search Console ناموفق بود.");
    error.status = response.status === 401 || response.status === 400 ? 424 : 502;
    throw error;
  }
  return result.access_token;
}

async function querySearchConsole({ startDate, endDate, dimensions = ["query"], rowLimit = 100 } = {}) {
  const config = getConfig();
  if (!config.configured) {
    const error = new Error("اتصال Google Search Console تنظیم نشده است. متغیرهای GSC_CLIENT_ID، GSC_CLIENT_SECRET، GSC_REFRESH_TOKEN و GSC_SITE_URL لازم‌اند.");
    error.status = 503;
    throw error;
  }
  const accessToken = await getAccessToken(config);
  const url = "https://searchconsole.googleapis.com/webmasters/v3/sites/" +
    encodeURIComponent(config.siteUrl) + "/searchAnalytics/query";
  const response = await fetch(url, {
    method: "POST",
    headers: { "Authorization": "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({
      startDate,
      endDate,
      dimensions: ["query", "page", "country", "device"].filter(value => dimensions.includes(value)).slice(0, 4),
      rowLimit: Math.max(1, Math.min(Number(rowLimit) || 100, 1000)),
      dataState: "final"
    }),
    signal: AbortSignal.timeout(30000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || "دریافت گزارش Search Console ناموفق بود.");
    error.status = response.status === 403 ? 403 : 502;
    throw error;
  }
  return {
    siteUrl: config.siteUrl,
    startDate,
    endDate,
    rows: payload.rows || []
  };
}

module.exports = { getConfig, querySearchConsole };
