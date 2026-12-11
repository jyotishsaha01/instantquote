<?php
/**
 * Plugin Name: InstantQuote
 * Description: Display a connected InstantQuote quotation with the block editor or Elementor.
 * Version: 0.2.0
 * Requires at least: 6.4
 * Requires PHP: 7.4
 */

defined('ABSPATH') || exit;

function instantquote_origin() {
    if (defined('INSTANTQUOTE_APP_ORIGIN')) {
        $origin = INSTANTQUOTE_APP_ORIGIN;
    } elseif (is_file(__DIR__ . '/app-origin.php')) {
        $origin = require __DIR__ . '/app-origin.php';
    } else {
        return '';
    }
    $parts = is_string($origin) ? wp_parse_url($origin) : false;
    if (!$parts || ($parts['scheme'] ?? '') !== 'https' || empty($parts['host'])
        || count(array_diff(array_keys($parts), array('scheme', 'host', 'port'))) > 0) {
        return '';
    }
    return $origin;
}

function instantquote_site_address() {
    return home_url('/', 'https');
}

function instantquote_installations() {
    $items = get_option('instantquote_installations', array());
    return is_array($items) ? $items : array();
}

function instantquote_valid_installation($id) {
    return is_string($id) && preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $id);
}

function instantquote_installation_options() {
    $choices = array();
    foreach (instantquote_installations() as $id => $installation) {
        $choices[$id] = $installation['label'];
    }
    return $choices;
}

function instantquote_frame($id, $preview = false) {
    $origin = instantquote_origin();
    $items = instantquote_installations();
    if (!$origin || !instantquote_valid_installation($id) || !isset($items[$id])) {
        return '';
    }
    $slug = $items[$id]['slug'];
    if (!preg_match('/^q-[a-f0-9]{32}$/D', $slug)) {
        return '';
    }
    $embed = add_query_arg('installation', $id, $origin . '/embed/' . $slug);
    if ($preview) {
        $embed = add_query_arg('placement', 'preview', $embed);
    }
    wp_enqueue_script('instantquote-resize', plugins_url('assets/resize.js', __FILE__), array(), '0.1.0', true);
    if (!$preview) {
        wp_enqueue_style('instantquote-widget', $origin . '/widgets/quotation.css', array(), '0.2.0');
        wp_enqueue_script('instantquote-widget', $origin . '/widgets/quotation.js', array('instantquote-resize'), '0.2.0', true);
        return sprintf(
            '<div class="instantquote-embed" data-instantquote-widget="%s" data-instantquote-manifest="%s"><a href="%s">Open quotation on InstantQuote</a></div>',
            esc_attr($id),
            esc_url($origin . '/api/website-integrations/widget/' . $id),
            esc_url($origin . '/quote/' . $slug)
        );
    }
    return sprintf(
        '<div class="instantquote-embed"><iframe data-instantquote-frame src="%s" title="%s" width="100%%" height="760" loading="lazy" referrerpolicy="no-referrer" style="display:block;border:0;width:100%%;max-width:100%%"></iframe><p><a href="%s" target="_blank" rel="noopener noreferrer">Open quotation on InstantQuote</a></p></div>',
        esc_url($embed),
        esc_attr($items[$id]['label']),
        esc_url($origin . '/quote/' . $slug)
    );
}

add_action('init', function () {
    wp_register_script('instantquote-block', plugins_url('assets/block.js', __FILE__),
        array('wp-blocks', 'wp-element', 'wp-components', 'wp-block-editor', 'wp-server-side-render'), '0.1.0', true);
    wp_localize_script('instantquote-block', 'InstantQuoteBlockOptions', instantquote_installation_options());
    register_block_type('instantquote/quotation', array(
        'api_version' => 3,
        'attributes' => array('installation' => array('type' => 'string', 'default' => '')),
        'editor_script' => 'instantquote-block',
        'render_callback' => function ($attributes) {
            $editor = defined('REST_REQUEST') && REST_REQUEST && ($_GET['context'] ?? '') === 'edit'
                && current_user_can('edit_posts');
            return instantquote_frame($attributes['installation'] ?? '', $editor);
        },
    ));
});

add_action('elementor/widgets/register', function ($widgets) {
    require_once __DIR__ . '/elementor-quotation.php';
    $widgets->register(new InstantQuote_Elementor_Quotation());
});

function instantquote_settings_url($args = array()) {
    return add_query_arg(array_merge(array('page' => 'instantquote'), $args), admin_url('options-general.php'));
}

add_action('admin_menu', function () {
    add_options_page('InstantQuote', 'InstantQuote', 'manage_options', 'instantquote', 'instantquote_settings');
});

function instantquote_settings() {
    if (!current_user_can('manage_options')) {
        return;
    }
    $origin = instantquote_origin();
    $site = instantquote_site_address();
    $key = 'instantquote_connect_' . get_current_user_id();
    $stored = get_transient($key);
    $connection = is_array($stored) ? $stored : null;
    $status = isset($_GET['status']) ? sanitize_key(wp_unslash($_GET['status'])) : '';
    $preview = isset($_GET['installation']) ? sanitize_text_field(wp_unslash($_GET['installation'])) : '';
    $preview_page = isset($_GET['preview_page']) ? absint($_GET['preview_page']) : 0;
    $items = instantquote_installations();
    $pages = array_filter(get_pages(array('post_status' => array('publish', 'draft', 'private'))), function ($page) {
        return current_user_can('edit_post', $page->ID);
    });
    ?>
    <div class="wrap">
        <h1>InstantQuote</h1>
        <?php if (!$origin) : ?>
            <p>Use the InstantQuote plugin package provided for your account environment.</p>
        <?php elseif (!is_ssl() || wp_parse_url($site, PHP_URL_SCHEME) !== 'https') : ?>
            <p>Open WordPress administration over HTTPS to connect this website.</p>
        <?php else : ?>
            <?php if ($status === 'connected') : ?><div class="notice notice-success"><p>Connected to InstantQuote. Choose a page below to place your quotation.</p></div><?php endif; ?>
            <?php if ($status === 'expired') : ?><div class="notice notice-error"><p>Start a new connection to continue.</p></div><?php endif; ?>
            <?php if ($status === 'waiting') : ?><div class="notice notice-warning"><p>Approve this connection in InstantQuote, then try again. If it expired, start a new connection.</p></div><?php endif; ?>
            <p>Connect a published quotation. Your WordPress pages change when you save them in your editor. Choose inline or popup in InstantQuote.</p>
            <?php if ($connection) : ?>
                <p><a class="button button-primary" href="<?php echo esc_url(add_query_arg(array(
                    'site' => $connection['site'], 'connect' => hash('sha256', $connection['verifier']),
                ), $origin . '/app/integration')); ?>" target="_blank" rel="noopener noreferrer">Connect your account</a></p>
                <?php instantquote_admin_button('finish', 'Finish connection'); ?>
                <?php instantquote_admin_button('start', 'Start a new connection'); ?>
            <?php else : ?>
                <?php instantquote_admin_button('start', 'Connect your account', true); ?>
            <?php endif; ?>
        <?php endif; ?>
        <?php if ($items) : ?>
            <hr><h2>Where should your quotation appear?</h2>
            <form action="<?php echo esc_url(admin_url('options-general.php')); ?>" method="get">
                <input type="hidden" name="page" value="instantquote">
                <label for="instantquote-installation">Published quotation</label>
                <select id="instantquote-installation" name="installation" required>
                    <option value="">Select a quotation</option>
                    <?php foreach ($items as $id => $installation) : ?>
                        <option value="<?php echo esc_attr($id); ?>" <?php selected($preview, $id); ?>><?php echo esc_html($installation['label']); ?></option>
                    <?php endforeach; ?>
                </select>
                <label for="instantquote-page">Website page</label>
                <select id="instantquote-page" name="preview_page" required>
                    <option value="">Select a page</option>
                    <?php foreach ($pages as $page) : ?>
                        <option value="<?php echo esc_attr($page->ID); ?>" <?php selected($preview_page, $page->ID); ?>><?php echo esc_html(get_the_title($page)); ?></option>
                    <?php endforeach; ?>
                </select>
                <?php submit_button('Preview placement', 'secondary'); ?>
            </form>
            <?php if ($preview_page && isset($items[$preview]) && current_user_can('edit_post', $preview_page) && get_post_type($preview_page) === 'page') : ?>
                <h3><?php echo esc_html(get_the_title($preview_page)); ?> · Quotation preview</h3>
                <p>In the page editor, add InstantQuote and select <?php echo esc_html($items[$preview]['label']); ?>. Preview the page and publish when the placement is right.</p>
                <p><a class="button button-primary" href="<?php echo esc_url(get_edit_post_link($preview_page, 'raw')); ?>">Open page editor</a>
                    <?php if (did_action('elementor/loaded')) : ?>
                        <a class="button" href="<?php echo esc_url(add_query_arg(array('post' => $preview_page, 'action' => 'elementor'), admin_url('post.php'))); ?>">Open in Elementor</a>
                    <?php endif; ?>
                </p>
                <?php echo instantquote_frame($preview, true); // The renderer escapes every dynamic attribute. ?>
            <?php endif; ?>
            <h2>Connected quotations</h2>
            <ul>
                <?php foreach ($items as $id => $installation) : ?>
                    <li><?php echo esc_html($installation['label']); ?>
                        <?php instantquote_admin_button('remove', 'Remove from this site', false, $id); ?>
                    </li>
                <?php endforeach; ?>
            </ul>
            <p>To revoke access for a removed quotation, remove the installation in InstantQuote.</p>
        <?php endif; ?>
    </div>
    <?php
}

function instantquote_admin_button($operation, $label, $primary = false, $id = '') {
    ?>
    <form action="<?php echo esc_url(admin_url('admin-post.php')); ?>" method="post">
        <input type="hidden" name="action" value="instantquote_connection">
        <input type="hidden" name="operation" value="<?php echo esc_attr($operation); ?>">
        <?php if ($id) : ?><input type="hidden" name="installation" value="<?php echo esc_attr($id); ?>"><?php endif; ?>
        <?php wp_nonce_field('instantquote_connection'); ?>
        <?php submit_button($label, $primary ? 'primary' : 'secondary'); ?>
    </form>
    <?php
}

add_action('admin_post_instantquote_connection', function () {
    if (!current_user_can('manage_options')) {
        wp_die('You need website administrator access.', '', array('response' => 403));
    }
    check_admin_referer('instantquote_connection');
    $operation = isset($_POST['operation']) ? sanitize_key(wp_unslash($_POST['operation'])) : '';
    $key = 'instantquote_connect_' . get_current_user_id();
    $origin = instantquote_origin();
    $status = 'expired';
    if ($operation === 'start' && $origin && is_ssl()) {
        set_transient($key, array('verifier' => bin2hex(random_bytes(32)), 'site' => instantquote_site_address()), 10 * MINUTE_IN_SECONDS);
        $status = '';
    } elseif ($operation === 'finish' && $origin && is_ssl()) {
        $connection = get_transient($key);
        if (is_array($connection)) {
            $response = wp_safe_remote_post($origin . '/api/website-integrations/connection', array(
                'timeout' => 6, 'redirection' => 0, 'limit_response_size' => 4096,
                'headers' => array('Content-Type' => 'application/json'),
                'body' => wp_json_encode(array('website' => $connection['site'], 'verifier' => $connection['verifier'])),
            ));
            $data = json_decode(wp_remote_retrieve_body($response), true);
            $status = 'waiting';
            if (wp_remote_retrieve_response_code($response) === 200 && instantquote_valid_installation($data['installation'] ?? null)
                && is_string($data['slug'] ?? null) && preg_match('/^q-[a-f0-9]{32}$/D', $data['slug'])) {
                $items = instantquote_installations();
                $items[$data['installation']] = array(
                    'slug' => $data['slug'],
                    'label' => sanitize_text_field($data['title'] ?? 'Published quotation'),
                );
                update_option('instantquote_installations', $items, false);
                delete_transient($key);
                $status = 'connected';
            }
        }
    } elseif ($operation === 'remove') {
        $id = isset($_POST['installation']) ? sanitize_text_field(wp_unslash($_POST['installation'])) : '';
        if (instantquote_valid_installation($id)) {
            $items = instantquote_installations();
            unset($items[$id]);
            update_option('instantquote_installations', $items, false);
        }
        $status = '';
    }
    wp_safe_redirect(instantquote_settings_url($status ? array('status' => $status) : array()));
    exit;
});
