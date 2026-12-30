"use strict";
(() => {
    const page = mw.config.get("wgCanonicalSpecialPageName");
    // CheckUser 和 Investigate 都将所选目标带到 InvestigateBlock，再提交实际的封禁。
    const isBatchBlock = page === "InvestigateBlock";
    if (page !== "Block" && !isBatchBlock) {
        return;
    }

    const TARGET_SELECTOR = isBatchBlock ? 'textarea[name="wpTargets"], input[name="wpTargets"]' : '[name="wpTarget"]';
    const FORM_SELECTOR = `#mw-content-text form.mw-htmlform:has(${TARGET_SELECTOR})`;
    const VUE_SUBMIT_SELECTOR = "button.mw-block-submit";
    const IMPLICIT_SUBMIT_EXCLUDED = new Set(["button", "submit", "reset", "checkbox", "radio", "file", "image", "hidden"]);
    // 萌百的封禁操作由管理员执行，apihighlimits 允许 query+users 每次查询 500 个账号。
    const USER_LOOKUP_LIMIT = 500;

    const submissionStates = new WeakMap();
    const syncedAutoBlocks = new WeakSet();
    const initializedBatchOptions = new WeakMap();

    // Vue 可能替换表单，面板和提示均挂在表单之外。
    const layout = document.createElement("div");
    layout.className = "blockEnhance-layout";
    const panel = document.createElement("fieldset");
    panel.id = "mw-checkuser-cidrform";
    // 站点样式通过 checkuser-show 向非用户查核员隐藏 CIDR 面板。
    panel.className = "checkuser-show blockEnhance-cidr";
    panel.innerHTML = `
        <legend class="cdx-label">
            <span class="cdx-label__label__text">${wgULS("检查指定IP列表的共同区段", "檢查指定 IP 清單的共同區段")}</span>
        </legend>
        <div class="cdx-label">
            <label class="cdx-label__label" for="mw-checkuser-iplist">${wgULS("IP 列表", "IP 清單")}</label>
        </div>
        <div class="cdx-text-area">
            <textarea class="cdx-text-area__textarea" id="mw-checkuser-iplist" dir="ltr" rows="5" cols="50"></textarea>
        </div>
        <div class="cdx-label">
            <label class="cdx-label__label" for="mw-checkuser-cidr-res">${wgULS("通用CIDR", "通用 CIDR")}</label>
        </div>
        <div class="cdx-text-input">
            <input class="cdx-text-input__input" size="35" id="mw-checkuser-cidr-res" name="mw-checkuser-cidr-res" dir="ltr">
        </div>
        <div aria-live="polite">${wgULS("地址数量", "位址數量")}：<strong id="mw-checkuser-ipnote">?</strong></div>
    `;
    const ipList = panel.querySelector("textarea");
    const cidrResult = panel.querySelector("input");
    const ipNote = panel.querySelector("strong");
    const showResults = (size, cidr) => {
        cidrResult.value = cidr;
        ipNote.textContent = size;
    };

    const expandIPv6 = (address) => {
        const [head, tail] = address.split("::");
        const headGroups = head ? head.split(":") : [];
        if (tail === undefined) {
            return headGroups;
        }
        const tailGroups = tail ? tail.split(":") : [];
        const missing = Math.max(0, 8 - headGroups.length - tailGroups.length);
        return [...headGroups, ...Array(missing).fill("0"), ...tailGroups];
    };

    // MediaWiki 1.43 的 IPv6 校验只接受十六进制组，先转换合法的 IPv4 尾段。
    const normalizeIpToken = (token) => token.replace(/:((?:\d+\.){3}\d+)(?=\/|$)/, (suffix, ipv4) => {
        if (!mw.util.isIPv4Address(ipv4)) {
            return suffix;
        }
        const [a, b, c, d] = ipv4.split(".").map(Number);
        return `:${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
    });

    const parseIpToken = (input) => {
        const token = normalizeIpToken(input);
        const family = mw.util.isIPv4Address(token, true) ? 4 : mw.util.isIPv6Address(token, true) ? 6 : 0;
        if (!family) {
            return null;
        }
        const [address, mask] = token.split("/");
        const groups = family === 4 ? address.split(".") : expandIPv6(address);
        const radix = family === 4 ? 10 : 16;
        const groupBits = family === 4 ? 8 : 16;
        let bits = groups.map((group) => Number.parseInt(group, radix).toString(2).padStart(groupBits, "0")).join("");
        if (mask !== undefined) {
            bits = bits.slice(0, Number.parseInt(mask, 10));
        }
        return { family, bits };
    };

    const formatIpPrefix = (family, binPrefix) => {
        const totalBits = family === 4 ? 32 : 128;
        const groupBits = family === 4 ? 8 : 16;
        const radix = family === 4 ? 10 : 16;
        const sep = family === 4 ? "." : ":";
        const padded = binPrefix.padEnd(totalBits, "0");
        const groups = [];
        for (let offset = 0; offset < totalBits; offset += groupBits) {
            groups.push(Number.parseInt(padded.slice(offset, offset + groupBits), 2).toString(radix));
        }
        const prefix = groups.join(sep);
        return binPrefix.length === totalBits ? prefix : `${prefix}/${binPrefix.length}`;
    };

    const updateCIDRresult = () => {
        const raw = ipList.value.trim();
        if (!raw) {
            showResults("?", "");
            return;
        }
        let family = 0;
        let binPrefix = null;
        for (const token of raw.split(/[\s,;-]+/)) {
            const parsed = parseIpToken(token);
            if (!parsed) {
                continue;
            }
            if (family !== 0 && family !== parsed.family) {
                showResults("?", "");
                return;
            }
            family = parsed.family;
            if (binPrefix === null) {
                binPrefix = parsed.bits;
                continue;
            }
            const limit = Math.min(binPrefix.length, parsed.bits.length);
            let common = 0;
            while (common < limit && binPrefix[common] === parsed.bits[common]) {
                common++;
            }
            binPrefix = binPrefix.slice(0, common);
        }
        if (binPrefix === null) {
            showResults("?", "");
            return;
        }
        const totalBits = family === 4 ? 32 : 128;
        const overflowLimit = family === 4 ? 16 : 32;
        const ipCount = 2 ** (totalBits - binPrefix.length);
        const isOverflow = binPrefix.length < overflowLimit;
        showResults(`~${ipCount}${isOverflow ? " [OVERFLOW]" : ""}`, formatIpPrefix(family, binPrefix));
    };

    ipList.addEventListener("input", updateCIDRresult);

    const readTargets = (form) => form.querySelector(TARGET_SELECTOR)?.value ?? "";

    const getAccountTargets = (value) => {
        // UsersMultiselectWidget 将每个目标写成一行。
        const targets = new Set();
        for (const rawTarget of isBatchBlock ? value.split("\n") : [value]) {
            const target = rawTarget.trim();
            if (!target || mw.util.isIPAddress(normalizeIpToken(target), true)) {
                continue;
            }
            const title = mw.Title.newFromText(target, 2);
            if (title?.getNamespaceId() !== 2) {
                return null;
            }
            targets.add(title.getMainText());
        }
        return [...targets];
    };

    const loadPowerfulTargets = async (targets) => {
        const api = new mw.Api({ timeout: 5000 });
        const powerful = [];
        for (let i = 0; i < targets.length; i += USER_LOOKUP_LIMIT) {
            const batch = targets.slice(i, i + USER_LOOKUP_LIMIT);
            const result = await api.post({
                action: "query",
                assertuser: mw.config.get("wgUserName"),
                formatversion: 2,
                list: "users",
                ususers: batch.join("|"),
                usprop: "rights",
            });
            const users = new Map(result.query.users.map((user) => [user.name, user]));
            for (const name of batch) {
                const user = users.get(name);
                if (Array.isArray(user?.rights)) {
                    if (user.rights.includes("block") && user.rights.includes("unblockself")) {
                        powerful.push(name);
                    }
                } else if (!user?.missing) {
                    return null;
                }
            }
        }
        return powerful;
    };

    /**
     * 新建封禁时取消“自动封禁”勾选；编辑已有封禁时保持不动：
     * 旧版静态表单看 wpConfirm 是否为空，新版 Vue 表单没有该字段，改看服务端预置的 blockAlreadyBlocked。
     * 每个复选框节点只同步一次：Vue 挂载或重渲染替换出的新节点会再同步，用户手动改过的节点不再干预。
     */
    const syncAutoBlock = (form) => {
        const autoBlock = form.querySelector('input[type="checkbox"]:is(#mw-input-wpAutoBlock, [value="wpAutoBlock"])');
        if (!autoBlock || syncedAutoBlocks.has(autoBlock)) {
            return;
        }
        // 首次看到该节点就登记，不论是否勾选：未勾选的节点若不登记，用户手动勾选后会在下一次 DOM 变更时被取消
        syncedAutoBlocks.add(autoBlock);
        if (!autoBlock.checked) {
            return;
        }
        const confirmInput = form.querySelector("[name=\"wpConfirm\"]");
        if (confirmInput && confirmInput.value !== "") {
            return;
        }
        if (mw.config.get("blockAlreadyBlocked")) {
            return;
        }
        autoBlock.checked = false;
        autoBlock.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const syncBatchOptions = (form) => {
        // 服务端重新显示确认或错误时，保留刚提交的选项。
        if (form.querySelector('.mw-htmlform-ooui-header-errors, .oo-ui-fieldLayout-messages .oo-ui-flaggedElement-error, input[name="wpConfirm"]:not([type="hidden"]), input[type="hidden"][name="wpConfirm"]:not([value=""])')) {
            return;
        }
        const initialized = initializedBatchOptions.get(form) ?? new Map();
        initializedBatchOptions.set(form, initialized);
        for (const name of ["wpDisableEmail", "wpDisableUTEdit", "wpReblock"]) {
            const checkbox = form.querySelector(`input[type="checkbox"][name="${name}"]:not(:disabled)`);
            const previous = initialized.get(name);
            if (!checkbox || previous === checkbox) {
                continue;
            }
            // 同一个选项换了节点时，沿用旧控件的状态，包括用户手动取消的选择。
            const checked = previous?.checked ?? true;
            initialized.set(name, checkbox);
            if (checkbox.checked !== checked) {
                checkbox.checked = checked;
                checkbox.dispatchEvent(new Event("change", { bubbles: true }));
            }
        }
    };

    const statusNote = document.createElement("div");
    statusNote.setAttribute("role", "status");
    statusNote.className = "blockEnhance-loading";
    statusNote.innerHTML = `
        <span>${wgULS("正在核查封禁目标的权限……", "正在查核封鎖目標的權限……")}</span>
        <div class="cdx-progress-bar cdx-progress-bar--inline" aria-hidden="true">
            <div class="cdx-progress-bar__bar"></div>
        </div>
    `;

    const syncLookupStatus = (form = document.querySelector(FORM_SELECTOR)) => {
        if (submissionStates.get(form) !== "checking") {
            statusNote.remove();
        } else if (layout.nextElementSibling !== statusNote) {
            layout.after(statusNote);
        }
    };

    const requestConfirm = (targets) => {
        const message = targets === null
            ? wgULS("无法核查本次封禁目标是否持有“封禁”和“自我解封”权限。您是否要继续提交这次封禁？", "無法查核本次封鎖目標是否持有「封鎖」和「自我解封」權限。您是否要繼續提交這次封鎖？")
            : `您要${wgULS("封禁的用户", "封鎖的使用者", null, null, "封鎖的用戶")}【${targets.join("】、【")}】${wgULS("持有“封禁”和“自我解封”权限，您的封禁很可能无效且有可能违反封禁方针，您是否要继续？", "持有「封鎖」和「自我解封」權限，您的封鎖很可能無效且有可能違反封鎖方針，您是否要繼續？")}`;
        return oouiDialog.confirm(message, { title: wgULS("封禁辅助工具", "封鎖輔助工具") });
    };

    const guardSubmission = async (event, form, replay) => {
        const state = submissionStates.get(form);
        if (event.defaultPrevented || state === "replaying") {
            return;
        }
        if (state) {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        const value = readTargets(form);
        const accounts = getAccountTargets(value);
        if (accounts?.length === 0) {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        submissionStates.set(form, "checking");
        syncLookupStatus();
        const targetsUnchanged = () => form.isConnected && form.matches(FORM_SELECTOR) && value === readTargets(form);
        try {
            let powerful = null;
            if (accounts) {
                try {
                    powerful = await loadPowerfulTargets(accounts);
                } catch (error) {
                    console.error(error);
                }
            }
            if (!targetsUnchanged()) {
                return;
            }
            submissionStates.set(form, "confirming");
            syncLookupStatus();
            if ((powerful?.length === 0 || await requestConfirm(powerful)) && targetsUnchanged()) {
                submissionStates.set(form, "replaying");
                replay();
            }
        } catch (error) {
            console.error(error);
        } finally {
            submissionStates.delete(form);
            syncLookupStatus();
        }
    };

    const bindSubmitGuard = () => {
        document.addEventListener("submit", (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || !form.matches(FORM_SELECTOR)) {
                return;
            }
            const submitter = event.submitter;
            guardSubmission(event, form, () => {
                if (!submitter || submitter.form === form && !submitter.matches(":disabled")) {
                    form.requestSubmit(submitter ?? undefined);
                }
            });
        }, true);
        // 批量封禁使用原生 submit，标签组件自行处理回车选择目标。
        if (isBatchBlock) {
            return;
        }
        document.addEventListener("click", (event) => {
            const button = event.target instanceof Element ? event.target.closest(VUE_SUBMIT_SELECTOR) : null;
            const form = button?.form;
            if (form?.matches(FORM_SELECTOR)) {
                if (event.defaultPrevented) {
                    event.stopPropagation();
                    return;
                }
                guardSubmission(event, form, () => {
                    if (button.isConnected && button.form === form && !button.matches(":disabled")) {
                        button.click();
                    }
                });
            }
        }, true);
        const getControlForm = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el instanceof HTMLButtonElement ? el.form : null;
        // Vue 会直接提交表单内冒泡的 Enter，即使事件的默认行为已经取消。
        document.addEventListener("keypress", (event) => {
            if (event.key !== "Enter" || !(event.target instanceof Element)) {
                return;
            }
            const target = event.target;
            const form = target.closest(FORM_SELECTOR);
            if (!form) {
                return;
            }
            const section = target.closest(".mw-block__block-form");
            const openCombobox = target.closest('[role="combobox"][aria-expanded="true"]');
            if (
                !event.isComposing && target instanceof HTMLInputElement
                && (target.type === "checkbox" || target.type === "radio" || openCombobox)
                && (section || form.querySelector(VUE_SUBMIT_SELECTOR))
            ) {
                // 这些输入框上的回车也可能隐式点击提交按钮，如 Chromium 中的复选框。
                event.preventDefault();
            }
            if (!section) {
                return;
            }
            const targetForm = getControlForm(target);
            if (
                event.defaultPrevented
                || event.isComposing
                || targetForm !== form
                || target instanceof HTMLTextAreaElement
                || target instanceof HTMLSelectElement
                || target instanceof HTMLButtonElement
                || target instanceof HTMLInputElement && IMPLICIT_SUBMIT_EXCLUDED.has(target.type)
                || openCombobox
            ) {
                // 保留目标控件自身及换行/选词等默认操作，仅阻止事件继续冒泡到 Vue 提交区。
                const stopTarget = openCombobox && section.contains(openCombobox) && openCombobox !== section ? openCombobox : target;
                if (stopTarget === section) {
                    event.stopPropagation();
                } else {
                    const stopAtTarget = (/** @type {Event} */ currentEvent) => {
                        if (currentEvent === event) {
                            currentEvent.stopPropagation();
                        }
                    };
                    stopTarget.addEventListener("keypress", stopAtTarget);
                    // 真实按键在监听器之间也可能运行微任务，等本次事件传播结束再清理。
                    setTimeout(() => stopTarget.removeEventListener("keypress", stopAtTarget), 0);
                }
                return;
            }
            guardSubmission(event, form, () => {
                if (getControlForm(target) === form && target.closest(".mw-block__block-form") === section && !target.matches(":disabled")) {
                    target.dispatchEvent(new KeyboardEvent(event.type, event));
                }
            });
        }, true);
    };

    const syncForm = () => {
        const form = document.querySelector(FORM_SELECTOR);
        if (!form) {
            panel.remove();
            syncLookupStatus(form);
            if (!layout.firstElementChild) {
                layout.remove();
            }
            return;
        }
        const content = form.closest("#mw-content-text");
        const wrapper = form.closest(".mw-htmlform-ooui-wrapper, [data-v-app]");
        // 优先整体移动 OOUI 包装或 Vue 挂载根，避免拆开 Vue 内部节点导致 insertBefore 失配。
        const formRoot = wrapper && content && wrapper !== content && content.contains(wrapper) && !wrapper.contains(layout) ? wrapper : form;
        if (formRoot.parentElement !== layout) {
            const focused = document.activeElement;
            // 整个内容区替换后，复用布局时不能把旧表单带回页面。
            layout.replaceWith(...Array.from(layout.children).filter((child) => child !== panel));
            layout.replaceChildren(panel);
            formRoot.before(layout);
            layout.prepend(formRoot);
            if (focused instanceof HTMLElement && layout.contains(focused) && document.activeElement !== focused) {
                focused.focus({ preventScroll: true });
            }
        }
        if (panel.parentElement !== layout) {
            layout.append(panel);
        }
        if (isBatchBlock) {
            syncBatchOptions(form);
        } else {
            syncAutoBlock(form);
        }

        syncLookupStatus(form);
    };

    bindSubmitGuard();
    // 内容区可能整体替换，观察器挂在生命周期更长的文档根节点上。
    new MutationObserver(syncForm).observe(document.documentElement, {
        childList: true,
        subtree: true,
    });
    syncForm();
})();
