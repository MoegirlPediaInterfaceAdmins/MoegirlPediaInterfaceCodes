"use strict";

window.RLQ ||= [];
window.RLQ.push([["jquery", "jquery.client"], () => {
    $(() => {
        const mediaUrl = (value) => {
            if (!value?.trim()) {
                return "";
            }
            try {
                const url = new URL(value, document.baseURI);
                return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
            } catch {
                return "";
            }
        };
        // 要不要加分割线
        const finish = (self, container) => {
            if (!container.text()) {
                container.remove();
            }
            self.fadeIn();
        };
        $(".lrcPlayer").each(function () {
            const self = $(this),
                data = this.dataset;
            const lrcUrl = mediaUrl(data.lrcsrc);
            const audio
                    = $("<audio/>").attr({
                        autoplay: false,
                        controls: true,
                        loop: data.loop ? true : false,
                        src: mediaUrl(data.audiosrc) || undefined,
                        preload: "metadata",
                        controlslist: "nodownload",
                    }).appendTo(this)[0],
                container = $("<div/>").attr("class", "container").append('<hr class="first"></hr>').appendTo(this);
            try {
                const volume = localStorage.getItem("widgetLrcPlayerVolume");
                if (volume && Number(volume) >= 0 && Number(volume) <= 1) {
                    audio.volume = Number(volume);
                }
                audio.addEventListener("volumechange", () => {
                    try {
                        localStorage.setItem("widgetLrcPlayerVolume", audio.volume);
                    } catch { /* 存储不可用不影响播放 */ }
                });
            } catch { /* 存储不可用时使用默认音量 */ }
            const renderHeading = (title, artist, album) => {
                container.append($("<div/>").addClass("title").text(title));
                if (artist) {
                    const subtitle = album ? `${artist} - ${album}` : artist;
                    container.append($("<div/>").addClass("subtitle").text(subtitle));
                }
            };
            if (data.title) {
                renderHeading(data.title, data.artist, data.album);
            }
            // if ($.client.profile().layout !== 'webkit') return;
            if ($.client.profile().versionNumber < 55 && $.client.profile().name === "chrome") {
                self.addClass("dark");
            } else {
                self.addClass("light");
            }
            if (lrcUrl) {
                $.ajax({
                    url: lrcUrl,
                    type: "GET",
                    dataType: "text",
                    error: (...args) => {
                        console.debug("widget.lrcPlayer", "networkError");
                        console.debug("lrc:", data.lrcsrc);
                        console.debug("error:", ...args);
                        finish(self, container);
                    },
                    success: (originLrcs) => {
                        const tagsRegMap
                                = {
                                    ti: "title",
                                    ar: "artist",
                                    al: "album",
                                    offset: "offset",
                                    by: "by",
                                },
                            tags = {},
                            lrcs = {},
                            lis = {},
                            times = [],
                            isLrc = (lrc) => /^\[(\d{2,}):(\d{2})(\.\d{2,3})?\](.*)$|^\[(ti|ar|al|offset|by):([^\]]*)\]$/g.test(lrc),
                            offset = +(originLrcs.match(/\[offset:(\d+)\]/i) || [undefined, 0])[1] + (isNaN(parseInt(data.offset)) ? 0 : parseInt(data.offset));
                        originLrcs.split(/\r*\n/).forEach((lrc) => {
                            if (!isLrc(lrc)) {
                                return;
                            }
                            const tag = /^\[(ti|ar|al|offset|by):([^\]]*)\]$/i.exec(lrc);
                            if (tag) {
                                tags[tagsRegMap[tag[1]]] = tag[2];
                                return;
                            }
                            const exec = /^\[(\d{2,}):(\d{2})(\.\d{2,3})?\](.*)$/g.exec(lrc);
                            if (!exec) {
                                return;
                            }
                            const text = exec[4] || "",
                                min = exec[1],
                                sec = exec[2],
                                ms = exec[3] || 0;
                                // if (!text) return;
                            let time = parseInt((+min * 60 + +sec + +ms) * 1000 + offset);
                            if (time < 0.5) {
                                time = 0;
                            } else {
                                time -= 0.5;
                            }
                            time += "";
                            if (!lrcs[time]) {
                                lrcs[time] = text;
                                times.push(+time);
                            } else {
                                lrcs[time] += `\n${text}`;
                            }
                        });
                        if (tags.title && !data.title) {
                            renderHeading(tags.title, data.artist ? "" : tags.artist, tags.album);
                        }
                        if (!times.length) {
                            finish(self, container);
                            return;
                        }
                        const lrcList = $("<ol/>").appendTo(container.append(container.find(".title, .subtitle")[0] ? '<hr class="second"></hr>' : ""));
                        times.forEach((time) => {
                            const li = $("<li/>");
                            if (lrcs[time]) {
                                lrcs[time].split("\n").forEach((t) => {
                                    li.append($("<div/>").text(t));
                                });
                            }
                            lis[time] = li.appendTo(lrcList);
                        });
                        lrcList.find("div").each(function () {
                            if (this.textContent.trim() === "") {
                                this.remove();
                            }
                        });
                        let curIndex = -1;
                        audio.addEventListener("timeupdate", function () {
                            const time = (this.currentTime || 0) * 1000;
                            let curLine;
                            for (let i = 0, l = times.length; i < l; i++) {
                                if (+times[i] < time) {
                                    continue;
                                }
                                const index = Math.max(0, i - 1);
                                if (curIndex === index) {
                                    return;
                                }
                                curIndex = index;
                                curLine = lis[times[index]];
                                break;
                            }
                            if (!curLine) {
                                curLine = lrcList.find("li").last();
                            }
                            if (curLine.hasClass("show")) {
                                return;
                            }
                            curLine.addClass("show").siblings().removeClass("show");
                            let prev = curLine.prev(),
                                height = 0,
                                maxHight = 0;
                            $(curLine.nextAll(":not(:empty)").slice(0, 2)).add(curLine).add(prev).each(function () {
                                maxHight += $(this).height();
                            });
                            if (maxHight > lrcList.height()) {
                                lrcList.height(maxHight);
                            }
                            if (!prev.text()) {
                                prev = prev.prev();
                            }
                            prev.prevAll().each(function () {
                                height += $(this).height();
                            });
                            curLine.parent().clearQueue().animate({
                                scrollTop: height,
                            }, 370);
                        });
                        audio.addEventListener("play", () => {
                            const lastLine = lrcList.find("li:last"),
                                realLastLine = lrcList.find("li:not(:empty)").last();
                            if (!lastLine.is(".show:not(:empty)")) {
                                const lineHeight = realLastLine.height() + realLastLine.prev(":not(:empty)").height();
                                lastLine.css("margin-bottom", `${lrcList.height() - lineHeight}px`);
                            }
                        });
                        finish(self, container);
                    },
                });
            } else {
                finish(self, container);
            }
        });
    });
}]);
