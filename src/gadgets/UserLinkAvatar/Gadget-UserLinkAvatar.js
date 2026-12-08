/**
 * TODO: 悬浮大头像功能暂时还没做，暂未提供大头像的链接
 */

"use strict";
(() => {
    const DEFAULT_AVATAR = "https://storage.moegirl.org.cn/moegirl/moehime.jpg";
    /**
     * @param {HTMLElement} el
     */
    const checkIfAvatarLoaded = (el) => typeof el.dataset.userAvatarLoaded !== "undefined";

    /**
     * @param {HTMLAnchorElement} target
     */
    const getUserName = (target) => {
        try {
            const url = new URL(target.href, location.origin);
            const pathname = decodeURIComponent(url.pathname);
            const title = url.searchParams.get("title");
            if (/^\/User:[^/=%]+/.test(pathname)) {
                return pathname.match(/^\/User:([^/=%]+)/)[1].replace(/_/g, " ");
            } else if (/^User:[^/=%]+/.test(title)) {
                return title.match(/^User:([^/=%]+)/)[1].replace(/_/g, " ");
            }
            return "";
        } catch {
            // 畸形链接不能中断同一帧的剩余头像。
            return "";
        }
    };

    /**
     * @param {HTMLAnchorElement} target
     */
    const attachAvatarToUserLink = (target) => {
        if (checkIfAvatarLoaded(target)) {
            return;
        }
        const userName = getUserName(target);
        const avatar = target.dataset.userAvatar;

        const avatarLink = document.createElement("a");
        const img = document.createElement("img");

        img.loading = "lazy";
        img.src = avatar;
        img.alt = `${userName}的头像`;
        img.classList.add("userlink-avatar-small");
        img.addEventListener("error", () => {
            if (img.src !== DEFAULT_AVATAR) {
                img.src = DEFAULT_AVATAR;
            } else {
                avatarLink.remove();
            }
        });

        avatarLink.classList.add("userlink-avatar");
        avatarLink.href = `/Special:ViewAvatar?user=${userName}`;
        avatarLink.target = "_blank";
        avatarLink.title = "查看头像";
        avatarLink.appendChild(img);
        avatarLink.addEventListener("click", (e) => {
            e.stopPropagation();
        });

        target.insertAdjacentElement("beforebegin", avatarLink);
        target.dataset.userAvatarLoaded = "1";

        return avatarLink;
    };
    // 给长列表留出绘制时间；视口附近的头像优先，其余在后续帧继续处理。
    const BATCH_SIZE = 24;
    const MAX_INSPECTIONS = BATCH_SIZE * 4;
    const PENDING_CLASS = "userlink-avatar-pending";
    const USER_LINK = ".mw-userlink[data-user-avatar]:not([data-user-avatar-loaded])";
    /** @type {Set<HTMLAnchorElement>} */
    const queued = new Set();
    /** @type {Set<HTMLAnchorElement>} */
    const nearby = new Set();
    let frameScheduled = false;
    const observer = typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => {
            for (const { target, isIntersecting } of entries) {
                if (target instanceof HTMLAnchorElement && queued.has(target)) {
                    if (isIntersecting) {
                        nearby.add(target);
                    } else {
                        nearby.delete(target);
                    }
                }
            }
        }, { rootMargin: "200px 0px" })
        : null;

    const flush = () => {
        let remaining = BATCH_SIZE;
        // 脱离页面的节点不消耗插入额度，但每帧清理量仍须有限。
        let remainingInspections = MAX_INSPECTIONS;
        for (const batch of [nearby, queued]) {
            for (const target of batch) {
                if (!remaining || !remainingInspections) {
                    break;
                }
                --remainingInspections;
                queued.delete(target);
                nearby.delete(target);
                if (observer) {
                    observer.unobserve(target);
                }
                target.classList.remove(PENDING_CLASS);
                if (target.isConnected && attachAvatarToUserLink(target)) {
                    --remaining;
                }
            }
        }
        if (queued.size) {
            window.requestAnimationFrame(flush);
        } else {
            frameScheduled = false;
        }
    };

    /**
     * @param {JQuery<HTMLElement>} $content
     */
    const parser = ($content) => {
        const links = $content.find(USER_LINK).addBack(USER_LINK).get()
            .filter((el) => el instanceof HTMLAnchorElement)
            .filter((link) => !queued.has(link));
        if (!queued.size && links.length <= BATCH_SIZE) {
            links.forEach(attachAvatarToUserLink);
            return;
        }
        for (const link of links) {
            link.classList.add(PENDING_CLASS);
            queued.add(link);
            if (observer) {
                observer.observe(link);
            }
        }
        if (!frameScheduled) {
            frameScheduled = true;
            window.requestAnimationFrame(flush);
        }
    };
    parser($(".mw-parser-output"));
    mw.hook("wikipage.content").add(parser);
})();
