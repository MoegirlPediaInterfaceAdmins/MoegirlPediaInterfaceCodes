/* eslint-disable require-atomic-updates */
"use strict";
$(() => {
    if (!["Recentchanges", "Watchlist", "Recentchangeslinked"].includes(mw.config.get("wgCanonicalSpecialPageName"))) {
        return;
    }

    const api = new mw.Api();
    let running = false;
    const unprocessedSelector = "abbr.unpatrolled:not([data-patrol-plus])";
    const patrolRevision = async (revid) => await api.postWithToken("patrol", {
        action: "patrol",
        assertuser: mw.config.get("wgUserName"),
        format: "json",
        revid,
    });
    const sleep = (t) => new Promise((res) => setTimeout(res, t));

    const processContent = ($content) => {
        $content.find(unprocessedSelector).addBack(unprocessedSelector).each((_, ele) => {
            const row = ele.closest("tr");
            const tbody = ele.closest("tbody");
            if (tbody && tbody.rows.length > 1 && tbody.firstElementChild === row) {
                return;
            }
            const link = document.createElement("a");
            link.href = "#";
            link.className = "patrolLink";
            ele.setAttribute("data-patrol-plus", "1");
            ele.before(link);
            link.append("[", ele, "]");
        });
    };

    $(document.body).on("click", "a.patrolLink", async (event) => {
        event.preventDefault();
        if (running) {
            return;
        }
        const link = event.currentTarget;
        const container = $(link);
        running = true;
        container.addClass("running");
        document.body.classList.add("patrolPlusRunning");
        const textStatus = $("<span></span>", {
            html: '[<img src="https://storage.moegirl.org.cn/moegirl/commons/d/d1/Windows_10_loading.gif" style="height: 1em; margin-top: -.25em;">正在标记中……]',
        });
        container.after(textStatus).hide();
        try {
            const diffLink = link.closest("li, tr")?.querySelector('a[href*="diff"]:not([href*="diff=0"])');
            // 创建页面的记录没有差异链接，直接从修订所在行读取 ID。
            const revid = diffLink
                ? Number(new URL(diffLink.href, location.origin).searchParams.get("diff"))
                : Number(link.querySelector("abbr")?.closest("[data-mw-revid]")?.getAttribute("data-mw-revid"));
            if (!Number.isSafeInteger(revid) || revid <= 0) {
                throw new Error("Invalid revision ID");
            }
            const data = await patrolRevision(revid);
            if (Reflect.has(data, "error")) {
                throw data.error;
            }
            textStatus.text("[标记成功]");
            setTimeout(() => {
                textStatus.remove();
            }, 3000);
        } catch (error) {
            textStatus.text(`[标记失败：${error instanceof Error ? error.name : error.code}，请在3秒后重试]`);
            console.error("[patrolPlus]", error);
            await sleep(3000);
            container.show();
            textStatus.remove();
        }
        document.body.classList.remove("patrolPlusRunning");
        container.removeClass("running");
        running = false;
    });

    processContent($(document));
    mw.hook("wikipage.content").add(processContent);
    $(window).on("beforeunload", () => running ? true : undefined);
});
