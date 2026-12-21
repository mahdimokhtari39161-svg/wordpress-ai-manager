<?php
/**
 * Plugin Name: WordPress AI Manager Secure Bridge
 * Description: Secure server-to-server bridge for WordPress AI Manager, content, media, WooCommerce and audit history.
 * Version: 1.2.2
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) { exit; }

final class WAM_Secure_Bridge {
    const OPTION_TOKEN = 'wam_secure_bridge_token';
    const OPTION_USER  = 'wam_secure_bridge_user_id';
    const OPTION_ACTIVITY = 'wam_secure_bridge_activity';
    const OPTION_BACKUPS = 'wam_secure_bridge_backups';
    const OPTION_INQUIRIES = 'wam_secure_bridge_inquiries';
    const ACTION       = 'wam_secure_bridge';

    public function __construct() {
        add_action('wp_ajax_' . self::ACTION, array($this, 'handle'));
        add_action('wp_ajax_nopriv_' . self::ACTION, array($this, 'handle'));
        add_action('admin_menu', array($this, 'admin_menu'));
        add_action('admin_post_wam_save_bridge', array($this, 'save_settings'));
        add_action('admin_post_wam_submit_inquiry', array($this, 'submit_inquiry'));
        add_action('admin_post_nopriv_wam_submit_inquiry', array($this, 'submit_inquiry'));
        add_shortcode('wam_stone_inquiry', array($this, 'render_inquiry_form'));
        add_action('admin_notices', array($this, 'inquiry_notice'));
    }

    public function admin_menu() {
        add_options_page(
            'اتصال امن WordPress AI Manager',
            'اتصال امن AI Manager',
            'manage_options',
            'wam-secure-bridge',
            array($this, 'settings_page')
        );
    }

    public function settings_page() {
        if (!current_user_can('manage_options')) { return; }
        $configured = (bool) get_option(self::OPTION_TOKEN, '');
        ?>
        <div class="wrap" dir="rtl">
            <h1>اتصال امن WordPress AI Manager</h1>
            <p>این افزونه ارتباط امن سرور AI Manager با وردپرس را فراهم می‌کند.</p>
            <p><strong>وضعیت:</strong> <?php echo $configured ? 'کلید اتصال تنظیم شده است.' : 'هنوز کلید اتصال تنظیم نشده است.'; ?></p>
            <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                <input type="hidden" name="action" value="wam_save_bridge">
                <?php wp_nonce_field('wam_save_bridge'); ?>
                <table class="form-table"><tr>
                    <th scope="row"><label for="wam_bridge_token">کلید محرمانه اتصال</label></th>
                    <td>
                        <input type="password" id="wam_bridge_token" name="wam_bridge_token" class="regular-text" autocomplete="new-password" required>
                        <p class="description">یک کلید تصادفی حداقل ۴۰ کاراکتری وارد کنید. همان مقدار باید فقط در متغیر WP_BRIDGE_TOKEN در Render ذخیره شود. مقدار قبلی نمایش داده نمی‌شود.</p>
                    </td>
                </tr></table>
                <?php submit_button('ذخیره کلید اتصال'); ?>
            </form>
            <hr>
            <h2>فرم استعلام سنگ</h2>
            <p>برای نمایش فرم استعلام در یک برگه، شورت‌کد زیر را در محتوای برگه قرار دهید:</p>
            <code>[wam_stone_inquiry]</code>
            <p>درخواست‌ها در پنل AI Manager و در بخش «استعلام‌ها» قابل مشاهده خواهند بود.</p>
        </div>
        <?php
    }

    public function save_settings() {
        if (!current_user_can('manage_options')) { wp_die('دسترسی غیرمجاز', 403); }
        check_admin_referer('wam_save_bridge');
        $token = isset($_POST['wam_bridge_token']) ? trim((string) wp_unslash($_POST['wam_bridge_token'])) : '';
        if (strlen($token) < 40) {
            wp_die('کلید باید حداقل ۴۰ کاراکتر باشد. به صفحه قبل برگردید و کلید قوی‌تری وارد کنید.', 400);
        }
        update_option(self::OPTION_TOKEN, $token, false);
        update_option(self::OPTION_USER, get_current_user_id(), false);
        wp_safe_redirect(add_query_arg(array('page' => 'wam-secure-bridge', 'updated' => '1'), admin_url('options-general.php')));
        exit;
    }

    private function save_activity($method, $route, $status, $backup_id = '') {
        $items = get_option(self::OPTION_ACTIVITY, array());
        if (!is_array($items)) { $items = array(); }
        array_unshift($items, array(
            'id' => wp_generate_uuid4(),
            'date' => current_time('mysql', true),
            'method' => sanitize_text_field($method),
            'route' => sanitize_text_field($route),
            'status' => (int) $status,
            'user_id' => get_current_user_id(),
            'backup_id' => sanitize_text_field($backup_id)
        ));
        update_option(self::OPTION_ACTIVITY, array_slice($items, 0, 250), false);
    }

    private function save_backup($route, $snapshot) {
        $backups = get_option(self::OPTION_BACKUPS, array());
        if (!is_array($backups)) { $backups = array(); }
        $id = wp_generate_uuid4();
        array_unshift($backups, array(
            'id' => $id,
            'date' => current_time('mysql', true),
            'route' => $route,
            'snapshot' => $snapshot
        ));
        update_option(self::OPTION_BACKUPS, array_slice($backups, 0, 100), false);
        return $id;
    }

    private function get_rest_data($route) {
        $parts = wp_parse_url('/' . ltrim($route, '/'));
        $request = new WP_REST_Request('GET', isset($parts['path']) ? $parts['path'] : '/');
        $query = array();
        if (!empty($parts['query'])) { parse_str($parts['query'], $query); }
        if (strpos($route, '/wp/v2/') === 0) { $query['context'] = 'edit'; }
        if ($query) { $request->set_query_params($query); }
        $response = rest_do_request($request);
        if (is_wp_error($response) || $response->get_status() >= 400) { return null; }
        return rest_get_server()->response_to_data($response, false);
    }

    private function handle_media_upload($body) {
        if (!current_user_can('upload_files')) {
            wp_send_json_error(array('message' => 'کاربر اتصال اجازه بارگذاری رسانه ندارد.'), 403);
        }
        $mime = isset($body['mime_type']) ? sanitize_mime_type($body['mime_type']) : '';
        $allowed = array('image/jpeg', 'image/png', 'image/webp', 'image/gif');
        if (!in_array($mime, $allowed, true)) {
            wp_send_json_error(array('message' => 'فقط تصویر JPG، PNG، WEBP یا GIF مجاز است.'), 415);
        }
        $encoded = isset($body['data_base64']) ? (string) $body['data_base64'] : '';
        if ($encoded === '' || strlen($encoded) > 7000000) {
            wp_send_json_error(array('message' => 'فایل خالی یا بزرگ‌تر از حد مجاز است (حداکثر حدود ۵ مگابایت).'), 413);
        }
        $binary = base64_decode($encoded, true);
        if ($binary === false || strlen($binary) > 5000000) {
            wp_send_json_error(array('message' => 'محتوای فایل معتبر نیست یا حجم آن زیاد است.'), 400);
        }
        $upload_dir = wp_upload_dir();
        if (!empty($upload_dir['error'])) {
            wp_send_json_error(array('message' => 'مسیر بارگذاری وردپرس در دسترس نیست.'), 500);
        }
        $name = isset($body['filename']) ? sanitize_file_name($body['filename']) : 'wam-image';
        $extension = $mime === 'image/jpeg' ? 'jpg' : ($mime === 'image/png' ? 'png' : ($mime === 'image/webp' ? 'webp' : 'gif'));
        if (!$name || !preg_match('/\.(jpg|jpeg|png|webp|gif)$/i', $name)) { $name .= '.' . $extension; }
        $tmp = wp_tempnam($name);
        if (!$tmp || file_put_contents($tmp, $binary) === false) {
            wp_send_json_error(array('message' => 'ذخیره موقت تصویر ناموفق بود.'), 500);
        }
        $image_info = @getimagesize($tmp);
        if (!$image_info || empty($image_info['mime']) || $image_info['mime'] !== $mime) {
            @unlink($tmp);
            wp_send_json_error(array('message' => 'فایل ارسالی یک تصویر معتبر با نوع اعلام‌شده نیست.'), 415);
        }
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/image.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';
        $file = array('name' => $name, 'type' => $mime, 'tmp_name' => $tmp, 'error' => 0, 'size' => strlen($binary));
        $overrides = array('test_form' => false, 'mimes' => array('jpg|jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'));
        $moved = wp_handle_sideload($file, $overrides);
        if (!empty($moved['error'])) {
            @unlink($tmp);
            wp_send_json_error(array('message' => $moved['error']), 500);
        }
        $attachment = array(
            'post_mime_type' => $moved['type'],
            'post_title' => sanitize_text_field(pathinfo($name, PATHINFO_FILENAME)),
            'post_content' => '',
            'post_status' => 'inherit'
        );
        $attachment_id = wp_insert_attachment($attachment, $moved['file']);
        if (is_wp_error($attachment_id)) {
            @unlink($moved['file']);
            wp_send_json_error(array('message' => $attachment_id->get_error_message()), 500);
        }
        $metadata = wp_generate_attachment_metadata($attachment_id, $moved['file']);
        if (is_array($metadata)) { wp_update_attachment_metadata($attachment_id, $metadata); }
        $alt = isset($body['alt_text']) ? sanitize_text_field($body['alt_text']) : '';
        if ($alt !== '') { update_post_meta($attachment_id, '_wp_attachment_image_alt', $alt); }
        $this->save_activity('UPLOAD', '/wam/v1/media', 201);
        wp_send_json_success(array(
            'id' => $attachment_id,
            'url' => wp_get_attachment_url($attachment_id),
            'alt_text' => get_post_meta($attachment_id, '_wp_attachment_image_alt', true),
            'mime_type' => $moved['type']
        ));
    }

    private function handle_seo_update($post_id, $body) {
        $post = get_post($post_id);
        if (!$post || !current_user_can('edit_post', $post_id)) {
            wp_send_json_error(array('message' => 'صفحه پیدا نشد یا اجازه ویرایش آن وجود ندارد.'), 403);
        }
        $map = array(
            'rank_math_title' => '_rank_math_title',
            'rank_math_description' => '_rank_math_description',
            'rank_math_focus_keyword' => '_rank_math_focus_keyword'
        );
        $snapshot = array();
        foreach ($map as $input => $meta_key) { $snapshot[$input] = (string) get_post_meta($post_id, $meta_key, true); }
        $backup_id = $this->save_backup('/wam/v1/seo/' . $post_id, $snapshot);
        $saved = array();
        foreach ($map as $input => $meta_key) {
            if (array_key_exists($input, $body)) {
                $value = $input === 'rank_math_description'
                    ? sanitize_textarea_field((string) $body[$input])
                    : sanitize_text_field((string) $body[$input]);
                update_post_meta($post_id, $meta_key, $value);
                $saved[$input] = $value;
            }
        }
        $this->save_activity('UPDATE', '/wam/v1/seo/' . $post_id, 200, $backup_id);
        return $saved;
    }

    private function handle_inquiries($method, $body) {
        $items = get_option(self::OPTION_INQUIRIES, array());
        if (!is_array($items)) { $items = array(); }
        if ($method === 'GET') { wp_send_json_success(array('inquiries' => $items)); }
        if ($method !== 'POST') { wp_send_json_error(array('message' => 'روش درخواست مجاز نیست.'), 405); }
        $item = array(
            'id' => wp_generate_uuid4(),
            'date' => current_time('mysql', true),
            'name' => sanitize_text_field($body['name'] ?? ''),
            'email' => sanitize_email($body['email'] ?? ''),
            'phone' => sanitize_text_field($body['phone'] ?? ''),
            'product' => sanitize_text_field($body['product'] ?? ''),
            'message' => sanitize_textarea_field($body['message'] ?? ''),
            'status' => 'new'
        );
        if (!$item['name'] || (!$item['email'] && !$item['phone']) || !$item['message']) {
            wp_send_json_error(array('message' => 'نام، یکی از راه‌های تماس و شرح درخواست الزامی است.'), 400);
        }
        array_unshift($items, $item);
        update_option(self::OPTION_INQUIRIES, array_slice($items, 0, 500), false);
        $this->save_activity('INQUIRY', '/wam/v1/inquiries', 201);
        wp_send_json_success(array('inquiry' => $item));
    }

    private function restore_backup($backup_id) {
        $backups = get_option(self::OPTION_BACKUPS, array());
        if (!is_array($backups)) { $backups = array(); }
        foreach ($backups as $backup) {
            if (!isset($backup['id']) || !hash_equals((string) $backup['id'], (string) $backup_id)) { continue; }
            $route = isset($backup['route']) ? $backup['route'] : '';
            $snapshot = isset($backup['snapshot']) && is_array($backup['snapshot']) ? $backup['snapshot'] : array();
            $is_post = preg_match('#^/(?:wp/v2)/(posts|pages)/([0-9]+)$#', $route, $match);
            $is_product = preg_match('#^/(?:wc/v3)/products/([0-9]+)$#', $route, $product_match);
            $is_seo = preg_match('#^/wam/v1/seo/([0-9]+)$#', $route, $seo_match);
            if (!$is_post && !$is_product && !$is_seo) {
                wp_send_json_error(array('message' => 'بازگردانی برای این نوع داده فعال نیست.'), 400);
            }
            $post_id = $is_post ? (int) $match[2] : ($is_product ? (int) $product_match[1] : (int) $seo_match[1]);
            if (($is_post || $is_seo) && !current_user_can('edit_post', $post_id)) {
                wp_send_json_error(array('message' => 'اجازه بازگردانی این محتوا را ندارید.'), 403);
            }
            if ($is_product && !current_user_can('edit_products')) {
                wp_send_json_error(array('message' => 'اجازه بازگردانی محصول را ندارید.'), 403);
            }
            if ($is_seo) {
                $map = array('rank_math_title' => '_rank_math_title', 'rank_math_description' => '_rank_math_description', 'rank_math_focus_keyword' => '_rank_math_focus_keyword');
                $current = array();
                foreach ($map as $input => $meta_key) {
                    $current[$input] = (string) get_post_meta($post_id, $meta_key, true);
                    if (array_key_exists($input, $snapshot)) update_post_meta($post_id, $meta_key, sanitize_text_field((string) $snapshot[$input]));
                }
                $this->save_backup($route, $current);
                $this->save_activity('RESTORE', $route, 200);
                wp_send_json_success(array('restored' => true, 'id' => $post_id));
            }
            $current_snapshot = $this->get_rest_data($route);
            if (is_array($current_snapshot)) { $this->save_backup($route, $current_snapshot); }
            if ($is_post) {
                foreach (array('title', 'content', 'excerpt') as $field) {
                    if (isset($snapshot[$field]) && is_array($snapshot[$field])) {
                        $snapshot[$field] = $snapshot[$field]['raw'] ?? $snapshot[$field]['rendered'] ?? '';
                    }
                }
            }
            $allowed = $is_product
                ? array('name', 'description', 'short_description', 'regular_price', 'sale_price', 'status', 'catalog_visibility', 'manage_stock', 'stock_quantity', 'stock_status', 'categories', 'images', 'attributes', 'dimensions', 'type')
                : array('title', 'content', 'excerpt', 'slug', 'status', 'featured_media');
            $payload = array_intersect_key($snapshot, array_flip($allowed));
            $request = new WP_REST_Request($is_product ? 'PUT' : 'POST', $route);
            $request->set_body_params($payload);
            $response = rest_do_request($request);
            if (is_wp_error($response) || $response->get_status() >= 400) {
                wp_send_json_error(array('message' => 'بازگردانی محتوا ناموفق بود.'), 500);
            }
            $this->save_activity('RESTORE', $route, $response->get_status());
            wp_send_json_success(array('restored' => true, 'id' => $post_id));
        }
        wp_send_json_error(array('message' => 'نسخه پشتیبان پیدا نشد.'), 404);
    }

    public function handle() {
        $saved = (string) get_option(self::OPTION_TOKEN, '');
        $provided = isset($_POST['token']) ? (string) wp_unslash($_POST['token']) : '';
        if (!$saved || !$provided || !hash_equals($saved, $provided)) {
            wp_send_json_error(array('message' => 'کلید اتصال معتبر نیست.'), 403);
        }

        $user_id = (int) get_option(self::OPTION_USER, 0);
        $user = get_user_by('id', $user_id);
        if (!$user || !(user_can($user, 'manage_options') || user_can($user, 'edit_posts') || user_can($user, 'manage_woocommerce') || user_can($user, 'edit_products'))) {
            wp_send_json_error(array('message' => 'کاربر اتصال دسترسی مدیریتی کافی ندارد.'), 403);
        }

        wp_set_current_user($user_id);
        $route = isset($_POST['route']) ? '/' . ltrim((string) wp_unslash($_POST['route']), '/') : '';
        $method = isset($_POST['method']) ? strtoupper((string) wp_unslash($_POST['method'])) : 'GET';
        $body_raw = isset($_POST['body']) ? (string) wp_unslash($_POST['body']) : '';
        if (!in_array($method, array('GET', 'POST', 'PUT', 'PATCH'), true)) {
            wp_send_json_error(array('message' => 'روش درخواست مجاز نیست.'), 405);
        }
        $body = array();
        if ($body_raw !== '') {
            $decoded = json_decode($body_raw, true);
            if (!is_array($decoded)) { wp_send_json_error(array('message' => 'بدنه JSON معتبر نیست.'), 400); }
            $body = $decoded;
        }

        if ($route === '/wam/v1/media' && $method === 'POST') { $this->handle_media_upload($body); }
        if (preg_match('#^/wam/v1/seo/([0-9]+)$#', $route, $seo_match) && $method === 'POST') {
            wp_send_json_success($this->handle_seo_update((int) $seo_match[1], $body));
        }
        if (preg_match('#^/wam/v1/media/([0-9]+)$#', $route, $media_match) && $method === 'POST') {
            $media_id = (int) $media_match[1];
            if (!current_user_can('upload_files') || !get_post($media_id) || get_post_type($media_id) !== 'attachment') {
                wp_send_json_error(array('message' => 'رسانه پیدا نشد یا اجازه ویرایش آن وجود ندارد.'), 403);
            }
            if (array_key_exists('alt_text', $body)) {
                update_post_meta($media_id, '_wp_attachment_image_alt', sanitize_text_field((string) $body['alt_text']));
            }
            if (array_key_exists('title', $body)) {
                wp_update_post(array('ID' => $media_id, 'post_title' => sanitize_text_field((string) $body['title'])));
            }
            $this->save_activity('UPDATE', $route, 200);
            wp_send_json_success(array(
                'id' => $media_id,
                'alt_text' => get_post_meta($media_id, '_wp_attachment_image_alt', true),
                'title' => get_the_title($media_id)
            ));
        }
        if ($route === '/wam/v1/activity' && $method === 'GET') {
            $items = get_option(self::OPTION_ACTIVITY, array());
            wp_send_json_success(array('activity' => is_array($items) ? $items : array()));
        }
        if ($route === '/wam/v1/backups' && $method === 'GET') {
            $items = get_option(self::OPTION_BACKUPS, array());
            $safe = array();
            foreach (is_array($items) ? $items : array() as $item) {
                $safe[] = array('id' => $item['id'] ?? '', 'date' => $item['date'] ?? '', 'route' => $item['route'] ?? '');
            }
            wp_send_json_success(array('backups' => $safe));
        }
        if (preg_match('#^/wam/v1/backups/([a-f0-9-]+)/restore$#i', $route, $restore_match) && $method === 'POST') {
            $this->restore_backup($restore_match[1]);
        }
        if ($route === '/wam/v1/inquiries') { $this->handle_inquiries($method, $body); }
        if (preg_match('#^/wam/v1/inquiries/([a-f0-9-]+)$#i', $route, $inquiry_match) && $method === 'POST') {
            $items = get_option(self::OPTION_INQUIRIES, array());
            if (!is_array($items)) { $items = array(); }
            $updated = false;
            foreach ($items as &$inquiry) {
                if (isset($inquiry['id']) && hash_equals((string) $inquiry['id'], (string) $inquiry_match[1])) {
                    $status_value = sanitize_key($body['status'] ?? '');
                    if (!in_array($status_value, array('new', 'contacted', 'quoted', 'closed'), true)) {
                        wp_send_json_error(array('message' => 'وضعیت استعلام معتبر نیست.'), 400);
                    }
                    $inquiry['status'] = $status_value;
                    $updated = true;
                    break;
                }
            }
            unset($inquiry);
            if (!$updated) { wp_send_json_error(array('message' => 'استعلام پیدا نشد.'), 404); }
            update_option(self::OPTION_INQUIRIES, $items, false);
            $this->save_activity('UPDATE', $route, 200);
            wp_send_json_success(array('updated' => true, 'status' => $status_value));
        }

        if (!preg_match('#^/(?:wp/v2|wc/v3)/[A-Za-z0-9_./-]+(?:\?[A-Za-z0-9_=%&.,+:%-]*)?$#', $route)) {
            wp_send_json_error(array('message' => 'مسیر REST API مجاز نیست.'), 400);
        }

        $parts = wp_parse_url($route);
        $api_route = isset($parts['path']) ? $parts['path'] : '/';
        $query = array();
        if (!empty($parts['query'])) { parse_str($parts['query'], $query); }
        $rest_path = $api_route;
        $backup_id = '';
        if ($method !== 'GET' && (
            preg_match('#^/(?:wp/v2)/(posts|pages)/([0-9]+)$#', $api_route, $entity_match) ||
            preg_match('#^/(?:wc/v3)/products/([0-9]+)$#', $api_route, $product_entity_match)
        )) {
            $snapshot = $this->get_rest_data($route);
            if (is_array($snapshot)) { $backup_id = $this->save_backup($api_route, $snapshot); }
        }

        $request = new WP_REST_Request($method, $rest_path);
        if ($query) { $request->set_query_params($query); }
        if ($method === 'POST' || $method === 'PUT' || $method === 'PATCH') { $request->set_body_params($body); }
        $response = rest_do_request($request);
        if (is_wp_error($response)) {
            $this->save_activity($method, $api_route, 500, $backup_id);
            wp_send_json_error(array('message' => $response->get_error_message()), 500);
        }
        $status = $response->get_status();
        $data = rest_get_server()->response_to_data($response, false);
        $this->save_activity($method, $api_route, $status, $backup_id);
        if ($status >= 400) {
            $message = is_array($data) && isset($data['message']) ? $data['message'] : 'WordPress REST request failed.';
            wp_send_json_error(array('message' => $message, 'code' => is_array($data) && isset($data['code']) ? $data['code'] : 'WP_REST_ERROR'), $status);
        }
        wp_send_json_success($data, $status);
    }

    public function render_inquiry_form($atts = array()) {
        $atts = shortcode_atts(array('product' => ''), $atts, 'wam_stone_inquiry');
        $product = sanitize_text_field($atts['product']);
        if (!$product && function_exists('is_product') && is_product()) { $product = sanitize_text_field(get_the_title(get_the_ID())); }
        ob_start();
        ?>
        <?php if (isset($_GET['wam_inquiry']) && sanitize_text_field(wp_unslash($_GET['wam_inquiry'])) === 'sent') : ?>
            <div class="wam-inquiry-success" role="status">درخواست شما ثبت شد. با شما تماس خواهیم گرفت.</div>
        <?php endif; ?>
        <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" class="wam-stone-inquiry" style="max-width:620px;display:grid;gap:12px">
            <input type="hidden" name="action" value="wam_submit_inquiry">
            <input type="hidden" name="product" value="<?php echo esc_attr($product); ?>">
            <?php wp_nonce_field('wam_submit_inquiry'); ?>
            <label>نام و نام خانوادگی<input required name="name" maxlength="120"></label>
            <label>ایمیل<input type="email" name="email" maxlength="190"></label>
            <label>شماره تماس<input name="phone" maxlength="40"></label>
            <label>شرح درخواست<textarea required name="message" rows="5" maxlength="3000"></textarea></label>
            <label style="position:absolute;left:-9999px" aria-hidden="true">این فیلد را خالی بگذارید<input name="website" tabindex="-1" autocomplete="off"></label>
            <button type="submit">ارسال استعلام</button>
        </form>
        <?php
        return ob_get_clean();
    }

    public function submit_inquiry() {
        if (!isset($_POST['_wpnonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['_wpnonce'])), 'wam_submit_inquiry')) {
            wp_die('درخواست معتبر نیست.', 403);
        }
        if (!empty($_POST['website'])) { wp_die('درخواست پذیرفته نشد.', 400); }
        $client_ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field(wp_unslash($_SERVER['REMOTE_ADDR'])) : 'unknown';
        $rate_key = 'wam_inquiry_' . hash('sha256', $client_ip);
        if (get_transient($rate_key)) { wp_die('لطفاً کمی بعد دوباره تلاش کنید.', 429); }
        $items = get_option(self::OPTION_INQUIRIES, array());
        if (!is_array($items)) { $items = array(); }
        $item = array(
            'id' => wp_generate_uuid4(),
            'date' => current_time('mysql', true),
            'name' => sanitize_text_field(wp_unslash($_POST['name'] ?? '')),
            'email' => sanitize_email(wp_unslash($_POST['email'] ?? '')),
            'phone' => sanitize_text_field(wp_unslash($_POST['phone'] ?? '')),
            'product' => sanitize_text_field(wp_unslash($_POST['product'] ?? '')),
            'message' => sanitize_textarea_field(wp_unslash($_POST['message'] ?? '')),
            'status' => 'new'
        );
        if (!$item['name'] || (!$item['email'] && !$item['phone']) || !$item['message']) {
            wp_die('لطفاً نام، راه تماس و شرح درخواست را کامل کنید.', 400);
        }
        array_unshift($items, $item);
        update_option(self::OPTION_INQUIRIES, array_slice($items, 0, 500), false);
        $this->save_activity('INQUIRY', '/wam/v1/inquiries', 201);
        set_transient($rate_key, 1, 30);
        $admin_email = get_option('admin_email');
        if ($admin_email && $item['email']) {
            wp_mail($admin_email, 'استعلام جدید سنگ', "نام: {$item['name']}\nتماس: {$item['phone']}\nمحصول: {$item['product']}\nشرح: {$item['message']}");
        }
        $referer = wp_get_referer() ? wp_get_referer() : home_url('/');
        wp_safe_redirect(add_query_arg('wam_inquiry', 'sent', $referer));
        exit;
    }

    public function inquiry_notice() {
        if (isset($_GET['wam_inquiry']) && sanitize_text_field(wp_unslash($_GET['wam_inquiry'])) === 'sent') {
            echo '<div class="notice notice-success is-dismissible"><p>درخواست شما ثبت شد. با شما تماس خواهیم گرفت.</p></div>';
        }
    }
}

new WAM_Secure_Bridge();
