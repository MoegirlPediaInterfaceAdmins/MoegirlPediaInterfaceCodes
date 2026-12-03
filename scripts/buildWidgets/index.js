import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { assembleWidget, jsCssMarker } from "./assemble.js";

const name = process.argv[2] ?? "BatchEdit";
if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name) || process.argv.length > 3) {
    throw new Error("Usage: npm run build:widgets -- [widget-directory-name]");
}
const directory = join("widgets", name);
const { site, title } = parse(await readFile(join(directory, "definition.yaml"), "utf8"));
if (!["zh", "commons"].includes(site) || title !== `Widget:${name}`) {
    throw new Error("The widget definition must match the preview directory and an allowed site");
}
const readOptionalCss = async (filename) => {
    try {
        return await readFile(join(directory, filename), "utf8");
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
        return null;
    }
};
const [template, js, scriptCss, styleCss] = await Promise.all([
    readFile(join(directory, "widget.wikitext"), "utf8"),
    readFile(join(directory, "script.js"), "utf8"),
    readOptionalCss("script.css"),
    readOptionalCss("style.css"),
]);
if (js.includes(jsCssMarker) ? styleCss !== null : scriptCss !== null) {
    throw new Error("Use script.css for the JS CSS slot or style.css for a <style> block");
}
const output = assembleWidget(template, js, scriptCss ?? styleCss);
const previewDirectory = join(".cache", "widget-preview", site);
const outputPath = join(previewDirectory, `${name}.wikitext`);
await mkdir(previewDirectory, { recursive: true });
await writeFile(outputPath, output);
console.info(`${site}:${title} → ${outputPath} (local preview only)`);
