# WordPress AI Manager

A Persian-first operations and AI management panel for WordPress and WooCommerce.

## Included workspaces

- AI assistant grounded in published WordPress content.
- AI article drafting with review-first draft creation.
- Natural-language command planner: prepares article, content, product and Rank Math changes for human approval before execution.
- Content manager for posts and pages: list, search, edit, create drafts, featured images and Rank Math metadata.
- Media library: image upload (JPG/PNG/WEBP/GIF up to 5 MB), alt text and metadata editing.
- WooCommerce products: list, create drafts, edit descriptions, prices, stock, categories, stone attributes, dimensions, price units, Rank Math metadata and multi-image galleries.
- WooCommerce orders: list and manager-approved order-status changes.
- Customer directory and stone inquiry inbox with lead-status tracking.
- Stone inquiry form shortcode: [wam_stone_inquiry].
- Initial on-page SEO audit and optional Google Search Console performance reports.
- Activity history and content/product change snapshots. Restore is available for posts, pages and products when snapshots exist.
- Secure WordPress bridge for hosts that block REST API Authorization headers.

## Requirements

- Node.js 20+
- WordPress with REST API enabled
- The companion plugin in wordpress-plugin/wordpress-ai-manager-secure-bridge/
- WooCommerce for product, order and customer workspaces
- Rank Math for the Rank Math metadata fields
- Groq API key for AI features
- Google OAuth credentials and Search Console property access for optional GSC reporting

## Install or update the WordPress bridge

1. Zip the folder wordpress-plugin/wordpress-ai-manager-secure-bridge/ so that the archive contains the folder and its PHP file.
2. In WordPress go to Plugins → Add New Plugin → Upload Plugin and upload the ZIP.
3. For an update of an existing installation, use the WordPress replace/overwrite option if shown. Do not delete the plugin data or remove the plugin folder manually.
4. Activate the updated plugin.
5. Open Settings → اتصال امن AI Manager. The previously stored token and connected user ID are retained when the plugin is updated. Only enter a new token if you intentionally rotate it.
6. Confirm the WordPress connection from the AI Manager dashboard.

The companion bridge is version 1.2.2. It supports the WordPress REST API (/wp/v2), WooCommerce REST API (/wc/v3) and limited private manager routes (/wam/v1). Requests are authenticated with a long random token sent server-to-server over HTTPS. The token must never be embedded in browser JavaScript or committed to GitHub.

## Environment variables

Required:
- GROQ_API_KEY
- APP_ADMIN_TOKEN
- WP_SITE_URL
- WP_BRIDGE_TOKEN

Optional legacy WordPress fallback:
- WP_USERNAME
- WP_APPLICATION_PASSWORD

Optional Google Search Console reporting:
- GSC_CLIENT_ID
- GSC_CLIENT_SECRET
- GSC_REFRESH_TOKEN
- GSC_SITE_URL (URL-prefix property such as https://example.com/ or a Domain property such as sc-domain:example.com)

Other settings:
- GROQ_MODEL (default: openai/gpt-oss-120b)
- ALLOWED_ORIGINS
- DAILY_AUDIT_ENABLED
- DAILY_AUDIT_CRON
- TZ

All secrets belong in the hosting provider's secret environment settings, never in the Git repository.

## WooCommerce setup

The product, order and customer sections require WooCommerce to be active and accessible to the WordPress user stored by the secure bridge. The connected user needs the capabilities required by WooCommerce for the relevant operations (product editing, media upload and order management). Begin with a dedicated administrator or shop-manager account on a staging site, then reduce capabilities only after verifying the exact tasks.

New content and products are created as drafts. Publishing an item, editing product pricing, changing stock, or changing an order status requires a deliberate confirmation in the dashboard. Product REST operations are handled by WooCommerce; the application does not invent prices or product availability.

## Google Search Console

To enable the reporting workspace, create an OAuth client in Google Cloud, grant it read access to the relevant Search Console property, obtain a refresh token for that account, and add the four GSC_* variables to Render. The panel reports only actual Search Console API data. Until these credentials are configured, no fabricated metrics are shown.

## Data retention, backups and recovery

- The WordPress plugin stores a capped activity history (up to 250 recent operations), inquiry records (up to 500) and change snapshots (up to 100) in WordPress options.
- Snapshots are created before edits to WordPress posts/pages and WooCommerce products. Restore is supported for these content and product snapshots when the previous item could be read before the change.
- These snapshots are not a full-site backup: they do not include the database, theme/plugin files, settings, orders or uploaded binary media. Keep a separate full backup using a trusted WordPress backup solution such as the site's existing UpdraftPlus installation.
- Free Render web services can sleep and have ephemeral local filesystems. This app therefore does not depend on local files for persistent content, activity or inquiry storage.

## Security and operational guardrails

- Every manager API endpoint is protected by APP_ADMIN_TOKEN.
- The secure bridge validates WP_BRIDGE_TOKEN using constant-time comparison.
- REST paths are restricted to WordPress, WooCommerce and the small set of private manager endpoints.
- The bridge relies on WordPress/WooCommerce capability checks for the connected user.
- HTML sent to WordPress is sanitized server-side.
- New content/product records default to draft. Publishing requires an explicit UI confirmation.
- Image upload accepts only validated raster image types and is size-limited.
- Inquiry form input is sanitized and protected by a WordPress nonce and honeypot.
- The dashboard should remain private; do not share its admin token.
- Natural-language actions are restricted to draft creation, content/product edits and SEO metadata. They are never auto-executed: the manager must inspect and confirm each action.

## Run locally

1. Install Node.js 20 or newer.
2. Copy .env.example to .env.
3. Fill in the required values locally. Do not commit .env.
4. Run npm install.
5. Run npm run check.
6. Run npm start.
7. Open http://localhost:3000.

## Deploy

The Render service auto-deploys from the configured Git branch. Check that the Render deploy reaches live before using the latest panel. Configure the environment variables in Render first. Free instances can sleep and are not suitable for guaranteed uptime or reliable in-process cron scheduling; use a separate managed backup process and a dedicated cron service for production-grade schedules.

## Current limitations

- The on-page SEO audit is a practical first-pass check, not a Google ranking guarantee or a substitute for Core Web Vitals testing.
- Search Console reports require user-supplied Google OAuth configuration.
- WooCommerce-specific endpoints require WooCommerce to be active and the connected WordPress user to hold the matching capabilities.
- The inquiry inbox stores form submissions in WordPress options; connect SMTP for reliable email notifications and use appropriate privacy/retention policies.
- Backups are item-level rollback snapshots, not full WordPress site backups.
- AI content and suggested metadata require human review for facts, pricing, dimensions, legal claims and product availability. The action planner only has context for up to 50 posts, 50 pages and 50 products per plan.
