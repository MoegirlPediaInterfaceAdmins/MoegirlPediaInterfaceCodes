// <pre>
/**
 * Generates a one-time code for joining Moegirlpedia QQ groups: saves
 * `<timestamp>#<sha1(timestamp#code)>` to User:<name>/QQVerify and shows the
 * join answer `<user id>-<code>`. SILI checks the answer against the page;
 * staff can check it here by hand when SILI is down.
 * Mounts into {{QQVerify}}: actions go to #QQVerify, results to #QQVerifyPanel.
 */
"use strict";
window.RLQ ||= [];
window.RLQ.push([["mediawiki.base", "jquery"], async () => {
    const VERIFY_SUFFIX = "/QQVerify";
    const ADMIN_GROUPS = ["sysop", "staff", "patroller"];
    // Crockford base32 (no I, L, O, U); 32 divides 256, so byte % 32 is unbiased
    const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const CODE_LENGTH = 16;
    const ANSWER_PATTERN = /(\d{1,12})\s*-\s*([0-9A-Za-z]{16})/;
    const CODE_TTL_MS = 2 * 60 * 60 * 1000;
    // 生成时间来自申请者设备，允许小幅时钟偏差。
    const CLOCK_SKEW_MS = 60 * 1000;
    // Each code is an edit and replaces the one just shown: slow down regeneration.
    const REGENERATE_COOLDOWN_S = 10;
    const NOTICE_HTML = "这是你的<b>一次性</b>加群码，<b><i>请勿分享给其他人</i></b>。<br>请在2小时内使用，将其完整粘贴到加群答案中即可。<br>如有遗失，可回到这里重新生成（旧码作废）。";

    const actions = document.getElementById("QQVerify");
    const panel = document.getElementById("QQVerifyPanel");
    if (!actions || !panel) {
        return;
    }
    const userName = mw.config.get("wgUserName"); // raw name, spaces kept
    const userId = mw.config.get("wgUserId");
    const groups = mw.config.get("wgUserGroups") || [];
    const isAutoconfirmed = groups.includes("autoconfirmed");
    const isAdmin = groups.some((g) => ADMIN_GROUPS.includes(g));

    const sha1 = async (text) => {
        const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
        return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
    };
    const sameUser = (a, b) => `${a}`.replace(/[\s_]+/g, "_") === `${b}`.replace(/[\s_]+/g, "_");
    const randomCode = () => [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))]
        .map((byte) => CODE_ALPHABET[byte % 32]).join("");
    const parseAnswer = (text) => {
        const match = ANSWER_PATTERN.exec(`${text}`);
        if (!match) {
            return null;
        }
        const code = match[2].toUpperCase();
        if ([...code].some((c) => !CODE_ALPHABET.includes(c))) {
            return null;
        }
        return { userId: match[1], code };
    };
    const button = (text, secondary) => $("<button>").attr("type", "button")
        .addClass(`qqverify-btn${secondary ? " is-secondary" : ""}`).text(text);

    const $actions = $(actions).empty();
    const $panel = $(panel).empty();

    try {
        await mw.loader.using(["mediawiki.api", "mediawiki.util", "mediawiki.user", "mediawiki.notification"]);
        if (!userName) {
            $actions.append($("<a>").addClass("qqverify-btn")
                .attr("href", mw.util.getUrl("Special:UserLogin", { returnto: mw.config.get("wgPageName") }))
                .text("登录后生成"));
            return;
        }
        const api = new mw.Api({ parameters: { format: "json", formatversion: 2 } });
        const verifyPage = `User:${userName}${VERIFY_SUFFIX}`;
        const $result = $("<div>");
        const $admin = $("<div>");
        // Keep the panel :empty while nothing is shown, so CSS hides it.
        const layout = () => {
            $panel.children().detach();
            if ($result.children().length) {
                $panel.append($result);
            }
            if ($admin.children().length) {
                $panel.append($admin);
            }
        };

        // ---- Generate ----
        const $generate = button("生成加群码");
        const cooldown = () => {
            let left = REGENERATE_COOLDOWN_S;
            const tick = () => {
                if (left <= 0) {
                    $generate.prop("disabled", false).text("重新生成");
                    return;
                }
                $generate.text(`重新生成（${left--}）`);
                setTimeout(tick, 1000);
            };
            tick();
        };
        const showAnswer = (answer, $extra) => {
            const $copy = button("复制", true);
            $copy.on("click", async () => {
                await navigator.clipboard.writeText(answer);
                $copy.text("已复制");
                mw.notify($("<span>").html(NOTICE_HTML), { title: "加群码已复制", autoHideSeconds: 10 });
            });
            $result.empty().append(
                $("<div>").addClass("qqverify-ticket").append($("<span>").addClass("qqverify-answer").text(answer), $copy),
                $("<div>").addClass("qqverify-tip").html(NOTICE_HTML),
                $extra || null,
            );
            layout();
        };
        $generate.on("click", async () => {
            $result.empty();
            layout();
            $generate.prop("disabled", true).text("正在生成……");
            const code = randomCode();
            const now = Date.now();
            const text = `${now}#${await sha1(`${now}#${code}`)}`;
            const answer = `${userId}-${code}`;
            try {
                if (isAutoconfirmed) {
                    await api.postWithToken("csrf", {
                        action: "edit",
                        title: verifyPage,
                        text,
                        summary: "生成加群码",
                        tags: "Automation tool",
                    });
                    showAnswer(answer);
                } else {
                    // Non-autoconfirmed users cannot save through the API here:
                    // they save a prefilled edit form themselves. A POST to
                    // action=submit prefills existing pages too (preload does not).
                    const $open = button("打开编辑页保存", true).on("click", () => {
                        const $form = $("<form>").attr({
                            method: "post",
                            action: mw.util.getUrl(verifyPage, { action: "submit" }),
                            target: "_blank",
                        }).hide();
                        for (const [name, value] of Object.entries({
                            wpTextbox1: text,
                            wpSummary: "生成加群码",
                            wpEditToken: mw.user.tokens.get("csrfToken"),
                            wpPreview: "1",
                            wpUltimateParam: "1",
                        })) {
                            $form.append($("<input>").attr({ type: "hidden", name, value }));
                        }
                        $form.appendTo(document.body).trigger("submit").remove();
                    });
                    showAnswer(answer, $("<div>").addClass("qqverify-tip qqverify-step").append(
                        $("<span>").html("你还不是自动确认用户，这个加群码要<b>手动保存</b>后才生效。先复制加群码，再打开编辑页点击「保存」。"),
                        $open,
                    ));
                }
                cooldown();
            } catch (e) {
                $result.empty().append($("<div>").addClass("qqverify-error").text(`保存失败：${e}`));
                layout();
                $generate.prop("disabled", false).text("再试一次");
            }
        });
        $actions.append($generate);

        // ---- Staff check ----
        if (!isAdmin) {
            return;
        }
        const readRecord = async (name) => {
            const data = await api.get({
                action: "query",
                prop: "revisions",
                rvprop: "user|content",
                rvslots: "main",
                titles: `User:${name}${VERIFY_SUFFIX}`,
                curtimestamp: true,
            });
            const rev = data.query.pages[0]?.revisions?.[0];
            const serverTime = Date.parse(data.curtimestamp);
            return rev
                ? {
                    editor: rev.user,
                    content: rev.slots.main.content,
                    now: Number.isFinite(serverTime) ? serverTime : Date.now(),
                }
                : null;
        };
        // Same checks as SILI except "already used", which only SILI records.
        const check = async (input) => {
            const parsed = parseAnswer(input);
            if (!parsed) {
                return { ok: false, text: "答案格式不对" };
            }
            const data = await api.get({ action: "query", list: "users", ususerids: parsed.userId });
            const user = data.query.users[0];
            if (!user || user.missing) {
                return { ok: false, text: "答案里的萌娘百科用户 ID 不存在" };
            }
            const record = await readRecord(user.name);
            if (!record) {
                return { ok: false, text: `「${user.name}」还没生成加群码` };
            }
            if (!sameUser(record.editor, user.name)) {
                return { ok: false, text: `「${user.name}」的验证页最后不是本人编辑的` };
            }
            const [time, hash, ...rest] = `${record.content}`.trim().split("#");
            const age = record.now - Number(time);
            if (rest.length || !/^\d{13}$/.test(time) || age < -CLOCK_SKEW_MS) {
                return { ok: false, text: "验证页记录格式或生成时间无效" };
            }
            if (await sha1(`${time}#${parsed.code}`) !== hash) {
                return { ok: false, text: `加群码和「${user.name}」的验证页对不上` };
            }
            const fresh = age <= CODE_TTL_MS;
            return { ok: fresh, text: `答案属于「${user.name}」，生成于 ${Math.max(0, Math.floor(age / 60000))} 分钟前${fresh ? "" : "，已超过 2 小时"}；无法判断是否已被 bot 用过` };
        };
        const $toggle = $("<a>").addClass("qqverify-link").attr("role", "button").text("核对答案");
        $toggle.on("click", () => {
            if ($admin.children().length) {
                $admin.empty();
                layout();
                return;
            }
            const $input = $("<input>").attr({ type: "text", placeholder: "用户ID-加群码" });
            const $check = button("核对", true);
            const $verdict = $("<div>").addClass("qqverify-verdict");
            $check.on("click", async () => {
                $verdict.removeClass("is-ok is-bad").empty();
                $input.prop("readOnly", true);
                $check.prop("disabled", true).text("核对中……");
                try {
                    const res = await check($input.val());
                    $verdict.addClass(res.ok ? "is-ok" : "is-bad").text(`${res.ok ? "✓ 匹配：" : "✗ 不通过："}${res.text}`);
                } catch (e) {
                    $verdict.addClass("is-bad").text(`核对失败：${e}`);
                }
                $input.prop("readOnly", false);
                $check.prop("disabled", false).text("核对");
            });
            $input.on("input", () => $verdict.removeClass("is-ok is-bad").empty());
            $admin.append($("<div>").addClass("qqverify-admin").append($input, $check, $verdict));
            layout();
            $input.trigger("focus");
        });
        $actions.append($toggle);
    } catch (error) {
        console.warn("Widget:QQVerify", error);
    }
}]);
// </pre>
