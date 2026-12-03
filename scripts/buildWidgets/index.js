import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assembleWidget, isNamedWidgetAsset, jsCssMarker } from "./assemble.js";

const sourceRoot = join("src", "widgets");
const sites = ["zh", "commons"];
const isWidgetName = (name) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);
if (process.argv.length !== 2) {
    throw new Error("Usage: npm run build:widgets");
}
const widgets = (await Promise.all(sites.map(async (site) =>
    (await readdir(join(sourceRoot, site), { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && isWidgetName(entry.name))
        .map((entry) => entry.name)
        .sort()
        .map((name) => ({ site, name })))))
    .flat();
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

const buildWidget = async ({ site, name }) => {
    const directory = join(sourceRoot, site, name);
    const [template, js, scriptCss, styleCss, iframe] = await Promise.all([
        readFile(join(directory, "widget.wikitext"), "utf8"),
        readOptionalAsset(join(directory, "script.js")),
        readOptionalAsset(join(directory, "script.css")),
        readOptionalAsset(join(directory, "style.css")),
        readOptionalAsset(join(directory, "iframe.html")),
    ]);
    if (js?.includes(jsCssMarker) ? styleCss !== null : scriptCss !== null) {
        throw new Error("Use script.css for the JS CSS slot or style.css for a <style> block");
    }
    const namedFiles = (await readdir(directory, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && isNamedWidgetAsset(entry.name));
    const namedAssets = new Map(await Promise.all(namedFiles.map(async ({ name: filename }) => [
        filename,
        await readFile(join(directory, filename), "utf8"),
    ])));
    const output = assembleWidget(template, js, scriptCss ?? styleCss, iframe, namedAssets);
    const outputDirectory = join("dist", "widgets", site);
    const outputPath = join(outputDirectory, `${name}.wikitext`);
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(outputPath, output);
    return `${site}:Widget:${name} → ${outputPath}`;
};

for (const result of await Promise.all(widgets.map(buildWidget))) {
    console.info(result);
}
