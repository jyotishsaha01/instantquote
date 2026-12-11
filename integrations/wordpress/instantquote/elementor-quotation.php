<?php
defined('ABSPATH') || exit;

class InstantQuote_Elementor_Quotation extends \Elementor\Widget_Base {
    public function get_name() { return 'instantquote-quotation'; }
    public function get_title() { return 'InstantQuote'; }
    public function get_icon() { return 'eicon-price-list'; }
    public function get_categories() { return array('general'); }

    protected function register_controls() {
        $this->start_controls_section('quotation', array('label' => 'Quotation'));
        $this->add_control('installation', array(
            'label' => 'Published quotation',
            'type' => \Elementor\Controls_Manager::SELECT,
            'options' => instantquote_installation_options(),
        ));
        $this->end_controls_section();
    }

    protected function render() {
        $id = $this->get_settings_for_display('installation');
        $editor = \Elementor\Plugin::$instance->editor->is_edit_mode();
        echo instantquote_frame($id, $editor); // The renderer escapes every dynamic attribute.
    }
}
