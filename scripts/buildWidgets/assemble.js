import { Script } from "node:vm";
import postcss from "postcss";

export const jsCssMarker = "/* WIDGET:JS-CSS */";

/**
 * Replace explicit asset slots without changing any other template bytes.
 * Assets include all the whitespace that belongs inside their HTML tags.
 * @param {string} template
 * @param {string|null} js
 * @param {string|null} css
 * @param {string|null} [iframe]
 * @returns {string}
 */
export const assembleWidget = (template, js, css, iframe = null) => {
    let script = js;
    const cssMarker = jsCssMarker;
    const cssLiteral = `\`${cssMarker}\``;
    const injectCssInScript = js !== null && js.includes(cssMarker);
    if (injectCssInScript) {
        if (css === null) {
            throw new Error("Missing CSS asset for the JS template literal");
        }
        if (js.split(cssMarker).length !== 2 || !js.includes(cssLiteral) || template.includes("<!-- WIDGET:CSS -->")) {
            throw new Error("Expected exactly one CSS slot: either the JS template literal or the <style> block");
        }
        // Preserve the CSS as text, including backslashes and literal interpolation syntax.
        const escapedCss = css.replace(/\\|`|\$\{/g, (token) => `\\${token}`);
        script = js.replace(cssLiteral, () => `\`${escapedCss}\``);
    }
    const assets = [
        ["JS", "script", script],
        ["CSS", "style", injectCssInScript ? null : css],
    ];
    for (const [name, tag, asset] of assets) {
        const marker = `<!-- WIDGET:${name} -->`;
        const count = template.split(marker).length - 1;
        if (asset === null) {
            if (count !== 0) {
                throw new Error(`Missing ${name} asset`);
            }
            continue;
        }
        if (count !== 1 || !template.includes(`<${tag}>${marker}</${tag}>`)) {
            throw new Error(`Expected exactly one ${name} marker inside a plain <${tag}> block`);
        }
        if (asset.toLowerCase().includes(`</${tag}`) || asset.includes("<!-- WIDGET:")) {
            throw new Error(`Unexpected markup boundary in ${name} asset`);
        }
    }
    const iframeSlots = template.split("<!-- WIDGET:IFRAME -->").length - 1;
    if (iframe === null ? iframeSlots !== 0 : iframeSlots !== 1) {
        throw new Error("Expected exactly one IFRAME marker when iframe.html is present");
    }
    if (iframe !== null && (!/^\s*<iframe(?:\s|>)[\s\S]*<\/iframe\s*>\s*$/i.test(iframe) || iframe.includes("<!-- WIDGET:"))) {
        throw new Error("iframe.html must contain complete iframe markup without widget markers");
    }

    // Parse only: never run the site's script or any of its MediaWiki API calls.
    if (script !== null) {
        new Script(script, { filename: "script.js" });
    }
    if (css !== null) {
        postcss.parse(css, { from: injectCssInScript ? "script.css" : "style.css" });
    }
    const replacements = new Map(assets.map(([name, , body]) => [name, body]));
    replacements.set("IFRAME", iframe);
    return template.replace(/<!-- WIDGET:(JS|CSS|IFRAME) -->/g, (marker, name) => replacements.get(name) ?? marker);
};
