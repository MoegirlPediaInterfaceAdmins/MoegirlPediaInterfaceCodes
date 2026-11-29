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

    const updateCIDRresult = () => {
        const ips = ipList.value.trim().split(/[\s,;-]+/);
        let binPrefix = 0/*  as any */, prefixCidr = 0/*  as any */, prefix = "", foundV4 = false, foundV6 = false, ipCount, blocs, isOverflow;
        for (const addy of ips) {
            const ipV4 = mw.util.isIPv4Address(addy, true);
            const ipV6 = mw.util.isIPv6Address(addy, true);
            const [address, cidr] = addy.split("/");
            let bin = "";
            let x, z, start, end, bloc, binBlock;
            if (ipV4) {
                foundV4 = !0;
                if (foundV6) {
                    prefix = "";
                    break;
                }
                blocs = address.split(".");
                for (x = 0; x < blocs.length; x++) {
                    bloc = parseInt(blocs[x], 10);
                    binBlock = bloc.toString(2);
                    while (binBlock.length < 8) {
                        binBlock = `0${binBlock}`;
                    }
                    bin += binBlock;
                }
                prefix = "";
                if (cidr) {
                    bin = bin.substring(0, cidr);
                }
                if (binPrefix === 0) {
                    binPrefix = bin;
                } else {
                    for (x = 0; x < binPrefix.length; x++) {
                        if (bin[x] === undefined || binPrefix[x] !== bin[x]) {
                            binPrefix = binPrefix.substring(0, x);
                            break;
                        }
                    }
                }
                prefixCidr = binPrefix.length;
                if (prefixCidr < 16) {
                    isOverflow = true;
                }
                for (z = 0; z <= 3; z++) {
                    bloc = 0;
                    start = z * 8;
                    end = start + 7;
                    for (x = start; x <= end; x++) {
                        if (binPrefix[x] === undefined) {
                            break;
                        }
                        bloc += parseInt(binPrefix[x], 10) * 2 ** (end - x);
                    }
                    prefix += z === 3 ? bloc : `${bloc}.`;
                }
                ipCount = 2 ** (32 - prefixCidr);
                if (prefixCidr === 32) {
                    prefixCidr = !1;
                }
            } else if (ipV6) {
                foundV6 = !0;
                if (foundV4) {
                    prefix = "";
                    break;
                }
                let ip = address;
                const abbrevs = ip.match(/::/g);
                if (abbrevs?.length > 0) {
                    const colons = ip.match(/:/g);
                    let needed = 7 - (colons.length - 2);
                    let insert = "";
                    while (needed > 1) {
                        insert += ":0";
                        needed--;
                    }
                    ip = ip.replace("::", `${insert}:`);
                    if (ip[0] === ":") {
                        ip = `0${ip}`;
                    }
                }
                blocs = ip.split(":");
                for (x = 0; x <= 7; x++) {
                    bloc = blocs[x] || "0";
                    const intBlock = parseInt(bloc, 16);
                    binBlock = intBlock.toString(2);
                    while (binBlock.length < 16) {
                        binBlock = `0${binBlock}`;
                    }
                    bin += binBlock;
                }
                prefix = "";
                if (cidr) {
                    bin = bin.substring(0, cidr);
                }
                if (binPrefix === 0) {
                    binPrefix = bin;
                } else {
                    for (x = 0; x < binPrefix.length; x++) {
                        if (bin[x] === undefined || binPrefix[x] !== bin[x]) {
                            binPrefix = binPrefix.substring(0, x);
                            break;
                        }
                    }
                }
                prefixCidr = binPrefix.length;
                if (prefixCidr < 32) {
                    isOverflow = true;
                }
                for (z = 0; z <= 7; z++) {
                    bloc = 0;
                    start = z * 16;
                    end = start + 15;
                    for (x = start; x <= end; x++) {
                        if (binPrefix[x] === undefined) {
                            break;
                        }
                        bloc += parseInt(binPrefix[x], 10) * 2 ** (end - x);
                    }
                    bloc = bloc.toString(16);
                    prefix += z === 7 ? bloc : `${bloc}:`;
                }
                ipCount = 2 ** (128 - prefixCidr);
                if (prefixCidr === 128) {
                    prefixCidr = !1;
                }
            }
        }
        if (prefix !== "") {
            let full = prefix;
            if (prefixCidr !== false) {
                full += `/${prefixCidr}`;
            }
            showResults(`~${ipCount}${isOverflow ? " [OVERFLOW]" : ""}`, full);
        } else {
            showResults("?", "");
        }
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
        if (form.querySelector('.mw-htmlform-ooui-header-errors, input[type="checkbox"][name="wpConfirm"]')) {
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
                guardSubmission(event, form, () => {
                    if (button.form === form) {
                        button.click();
                    }
                });
            }
        }, true);
        // 较新的 Vue 表单直接处理内部的 Enter，原生隐式提交则由 submit 或 click 监听处理。
        document.addEventListener("keypress", (event) => {
            const target = event.target;
            if (event.key !== "Enter" || !(target instanceof Element) || !target.closest(".mw-block__block-form")) {
                return;
            }
            const form = target.form;
            if (!form?.matches(FORM_SELECTOR)) {
                return;
            }
            if (event.isComposing) {
                event.stopPropagation();
                return;
            }
            guardSubmission(event, form, () => {
                if (target.form === form) {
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
        const formRoot = form.closest(".mw-htmlform-ooui-wrapper") ?? form;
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
    new MutationObserver(syncForm).observe(document.documentElement, {
        childList: true,
        subtree: true,
    });
    syncForm();
})();
