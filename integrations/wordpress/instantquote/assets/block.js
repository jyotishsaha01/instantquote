(function (wp) {
    "use strict";
    const el = wp.element.createElement;
    const serverRender = wp.serverSideRender.default || wp.serverSideRender;
    wp.blocks.registerBlockType("instantquote/quotation", {
        apiVersion: 3,
        title: "InstantQuote",
        icon: "media-spreadsheet",
        category: "embed",
        attributes: { installation: { type: "string", default: "" } },
        edit: function ({ attributes, setAttributes }) {
            const block = wp.blockEditor.useBlockProps();
            const choices = Object.entries(window.InstantQuoteBlockOptions || {}).map(([value, label]) => ({ value, label }));
            const selector = el(wp.components.SelectControl, {
                label: "Published quotation",
                value: attributes.installation,
                options: [{ label: "Select a quotation", value: "" }, ...choices],
                onChange: (installation) => setAttributes({ installation }),
            });
            if (!attributes.installation) return el("div", block, selector,
                choices.length ? null : "Connect a published quotation in Settings → InstantQuote.");
            return el("div", block, selector, el(serverRender, { block: "instantquote/quotation", attributes }));
        },
        save: function () { return null; },
    });
})(window.wp);
