"use strict";
const withTimeout = async (promise, timeout) => {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error("clipboard-timeout")), timeout);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};
$(() => {
    if (mw.config.get("wgNamespaceNumber") % 2 === 1 && mw.config.get("wgPageName") !== "萌娘百科_talk:讨论版" || mw.config.get("wgPageName").startsWith("萌娘百科:管理员通告版")) {
        const buttonText = wgULS("固定链接", "固定連結");
        const injectButtons = () => {
            const inHistory = !document.getElementsByClassName("mw-editsection")[0] || $(".mw-editsection").css("display") === "none";
            $("#mw-content-text .mw-parser-output h2").each((_, ele) => {
                const $ele = $(ele);
                const $editsection = $(ele).next(".mw-editsection");
                if ($editsection.find(".section-permanent-link")[0] || $ele.find(".section-permanent-link")[0]) {
                    return;
                }
                const $divider = $('<span class="mw-editsection-divider"> | </span>');
                const $permanentLink = $("<a>")
                    .attr("data-thread-id", mw.util.escapeIdForLink($ele.attr("id")))
                    .addClass("section-permanent-link")
                    .text(buttonText);
                if (!inHistory) {
                    $editsection
                        .find(".mw-editsection-bracket")
                        .first()
                        .after($divider)
                        .after($permanentLink);
                    const $marButton = $editsection.find(".AnnTools_MarkAsResolved");
                    if ($marButton[0]) {
                        const $marDivider = $marButton.next(".mw-editsection-divider");
                        if ($marDivider.length > 0) {
                            $marDivider.after($divider).after($permanentLink);
                        }
                    }
                } else {
                    const permanentLinkButton = $('<span class="mw-editsection" style="display:inline!important"></span>');
                    permanentLinkButton.append(
                        '<span class="mw-editsection-bracket">[</span>',
                        $permanentLink,
                        '<span class="mw-editsection-bracket">]</span>',
                    );
                    $ele.find(".mw-headline").after(permanentLinkButton);
                }
                let copyAttempt = 0;
                $permanentLink.on("click", async () => {
                    const currentAttempt = ++copyAttempt;
                    clearTimeout($permanentLink.data("resetTimer"));
                    $permanentLink.text(buttonText);
                    try {
                        await withTimeout(navigator.clipboard.writeText(`[[Special:PermanentLink/${mw.config.get("wgRevisionId")}#${$permanentLink.data("thread-id")}]]`), 5000);
                        if (currentAttempt !== copyAttempt) {
                            return;
                        }
                        $permanentLink.text(wgULS("复制成功", "複製成功"));
                    } catch (error) {
                        if (currentAttempt !== copyAttempt) {
                            return;
                        }
                        console.error("[SectionPermanentLink] 复制失败", error);
                        $permanentLink.text(wgULS("复制失败", "複製失敗"));
                    }
                    $permanentLink.data("resetTimer", setTimeout(() => {
                        if (currentAttempt === copyAttempt) {
                            $permanentLink.text(buttonText);
                        }
                    }, 2000));
                });
            });
        };
        injectButtons();
        window.libDiscussionUtil.onContentChange(injectButtons);
    }
});
