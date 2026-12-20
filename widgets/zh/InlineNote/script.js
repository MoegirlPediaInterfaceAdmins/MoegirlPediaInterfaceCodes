"use strict";
(window.RLQ ||= []).push([["jquery", "oojs-ui-core"], () => {
    const states = new WeakMap();
    const makePopup = ($target, $content) => {
        // 保存原位置，导航弹窗需按移动前的上下文处理注解中的链接。
        $content.each((_, root) => {
            const ancestors = [];
            for (let parent = root.parentElement; parent; parent = parent.parentElement) {
                ancestors.push(parent);
            }
            $(root).attr("data-moe-annotation-popup-content", "").data("annotationTooltipOrigin", {
                ancestors,
                noPopups: !!root.closest(".nopopups"),
                inToc: !!root.closest("#toc"),
            });
        });
        mw.hook("moegirl.annotation.beforeMove").fire($content);

        const $marker = $("<span>").addClass("moe-inline-note-marker").appendTo(document.body);
        const popup = new OO.ui.PopupWidget({
            $content,
            padded: true,
            autoFlip: false,
            $floatableContainer: $marker,
            align: "center",
        });
        popup.$element.addClass("moe-inline-note-popup").appendTo(document.body);

        let hideTimer;
        const cancelHide = () => clearTimeout(hideTimer);
        const scheduleHide = () => {
            cancelHide();
            // 给鼠标在注解与浮层之间移动留出时间。
            hideTimer = setTimeout(() => {
                if (!popup.$element.is(":hover") && !$target.is(":hover")) {
                    popup.toggle(false);
                }
            }, 500);
        };
        popup.$element.on("mouseenter", cancelHide).on("mouseleave", scheduleHide);

        return { popup, $marker, cancelHide, scheduleHide };
    };

    $(document).on("mouseenter mousemove mouseleave", ".moe-inline-note", (event) => {
        const target = event.currentTarget;
        let state = states.get(target);
        if (event.type === "mouseleave") {
            state?.scheduleHide();
            return;
        }

        // 跨行的触发文字以鼠标所在行片段为锚点，不用整个元素的包围盒。
        const rects = Array.from(target.getClientRects());
        if (!rects.length) {
            state?.popup.toggle(false);
            return;
        }

        if (!state) {
            const $target = $(target);
            const $content = $target.children(".moe-inline-note-content");
            if (!$content.length) {
                return;
            }
            state = makePopup($target, $content);
            states.set(target, state);
        }
        const { popup, $marker, cancelHide } = state;
        cancelHide();

        const rect = rects.find((row) => event.clientY >= row.top && event.clientY < row.bottom) || rects[0];
        $marker.css({
            left: rect.left + rect.width / 2 + window.scrollX,
            top: rect.top + window.scrollY,
            height: rect.height,
        });
        popup.toggle(true);
        popup.updateDimensions();
    });
}]);
