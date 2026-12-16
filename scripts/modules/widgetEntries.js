import fs from "node:fs";
import { join } from "node:path";

export const widgetSites = ["zh", "commons"];
export const isWidgetName = (name) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(name);

export const readWidgetEntries = async (sourceRoot, site) => {
    const directory = join(sourceRoot, site);
    const entries = (await fs.promises.readdir(directory, { withFileTypes: true })).filter(({ name }) => !name.startsWith("."));
    for (const entry of entries) {
        const path = join(directory, entry.name);
        if (!isWidgetName(entry.name)) {
            throw new Error(`${path}: invalid Widget name (expected a letter followed by letters, digits, underscores or hyphens)`);
        }
        if (!entry.isDirectory() && !(site === "commons" && (entry.isSymbolicLink() || entry.isFile()))) {
            throw new Error(`${path}: expected a Widget directory`);
        }
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
};
