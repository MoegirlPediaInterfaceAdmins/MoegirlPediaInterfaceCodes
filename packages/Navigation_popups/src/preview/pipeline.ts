// 预览管线域：任务计数（pendingNavpopTask/completedNavpopTask/debugData）
// 与 insertPreview 家族（条目预览的分派、重定向跟随、惰性挂载）、
// prepPreviewmaker/anchorize。行为基准 = legacy src/modules/actions.ts
// （commit 02c8dec）的 startArticlePreview..anchorize 段。
//
// 先头件背景：任务计数三件套先行落位——queries 域（src/api/queries.ts 的
// loadAPIPreview）依赖前两者。insertPreview 家族与 prepPreviewmaker/anchorize
// 由批 C 的 pipeline 子任务续写（本文件）。
//
// pg 动态域映射：pg.re.redirect→nsState.re.redirect（title/namespaces，
// setRedirs 装配）、pg.wiki.articlebase→siteState（api/siteinfo）、
// pg.nsImageId/pg.nsTemplateId→nsState。
import { fillEmptySpans, setPopupHTML, setPopupTrailer } from "../core/htmlout.ts";
import { getValueOf } from "../core/options.ts";
import { assume, entify, joinPath, literalizeRegex } from "../core/tools.ts";
import { siteState } from "../api/siteinfo.ts";
import { loadAPIPreview } from "../api/queries.ts";
import { nsState } from "../title/namespaces.ts";
import { Title } from "../title/title.ts";
import { pageInfoView } from "./pageinfo.ts";
import { getValidImageFromWikiText, loadImage } from "./images.ts";
import { Previewmaker, type PreviewOwner } from "./previewmaker.ts";
import { makeFixDabs } from "./dab.ts";
import { redirLink } from "../navlinks/links.ts";
import type { Downloader } from "../net/downloader.ts";
import type { Navpopup } from "../core/popup.ts";

export const resetNavpopTasks = (navpop: Navpopup): void => {
    navpop.pending = 0;
    ++navpop.taskGeneration;
    const unhideHooks = assume(navpop.hooks.unhide);
    let write = 0;
    for (const entry of unhideHooks) {
        if (!entry) {
            continue;
        }
        if (entry.hookId?.includes("|DOWNLOAD_")) {
            Reflect.deleteProperty(navpop.hookIds, entry.hookId);
            continue;
        }
        unhideHooks[write++] = entry;
    }
    unhideHooks.length = write;
};

export const pendingNavpopTask = (navpop: Navpopup): number => {
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- ??= downgrades to a lintable pattern in the es2020 artifact
    if (navpop.pending === null) {
        navpop.pending = 0;
    }
    ++navpop.pending;
    debugData(navpop);
    return navpop.taskGeneration;
};

export const completedNavpopTask = (navpop: Navpopup, generation?: number): void => {
    if (generation !== undefined && generation !== navpop.taskGeneration) {
        return;
    }
    if (navpop.pending) {
        --navpop.pending;
    }
    debugData(navpop);
};

const debugData = (navpopup: Navpopup): void => {
    if (getValueOf("popupDebugging") && navpopup.idNumber) {
        setPopupHTML(`idNumber=${navpopup.idNumber}, pending=${String(navpopup.pending)}`, "popupError", navpopup.idNumber);
    }
};

// 导出而非 legacy 的模块私有：重写版把 actions 拆进了 pipeline/events 两域，
// 阶段 3 的 nonsimplePopupContent（events 域）import 本函数发起条目预览
export const startArticlePreview = (article: Title, oldid: string | null, navpop: Navpopup): void => {
    navpop.redir = 0;
    loadPreview(article, oldid, navpop);
};

const loadPreview = (article: Title, oldid: string | null, navpop: Navpopup): void => {
    if (!navpop.redir) {
        navpop.originalArticle = article;
    }
    article.oldid = oldid;
    loadAPIPreview("revision", article, navpop);
};

const loadPreviewFromRedir = (redirMatch: RegExpExecArray, navpop: Navpopup): void => {
    // 前导冒号是 wikitext「显式名字空间」标记，不属于目标标题：跟随前剥掉
    // 一个，[[:Category:…]] 等名字空间目标不受影响。legacy 将冒号混入目标
    // （semantic-notes A16），上游同步时勿据 legacy 改回。
    const target = new Title().fromWikiText(redirMatch[2].replace(/^:/, ""));
    // 原锚点透传给重定向目标（legacy 同款：先构造目标再叠加，目标 wikitext
    // 自带的锚点会被原锚点覆盖）
    if (navpop.article?.anchor) {
        target.anchor = navpop.article.anchor;
    }
    ++navpop.redir;
    navpop.redirTarget = target;
    // article 为空（选区弹窗等无宿主条目场景）时 redirLink 不适用，写入空串
    // 仍会把槽清空；legacy 原样
    const warnRedir = navpop.article ? redirLink(target, navpop.article) : "";
    setPopupHTML(warnRedir, "popupWarnRedir", navpop.idNumber);
    navpop.article = target;
    // idNumber/parentAnchor 由 events 域在弹窗构造后装配（运行时不变量，legacy
    // 直传 navpop）；本域不 import events 域（避免环路），类型层就地断言对接
    // htmlout 的 PopupLike 契约——与 prepPreviewmaker 处的 as PreviewOwner 同款
    fillEmptySpans({
        redir: true,
        redirTarget: target,
        navpopup: navpop as Navpopup & { idNumber: number; parentAnchor: HTMLAnchorElement | null },
    });
    // 重定向目标的正文经同一 revision 管线再查一次（oldid 归零：跟随时不带
    // 原条目的修订号）；redir 已非 0，loadPreview 不再覆写 originalArticle
    loadPreview(target, null, navpop);
};

export const insertPreview = (download: Downloader): void => {
    if (!download.owner) {
        return;
    }
    const navpop = download.owner as Navpopup;
    const redirMatch = assume(nsState.re.redirect).exec(download.data ?? "");
    if (navpop.redir === 0 && redirMatch) {
        loadPreviewFromRedir(redirMatch, navpop);
        return;
    }
    if (navpop.visible || !getValueOf("popupLazyPreviews")) {
        insertPreviewNow(download);
    } else {
        const generation = navpop.taskGeneration;
        const id = navpop.redir ? "PREVIEW_REDIR_HOOK" : "PREVIEW_HOOK";
        navpop.addHook(() => {
            if (generation === navpop.taskGeneration) {
                insertPreviewNow(download);
            }
            return true;
        }, "unhide", "after", id);
    }
};

const insertPreviewNow = (download: Downloader): void => {
    if (!download.owner) {
        return;
    }
    const wikiText = download.data ?? "";
    const navpop = download.owner as Navpopup;
    const art = navpop.redirTarget ?? navpop.originalArticle;
    if (!art) {
        return;
    }
    makeFixDabs(wikiText, navpop);
    if (getValueOf("popupSummaryData")) {
        // 单次计算：legacy 在此调用两次（第一次返回值丢弃），两次结果一致，
        // 但八个默认过滤器要对全文各扫一遍（性能修复，见 semantic-notes）
        setPopupTrailer(pageInfoView(wikiText, download), navpop.idNumber);
    }
    let imagePage: string | null;
    if (art.namespaceId() === nsState.imageId) {
        imagePage = art.toString();
    } else {
        imagePage = getValidImageFromWikiText(wikiText);
    }
    if (imagePage) {
        loadImage(Title.fromWikiText(imagePage), navpop);
    }
    if (getValueOf("popupPreviews")) {
        insertArticlePreview(download, art, navpop);
    }
};

const insertArticlePreview = (download: Downloader, art: Title, navpop: Navpopup): void => {
    if (typeof download.data === "string") {
        if (art.namespaceId() === nsState.templateId && getValueOf("popupPreviewRawTemplates")) {
            // split("\\n") 的入参是字面反斜杠+n 两字符（非换行转义）——legacy
            // 源里即如此，常规 wikitext 上该 split 永不命中，照搬勿修
            const h = `<hr /><span style="font-family: monospace;">${entify(download.data).split("\\n").join("<br />\\n")}</span>`;
            setPopupHTML(h, "popupPreview", navpop.idNumber);
        } else {
            const p = prepPreviewmaker(download.data, art, navpop);
            p.showPreview();
        }
    }
};

export const prepPreviewmaker = (data: string, article: Title, navpop: Navpopup): Previewmaker => {
    // 先匹配字面锚点，再仅解码 UTF-8，最后兼容旧式 ASCII 点编码。
    const literal = article.anchor;
    let d = anchorize(data, literal);
    if (d === null) {
        const utf8 = article.anchorString();
        if (utf8 !== literal) {
            d = anchorize(data, utf8);
        }
        if (d === null) {
            const legacy = article.anchorString(true);
            if (legacy !== literal && legacy !== utf8) {
                d = anchorize(data, legacy);
            }
        }
    }
    const urlBase = joinPath([siteState.articlebase, article.urlString()]);
    // PreviewOwner.article 是 Title | undefined；Navpopup 侧因 events 域模块
    // 增广并了 null（见 popup.ts 字段注释）——运行时同一对象，类型收窄经 as
    const p = new Previewmaker(d ?? data, urlBase, navpop as PreviewOwner);
    return p;
};

const anchorize = (d: string, anch: string): string | null => {
    if (!anch) {
        return d;
    }
    const anchRe = RegExp(`(?:=+\\s*${literalizeRegex(anch).replace(/[_ ]/g, "[_ ]")}\\s*=+|\\{\\{\\s*${getValueOf("popupAnchorRegexp") as string}\\s*(?:\\|[^|}]*)*?\\s*${literalizeRegex(anch)}\\s*(?:\\|[^}]*)?}})`);
    const match = d.match(anchRe);
    if (match && match.length > 0 && match[0]) {
        return d.substring(d.indexOf(match[0]));
    }
    const lines = d.split("\n");
    for (let i = 0; i < lines.length; ++i) {
        lines[i] = lines[i].replace(RegExp("[[]{2}([^|\\]]*?[|])?(.*?)[\\]]{2}", "g"), "$2").replace(/'''([^'])/g, "$1").replace(RegExp("''([^'])", "g"), "$1");
        if (lines[i].match(anchRe)) {
            return d.split("\n").slice(i).join("\n").replace(RegExp("^[^=]*"), "");
        }
    }
    return null;
};
