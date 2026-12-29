"use strict";
(async () => {
    const diffTable = document.querySelector("table.diff");
    if (!diffTable) {
        return;
    }

    const recoverLines = async (JsDiff) => {
        const rows = new Map();
        let lineNumber = 0;
        for (const row of diffTable.rows) {
            const { cells } = row;
            if (cells[0]?.classList.contains("diff-lineno")) {
                lineNumber = Number(cells[0].id.match(/^mw-diff-left-l(\d+)$/u)?.[1]);
                continue;
            }
            if (!lineNumber || cells[0]?.colSpan === 2) {
                continue;
            }
            if (cells.length === 4 && cells[1].classList.contains("diff-deletedline")
                && cells[3].classList.contains("diff-addedline") && cells[1].textContent === cells[3].textContent) {
                rows.set(lineNumber, row);
            }
            lineNumber++;
        }
        const { wgDiffOldId, wgDiffNewId } = mw.config.get(["wgDiffOldId", "wgDiffNewId"]);
        if (!rows.size || !(wgDiffOldId > 0 && wgDiffNewId > 0)) {
            return;
        }

        await mw.loader.using("mediawiki.api");
        const ids = [wgDiffOldId, wgDiffNewId];
        const { query } = await new mw.Api().get({
            action: "query",
            prop: "revisions",
            revids: ids.join("|"),
            rvprop: "ids|content",
            rvslots: "*",
            formatversion: 2,
        });
        const revisions = query?.pages?.flatMap((page) => page.revisions ?? []);
        const sources = ids.map((id) => {
            const revision = revisions?.find(({ revid }) => revid === id);
            const slots = revision?.slots;
            if (slots && Object.keys(slots).length === 1 && !revision.texthidden && !slots.main?.texthidden) {
                return slots.main?.content;
            }
        });
        if (sources.some((source) => typeof source !== "string")) {
            return;
        }

        // 只替换能唯一对应到源码的截断行，保留服务端的上下文、行号和移动标记。
        const changes = JsDiff.diffLines(sources[0], sources[1], { timeout: 200 });
        if (!changes) {
            return;
        }
        const recovered = new Map();
        let oldLine = 1;
        for (const [index, change] of changes.entries()) {
            if (change.added) {
                continue;
            }
            const next = changes[index + 1];
            if (change.removed && next?.added && change.count === next.count) {
                const left = change.value.split("\n");
                const right = next.value.split("\n");
                for (let i = 0; i < change.count; i++) {
                    const row = rows.get(oldLine + i);
                    if (!row || left[i] === right[i]) {
                        continue;
                    }
                    const prefix = row.cells[1].textContent;
                    if (left[i].startsWith(prefix) && right[i].startsWith(prefix)) {
                        recovered.set(row, [left[i], right[i]]);
                    }
                }
            }
            oldLine += change.count;
        }
        return recovered;
    };

    const applyDiff = (JsDiff, recovered) => {
        for (const row of diffTable.rows) {
            const cells = row.cells;
            let leftCell, rightCell;

            if (cells.length === 4) {
                leftCell = cells[1];
                rightCell = cells[3];
            } else if (cells.length === 3) {
                if (cells[2].colSpan === 2) {
                    leftCell = cells[1];
                } else if (cells[0].colSpan === 2) {
                    rightCell = cells[2];
                }
            } else {
                continue;
            }

            const [leftText, rightText] = recovered?.get(row) ?? [leftCell?.textContent ?? "", rightCell?.textContent ?? ""];
            if (!leftText && !rightText) {
                continue;
            }

            const parts = JsDiff.diffChars(leftText, rightText, { timeout: 200 });
            if (!parts) {
                continue;
            }

            const render = (cell, isLeft) => {
                if (!cell) {
                    return;
                }

                const div = document.createElement("div");

                parts.forEach((part) => {
                    if (isLeft && part.added || !isLeft && part.removed) {
                        return;
                    }

                    const changed = isLeft ? part.removed : part.added;

                    if (changed) {
                        const tag = isLeft ? "del" : "ins";
                        const el = document.createElement(tag);
                        el.className = "diffchange diffchange-inline";
                        el.appendChild(document.createTextNode(part.value));
                        div.appendChild(el);
                    } else {
                        div.appendChild(document.createTextNode(part.value));
                    }
                });

                cell.innerHTML = "";
                cell.appendChild(div);
            };

            render(leftCell, true);
            render(rightCell, false);
        }
    };

    try {
        await mw.loader.using("ext.gadget.libCachedCode");
        await libCachedCode.loadFirst([
            "https://registry.npmmirror.com/diff/10.0.1/files/dist/diff.min.js",
            ...libCachedCode.jsDelivrURLs("https://cdn.jsdelivr.net/npm/diff@10.0.1/dist/diff.min.js"),
        ], (url) => mw.loader.getScript(url));
        const recovered = await recoverLines(window.Diff).catch((error) => {
            console.warn("无法恢复截断的差异行", error);
        });
        applyDiff(window.Diff, recovered);
        console.log("wikidiff2 loaded.");
    } catch (error) {
        console.error(`加载JsDiff时发生错误：${error}`);
    }
})();
