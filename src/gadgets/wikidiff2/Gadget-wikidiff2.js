"use strict";
(async () => {
    const diffTable = document.querySelector("table.diff");
    if (!diffTable) {
        return;
    }

    const recoverLines = async (JsDiff) => {
        const rows = new Map();
        let leftLine, rightLine;
        for (const row of diffTable.rows) {
            const { cells } = row;
            if (cells[0]?.classList.contains("diff-lineno")) {
                leftLine = Number(cells[0].id.match(/^mw-diff-left-l(\d+)$/u)?.[1]);
                rightLine = Number(cells[1]?.textContent.replace(/\D/gu, ""));
                continue;
            }
            if (!leftLine || !rightLine || cells.length !== 3 && cells.length !== 4) {
                continue;
            }
            if (cells.length === 4 && cells[1].classList.contains("diff-deletedline")
                && cells[3].classList.contains("diff-addedline") && cells[1].textContent === cells[3].textContent) {
                rows.set(leftLine, { row, rightLine });
            }
            if (cells[0]?.colSpan !== 2) {
                leftLine++;
            }
            if (cells[2]?.colSpan !== 2) {
                rightLine++;
            }
        }
        const { wgDiffOldId, wgDiffNewId } = mw.config.get(["wgDiffOldId", "wgDiffNewId"]);
        if (!rows.size || !(wgDiffOldId > 0 && wgDiffNewId > 0)) {
            return;
        }

        await mw.loader.using("mediawiki.api");
        const ids = [wgDiffOldId, wgDiffNewId];
        const api = new mw.Api();
        const fetchRevisions = async (props) => {
            const { query } = await api.post({
                action: "query",
                prop: "revisions",
                revids: ids.join("|"),
                formatversion: 2,
                ...props,
            }, { timeout: 5000 });
            const revisions = query?.pages?.flatMap((page) => page.revisions ?? []);
            return ids.map((id) => revisions?.find(({ revid }) => revid === id));
        };
        // 先查大小，避免下载和拆分超过 1 MiB 的修订。
        const metadata = await fetchRevisions({ rvprop: "ids|size" });
        if (!metadata.every((revision) => revision?.size <= 1024 * 1024 && !revision.texthidden)) {
            return;
        }
        const revisions = await fetchRevisions({ rvprop: "ids|content", rvslots: "*" });
        const sources = revisions.map((revision) => {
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
        let oldLine = 1, newLine = 1;
        for (const [index, change] of changes.entries()) {
            if (change.added) {
                newLine += change.count;
                continue;
            }
            const next = changes[index + 1];
            if (change.removed && next?.added && change.count === next.count) {
                const left = change.value.split("\n");
                const right = next.value.split("\n");
                for (let i = 0; i < change.count; i++) {
                    const { row, rightLine: expectedLine } = rows.get(oldLine + i) ?? {};
                    if (expectedLine !== newLine + i || left[i] === right[i]) {
                        continue;
                    }
                    const prefix = row.cells[1].textContent;
                    if (left[i].startsWith(prefix) && right[i].startsWith(prefix)) {
                        recovered.set(row, [left[i], right[i]]);
                    }
                }
            }
            oldLine += change.count;
            if (!change.removed) {
                newLine += change.count;
            }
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
