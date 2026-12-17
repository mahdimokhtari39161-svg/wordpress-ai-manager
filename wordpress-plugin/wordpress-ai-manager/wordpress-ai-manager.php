<?php
/**
 * Plugin Name: WordPress AI Manager
 * Description: Adds an AI support chat widget connected to your private WordPress AI Manager backend.
 * Version: 0.1.0
 * Author: WordPress AI Manager
 * License: GPL-2.0-or-later
 */

if (!defined('ABSPATH')) {
    exit;
}

define('WPAI_PLUGIN_VERSION', '0.1.0');
define('WPAI_PLUGIN_URL', plugin_dir_url(__FILE__));

function wpai_register_settings() {
    register_setting('wpai_settings_group', 'wpai_api_base_url', array(
        'type' => 'string',
        'sanitize_callback' => 'esc_url_raw',
        'default' => ''
    ));

    add_options_page(
        'AI Website Assistant',
        'AI Website Assistant',
        'manage_options',
        'wpai-settings',
        'wpai_render_settings_page'
    );
}
add_action('admin_init', 'wpai_register_settings');
add_action('admin_menu', 'wpai_add_settings_menu');

function wpai_add_settings_menu() {
    add_options_page(
        'AI Website Assistant',
        'AI Website Assistant',
        'manage_options',
        'wpai-settings',
        'wpai_render_settings_page'
    );
}

function wpai_render_settings_page() {
    if (!current_user_can('manage_options')) {
        return;
    }
    ?>
    <div class="wrap">
        <h1>AI Website Assistant</h1>
        <p>آدرس بک‌اند مستقرشده را وارد کنید. این آدرس باید با HTTPS باشد.</p>
        <form method="post" action="options.php">
            <?php settings_fields('wpai_settings_group'); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row"><label for="wpai_api_base_url">Backend URL</label></th>
                    <td>
                        <input
                            type="url"
                            class="regular-text"
                            id="wpai_api_base_url"
                            name="wpai_api_base_url"
                            value="<?php echo esc_attr(get_option('wpai_api_base_url', '')); ?>"
                            placeholder="https://your-service.onrender.com"
                            required
                        >
                        <p class="description">فقط آدرس اصلی سرویس را وارد کنید؛ مسیر /api/public/chat به‌صورت خودکار اضافه می‌شود.</p>
                    </td>
                </tr>
            </table>
            <?php submit_button('ذخیره تنظیمات'); ?>
        </form>
        <hr>
        <h2>قرار دادن چت در سایت</h2>
        <p>این shortcode را در یک برگه یا ابزارک وردپرس قرار دهید:</p>
        <code>[wordpress_ai_assistant]</code>
    </div>
    <?php
}

function wpai_enqueue_widget_assets() {
    wp_enqueue_style(
        'wpai-widget-style',
        WPAI_PLUGIN_URL . 'assets/widget.css',
        array(),
        WPAI_PLUGIN_VERSION
    );
    wp_enqueue_script(
        'wpai-widget-script',
        WPAI_PLUGIN_URL . 'assets/widget.js',
        array(),
        WPAI_PLUGIN_VERSION,
        true
    );

    $base_url = untrailingslashit(esc_url_raw(get_option('wpai_api_base_url', '')));
    wp_localize_script('wpai-widget-script', 'WPAI_WIDGET_CONFIG', array(
        'endpoint' => $base_url ? $base_url . '/api/public/chat' : '',
        'emptyConfig' => 'مدیر سایت هنوز سرویس چت را تنظیم نکرده است.',
        'sendLabel' => 'ارسال',
        'placeholder' => 'سؤال خود را بنویسید...'
    ));
}

function wpai_chat_shortcode($atts = array()) {
    wpai_enqueue_widget_assets();
    $title = isset($atts['title']) ? sanitize_text_field($atts['title']) : 'پشتیبانی هوشمند';
    $intro = isset($atts['intro']) ? sanitize_text_field($atts['intro']) : 'سلام! چه کمکی از دستم برمی‌آید؟';
    $id = 'wpai-widget-' . wp_generate_uuid4();

    ob_start();
    ?>
    <section class="wpai-widget" id="<?php echo esc_attr($id); ?>" dir="rtl" aria-label="<?php echo esc_attr($title); ?>">
        <header class="wpai-widget-header">
            <span class="wpai-widget-mark">✦</span>
            <span>
                <strong><?php echo esc_html($title); ?></strong>
                <small>دستیار هوشمند سایت</small>
            </span>
        </header>
        <div class="wpai-widget-messages" aria-live="polite">
            <div class="wpai-widget-message wpai-widget-assistant"><?php echo esc_html($intro); ?></div>
        </div>
        <form class="wpai-widget-form">
            <input type="text" name="message" maxlength="2000" placeholder="سؤال خود را بنویسید..." autocomplete="off" required>
            <button type="submit" aria-label="ارسال">ارسال</button>
        </form>
        <p class="wpai-widget-note">پاسخ خودکار هوش مصنوعی؛ اطلاعات مهم را با مدیر سایت بررسی کنید.</p>
    </section>
    <?php
    return ob_get_clean();
}
add_shortcode('wordpress_ai_assistant', 'wpai_chat_shortcode');
