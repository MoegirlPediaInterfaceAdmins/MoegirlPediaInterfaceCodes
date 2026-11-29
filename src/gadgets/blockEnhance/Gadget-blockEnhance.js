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
    const SUBMIT_SELECTOR = `${VUE_SUBMIT_SELECTOR}, button.mw-htmlform-submit, .mw-htmlform-submit [type="submit"]`;
    const IMPLICIT_SUBMIT_EXCLUDED = new Set(["button", "submit", "reset", "checkbox", "radio", "file", "image", "hidden"]);

    const powerfulUsers = new Set();
    let listState = "idle";
    let loadingButton = null;
    const submissionStates = new WeakMap();
    const syncedAutoBlocks = new WeakSet();
    const initializedBatchOptions = new WeakMap();

    // Vue 可能替换表单，面板和提示均挂在表单之外。
    const layout = document.createElement("div");
    layout.className = "blockEnhance-layout";
    const panel = document.createElement("fieldset");
    panel.id = "mw-checkuser-cidrform";
    panel.className = "checkuser-show blockEnhance-cidr";
    panel.innerHTML = "<legend>检查指定IP列表的共同区段</legend><textarea id=\"mw-checkuser-iplist\" dir=\"ltr\" rows=\"5\" cols=\"50\"></textarea><br>通用CIDR：&nbsp;<input size=\"35\" id=\"mw-checkuser-cidr-res\" name=\"mw-checkuser-cidr-res\">&nbsp;<strong id=\"mw-checkuser-ipnote\">?</strong>";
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

    const parseIpToken = (token) => {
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

    const getPowerfulTargets = (value) => {
        // UsersMultiselectWidget 将每个目标写成一行。
        const targets = new Set();
        for (const rawTarget of isBatchBlock ? value.split("\n") : [value]) {
            const title = mw.Title.newFromText(rawTarget.trim(), 2);
            if (title?.getNamespaceId() === 2 && powerfulUsers.has(title.getMainText())) {
                targets.add(title.getMainText());
            }
        }
        return [...targets];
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
        const initialized = initializedBatchOptions.get(form) ?? new Set();
        initializedBatchOptions.set(form, initialized);
        for (const name of ["wpDisableEmail", "wpDisableUTEdit", "wpReblock"]) {
            const checkbox = form.querySelector(`input[type="checkbox"][name="${name}"]:not(:disabled)`);
            if (!checkbox || initialized.has(name)) {
                continue;
            }
            initialized.add(name);
            if (!checkbox.checked) {
                checkbox.checked = true;
                checkbox.dispatchEvent(new Event("change", { bubbles: true }));
            }
        }
    };

    const requestConfirm = (targets) => oouiDialog.confirm(`您要${wgULS("封禁的用户", "封鎖的使用者", null, null, "封鎖的用戶")}【${targets.join("】、【")}】${wgULS("持有“封禁”和“自我解封”权限，您的封禁很可能无效且有可能违反封禁方针，您是否要继续？", "持有「封鎖」和「自我解封」權限，您的封鎖很可能無效且有可能違反封鎖方針，您是否要繼續？")}`, {
        title: wgULS("封禁辅助工具", "封鎖輔助工具"),
    });

    const guardSubmission = async (event, form, replay) => {
        const state = submissionStates.get(form);
        if (event.defaultPrevented || state === "replaying") {
            return;
        }
        if (listState === "idle" || listState === "loading" || state === "confirming") {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        const value = readTargets(form);
        const targets = getPowerfulTargets(value);
        if (targets.length === 0) {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        submissionStates.set(form, "confirming");
        try {
            if (await requestConfirm(targets) && form.isConnected && form.matches(FORM_SELECTOR) && value === readTargets(form)) {
                submissionStates.set(form, "replaying");
                replay();
            }
        } catch (error) {
            console.error(error);
        } finally {
            submissionStates.delete(form);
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

    const statusNote = document.createElement("p");
    statusNote.setAttribute("role", "status");
    const statusMessages = {
        loading: wgULS("正在加载中……", "正在載入中……"),
        failed: `${wgULS("无法获取持有“封禁”和“自我解封”权限的用户列表，请谨慎操作", "無法取得持有「封鎖」和「自我解封」權限的使用者列表，請謹慎操作", null, null, "無法取得持有「封鎖」和「自我解封」權限的用戶列表，請謹慎操作")}。`,
    };

    const loadPowerfulUsers = async (onSettled) => {
        listState = "loading";
        try {
            const api = new mw.Api({ timeout: 5000 });
            const params = {
                action: "query",
                assertuser: mw.config.get("wgUserName"),
                list: "allusers",
                aurights: "block|unblockself",
                aulimit: "max",
                auprop: "rights",
            };
            let continuation;
            do {
                const result = await api.post({ ...params, ...continuation });
                for (const { name, rights } of result.query.allusers) {
                    if (rights.includes("block") && rights.includes("unblockself")) {
                        powerfulUsers.add(name);
                    }
                }
                continuation = result.continue;
            } while (continuation);
            listState = "loaded";
        } catch (error) {
            console.error(error);
            listState = "failed";
        } finally {
            onSettled();
        }
    };

    const syncForm = () => {
        const form = document.querySelector(FORM_SELECTOR);
        if (form && listState === "idle") {
            loadPowerfulUsers(syncForm);
        }

        const button = listState === "loading" ? form?.querySelector(SUBMIT_SELECTOR) ?? null : null;
        if (button !== loadingButton) {
            if (loadingButton) {
                loadingButton.disabled = false;
            }
            // 只恢复由小工具禁用的按钮。
            loadingButton = button && !button.disabled ? button : null;
            if (loadingButton) {
                loadingButton.disabled = true;
            }
        }

        if (!form) {
            panel.remove();
            statusNote.remove();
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

        const message = statusMessages[listState];
        if (!message) {
            statusNote.remove();
            return;
        }
        if (statusNote.textContent !== message) {
            statusNote.textContent = message;
            statusNote.className = listState === "failed" ? "error" : "blockEnhance-loading";
        }
        if (layout.nextElementSibling !== statusNote) {
            layout.after(statusNote);
        }
    };

    bindSubmitGuard();
    // 内容区可能整体替换，观察器挂在生命周期更长的文档根节点上。
    new MutationObserver(syncForm).observe(document.documentElement, {
        childList: true,
        subtree: true,
    });
    syncForm();
})();
