import { HC } from "#packages/HotCat/src/config/hotcat.ts";
import { applyLocalization } from "#packages/HotCat/src/config/i18n.ts";
import { site, state } from "#packages/HotCat/src/runtime.ts";
import { changeCategory } from "#packages/HotCat/src/wikitext/change.ts";
import { findCategoryWikitext } from "#packages/HotCat/src/wikitext/find.ts";
import { autoLocalize, initLocalization, wikiTextBlank, wikiTextBlankOrBidi, wikiTextBlankRE } from "#packages/HotCat/src/wikitext/patterns.ts";
import { listCategorys } from "#packages/HotCat/src/wikitext/list.ts";
import { capitalize, escapeRE, param, replaceShortcuts, substitute, title, wikiPagePath } from "#packages/HotCat/src/util/text.ts";
import { evtKeys, evtKill } from "#packages/HotCat/src/util/events.ts";
import { filterAndSortTitles, suggestionConfigs, suggestionEngines } from "#packages/HotCat/src/api/suggestions.ts";
import type { SiteConfig } from "#packages/HotCat/src/types.ts";

/** 注入站点上下文 */
const configureSite = (conf: SiteConfig, baseUrl: string): void => {
    site.conf = conf;
    site.expandedScriptPrefix = new URL(conf.wgScript, baseUrl).href;
    site.expandedArticlePrefix = new URL(conf.wgArticlePath.replace("$1", ""), baseUrl).href;
};

/** 注入页面源码 */
const setPageText = (text: string | null): void => {
    state.pageText = text;
    state.cleanedText = null;
};

export {
    HC,
    applyLocalization,
    site,
    state,
    changeCategory,
    findCategoryWikitext,
    autoLocalize,
    initLocalization,
    wikiTextBlank,
    wikiTextBlankOrBidi,
    wikiTextBlankRE,
    listCategorys,
    capitalize,
    escapeRE,
    param,
    replaceShortcuts,
    substitute,
    title,
    wikiPagePath,
    evtKeys,
    evtKill,
    filterAndSortTitles,
    suggestionConfigs,
    suggestionEngines,
    configureSite,
    setPageText,
};
