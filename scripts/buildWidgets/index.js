import { mkdir, readdir, readFile, readlink, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isWidgetName, readWidgetEntries, widgetSites } from "../modules/widgetEntries.js";
import { assembleWidget, isWidgetAsset } from "./assemble.js";

const outputExtension = ".wiki";
const previousOutputExtension = ".wikitext";
const checkoutLinkPattern = /^\.\.\/zh\/[A-Za-z][A-Za-z0-9_-]*$/;

const readAssets = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    return Promise.all(entries.filter((entry) => entry.isFile() && isWidgetAsset(entry.name))
        .map(async ({ name }) => [name, await readFile(join(directory, name), "utf8")]));
};

const compileWidget = async (name, directory, fallback) => {
    const readOptional = async (filename) => {
        try {
            return await readFile(join(directory, filename), "utf8");
        } catch (error) {
            if (error.code !== "ENOENT") {
                throw error;
            }
        }
    };
    const [page, assets] = await Promise.all([readOptional("page.wiki"), readAssets(directory)]);
    if (page !== undefined) {
        // 旧微件的 Smarty、HTML 和标签顺序会影响调用结果，原样构建。
        if (assets.length || await readOptional("readme.wiki") !== undefined) {
            throw new Error(`${directory}: page.wiki cannot be combined with split Widget sources`);
        }
        return page;
    }
    const readme = await readFile(join(directory, "readme.wiki"), "utf8");
    const assetDirectory = assets.length === 0 && fallback ? fallback : directory;
    const sources = assetDirectory === directory ? assets : await readAssets(assetDirectory);
    return assembleWidget({ name, readme, sources, directory: assetDirectory });
};

const getCommonsSource = async (entry, commonsRoot, zhRoot, zhWidgets) => {
    const path = join(commonsRoot, entry.name);
    if (entry.isDirectory()) {
        return path;
    }

    // Git for Windows 在 core.symlinks=false 时，将链接检出为只含相对目标的普通文件。
    const link = entry.isSymbolicLink() ? await readlink(path) : (await readFile(path, "utf8")).trim();
    const target = resolve(commonsRoot, link);
    if (!entry.isSymbolicLink() && !checkoutLinkPattern.test(link)
        || relative(zhRoot, dirname(target)) !== ""
        || !zhWidgets.has(basename(target))) {
        throw new Error(`${path}: expected a directory link to an existing ../zh/<Widget> source`);
    }
    return zhWidgets.get(basename(target));
};

export const buildWidgets = async (sourceRoot, outputRoot) => {
    const zhRoot = join(sourceRoot, "zh");
    const commonsRoot = join(sourceRoot, "commons");
    const [zhEntries, commonsEntries] = await Promise.all(widgetSites.map((site) => readWidgetEntries(sourceRoot, site)));
    const zhWidgets = new Map(zhEntries.map(({ name }) => [name, join(zhRoot, name)]));
    const commonsWidgets = await Promise.all(commonsEntries.map(async (entry) => ({
        site: "commons",
        name: entry.name,
        directory: await getCommonsSource(entry, commonsRoot, zhRoot, zhWidgets),
        fallback: entry.isDirectory() ? zhWidgets.get(entry.name) : undefined,
    })));
    const widgets = [
        ...Array.from(zhWidgets, ([name, directory]) => ({ site: "zh", name, directory })),
        ...commonsWidgets,
    ];
    const pages = new Map(widgetSites.map((site) => [site, new Map()]));
    for (const { site, name } of widgets) {
        // Windows 的目录通常不区分大小写，同一个构建目标只能写一次。
        const filenames = pages.get(site);
        const filename = `${name}${outputExtension}`;
        const key = filename.toLowerCase();
        if (filenames.has(key)) {
            throw new Error(`${site}:Widget:${name} conflicts with another Widget name`);
        }
        filenames.set(key, filename);
    }
    const builds = new Map();
    const outputs = await Promise.all(widgets.map(async ({ site, name, directory, fallback }) => {
        const cacheKey = `${name}\0${directory}`;
        if (!builds.has(cacheKey)) {
            builds.set(cacheKey, compileWidget(name, directory, fallback));
        }
        return { site, name, text: await builds.get(cacheKey) };
    }));
    // 单独重跑构建时，已删除的 Widget 或 Commons 链接不能留在部署目录中。
    for (const [site, filenames] of pages) {
        const directory = join(outputRoot, site);
        await mkdir(directory, { recursive: true });
        const entries = await readdir(directory, { withFileTypes: true });
        await Promise.all(entries.filter((entry) => {
            if (!entry.isFile()) {
                return false;
            }
            const { name } = entry;
            // 同时清除旧后缀的构建产物，避免单独重建时残留两份。
            return name.endsWith(previousOutputExtension) && isWidgetName(basename(name, previousOutputExtension))
                || name.endsWith(outputExtension) && isWidgetName(basename(name, outputExtension)) && filenames.get(name.toLowerCase()) !== name;
        }).map(({ name }) => unlink(join(directory, name))));
    }
    return Promise.all(outputs.map(async ({ site, name, text }) => {
        const outputPath = join(outputRoot, site, `${name}${outputExtension}`);
        await writeFile(outputPath, text);
        return `${site}:Widget:${name} → ${outputPath}`;
    }));
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (process.argv.length !== 2) {
        throw new Error("Usage: npm run build:widgets");
    }
    for (const result of await buildWidgets("widgets", join("dist", "widgets"))) {
        console.info(result);
    }
}
