import { getCanonicalTitle } from "./wikitext.ts";

const extractPageName = (link: HTMLAnchorElement) => {
    const href = link.getAttribute("href");
    if (!href || link.classList.contains("image")) {
        return null;
    }
    if (link.classList.contains("new")) {
        return href.startsWith(mw.config.get("wgScript")) ? mw.util.getParamValue("title", href) : null;
    }
    const [prefix, suffix] = mw.config.get("wgArticlePath").split("$1");
    if (!href.startsWith(prefix) || !href.endsWith(suffix) || href.length <= prefix.length + suffix.length) {
        return null;
    }
    try {
        const name = decodeURIComponent(href.slice(prefix.length, href.length - suffix.length));
        const hash = name.indexOf("#");
        return hash < 0 ? getCanonicalTitle(name) : getCanonicalTitle(name.slice(0, hash)) + name.slice(hash);
    } catch {
        return null;
    }
};

// 取各无序列表项的首个站内链接。嵌套列表可能重复命中同一个链接。
export const markOptions = () => {
    const links = new Map<HTMLAnchorElement, string>();
    for (const item of document.querySelectorAll("#mw-content-text ul li")) {
        for (const link of item.querySelectorAll("a")) {
            const title = extractPageName(link);
            if (title) {
                links.set(link, title);
                break;
            }
        }
    }
    return [...links].map(([link, title]) => {
        const host = document.createElement("span");
        host.className = "disamassist-optionmarker";
        link.after(host);
        return { title, host, label: wgULS("链接至此处", "連結至此處") };
    });
};

export const resolveRedirect = (title: string, redirects: ReadonlyMap<string, string>) => {
    const visited = new Set<string>();
    let current = getCanonicalTitle(title);
    while (redirects.has(current)) {
        if (visited.has(current)) {
            return title;
        }
        visited.add(current);
        current = redirects.get(current) ?? current;
    }
    return current;
};
