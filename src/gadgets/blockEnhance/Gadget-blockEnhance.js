"use strict";
(() => {
    if (mw.config.get("wgCanonicalSpecialPageName") !== "Block") {
        return;
    }

    const PANEL_ID = "mw-checkuser-cidrform";
    const FORM_SELECTOR = "#mw-content-text form.mw-htmlform";
    const AUTO_BLOCK_SELECTOR = '#mw-input-wpAutoBlock, input[value="wpAutoBlock"]';
    const SUBMIT_SELECTOR = ".mw-block-submit, button.mw-htmlform-submit";
    const TARGET_SELECTOR = '[name="wpTarget"]';
    const IMPLICIT_SUBMIT_EXCLUDED = ["checkbox", "radio", "button", "submit", "reset", "file", "image", "hidden"];

    let panel = null;
    let powerfulUserList = [];
    let powerfulUserListLoaded = false;
    let listRequestPending = true;
    let bypassWarning = false;
    let stopLoadingNote = null;
    const pendingConfirms = new WeakSet();
    const syncedAutoBlocks = new WeakSet();

    /** 表单出现后再继续：`$.ready` 只表示文档解析完成，而封禁表单由模块在之后注入，两者不同步。 */
    const waitForForm = () => new Promise((resolve) => {
        const found = document.querySelector(FORM_SELECTOR);
        if (found) {
            resolve(found);
            return;
        }
        // 表单出现得再晚也要继续等；页面卸载时观察器随文档一起回收，无需显式清理
        // （pagehide 断开反而会让页面从往返缓存恢复后失去监听）
        const observer = new MutationObserver(() => {
            const form = document.querySelector(FORM_SELECTOR);
            if (form) {
                observer.disconnect();
                resolve(form);
            }
        });
        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
        });
    });

    const debounce = (fn, delay) => {
        let timer = 0;
        return (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn(...args), delay);
        };
    };

    const showResults = (size, cidr) => {
        $("#mw-checkuser-cidr-res").val(cidr);
        $("#mw-checkuser-ipnote").text(size);
    };

    const updateCIDRresult = () => {
        const iplist = document.getElementById("mw-checkuser-iplist");
        if (!iplist) {
            return;
        }
        const text = iplist.value;
        let ips;
        if (text.indexOf("\n") !== -1) {
            ips = text.split("\n");
        } else if (text.indexOf("\t") !== -1) {
            ips = text.split("\t");
        } else if (text.indexOf(",") !== -1) {
            ips = text.split(",");
        } else if (text.indexOf(" - ") !== -1) {
            ips = text.split(" - ");
        } else if (text.indexOf("-") !== -1) {
            ips = text.split("-");
        } else if (text.indexOf(" ") !== -1) {
            ips = text.split(" ");
        } else {
            ips = text.split(";");
        }
        let binPrefix = 0/*  as any */, prefixCidr = 0/*  as any */, prefix = "", foundV4 = false, foundV6 = false, ipCount, blocs, isOverflow;
        for (let i = 0; i < ips.length; i++) {
            const addy = ips[i].replace(/^\s*|\s*$/, "");
            const ipV4 = mw.util.isIPv4Address(addy, true);
            const ipV6 = mw.util.isIPv6Address(addy, true);
            const ipCidr = addy.match(/^(.*)(?:\/(\d+))?$/);
            let bin = "";
            let x, z, start, end, ip, cidr, bloc, binBlock;
            if (ipV4) {
                foundV4 = !0;
                if (foundV6) {
                    prefix = "";
                    break;
                }
                ip = ipCidr[1];
                cidr = ipCidr[2] || null;
                blocs = ip.split(".");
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
                ip = ipCidr[1];
                cidr = ipCidr[2] || null;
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

    /**
     * CIDR 面板放在表单之外：表单内部由 Vue 管理，插入的节点会被覆盖；
     * 沿用 checkuser-show：该面板与原实现一致，只对用户查核员显示（非查核员被站点样式隐藏）。
     */
    const mountCIDRPanel = (form) => {
        if (panel?.isConnected && panel.nextElementSibling === form) {
            return;
        }
        panel = document.getElementById(PANEL_ID);
        if (!panel) {
            panel = document.createElement("fieldset");
            panel.id = PANEL_ID;
            // 沿用 checkuser-show：该面板只对用户查核员显示，与站点既有权限标记一致
            panel.className = "checkuser-show blockEnhance-cidr";
            panel.style.cssText = "display:block;float:right;clear:both;margin:0 0 1em 1em;";
            panel.innerHTML = "<legend>检查指定IP列表的共同区段</legend><textarea id=\"mw-checkuser-iplist\" dir=\"ltr\" rows=\"5\" cols=\"50\"></textarea><br>通用CIDR：&nbsp;<input size=\"35\" id=\"mw-checkuser-cidr-res\" name=\"mw-checkuser-cidr-res\">&nbsp;<strong id=\"mw-checkuser-ipnote\">?</strong>";
        }
        form.before(panel);
        panel.style.display = "block";
        $("#mw-checkuser-iplist").off(".blockEnhance").on("keyup.blockEnhance click.blockEnhance input.blockEnhance", updateCIDRresult);
        updateCIDRresult();
    };

    const getTargetValue = (form) => {
        const input = form.querySelector(TARGET_SELECTOR);
        return input?.value ?? "";
    };

    const isPowerful = (name) => !!name && powerfulUserList.includes(name);

    /**
     * 新建封禁时取消“自动封禁”勾选；编辑已有封禁时保持不动：
     * 旧版静态表单看 wpConfirm 是否为空，新版 Vue 表单没有该字段，改看服务端预置的 blockAlreadyBlocked。
     * 每个复选框节点只同步一次：Vue 挂载或重渲染替换出的新节点会再同步，用户手动改过的节点不再干预。
     */
    const syncAutoBlock = (form) => {
        const autoBlock = form.querySelector(AUTO_BLOCK_SELECTOR);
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

    const requestConfirm = (form) => oouiDialog.confirm(`您要${wgULS("封禁的用户", "封鎖的使用者", null, null, "封鎖的用戶")}【${getTargetValue(form)}】${wgULS("持有“封禁”和“自我解封”权限，您的封禁很可能无效且有可能违反封禁方针，您是否要继续？", "持有「封鎖」和「自我解封」權限，您的封鎖很可能無效且有可能違反封鎖方針，您是否要繼續？")}`, {
        title: wgULS("封禁辅助工具", "封鎖輔助工具"),
    });

    /** 名单请求进行中时与原实现一致：拦截并吞掉提交。 */
    const shouldBlockWhileLoading = () => !bypassWarning && listRequestPending;

    /** 名单已就绪且目标在高权限名单中时返回 true。 */
    const shouldIntercept = (form) => !bypassWarning && powerfulUserListLoaded && isPowerful(getTargetValue(form));

    const handleIntercept = async (form, replay) => {
        if (pendingConfirms.has(form)) {
            return;
        }
        pendingConfirms.add(form);
        try {
            if (!await requestConfirm(form)) {
                return;
            }
            bypassWarning = true;
            try {
                replay();
            } finally {
                setTimeout(() => {
                    bypassWarning = false;
                }, 0);
            }
        } finally {
            pendingConfirms.delete(form);
        }
    };

    /** 两条提交路径都要拦：Vue 形态由按钮 click 触发，静态形态由 form submit 触发，更高版本的表单还可能由回车触发。 */
    const bindSubmitGuard = () => {
        document.addEventListener("submit", (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || !form.matches(FORM_SELECTOR)) {
                return;
            }
            if (shouldBlockWhileLoading()) {
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            if (!shouldIntercept(form)) {
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            handleIntercept(form, () => {
                if (typeof form.requestSubmit === "function") {
                    // 重放时带上原提交按钮，保持 name/value 随表单提交
                    form.requestSubmit(event.submitter ?? undefined);
                } else {
                    form.submit();
                }
            });
        }, true);
        document.addEventListener("click", (event) => {
            const button = event.target instanceof Element ? event.target.closest(SUBMIT_SELECTOR) : null;
            const form = button?.closest("form");
            if (!form || !form.matches(FORM_SELECTOR)) {
                return;
            }
            if (shouldBlockWhileLoading()) {
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            if (!shouldIntercept(form)) {
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            handleIntercept(form, () => button.click());
        }, true);
        // 更高版本的封禁表单在 form 上监听 keypress，回车直接提交，既不产生 click 也不产生 submit。
        // 捕获阶段先于 Vue 的监听执行，两条拦截路径在这里对齐。
        // 浏览器只对文本类输入框上的回车做隐式提交；按钮、链接、复选框上的回车激活对应控件，
        // 不提交表单，不应拦截，否则目标命中名单时这些回车会直接提交封禁。
        document.addEventListener("keypress", (event) => {
            if (event.key !== "Enter") {
                return;
            }
            const target = event.target;
            if (!(target instanceof HTMLInputElement) || IMPLICIT_SUBMIT_EXCLUDED.includes(target.type)) {
                return;
            }
            const form = target.closest(FORM_SELECTOR);
            if (!form) {
                return;
            }
            if (shouldBlockWhileLoading()) {
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            if (!shouldIntercept(form)) {
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            const button = form.querySelector(SUBMIT_SELECTOR);
            if (button) {
                handleIntercept(form, () => button.click());
            }
        }, true);
    };

    const setLoadingState = (form) => {
        const button = form.querySelector(SUBMIT_SELECTOR);
        if (!button || button.dataset.blockEnhanceLoading === "1") {
            return null;
        }
        button.dataset.blockEnhanceLoading = "1";
        button.disabled = true;
        const note = document.createElement("span");
        note.className = "blockEnhance-loading";
        note.style.cssText = "margin-left:0.5em;color:#54595d;";
        note.textContent = wgULS("正在加载中……", "正在載入中……");
        // 提示节点与按钮同级放在表单内部：它们是短命节点，即便随后被 Vue 重渲染移除，stopLoading 的清理也只会移除已脱离 DOM 的节点，不会报错
        button.after(note);
        return () => {
            button.disabled = false;
            Reflect.deleteProperty(button.dataset, "blockEnhanceLoading");
            note.remove();
        };
    };

    const loadPowerfulUsers = async (form) => {
        stopLoadingNote = setLoadingState(form);
        try {
            const result = await new mw.Api({
                timeout: 5000,
            }).post({
                action: "query",
                assertuser: mw.config.get("wgUserName"),
                list: "allusers",
                aurights: "block|unblockself",
                aulimit: "max",
                auprop: "rights",
            });
            powerfulUserList = result.query.allusers
                .filter((au) => au.rights.includes("block") && au.rights.includes("unblockself"))
                .map((au) => au.name);
            powerfulUserListLoaded = true;
        } catch (error) {
            console.error(error);
            // 拉取失败后照常允许提交（名单为空，不弹确认），与原实现在 finally 中置 flag 的行为一致
            const errorNode = document.createElement("span");
            errorNode.className = "error";
            errorNode.textContent = `${wgULS("无法获取持有“封禁”和“自我解封”权限的用户列表，请谨慎操作", "無法取得持有「封鎖」和「自我解封」權限的使用者列表，請謹慎操作", null, null, "無法取得持有「封鎖」和「自我解封」權限的用戶列表，請謹慎操作")}。`;
            (form.querySelector(SUBMIT_SELECTOR) ?? form).after(errorNode);
        } finally {
            listRequestPending = false;
            stopLoadingNote?.();
        }
    };

    const init = async () => {
        // 提交拦截不依赖表单节点，先于表单出现安装，名单加载期间也能拦住提交
        bindSubmitGuard();
        const form = await waitForForm();
        // 不用 requestAnimationFrame 等待：后台标签页里它不会执行，页面会一直停在这里
        mountCIDRPanel(form);
        syncAutoBlock(form);
        const onMutate = debounce(() => {
            const current = document.querySelector(FORM_SELECTOR);
            if (!current) {
                return;
            }
            // Vue 挂载或重渲染替换出新的自动封禁复选框时再同步一次；同一节点只同步一次，用户手动改过的不动
            syncAutoBlock(current);
            mountCIDRPanel(current);
            // 名单加载期间按钮可能被 Vue 替换，替换出的新按钮需要重新禁用并显示提示
            if (listRequestPending) {
                stopLoadingNote = setLoadingState(current) ?? stopLoadingNote;
            }
        }, 100);
        const observer = new MutationObserver(onMutate);
        observer.observe(document.getElementById("mw-content-text") ?? document.body, {
            childList: true,
            subtree: true,
        });
        await loadPowerfulUsers(form);
    };

    init();
})();
