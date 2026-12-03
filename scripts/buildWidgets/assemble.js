import { Script } from "node:vm";
import postcss from "postcss";

/**
 * Replace explicit asset slots without changing any other template bytes.
 * Assets include all the whitespace that belongs inside their HTML tags.
 * @param {string} template
 * @param {string} js
 * @param {string|null} css
 * @returns {string}
 */
export const assembleWidget = (template, js, css) => {
    const assets = [
        ["JS", "script", js],
        ["CSS", "style", css],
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
    new Script(js, { filename: "main.js" });
    if (css !== null) {
        postcss.parse(css, { from: "style.css" });
    }
    const replacements = new Map(assets.map(([name, , body]) => [name, body]));
    return template.replace(/<!-- WIDGET:(JS|CSS) -->/g, (marker, name) => replacements.get(name) ?? marker);
};
