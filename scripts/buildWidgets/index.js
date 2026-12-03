import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { assembleWidget, jsCssMarker } from "./assemble.js";

const isWidgetName = (name) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);
const requestedName = process.argv[2];
if (requestedName !== undefined && !isWidgetName(requestedName) || process.argv.length > 3) {
    throw new Error("Usage: npm run build:widgets -- [widget-directory-name]");
}
const names = requestedName === undefined
    ? (await readdir("widgets", { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && isWidgetName(entry.name))
        .map((entry) => entry.name)
        .sort()
    : [requestedName];

const readOptionalAsset = async (path) => {
    try {
        return await readFile(path, "utf8");
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
        return null;
    }
};

const buildWidget = async (name) => {
    const directory = join("widgets", name);
    const { site, title } = parse(await readFile(join(directory, "definition.yaml"), "utf8"));
    if (!["zh", "commons"].includes(site) || title !== `Widget:${name}`) {
        throw new Error("The widget definition must match the preview directory and an allowed site");
    }
    const [template, js, scriptCss, styleCss] = await Promise.all([
        readFile(join(directory, "widget.wikitext"), "utf8"),
        readOptionalAsset(join(directory, "script.js")),
        readOptionalAsset(join(directory, "script.css")),
        readOptionalAsset(join(directory, "style.css")),
    ]);
    if (js?.includes(jsCssMarker) ? styleCss !== null : scriptCss !== null) {
        throw new Error("Use script.css for the JS CSS slot or style.css for a <style> block");
    }
    const output = assembleWidget(template, js, scriptCss ?? styleCss);
    const previewDirectory = join(".cache", "widget-preview", site);
    const outputPath = join(previewDirectory, `${name}.wikitext`);
    await mkdir(previewDirectory, { recursive: true });
    await writeFile(outputPath, output);
    return `${site}:${title} → ${outputPath} (local preview only)`;
};

for (const result of await Promise.all(names.map(buildWidget))) {
    console.info(result);
}
