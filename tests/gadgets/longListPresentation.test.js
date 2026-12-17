import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const ready = (window) => new Promise((resolve) => window.setTimeout(resolve, 20));
const gadget = (name) => readFile(new URL(`../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8");

test("counts a collapsed group once and preserves the cleanup rules after refresh", async () => {
    const { window } = new JSDOM("<main></main>", { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const hook = $.Callbacks("memory");
    const timers = new Map();
    const realTimeout = window.setTimeout.bind(window);
    const realClear = window.clearTimeout.bind(window);
    let timerId = -1;
    window.setTimeout = (callback, delay) => {
        if (delay === 300) {
            timers.set(timerId, callback);
            return timerId--;
        }
        return realTimeout(callback, delay);
    };
    window.clearTimeout = (id) => id < 0 ? timers.delete(id) : realClear(id);
    Object.assign(window, { $, mw: { config: { get: () => "Watchlist" }, hook: () => hook } });

    const header = (type, id) => `<table id="${id}" class="mw-rcfilters-ui-highlights-enhanced-toplevel mw-changeslist-src-mw-${type}"><tr><td class="mw-changeslist-line-inner"><span class="mw-changeslist-links"><a>diff</a> | <i class="mod-status-icon"></i></span></td></tr></table>`;
    const child = (icons) => `<table><tr><td>${icons}</td></tr></table>`;
    $("main").html(header("edit", "edit") + child('<i class="mod-status-icon approved"></i>')
        + child('<i class="mod-status-icon rejected"></i>') + header("log", "log"));
    window.eval(await gadget("modIconPrep"));
    await ready(window);

    expect($("#edit .pc-mip-count").text()).toBe("2");
    expect($("#edit .pc-mip-count-wrapper .mod-status-icon").hasClass("approved")).toBe(true);
    expect($("#edit .mw-changeslist-links").html()).toBe("<a>diff</a>");
    expect($("#log .mw-changeslist-links")).toHaveLength(0);

    $("main").append(header("new", "new") + child('<i class="mod-status-icon rejected"></i>'));
    hook.fire($("main"));
    $(window).trigger("rcfilters-dynamic-updates-complete");
    expect(timers.size).toBe(1);
    for (const renderGroup of timers.values()) {
        renderGroup();
    }
    expect($("#edit .pc-mip-count-wrapper")).toHaveLength(1);
    expect($("#new .pc-mip-count").text()).toBe("1");
    expect($("#new .mw-changeslist-links .mod-status-icon")).toHaveLength(0);
    window.close();
});

test("keeps display names and copy controls stable across repeated and partial hooks", async () => {
    const { window } = new JSDOM('<main><p id="row"><a class="mw-userlink" data-user-nick="Nick">User<strong>badge</strong></a></p><a id="cancelled" class="mw-userlink" data-user-name="Hidden" data-user-nick="已注销#0000">Hidden</a><a id="deleted" class="mw-userlink history-deleted" data-user-nick="Hidden">Deleted</a></main>', { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const hook = $.Callbacks("memory");
    const writeText = vi.fn(async () => {});
    const notify = vi.fn();
    Reflect.defineProperty(window.navigator, "clipboard", { value: { writeText } });
    Object.assign(window, {
        $,
        mw: {
            config: { get: () => ({ wgAction: "history", wgUserGroups: [] }) },
            user: { options: { get: () => 1 } },
            hook: () => hook,
            notify,
        },
    });
    window.eval(await gadget("displayname-show"));
    await ready(window);

    const name = $("#row a").get(0);
    const textNode = name.firstChild;
    const [copyUser, copyNick] = $("#row .displayname-copy-button").get();
    hook.fire($("main"));
    hook.fire($(name));
    expect(name.firstChild).toBe(textNode);
    expect(name.firstChild.textContent).toBe("Userbadge | Nick");
    expect($("#row .displayname-copy-button").get()).toEqual([copyUser, copyNick]);
    expect($("#cancelled").text()).toBe("已注销#0000");
    expect($("#deleted").text()).toBe("Deleted");

    const rowClicked = vi.fn();
    $("#row").on("click", rowClicked);
    copyNick.click();
    await ready(window);
    expect(writeText).toHaveBeenCalledWith("Nick");
    expect(notify).toHaveBeenCalledOnce();
    expect(rowClicked).not.toHaveBeenCalled();

    name.dataset.userNick = "Updated";
    hook.fire($(name));
    expect(name.firstChild.textContent).toBe("Userbadge | Updated");
    expect($("#row .displayname-copy-button")).toHaveLength(2);
    expect($("#row .displayname-copy-button").last().attr("title")).toBe("复制昵称: Updated");
    window.close();
});

test("shows both names in credits without adding copy controls or touching other links", async () => {
    const { window } = new JSDOM(
        '<a id="outside" class="mw-userlink" data-user-name="Outside" data-user-nick="Other">Outside</a>'
        + '<div id="mw-credits"><a id="credit" class="mw-userlink" data-user-name="Author" data-user-nick="Nick"><bdi dir="auto">Nick</bdi><strong aria-label="badge">★</strong></a><a id="plain-credit" class="mw-userlink" data-user-name="Plain" data-user-nick="Label">Label</a>'
        + '<a id="deleted" class="mw-userlink history-deleted" data-user-nick="Hidden">Deleted</a></div>',
        { runScripts: "outside-only" },
    );
    const $ = jQueryFactory(window);
    const hook = $.Callbacks("memory");
    Object.assign(window, {
        $,
        mw: {
            config: { get: () => ({ wgAction: "credits", wgUserGroups: [] }) },
            user: { options: { get: () => 1 } },
            hook: () => hook,
        },
    });
    window.eval(await gadget("displayname-show"));
    await ready(window);
    const buttons = $("#mw-credits .displayname-copy-button").get();
    const label = $("#credit > bdi").get(0);
    const badge = $("#credit > strong").get(0);
    expect(label.textContent).toBe("Author | Nick");
    expect(label.dir).toBe("auto");
    expect($("#credit").text()).toBe("Author | Nick★");
    expect($("#plain-credit").text()).toBe("Plain | Label");
    expect(buttons).toHaveLength(0);
    hook.fire($("#mw-credits"));
    expect($("#credit > bdi").get(0)).toBe(label);
    expect($("#credit > strong").get(0)).toBe(badge);
    expect($("#credit").text()).toBe("Author | Nick★");
    expect($("#mw-credits .displayname-copy-button").get()).toEqual(buttons);
    expect($("#outside").text()).toBe("Outside");
    expect($("#outside + .displayname-copy-button")).toHaveLength(0);
    expect($("#deleted").text()).toBe("Deleted");
    window.close();
});
