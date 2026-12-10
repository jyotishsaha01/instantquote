(function () {
    "use strict";

    const frames = new Map();
    function register(frame) {
        if (!(frame instanceof HTMLIFrameElement) || !frame.hasAttribute("data-instantquote-frame") || frames.has(frame)
            || typeof crypto.randomUUID !== "function") return;
        const url = new URL(frame.src);
        if (url.protocol !== "https:") return;
        const instance = crypto.randomUUID();
        frames.set(frame, { origin: url.origin, instance });
        url.searchParams.set("parent", window.location.origin);
        url.searchParams.set("instance", instance);
        frame.src = url.href;
    }

    window.addEventListener("message", ({ origin, source, data }) => {
        if (!data || data.type !== "instantquote:resize:v1" || typeof data.instance !== "string"
            || !Number.isInteger(data.height) || data.height < 240 || data.height > 2400) return;
        for (const [frame, expected] of frames) {
            if (!frame.isConnected) { frames.delete(frame); continue; }
            if (source === frame.contentWindow && origin === expected.origin && data.instance === expected.instance) {
                frame.style.height = data.height + "px";
                return;
            }
        }
    });
    document.querySelectorAll("iframe[data-instantquote-frame]").forEach(register);
    const observer = new MutationObserver((mutations) => {
        for (const { addedNodes, removedNodes } of mutations) {
            for (const node of removedNodes) {
                if (!(node instanceof Element)) continue;
                frames.delete(node);
                node.querySelectorAll("iframe[data-instantquote-frame]").forEach((frame) => frames.delete(frame));
            }
            for (const node of addedNodes) {
                if (!(node instanceof Element)) continue;
                register(node);
                node.querySelectorAll("iframe[data-instantquote-frame]").forEach(register);
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
})();
