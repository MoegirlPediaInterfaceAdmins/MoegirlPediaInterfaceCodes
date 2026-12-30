export interface Link {
    start: number;
    end: number;
    bracketEnd: number;
    title: string;
    description: string;
}

/**
 * 去掉页面标题末尾的“(消歧义页)”后缀，得到对应的主题条目标题。
 * @param title 页面标题。
 * @returns 去掉后缀后的标题；不含该后缀时原样返回。
 */
export const removeDisam = (title: string) => title.replace(/\(消歧义页\)$/, "");

/**
 * 判断两个页面标题是否相同。
 * @param title1 第一个页面标题。
 * @param title2 第二个页面标题。
 * @returns 两个标题是否相同。
 */
export const isSamePage = (title1: string, title2: string) => getCanonicalTitle(title1) === getCanonicalTitle(title2);

/**
 * 返回页面标题的规范形式。
 * @param title 页面标题。
 * @returns 规范化后的页面标题。
 */
export const getCanonicalTitle = (title: string) => {
    let canonicalTitle = title;
    try {
        canonicalTitle = new mw.Title(title).getPrefixedText();
    } catch {
        // mw.Title seems to be buggy, and some valid titles are rejected
        // FIXME: This may cause false negatives
    }
    return canonicalTitle;
};

/**
 * 提取链接周围的上下文文本。
 * @param text 页面文本。
 * @param link 链接对象。
 * @param radius 上下文半径。
 * @returns 链接前、链接本身和链接后的上下文。
 */
export const extractContext = (text: string, link: Link, radius: number) => {
    const contextStart = link.start - radius;
    const contextEnd = link.end + radius;
    let contextPrev = text.substring(contextStart, link.start);
    if (contextStart > 0) {
        contextPrev = `…${contextPrev}`;
    }
    let contextNext = text.substring(link.end, contextEnd);
    if (contextEnd < text.length) {
        contextNext = `${contextNext}…`;
    }
    return [contextPrev, text.substring(link.start, link.end), contextNext];
};

/**
 * 修改链接，使其指向指定页面。
 * @param text 页面完整维基文本。
 * @param title 新的目标页面。
 * @param link 要修改的链接。
 * @param isRedirect 当前页面是否为重定向页。
 * @returns 修改后的页面文本。
 */
export const replaceLink = (text: string, title: string, link: Link, isRedirect: boolean) => {
    let newContent;
    let anchor = "";
    const titleHashPos = title.indexOf("#");
    const titleWithoutAnchor = titleHashPos === -1 ? title : title.substring(0, titleHashPos);
    if (titleHashPos !== -1) {
        anchor = title.substring(titleHashPos);
    } else {
        const hashPos = link.title.indexOf("#");
        if (hashPos !== -1) {
            anchor = link.title.substring(hashPos);
        }
    }
    if (titleHashPos === -1 && isSamePage(title, link.description)) {
        newContent = link.description;
    } else if (isRedirect) {
        newContent = titleWithoutAnchor + anchor;
    } else {
        newContent = `${titleWithoutAnchor + anchor}|${link.description}`;
    }
    const linkStart = text.substring(0, link.start);
    const linkEnd = text.substring(link.end);
    return `${linkStart}[[${newContent}]]${linkEnd}`;
};

/**
 * 从页面文本中移除链接，但保留链接显示文本。
 * @param text 页面维基文本。
 * @param link 要移除的链接。
 * @returns 移除链接后的页面文本。
 */
export const removeLink = (text: string, link: Link) => {
    const linkStart = text.substring(0, link.start);
    const linkEnd = text.substring(link.end);
    return linkStart + link.description + linkEnd;
};

/**
 * 从维基文本中提取链接。
 * @param text 待读取的维基文本。
 * @param lastIndex 搜索起始位置。
 * @param maxIndex 搜索允许到达的最大位置。
 * @returns 提取到的链接对象；找不到时返回 `null`。
 */
const extractLink = (text: string, lastIndex: number, maxIndex?: number): Link | null => {
    // 用平衡括号方法正确处理嵌套 [[...]] 结构，
    // 避免 [[File:...|说明[[目标]]]] 中内层链接被外层吞掉
    const startRe = /\[\[/g;
    startRe.lastIndex = lastIndex;
    const startMatch = startRe.exec(text);
    if (startMatch === null) {
        return null;
    }
    if (maxIndex !== undefined && startMatch.index >= maxIndex) {
        return null;
    }

    const start = startMatch.index;
    let i = start + 2;
    let depth = 1;
    let firstPipe = -1;

    // 扫描到匹配的 ]]，跟踪嵌套深度
    while (i < text.length && depth > 0) {
        if (text[i] === "[" && text[i + 1] === "[") {
            depth++;
            i += 2;
        } else if (text[i] === "]" && text[i + 1] === "]") {
            depth--;
            i += 2;
        } else if (text[i] === "|" && depth === 1 && firstPipe === -1) {
            firstPipe = i;
            i++;
        } else {
            i++;
        }
    }

    if (depth > 0) {
        // 没有匹配的 ]]
        return null;
    }

    const bracketEnd = i; // 闭合括号之后的位置
    let title, description;
    if (firstPipe >= 0) {
        title = text.substring(start + 2, firstPipe);
        description = text.substring(firstPipe + 1, bracketEnd - 2);
    } else {
        title = text.substring(start + 2, bracketEnd - 2);
        description = title;
    }

    return {
        start,
        end: bracketEnd,
        bracketEnd,
        title,
        description,
    };
};

/**
 * 从文本中查找指向消歧义目标的链接。
 * @param text 页面维基文本。
 * @param lastIndex 搜索起始位置。
 * @param targets 目标标题及其变体。
 * @param maxIndex 搜索允许到达的最大位置。
 * @returns 找到的链接对象；找不到时返回 `null`。
 */
export const extractLinkToPage = (text: string, lastIndex: number, targets: ReadonlySet<string>, maxIndex?: number): Link | null => {
    let link, title;
    let searchIndex = lastIndex;
    do {
        link = extractLink(text, searchIndex, maxIndex);
        if (link !== null) {
            title = getCanonicalTitle(link.title);

            // 外层链接是消歧义目标，直接返回
            if (targets.has(title)) {
                return link;
            }

            // 外层非目标，但 description 含嵌套链接，递归查找内层
            if (link.description.includes("[[")) {
                const innerLink = extractLinkToPage(text, link.start + 2, targets, link.bracketEnd - 2);
                if (innerLink !== null) {
                    return innerLink;
                }
            }

            searchIndex = link.end;
        }
    } while (link !== null);
    return null;
};
