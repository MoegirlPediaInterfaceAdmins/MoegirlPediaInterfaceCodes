import { parse } from "acorn";
import { parseFragment } from "parse5";
import postcss from "postcss";

export const jsCssMarker = "/* WIDGET:JS-CSS */";
const slotPattern = /<!-- WIDGET:((?:JS|CSS)(?::[A-Za-z][A-Za-z0-9_-]*)?|IFRAME) -->/g;
const namedFilePattern = /^(script\.[A-Za-z][A-Za-z0-9_-]*\.js|style\.[A-Za-z][A-Za-z0-9_-]*\.css)$/;
export const isNamedWidgetAsset = (name) => namedFilePattern.test(name);

/**
 * Locate asset bodies without serializing the HTML tree, which could change the Wiki/Smarty markup.
 * @param {string} template
 */
const findTagSlots = (template) => {
    const slots = new Map();
    const visit = (node) => {
        const location = node.sourceCodeLocation;
        if (node.nodeName === "#comment" && location
            && template.slice(location.startOffset, location.endOffset) === "<!-- WIDGET:IFRAME -->") {
            slots.set("<!-- WIDGET:IFRAME -->", { tag: "iframe-marker" });
        }
        if (["script", "style"].includes(node.tagName) && location?.startTag && location?.endTag) {
            const body = template.slice(location.startTag.endOffset, location.endTag.startOffset).trim();
            const attrs = new Map(node.attrs.map(({ name, value }) => [name, value]));
            slots.set(body, { tag: node.tagName, attrs });
        }
        node.childNodes?.forEach(visit);
        node.content?.childNodes.forEach(visit);
    };
    visit(parseFragment(template, { sourceCodeLocationInfo: true }));
    return slots;
};

/**
 * Replace explicit asset slots without changing any other template bytes.
 * @param {string} template
 * @param {string|null} js
 * @param {string|null} css
 * @param {string|null} [iframe]
 * @param {Map<string,string>} [namedAssets]
 * @returns {string}
 */
export const assembleWidget = (template, js, css, iframe = null, namedAssets = new Map()) => {
    let script = js;
    const cssLiteral = `\`${jsCssMarker}\``;
    const injectCssInScript = js !== null && js.includes(jsCssMarker);
    if (injectCssInScript) {
        if (css === null) {
            throw new Error("Missing CSS asset for the JS template literal");
        }
        if (js.split(jsCssMarker).length !== 2 || !js.includes(cssLiteral) || template.includes("<!-- WIDGET:CSS -->")) {
            throw new Error("Expected exactly one CSS slot: either the JS template literal or the <style> block");
        }
        const escapedCss = css.replace(/\\|`|\$\{/g, (token) => `\\${token}`);
        script = js.replace(cssLiteral, () => `\`${escapedCss}\``);
        postcss.parse(css, { from: "script.css" });
    }

    const files = new Map(namedAssets);
    if (script !== null) {
        files.set("script.js", script);
    }
    if (css !== null && !injectCssInScript) {
        files.set("style.css", css);
    }
    if (iframe !== null) {
        files.set("iframe.html", iframe);
    }
    const tagSlots = findTagSlots(template);
    const used = new Set();
    const output = template.replace(slotPattern, (marker, slot) => {
        const [kind, name] = slot.split(":");
        const isScript = kind === "JS";
        const tag = isScript ? "script" : "style";
        const filename = kind === "IFRAME" ? "iframe.html" : `${tag}${name ? `.${name}` : ""}.${isScript ? "js" : "css"}`;
        const asset = files.get(filename);
        if (used.has(filename) || kind === "IFRAME" && asset === undefined) {
            throw new Error(`Expected exactly one ${slot} marker for ${filename}`);
        }
        if (asset === undefined) {
            throw new Error(`Missing ${slot} asset (${filename})`);
        }
        used.add(filename);
        if (kind === "IFRAME") {
            if (tagSlots.get(marker)?.tag !== "iframe-marker") {
                throw new Error("Expected IFRAME marker as a standalone HTML comment");
            }
            if (!/^\s*<iframe(?:\s|>)[\s\S]*<\/iframe\s*>\s*$/i.test(asset) || asset.includes("<!-- WIDGET:")) {
                throw new Error("iframe.html must contain complete iframe markup without widget markers");
            }
            return asset;
        }

        const context = tagSlots.get(marker);
        if (context?.tag !== tag) {
            throw new Error(`Expected ${slot} marker inside a <${tag}> block`);
        }
        if (asset.toLowerCase().includes(`</${tag}`) || asset.includes("<!-- WIDGET:")) {
            throw new Error(`Unexpected markup boundary in ${slot} asset`);
        }
        if (isScript) {
            const type = (context.attrs.get("type") ?? "").trim().toLowerCase();
            if (context.attrs.has("src") || !["", "module", "text/javascript", "application/javascript"].includes(type)) {
                throw new Error(`Cannot extract external scripts or non-JavaScript data blocks: ${slot}`);
            }
            // Parse only; never run either script type.
            parse(asset, { ecmaVersion: "latest", sourceType: type === "module" ? "module" : "script" });
        } else {
            postcss.parse(asset, { from: filename });
        }
        return asset;
    });
    for (const filename of files.keys()) {
        if (!used.has(filename)) {
            throw new Error(`Missing marker for ${filename}`);
        }
    }
    return output;
};
