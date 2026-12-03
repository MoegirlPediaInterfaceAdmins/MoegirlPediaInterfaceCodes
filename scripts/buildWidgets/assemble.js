import { Script } from "node:vm";
import postcss from "postcss";

export const jsCssMarker = "/* WIDGET:JS-CSS */";

/**
 * Replace explicit asset slots without changing any other template bytes.
 * Assets include all the whitespace that belongs inside their HTML tags.
 * @param {string} template
 * @param {string|null} js
 * @param {string|null} css
 * @returns {string}
 */
export const assembleWidget = (template, js, css) => {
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

    // Parse only: never run the site's script or any of its MediaWiki API calls.
    if (script !== null) {
        new Script(script, { filename: "script.js" });
    }
    if (css !== null) {
        postcss.parse(css, { from: injectCssInScript ? "script.css" : "style.css" });
    }
    const replacements = new Map(assets.map(([name, , body]) => [name, body]));
    return template.replace(/<!-- WIDGET:(JS|CSS) -->/g, (marker, name) => replacements.get(name) ?? marker);
};
