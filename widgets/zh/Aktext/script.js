"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "ext.gadget.libHashwasm"], async () => {
    /* await mw.loader.using(["mediawiki.api", "ext.gadget.LocalObjectStorage"]) */
    /**
     * @param {HTMLElement} pre
     * @return {string}
     */
    const akTextPreFormatted = (pre) => {
        const akJSON = [];
        pre.textContent.trim().split("\n").forEach((_markupText) => {
            const markupText = _markupText.trim();
            const _preAkJSON = {};
            const tag = markupText.match(/\[(.+?)[(=\]]\s*.*/)?.[1].trim().toUpperCase();
            if (tag) {
                _preAkJSON.tag = tag;
            }
            const name = markupText.match(/\[name\s*=["'](.+?)["']\]\s*.*/)?.[1].trim();
            if (name) {
                _preAkJSON.name = name;
            }
            const text = markupText.match(/\[.+?\]\s*(.*)/)?.[1].trim();
            if (text) {
                _preAkJSON.text = text;
            } else if (markupText.trim()) {
                _preAkJSON.text = markupText.trim();
            }
            const attr = {};
            const attrs = markupText.match(/\[.+?\((.*?)\)\]\s*.*/)?.[1].trim().split(",");
            if (Array.isArray(attrs)) {
                for (const kv of attrs) {
                    if (kv) {
                        const kvArr = kv.split("=").map((n) => n?.trim()?.replace(/^["']\s*(.+)\s*["']$/, "$1"));
                        const v = kvArr[1];
                        attr[kvArr[0]] = v ? v.includes(";") ? v.split(";") : v : "";
                    }
                }
                _preAkJSON.attr = attr;
            }
            akJSON.push(_preAkJSON);
        });
        return akJSON;
    };
    /**
    const localObjectStorage = new LocalObjectStorage("Aktext");
     * 缓存结果用，1小时 ttl
     * @param {string} name
     * @param {() => Promise<any>} fetch
     * @returns {Promise<any>}
    const getFromCache = async (name, fetch) => {
        let cache = localObjectStorage.getItem(name);
        const now = Date.now();
        if (typeof cache?.timestamp !== "number" || now - cache.timestamp > 3600000) {
            cache = {};
            cache.timestamp = now;
            cache.data = await fetch();
            localObjectStorage.setItem(name, cache);
        }
        return cache.data;
    };
     */
    /**
     * 生成文件地址
     * @param {string} _filename
     * @returns {Promise<string>}
     */
    const generateFileUrl = async (_filename) => {
        const filename = `${_filename[0].toUpperCase()}${_filename.slice(1)}`.replaceAll(" ", "_");
        const md5 = await hashwasm.md5(filename);
        return `https://storage.moegirl.org.cn/moegirl/commons/${md5[0]}/${md5.slice(0, 2)}/${encodeURI(filename)}`;
    };
    /**
     * 解析音量，范围在 [0, 1] 内
     * @param {any} volume
     * @returns {number}
     */
    const parseVolume = (volume) => Number.isSafeInteger(+volume) ? Math.min(1, Math.max(0, +volume)) : 1;
    /* const api = new mw.Api();
    const akMusicJSON = await getFromCache("akMusicJSON", async () => JSON.parse((await api.post({
        action: "query",
        format: "json",
        prop: "revisions",
        titles: "Template:Aktext/music.json",
        utf8: 1,
        formatversion: 2,
        rvprop: "content",
    })).query.pages[0].revisions[0].content)); */
    const akMusicJSON = JSON.parse(document.querySelector("#akmusic").innerText);
    const pres = [...document.body.querySelectorAll(".akPre")];
    let akDecision = 0;
    // 明日方舟程序员！
    const tags = [undefined, ...JSON.parse(document.querySelector("#aktags").innerText)];
    for (let i = 0; i < pres.length; i++) {
        const pre = pres[i];
        try {
            const akText = akTextPreFormatted(pre);
            const aktext = document.createElement("div");
            aktext.classList.add("aktext");
            const akHeader = document.createElement("div");
            akHeader.classList.add("akHeader");
            akHeader.innerText = akText[0].text || "";
            const akViewer = document.createElement("div");
            akViewer.classList.add("akViewer", "hidden");
            let result = "";
            for (let j = 1; j < akText.length; j++) {
                const line = akText[j];
                try {
                    switch (line.tag) {
                        case "NAME": {
                            result += `<${"p"}><${"span"} class="akName">${line.name || ""}<${"/span"}><${"span"} class="akContent">${line.text}<${"/span"}><${"/p"}>`;
                            break;
                        }
                        case "MULTILINE": {
                            result += `<${"p"}><${"span"} class="akName">${line.attr ? line.attr.name || "" : ""}<${"/span"}><${"span"} class="akContent">${line.text}<${"/span"}><${"/p"}>`;
                            break;
                        }
                        case undefined: {
                            if (line.text && line.text.slice(0, 2) !== "//") {
                                result += `<${"p"}><${"span"} class="akName"><${"/span"}><${"span"} class="akContent">${line.text}<${"/span"}><${"/p"}>`;
                            }
                            break;
                        }
                        case "SUBTITLE":
                        case "STICKER": {
                            if (line.attr && line.attr.text) {
                                result += `<${"p"} class="akNoflex"${line.attr.alignment ? ` style="text-align:${line.attr.alignment};"` : ""}><${"span"}>${line.attr.text}<${"/span"}><${"/p"}>`;
                            }
                            break;
                        }
                        case "POPUPDIALOG": {
                            if (line.text) {
                                result += `<${"p"}><${"span"}>${line.text}<${"/span"}><${"/p"}>`;
                            }
                            break;
                        }
                        case "IMAGE":
                        case "BACKGROUND":
                        case "SHOWITEM": {
                            if (line.attr && line.attr.image) {
                                if (line.attr.image === "bg_black") {
                                    result += `<${"p"}><${"div"} class="akImg akSolidColor" style="background-color:#000;"><${"/div"}><${"/p"}>`;
                                } else if (line.attr.image === "bg_white") {
                                    result += `<${"p"}><${"div"} class="akImg akSolidColor" style="background-color:#fff;"><${"/div"}><${"/p"}>`;
                                } else {
                                    result += `<${"p"}><${"img"} class="akImg" src="${await generateFileUrl(`ak ${line.attr.image}.png`)}" alt="File:ak ${line.attr.image}.png" decoding="async" fetchpriority="low" loading="lazy" /><${"/p"}>`;
                                }
                            }
                            break;
                        }
                        case "LARGEBG": {
                            if (line.attr && line.attr.imagegroup) {
                                for (const image of line.attr.imagegroup.split("/")) {
                                    result += `<${"p"}><${"img"} class="akImg" src="${await generateFileUrl(`ak ${image}.png`)}" alt="File:ak ${image}.png" decoding="async" fetchpriority="low" loading="lazy" /><${"/p"}>`;
                                }
                            }
                            break;
                        }
                        case "DECISION": {
                            akDecision++;
                            if (typeof line.attr.options === "string") {
                                line.attr.options = [line.attr.options];
                            }
                            if (typeof line.attr.values === "string") {
                                line.attr.values = [line.attr.values];
                            }
                            result += `<${"p"} class="akDecision">`;
                            for (let k = 0; k < line.attr.options.length; k++) {
                                result += `<${"a"} class="akOption" id="akDecision-${akDecision}-${line.attr.values[k]}">${line.attr.options[k]}<${"/a"}>`;
                            }
                            result += `<${"/p"}>`;
                            break;
                        }
                        case "PREDICATE": {
                            if (line.attr && line.attr.references) {
                                if (typeof line.attr.references === "string") {
                                    line.attr.references = [line.attr.references];
                                }
                                const classList = [];
                                for (const e of line.attr.references) {
                                    classList.push(`akPredicate-${akDecision}-${e}`);
                                }
                                result += `<${"p"}><${"span"} class="${classList.join(" ")}">选项${line.attr.references.join("、")}<${"/span"}><${"/p"}>`;
                            }
                            break;
                        }
                        case "PALYSOUND": {
                            result += `<${"figure"} class="akMusic noprint"><${"figcaption"}>${line.attr.name}<${"/figcaption"}><${"audio"} controls ${line.attr.loop !== "false" ? "loop" : ""} preload="none" data-volume="${parseVolume(+line.attr.volume)}"><${"source"} src="${await generateFileUrl(`${akMusicJSON[line.attr.name]}.mp3`)}" type="audio/mpeg"><${"/source"}><${"/audio"}><${"/figure"}>`;
                            break;
                        }
                        case "PLAYMUSIC":
                        case "PLAYSOUND": {
                            result += `<${"figure"} class="akMusic noprint"><${"figcaption"}>${line.attr.key.slice(1)}<${"/figcaption"}><${"audio"} controls ${line.attr.loop !== "false" ? "loop" : ""} preload="none" data-volume="${parseVolume(+line.attr.volume)}"><${"source"} src="${await generateFileUrl(`${akMusicJSON[line.attr.key.slice(1)]}.mp3`)}" type="audio/mpeg"><${"/source"}><${"/audio"}><${"/figure"}>`;
                            break;
                        }
                        case "DIALOG": {
                            result += `<${"p"} class="akDialog"><${"/p"}>`;
                            break;
                        }
                        default: {
                            if (!tags.includes(line.tag)) {
                                console.error("[widget:Aktext]", `意料之外的tag：${line.tag}`);
                            }
                            break;
                        }
                    }
                } catch (err) {
                    console.warn(line);
                    console.error(err);
                }
            }
            akViewer.innerHTML = result.replaceAll("{@nickname}", mw.config.get("wgMoeNickname") || mw.config.get("wgUserName") || "萌百娘");
            aktext.append(akHeader);
            aktext.append(akViewer);
            pre.replaceWith(aktext);
            akHeader.addEventListener("click", () => {
                akViewer.classList.toggle("hidden");
            });
        } catch (e) {
            console.error("[widget:Aktext]", e, pre);
        }
    }
    const gyulyd = $("html, body");
    for (const e of document.querySelectorAll(".akOption")) {
        e.addEventListener("click", () => {
            const predicate = document.querySelector(`.${e.id.replace(/akDecision-(\d+-\d+)/, "akPredicate-$1")}`);
            if (predicate) {
                const $predicate = $(predicate);
                const akHeader = $predicate.closest(".aktext").children(".akHeader");
                gyulyd.animate({
                    scrollTop: $predicate.offset().top - akHeader.outerHeight() - 2 * parseInt(akHeader.css("top")),
                }, 370);
            }
        });
    }
    for (const e of document.querySelectorAll(".akMusic audio")) {
        e.volume = e.dataset.volume;
    }
}]);
