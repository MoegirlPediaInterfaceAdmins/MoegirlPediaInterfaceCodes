const siteHosts = {
    commons: ["commons.moegirl.org.cn"],
    zh: ["zh.moegirl.org.cn", "mzh.moegirl.org.cn", "moegirl.org.cn"],
};

const usageHeader = /^(Only for|For):$/;
const guardedLink = /^\* \[\[:?([^[\]#|]+)\]\] <!-- guard: (title|subpages|pageid=[1-9]\d*) -->$/;
const unrestrictedLink = /^\* \[\[(?:Template|MediaWiki):[^[\]#|]+\]\]$/;

export const readWidgetScope = (readme) => {
    const lines = readme.trimEnd().split(/\r?\n/);
    const headers = lines.map((line, index) => ({ match: usageHeader.exec(line), index })).filter(({ match }) => match);
    const header = headers[0];
    if (lines[0] !== "Purpose:" || headers.length !== 1 || !lines.slice(1, header.index).join("\n").trim()) {
        throw new Error("Expected a nonempty Purpose: followed by one For: or Only for: list");
    }
    const { index, match } = header;
    const items = lines.slice(index + 1);
    const boundary = items.indexOf("");
    const list = boundary < 0 ? items : items.slice(0, boundary);
    if (!list.length) {
        throw new Error("Widget usage list cannot be empty");
    }
    if (match[1] === "For") {
        if (list.length === 1 && list[0] === "* 未确认现有模板；新增调用应通过模板封装。") {
            return null;
        }
        if (!list.every((item) => unrestrictedLink.test(item))) {
            throw new Error("For: must list Template: or MediaWiki: links");
        }
        return null;
    }
    return list.map((item) => {
        const guarded = guardedLink.exec(item);
        if (!guarded) {
            throw new Error("Only for: needs a page link and an explicit runtime guard");
        }
        const [, title, guard] = guarded;
        if (guard.startsWith("pageid=")) {
            const id = Number(guard.slice(7));
            if (!Number.isSafeInteger(id)) {
                throw new Error("Only for: invalid page ID");
            }
            return { id };
        }
        const page = title.replace(/[ _]+/g, "_");
        return guard === "subpages" ? { prefix: `${page}/` } : { page };
    });
};

export const guardWidgetAssets = ({ scope, site, css, script }) => {
    const hosts = siteHosts[site];
    if (!hosts) {
        throw new Error("Only for: unknown Widget site");
    }
    return `(() => {
        "use strict";
        if (!${JSON.stringify(hosts)}.includes(location.hostname)) {
            return;
        }
        const mount = document.currentScript;
        const start = () => {
            const articleId = mw.config.get("wgArticleId");
            const pageName = mw.config.get("wgPageName");
            if (!${JSON.stringify(scope)}.some((entry) => entry.id !== undefined
                ? entry.id === articleId
                : entry.page !== undefined
                    ? entry.page === pageName
                    : typeof pageName === "string" && pageName.startsWith(entry.prefix))) {
                return;
            }
            ${css
                ? `const styles = document.createElement("style");
            styles.textContent = ${JSON.stringify(css)};
            if (mount?.isConnected) {
                mount.before(styles);
            } else {
                document.head.append(styles);
            }`
                : ""}
            (() => {
                ${script}
            })();
        };
        if (window.mw?.config) {
            start();
        } else {
            (window.RLQ ||= []).push(["mediawiki.base", start]);
        }
    })();`;
};
