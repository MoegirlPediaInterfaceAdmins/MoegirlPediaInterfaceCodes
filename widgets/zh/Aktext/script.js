"use strict";

window.RLQ ||= [];
window.RLQ.push([["jquery", "ext.gadget.libHashwasm"], async () => {
    const readData = (selector, fallback) => {
        try {
            return JSON.parse(document.querySelector(selector)?.textContent || "") ?? fallback;
        } catch {
            return fallback;
        }
    };
    const music = readData("#akmusic", {});
    const tags = readData("#aktags", []);
    const nickname = mw.config.get("wgMoeNickname") || mw.config.get("wgUserName") || "萌百娘";
    const inlineTags = new Set(["b", "br", "del", "em", "i", "rp", "rt", "ruby", "s", "small", "strong", "sub", "sup", "u"]);
    const alignments = new Set(["left", "center", "right", "justify", "start", "end"]);
    const safeKey = /^[\w-]+$/;

    const create = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) {
            element.className = className;
        }
        if (text) {
            element.textContent = text.replaceAll("{@nickname}", () => nickname);
        }
        return element;
    };

    // 剧情文本只支持少量无属性的行内格式；其余内容和昵称始终按文本显示。
    const appendText = (element, text = "") => {
        const stack = [element];
        let cursor = 0;
        const appendPart = (part) => stack[stack.length - 1].append(part.replaceAll("{@nickname}", () => nickname));
        for (const match of text.matchAll(/<(\/?)([a-z]+)\s*(\/?)>/gi)) {
            const [, end, rawTag, selfClosing] = match;
            const tag = rawTag.toLowerCase();
            if (!inlineTags.has(tag) || (tag === "br" ? end : selfClosing)) {
                continue;
            }
            appendPart(text.slice(cursor, match.index));
            if (end) {
                if (stack.length > 1 && stack[stack.length - 1].localName === tag) {
                    stack.pop();
                } else {
                    appendPart(match[0]);
                }
            } else {
                const node = create(tag);
                stack[stack.length - 1].append(node);
                if (tag !== "br") {
                    stack.push(node);
                }
            }
            cursor = match.index + match[0].length;
        }
        appendPart(text.slice(cursor));
        return element;
    };

    const parseLine = (source) => {
        const text = source.trim();
        const match = text.match(/^\[([^[(=\]]+?)(?:\((.*?)\)|\s*=\s*("[^"]*"|'[^']*'|[^\]]*))?\]\s*(.*)$/);
        if (!match) {
            return { text };
        }
        const [, rawTag, parameters, speaker, dialogue] = match;
        const attr = Object.create(null);
        for (const [, key, doubleQuoted, singleQuoted, plain] of (parameters ?? "")
            .matchAll(/(?:^|,)\s*([a-z]\w*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^,]*))/gi)) {
            attr[key.toLowerCase()] = (doubleQuoted ?? singleQuoted ?? plain).trim();
        }
        return {
            tag: rawTag.trim().toUpperCase(),
            name: speaker?.trim().replace(/^(['"])(.*)\1$/, "$2"),
            text: dialogue.trim(),
            attr,
        };
    };

    const generateFileUrl = async (file) => {
        if (!file || /[/\\\p{Cc}]/u.test(file)) {
            return;
        }
        const filename = (file.charAt(0).toUpperCase() + file.slice(1)).replaceAll(" ", "_");
        const md5 = await hashwasm.md5(filename);
        return `https://storage.moegirl.org.cn/moegirl/commons/${md5[0]}/${md5.slice(0, 2)}/${encodeURIComponent(filename)}`;
    };

    const appendImage = async (viewer, imageName) => {
        const filename = `ak ${imageName}.png`;
        const url = await generateFileUrl(filename);
        if (url) {
            const image = create("img", "akImg");
            image.src = url;
            image.alt = `File:${filename}`;
            image.decoding = "async";
            image.setAttribute("fetchpriority", "low");
            image.loading = "lazy";
            const row = create("p");
            row.append(image);
            viewer.append(row);
        }
    };

    const appendAudio = async (viewer, name, { loop, volume }) => {
        if (typeof music?.[name] !== "string" || !music[name]) {
            return;
        }
        const url = await generateFileUrl(`${music[name]}.mp3`);
        if (url) {
            const figure = create("figure", "akMusic noprint");
            const audio = create("audio");
            const source = create("source");
            source.src = url;
            source.type = "audio/mpeg";
            audio.append(source);
            audio.controls = true;
            audio.loop = loop !== "false";
            audio.preload = "none";
            audio.volume = Number.isSafeInteger(+volume) ? Math.min(1, Math.max(0, +volume)) : 1;
            figure.append(create("figcaption", "", name), audio);
            viewer.append(figure);
        }
    };

    let decision = 0;
    for (const pre of document.querySelectorAll(".akPre")) {
        try {
            const [intro, ...lines] = pre.textContent.trim().split("\n");
            const container = create("div", "aktext");
            const header = create("div", "akHeader", parseLine(intro).text);
            const viewer = create("div", "akViewer hidden");
            const predicates = new Map();
            const scrollToPredicate = (key) => {
                if (predicates.has(key)) {
                    $("html, body").animate({
                        scrollTop: $(predicates.get(key)).offset().top - $(header).outerHeight() - 2 * (parseInt($(header).css("top"), 10) || 0),
                    }, 370);
                }
            };

            for (const source of lines) {
                try {
                    const { tag, name, text, attr } = parseLine(source);
                    switch (tag) {
                        case "NAME":
                        case "MULTILINE":
                        case undefined: {
                            if (tag || text && !text.startsWith("//")) {
                                const row = create("p");
                                row.append(create("span", "akName", tag === "MULTILINE" ? attr.name : name), appendText(create("span", "akContent"), text));
                                viewer.append(row);
                            }
                            break;
                        }
                        case "SUBTITLE":
                        case "STICKER":
                        case "POPUPDIALOG": {
                            const caption = tag === "POPUPDIALOG" ? text : attr.text;
                            if (caption) {
                                const row = create("p", tag === "POPUPDIALOG" ? "" : "akNoflex");
                                const alignment = attr.alignment?.toLowerCase();
                                if (alignments.has(alignment)) {
                                    row.style.textAlign = alignment;
                                }
                                row.append(appendText(create("span"), caption));
                                viewer.append(row);
                            }
                            break;
                        }
                        case "IMAGE":
                        case "BACKGROUND":
                        case "SHOWITEM": {
                            if (attr.image === "bg_black" || attr.image === "bg_white") {
                                const color = create("div", "akImg akSolidColor");
                                color.style.backgroundColor = attr.image === "bg_black" ? "#000" : "#fff";
                                viewer.append(color);
                            } else if (attr.image) {
                                await appendImage(viewer, attr.image);
                            }
                            break;
                        }
                        case "LARGEBG": {
                            for (const image of attr.imagegroup?.split("/") ?? []) {
                                if (image) {
                                    await appendImage(viewer, image);
                                }
                            }
                            break;
                        }
                        case "DECISION": {
                            decision++;
                            const row = create("p", "akDecision");
                            const values = attr.values?.split(";") ?? [];
                            for (const [index, option] of (attr.options?.split(";") ?? []).entries()) {
                                const value = values[index]?.trim();
                                const key = `${decision}-${value}`;
                                const link = appendText(create("a", "akOption"), option);
                                if (value) {
                                    if (safeKey.test(value)) {
                                        link.id = `akDecision-${key}`;
                                    }
                                    link.addEventListener("click", () => scrollToPredicate(key));
                                }
                                row.append(link);
                            }
                            viewer.append(row);
                            break;
                        }
                        case "PREDICATE": {
                            const references = attr.references?.split(";").map((value) => value.trim()) ?? [];
                            if (references.length) {
                                const row = create("p");
                                const span = create("span", "", `选项${references.join("、")}`);
                                for (const reference of references) {
                                    const key = `${decision}-${reference}`;
                                    if (safeKey.test(reference)) {
                                        span.classList.add(`akPredicate-${key}`);
                                    }
                                    if (!predicates.has(key)) {
                                        predicates.set(key, span);
                                    }
                                }
                                row.append(span);
                                viewer.append(row);
                            }
                            break;
                        }
                        case "PALYSOUND":
                        case "PLAYMUSIC":
                        case "PLAYSOUND": {
                            const audioName = tag === "PALYSOUND" ? attr.name : attr.key?.slice(1);
                            await appendAudio(viewer, audioName, attr);
                            break;
                        }
                        case "DIALOG": {
                            viewer.append(create("p", "akDialog"));
                            break;
                        }
                        default: {
                            if (!Array.isArray(tags) || !tags.includes(tag)) {
                                console.error("[widget:Aktext]", `意料之外的tag：${tag}`);
                            }
                            break;
                        }
                    }
                } catch (error) {
                    console.error("[widget:Aktext]", error);
                }
            }

            header.addEventListener("click", () => {
                viewer.classList.toggle("hidden");
            });
            container.append(header, viewer);
            pre.replaceWith(container);
        } catch (error) {
            console.error("[widget:Aktext]", error);
        }
    }
}]);
