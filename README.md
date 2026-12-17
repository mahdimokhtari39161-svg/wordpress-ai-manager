# WordPress AI Manager

A Persian-first AI control panel for WordPress sites. It is designed to provide:
- A website-support chat assistant powered by Groq
- WordPress content discovery through the REST API
- AI article drafting saved as WordPress drafts (never auto-published)
- A basic on-page SEO audit
- A WordPress shortcode widget for the public site
- A scheduled daily site review

## Stack
- Node.js 20 + Express
- Groq Chat Completions API (OpenAI-compatible)
- WordPress REST API + Application Passwords
- Static dashboard served by Express

## Security first
This repository must contain source code only. Never commit `.env`, Groq keys, WordPress Application Passwords, admin tokens, backups, or customer data. Store secrets in your hosting provider's environment-variable settings.

The GitHub repository may be public. Anyone can read its code. Keep all credentials out of GitHub.

## Local development
1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env`.
3. Fill in the required values locally. Do not commit `.env`.
4. Run `npm install`.
5. Run `npm run dev`.
6. Open `http://localhost:3000`.

## Environment variables
- `GROQ_API_KEY`: required for AI features.
- `GROQ_MODEL`: optional model override. Default: `openai/gpt-oss-120b`. The previous Llama 3.3 70B model was shut down for free/developer tiers on August 16, 2026.
- `APP_ADMIN_TOKEN`: required to protect dashboard/admin endpoints. Use a long random value.
- `WP_SITE_URL`: WordPress origin, e.g. `https://example.com`.
- `WP_USERNAME`: WordPress user with only the permissions the app needs.
- `WP_APPLICATION_PASSWORD`: Application Password created in that WordPress user's profile.
- `ALLOWED_ORIGINS`: comma-separated allowed site origins for browser requests.
- `DAILY_AUDIT_ENABLED`: set to `true` to enable daily review.
- `TZ`: timezone for the daily review, e.g. `Europe/Berlin`.

## WordPress connection
Create a dedicated WordPress user with the minimum required role/capabilities. Generate an Application Password from that user's profile and store it only as `WP_APPLICATION_PASSWORD` in the hosting environment. Do not use the user's normal WordPress password.

Install the plugin in `wordpress-plugin/wordpress-ai-manager` by uploading the folder as a ZIP under **Plugins → Add New → Upload Plugin**. Activate it, open **Settings → AI Website Assistant**, and enter the deployed backend URL. Then add the shortcode `[wordpress_ai_assistant]` to the page where the chat should appear.

## Deploy
The included `render.yaml` describes a free Render web service for testing. Free services can sleep and are not suitable for reliable daily in-process scheduling or production uptime. Review current Render limits and costs before upgrading. Connect this repository to Render, add secret environment variables in the Render dashboard, then deploy. Do not put secret values in `render.yaml`.

## Current MVP limits
- The SEO audit is a first-pass technical/content checklist, not a Google ranking guarantee.
- Article generation creates drafts only. Publishing must remain a deliberate human action.
- Search Console and Analytics integration are not included yet.
- Daily review requires the service to remain running; a dedicated Render Cron Job can be added when deployment settings are finalized.
