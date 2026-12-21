<?php
/**
 * Plugin Name: WordPress AI Manager Secure Bridge
 * Description: Secure server-to-server bridge for WordPress AI Manager when hosting blocks REST API Authorization headers.
 * Version: 1.0.0
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) { exit; }

final class WAM_Secure_Bridge {
    const OPTION_TOKEN = 'wam_secure_bridge_token';
    const OPTION_USER  = 'wam_secure_bridge_user_id';
    const ACTION       = 'wam_secure_bridge';

    public function __construct() {
        add_action('wp_ajax_' . self::ACTION, array($this, 'handle'));
        add_action('wp_ajax_nopriv_' . self::ACTION, array($this, 'handle'));
        add_action('admin_menu', array($this, 'admin_menu'));
        add_action('admin_post_wam_save_bridge', array($this, 'save_settings'));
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
            <p>این افزونه درخواست‌های سرور هوش مصنوعی را داخل وردپرس اجرا می‌کند و برای شرایطی طراحی شده که هاست هدر Authorization را مسدود می‌کند.</p>
            <p><strong>وضعیت:</strong> <?php echo $configured ? 'کلید اتصال تنظیم شده است.' : 'هنوز کلید اتصال تنظیم نشده است.'; ?></p>
            <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                <input type="hidden" name="action" value="wam_save_bridge">
                <?php wp_nonce_field('wam_save_bridge'); ?>
                <table class="form-table"><tr>
                    <th scope="row"><label for="wam_bridge_token">کلید محرمانه اتصال</label></th>
                    <td>
                        <input type="password" id="wam_bridge_token" name="wam_bridge_token" class="regular-text" autocomplete="new-password" required>
                        <p class="description">یک کلید تصادفی طولانی (حداقل ۴۰ کاراکتر) بسازید. همین مقدار را فقط در متغیر WP_BRIDGE_TOKEN در Render قرار دهید. این مقدار در سایت نمایش داده نمی‌شود.</p>
                    </td>
                </tr></table>
                <?php submit_button('ذخیره کلید اتصال'); ?>
            </form>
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

    public function handle() {
        $saved = (string) get_option(self::OPTION_TOKEN, '');
        $provided = isset($_POST['token']) ? (string) wp_unslash($_POST['token']) : '';
        if (!$saved || !$provided || !hash_equals($saved, $provided)) {
            wp_send_json_error(array('message' => 'کلید اتصال معتبر نیست.'), 403);
        }

        $user_id = (int) get_option(self::OPTION_USER, 0);
        $user = get_user_by('id', $user_id);
        if (!$user || !user_can($user, 'edit_posts')) {
            wp_send_json_error(array('message' => 'کاربر مدیریتی افزونه معتبر نیست.'), 403);
        }

        $route = isset($_POST['route']) ? (string) wp_unslash($_POST['route']) : '';
        $method = isset($_POST['method']) ? strtoupper((string) wp_unslash($_POST['method'])) : 'GET';
        $body_raw = isset($_POST['body']) ? (string) wp_unslash($_POST['body']) : '';
        if (!preg_match('#^/wp/v2/[a-zA-Z0-9_/-]+(?:\?[a-zA-Z0-9_=%&.,+-]*)?$#', $route)) {
            wp_send_json_error(array('message' => 'مسیر REST API مجاز نیست.'), 400);
        }
        if (!in_array($method, array('GET', 'POST'), true)) {
            wp_send_json_error(array('message' => 'روش درخواست مجاز نیست.'), 405);
        }
        $body = array();
        if ($body_raw !== '') {
            $decoded = json_decode($body_raw, true);
            if (!is_array($decoded)) { wp_send_json_error(array('message' => 'بدنه JSON معتبر نیست.'), 400); }
            $body = $decoded;
        }

        wp_set_current_user($user_id);
        $route_parts = wp_parse_url('/' . ltrim($route, '/'));
        $request = new WP_REST_Request($method, isset($route_parts['path']) ? $route_parts['path'] : '/');
        if (!empty($route_parts['query'])) {
            $query_params = array();
            parse_str($route_parts['query'], $query_params);
            $request->set_query_params($query_params);
        }
        if ($method === 'POST') { $request->set_body_params($body); }
        $response = rest_do_request($request);
        if (is_wp_error($response)) {
            wp_send_json_error(array('message' => $response->get_error_message()), 500);
        }
        $server_response = rest_get_server()->response_to_data($response, false);
        $status = $response->get_status();
        if ($status >= 400) {
            $message = is_array($server_response) && isset($server_response['message']) ? $server_response['message'] : 'WordPress REST request failed.';
            wp_send_json_error(array('message' => $message, 'code' => is_array($server_response) && isset($server_response['code']) ? $server_response['code'] : 'WP_REST_ERROR'), $status);
        }
        wp_send_json_success($server_response, $status);
    }
}

new WAM_Secure_Bridge();
