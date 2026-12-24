(function () {
  "use strict";

  const script = document.currentScript;
  if (!script) return;
  const app = new URL(script.src).origin;
  const roots = new Map();
  const inlineFrames = new Map();
  const mounting = new WeakSet();
  const lookups = new Map();
  const marker = "[data-instantquote-widget]";
  const connectionKey = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const hex = /^#[a-f0-9]{6}$/i;
  const quotePath = /^\/quote\/(q-[a-f0-9]{32})$/;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function viewUrl(input) {
    if (typeof input !== "string") return null;
    try {
      const url = new URL(input, app);
      return url.origin === app && !url.username && !url.password && !url.hash ? url : null;
    } catch {
      return null;
    }
  }

  function launcher(link, options) {
    const children = [];
    if (options.style !== "text") {
      const symbol = element("span", "iq-launch-symbol", "\u2197");
      symbol.setAttribute("aria-hidden", "true");
      children.push(symbol);
    }
    if (options.style !== "icon") children.push(element("span", "", options.label));
    link.replaceChildren(...children);
    link.setAttribute("aria-label", options.label);
    link.setAttribute("aria-haspopup", "dialog");
    link.style.setProperty("--iq-launch-bg", options.color);
    link.style.setProperty("--iq-launch-ink", options.ink);
  }

  function optionsOf(input) {
    if (!input || typeof input.label !== "string" || !input.label.trim() || input.label.length > 40
      || !hex.test(input.color) || !/^#(?:000000|ffffff)$/i.test(input.ink)
      || !["text", "icon", "both"].includes(input.style) || !["left", "right"].includes(input.position)
      || typeof input.floating !== "boolean") return null;
    return input;
  }

  let placementRequest;
  const placementObserver = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleFloatingPlacement) : null;

  function scheduleFloatingPlacement() {
    if (placementRequest !== undefined || ![...roots.values()].some((controller) => controller?.floatingLauncher &&
      (inlineFrames.size || controller.floatingLauncher.hasAttribute("data-iq-inline-overlap")))) return;
    placementRequest = requestAnimationFrame(() => {
      placementRequest = undefined;
      const frames = [...inlineFrames.values()].map((frame) => frame.getBoundingClientRect());
      const launchers = [...roots.values()].flatMap((controller) => controller?.floatingLauncher
        ? [{ controller, button: controller.floatingLauncher, bounds: controller.floatingLauncher.getBoundingClientRect() }] : []);
      for (const { controller, button, bounds } of launchers) {
        // Give the inline form priority when the fixed launcher would cover part of its iframe.
        const overlaps = frames.some((frame) => frame.width > 0 && frame.height > 0 &&
          frame.left < bounds.right && frame.right > bounds.left && frame.top < bounds.bottom && frame.bottom > bounds.top);
        const moveFocus = overlaps && document.activeElement === button;
        button.toggleAttribute("data-iq-inline-overlap", overlaps);
        if (moveFocus) controller.launchLink.focus({ preventScroll: true });
      }
    });
  }

  function inline(root, url, title) {
    const frame = element("iframe", "iq-inline-quotation");
    frame.src = url.href;
    frame.title = title;
    frame.loading = "lazy";
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute("data-instantquote-frame", "");
    frame.height = "760";
    root.prepend(frame);
    if (inlineFrames.size === 0) placementObserver?.observe(document.body);
    inlineFrames.set(root, frame);
    placementObserver?.observe(frame);
    scheduleFloatingPlacement();
  }

  function popup(root, link, url, title, settings, preview) {
    if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal
      || typeof crypto.randomUUID !== "function" || (preview && window.parent === window)) return null;
    const dialog = element("dialog", "iq-quotation-dialog");
    const heading = element("h2", "", "Your personalized quotation");
    heading.id = "iq-quotation-" + crypto.randomUUID();
    dialog.setAttribute("aria-labelledby", heading.id);
    const description = element("p", "", title);
    const headingGroup = element("div");
    headingGroup.append(heading, description);
    const close = element("button", "iq-dialog-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Close quotation");
    const header = element("header", "iq-dialog-heading");
    header.append(headingGroup, close);
    const body = element("div", "iq-dialog-body");
    const status = element("p", "iq-dialog-status");
    status.setAttribute("role", "status");
    const fallback = element("a", "iq-dialog-fallback", "Open hosted quotation");
    fallback.href = link.href;
    fallback.target = "_blank";
    fallback.rel = "noopener noreferrer";
    dialog.append(header, body, fallback);
    root.append(dialog);

    let frame;
    let instance;
    let failure;
    let timer;
    let invoker;
    let floating;
    const open = (button) => {
      if (dialog.open) return;
      invoker = button;
      if (!frame || failure) {
        const path = new URL(url);
        instance = crypto.randomUUID();
        path.searchParams.set("instance", instance);
        path.searchParams.set("parent", window.origin);
        path.searchParams.set("display", "popup");
        if (preview) path.searchParams.set("placement", "popup-preview");
        status.textContent = "Loading quotation\u2026";
        body.replaceChildren(status);
        frame = element("iframe", "iq-popup-frame");
        frame.title = title;
        frame.hidden = true;
        frame.referrerPolicy = "no-referrer";
        frame.src = path.href;
        failure = false;
        body.append(frame);
        clearTimeout(timer);
        timer = setTimeout(unavailable, 8000);
      }
      dialog.showModal();
      close.focus();
    };

    function unavailable() {
      clearTimeout(timer);
      failure = true;
      frame.hidden = true;
      status.hidden = false;
      status.textContent = "The quotation couldn\u2019t open here. You can open the hosted quotation below.";
    }

    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      (invoker?.hasAttribute("data-iq-inline-overlap") ? link : invoker)?.focus({ preventScroll: true });
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      if (event.shiftKey && document.activeElement === close) {
        event.preventDefault();
        fallback.focus();
      } else if (!event.shiftKey && document.activeElement === fallback) {
        event.preventDefault();
        close.focus();
      }
    });

    const controller = {
      hosted: link.href, open, root, dialog, launchLink: link,
      get floatingLauncher() { return floating; },
      message({ source, origin, data }) {
        if (!frame || source !== frame.contentWindow || origin !== app || !data || data.instance !== instance) return;
        if (data.type === "instantquote:popup-close:v1" && dialog.open) dialog.close();
        if (data.type === "instantquote:popup-unavailable:v1") unavailable();
        if (data.type === "instantquote:popup-ready:v1") {
          clearTimeout(timer);
          failure = false;
          frame.hidden = false;
          status.hidden = true;
        }
      },
      update(options) {
        launcher(link, options);
        if (options.floating && !floating) {
          floating = element("a", "iq-widget-launch iq-floating-launch");
          floating.href = link.href;
          root.append(floating);
        } else if (!options.floating && floating) {
          floating.remove();
          floating = undefined;
        }
        if (floating) {
          launcher(floating, options);
          floating.dataset.position = options.position;
        }
        scheduleFloatingPlacement();
      },
    };
    link.classList.add("iq-widget-launch");
    controller.update(settings);
    return controller;
  }

  async function mount(root) {
    const key = root.dataset.instantquoteWidget;
    const preview = key === "preview" && window.origin === app && window.parent !== window;
    const link = root.querySelector("a[href]");
    const hosted = viewUrl(link?.href);
    const slug = hosted && quotePath.exec(hosted.pathname)?.[1];
    if (!slug) return;
    let data;
    if (preview) {
      data = { mode: "popup", title: root.dataset.instantquoteTitle, hosted: hosted.pathname,
        embed: "/embed/" + slug, popup: JSON.parse(root.dataset.instantquoteOptions || "null") };
    } else if (connectionKey.test(key)) {
      const manifest = viewUrl(root.dataset.instantquoteManifest);
      if (!manifest || manifest.pathname !== "/api/website-integrations/widget/" + key) return;
      if (!lookups.has(key)) lookups.set(key, fetch(manifest, {
        credentials: "omit", redirect: "error", signal: AbortSignal.timeout(5000),
      }).then((response) => response.ok ? response.json() : null).catch(() => null));
      data = await lookups.get(key);
    }
    if (!root.isConnected || !root.contains(link) || root.dataset.instantquoteWidget !== key
      || !data || typeof data.title !== "string") return;
    const expected = viewUrl(data.hosted);
    const embed = viewUrl(data.embed);
    if (expected?.href !== hosted.href || embed?.pathname !== "/embed/" + slug
      || (!preview && embed.searchParams.get("installation") !== key)) return;
    if (data.mode === "inline") {
      inline(root, embed, data.title);
      roots.set(root, null);
    }
    if (data.mode === "popup") {
      const settings = optionsOf(data.popup);
      if (!settings) return;
      const controller = popup(root, link, embed, data.title, settings, preview);
      if (!controller) return;
      roots.set(root, controller);
      scheduleFloatingPlacement();
      if (preview) new MutationObserver(() => {
        try {
          const next = optionsOf(JSON.parse(root.dataset.instantquoteOptions));
          if (next) controller.update(next);
        } catch { /* Invalid preview edits leave the current appearance in place. */ }
      }).observe(root, { attributeFilter: ["data-instantquote-options"] });
    }
  }

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const link = event.target instanceof Element && event.target.closest("a[href]");
    if (!link || link.hasAttribute("download") || link.closest(".iq-quotation-dialog")) return;
    const local = link.closest(marker);
    const widget = local ? roots.get(local) : [...roots.values()].find((entry) => entry?.hosted === link.href);
    if (!widget || !widget.root.isConnected || widget.hosted !== link.href) return;
    event.preventDefault();
    widget.open(link);
  });
  window.addEventListener("message", (event) => {
    for (const controller of roots.values()) controller?.message(event);
  });
  function start(root) {
    if (roots.has(root) || mounting.has(root)) return;
    mounting.add(root);
    void mount(root).catch(() => { /* The original hosted link remains available. */ })
      .finally(() => mounting.delete(root));
  }
  window.addEventListener("resize", scheduleFloatingPlacement, { passive: true });
  window.addEventListener("scroll", scheduleFloatingPlacement, { capture: true, passive: true });
  document.querySelectorAll(marker).forEach(start);
  new MutationObserver((changes) => {
    for (const { addedNodes, removedNodes, target } of changes) {
      for (const node of removedNodes) {
        if (!(node instanceof Element)) continue;
        const removed = [node, ...node.querySelectorAll(marker)];
        for (const candidate of removed) {
          if (candidate.isConnected) continue;
          roots.delete(candidate);
          const frame = inlineFrames.get(candidate);
          if (frame) {
            placementObserver?.unobserve(frame);
            inlineFrames.delete(candidate);
            if (inlineFrames.size === 0) placementObserver?.unobserve(document.body);
          }
        }
      }
      for (const node of addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(marker)) start(node);
        node.querySelectorAll(marker).forEach(start);
      }
      // The integration can insert the widget markup before inserting its launch link.
      const containingWidget = addedNodes.length && target instanceof Element ? target.closest(marker) : null;
      if (containingWidget) start(containingWidget);
    }
    scheduleFloatingPlacement();
  }).observe(document.body, { childList: true, subtree: true });
})();
