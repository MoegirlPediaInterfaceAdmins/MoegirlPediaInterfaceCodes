const siteHosts = {
    commons: ["commons.moegirl.org.cn"],
    zh: ["zh.moegirl.org.cn", "mzh.moegirl.org.cn", "moegirl.org.cn"],
};

const usageHeader = /^(Only for|For):$/;
const purposeItem = /^\* \S/;
const guardedLink = /^\* (?:\[\[:?([^[\]#|]+)\]\]|\{\{tl\|([^[\]{}#|]+)\}\})$/;
const unrestrictedLink = /^\* (?:\{\{tl\|[^[\]{}#|]+\}\}|\[\[MediaWiki:[^[\]#|]+\]\])$/;

export const readWidgetScope = (readme) => {
    const lines = readme.trimEnd().split(/\r?\n/);
    const headers = lines.map((line, index) => ({ match: usageHeader.exec(line), index })).filter(({ match }) => match);
    const header = headers[0];
    if (lines[0] !== "Purpose:" || headers.length !== 1) {
        throw new Error("Expected a nonempty Purpose: list followed by one For: or Only for: list");
    }
    const purposeLines = lines.slice(1, header.index);
    while (purposeLines.length && purposeLines[purposeLines.length - 1] === "") {
        purposeLines.pop();
    }
    if (!purposeLines.length || !purposeLines.every((line) => purposeItem.test(line))) {
        throw new Error("Expected a nonempty Purpose: list followed by one For: or Only for: list");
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
            throw new Error("For: must list {{tl|...}} or MediaWiki: links");
        }
        return null;
    }
    return list.map((item) => {
        const guarded = guardedLink.exec(item);
        if (!guarded) {
            throw new Error("Only for: must list exact page-title links");
        }
        const [, pageTitle, templateTitle] = guarded;
        const title = pageTitle ?? `Template:${templateTitle}`;
        return title.replace(/[ _]+/g, "_");
    });
};

export const guardWidgetAssets = ({ name, scope, site, css, script }) => {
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
        const scope = ${JSON.stringify(scope)};
        const applyAssets = () => {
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
        const start = () => {
            const pageName = mw.config.get("wgPageName");
            if (typeof pageName !== "string") {
                return;
            }
            if (scope.includes(pageName)) {
                applyAssets();
                return;
            }
            // Resolve alternative spellings with the current wiki's own title rules.
            const matchCanonicalTitle = () => {
                if (scope.some((title) => mw.Title.newFromText(title)?.getPrefixedDb() === pageName)) {
                    applyAssets();
                }
            };
            if (mw.Title) {
                matchCanonicalTitle();
            } else {
                mw.loader?.using("mediawiki.Title").then(matchCanonicalTitle, (error) => {
                    console.warn(${JSON.stringify(`Widget:${name}: unable to load mediawiki.Title for page scope`)}, error);
                });
            }
        };
        if (window.mw?.config) {
            start();
        } else {
            (window.RLQ ||= []).push(["mediawiki.base", start]);
        }
    })();`;
};
