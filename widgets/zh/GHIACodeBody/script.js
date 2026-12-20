/* global marked */
"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", async () => {
    const GHIACodeBody = document.getElementById("GHIACodeBody");
    if (!GHIACodeBody) {
        return;
    }

    await mw.loader.using("ext.gadget.libCachedCode");
    await libCachedCode.injectCachedCode("https://npm.elemecdn.com/marked/marked.min.js", "script", undefined, { revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 });

    const elements = new Set([
        "a",
        "b",
        "blockquote",
        "br",
        "code",
        "dd",
        "del",
        "details",
        "div",
        "dl",
        "dt",
        "em",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "hr",
        "i",
        "img",
        "input",
        "li",
        "ol",
        "p",
        "pre",
        "s",
        "section",
        "span",
        "strong",
        "summary",
        "table",
        "tbody",
        "td",
        "th",
        "thead",
        "tr",
        "ul",
    ]);
    const copyUrl = (source, target, attribute) => {
        const value = source.getAttribute(attribute)?.trim();
        if (!value) {
            return;
        }
        try {
            const url = new URL(value, document.baseURI);
            if (!url.username && !url.password
                && (url.protocol === "https:" || url.protocol === "http:" || attribute === "href" && url.protocol === "mailto:")) {
                target.setAttribute(attribute, url.href);
            }
        } catch {
            // Leave invalid URLs unset.
        }
    };
    const appendAllowed = (parent, nodes) => {
        for (const node of nodes) {
            if (node.nodeType === Node.TEXT_NODE) {
                parent.append(node.data);
                continue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE || node.namespaceURI !== "http://www.w3.org/1999/xhtml") {
                continue;
            }
            const tag = node.localName;
            if (!elements.has(tag) || tag === "input" && (node.type !== "checkbox" || !node.disabled)) {
                continue;
            }
            const safe = document.createElement(tag);
            if (tag === "a") {
                copyUrl(node, safe, "href");
            } else if (tag === "img") {
                copyUrl(node, safe, "src");
                safe.alt = node.alt;
            } else if (tag === "input") {
                safe.type = "checkbox";
                safe.disabled = true;
                safe.defaultChecked = node.hasAttribute("checked");
            } else if (tag === "details") {
                safe.open = node.open;
            } else if (tag === "ol" && node.hasAttribute("start")) {
                safe.start = node.start;
            } else if (tag === "code" && /^language-[\w.+-]+$/.test(node.className)) {
                safe.className = node.className;
            } else if ((tag === "td" || tag === "th") && /^(?:left|center|right)$/.test(node.align)) {
                safe.align = node.align;
            }
            if ((tag === "a" || tag === "img") && node.title) {
                safe.title = node.title;
            }
            appendAllowed(safe, node.childNodes);
            parent.append(safe);
        }
    };

    // Parse in an inert template and insert only newly created, allowlisted nodes.
    const template = document.createElement("template");
    template.innerHTML = marked.parse(GHIACodeBody.innerHTML.replaceAll("↩", "\n").replaceAll("📧", "@").replaceAll("✌", "'"));
    const content = document.createDocumentFragment();
    appendAllowed(content, template.content.childNodes);
    GHIACodeBody.replaceChildren(content);
}]);
