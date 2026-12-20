// 入口：本仓库中唯一允许注册全局副作用的模块。
//
// 双载入守卫沿用原版语义：window.pg 已存在且不是元素节点时，说明另一份
// 实例已在运行（mw.loader 正常不会双载入，但用户脚本手动引入时可能发生），
// 本份保持静默退出。
//
// 与原版（模块求值期展开全部定义与初始化）不同，重写版的所有初始化都
// 经由 boot() 在 ready/load 回调中显式执行——模块顶层零副作用是本仓库
// 的架构约束，也是测试可以直接 import 各模块的前提。
//
// window.pg 的装配不能推迟到 boot()：boot 在 ready 之后才运行，若标记
// 晚于守卫检查，ready 前的窗口期内另一份实例会通过守卫造成双载入，
// 因此守卫通过后立即同步标记。
//
// ready 回调内与 boot 调度并列的 hook 装配段对应 legacy entry.ts:47-87 的
// 同层 IIFE：MediaWiki 的站内导航、编辑预览与 Echo 浮层都会经
// wikipage.content / ext.echo.overlay.beforeShowingOverlay 注入新 DOM，
// 本段登记这些委托范围，并给可见弹窗续上位置守卫（否则整页
// 换页后已经展开的弹窗再也没人盯着鼠标离没离开）。
import { boot, setupPopups } from "./boot.ts";
import { captureAnnotationTooltipScopes, eventsState, posCheckerHook, setupTooltips } from "./core/events.ts";
import { Navpopup } from "./core/popup.ts";
import { state } from "./state.ts";

const alreadyLoaded = !!window.pg && !(window.pg instanceof HTMLElement);

if (!alreadyLoaded) {
    window.pg = state;
    $(() => {
        if (document.readyState === "complete") {
            boot();
        } else {
            $(window).on("load", () => {
                boot();
            });
        }
        const dynamicContentHandler = ($content: JQuery<Element>): void => {
            // 等站点信息和选项初始化后再登记范围。
            void setupPopups(() => {
                $content.each(function (this: Element): void {
                    setupTooltips(this);
                });
                for (const link of eventsState.current.links) {
                    const navpop = link.navpopup;
                    if (navpop?.isVisible()) {
                        Navpopup.tracker.addHook(posCheckerHook(navpop));
                    }
                }
            });
        };
        const parserOutputs = document.querySelectorAll(".mw-parser-output");
        if (parserOutputs.length > 0) {
            dynamicContentHandler($(Array.from(parserOutputs)));
        }
        mw.hook("wikipage.content").add(dynamicContentHandler);
        const annotationHandler = ($content: JQuery<Element>): void => {
            const register = captureAnnotationTooltipScopes($content);
            if (!register) {
                return;
            }
            if (setupPopups.completed) {
                register();
            } else {
                // 等同一轮 setup 的动态内容回调登记完毕，再使用移动前的祖先。
                void (async () => {
                    await setupPopups();
                    register();
                })();
            }
        };
        mw.hook("moegirl.annotation.beforeMove").add(annotationHandler);
        // MediaWiki 只重放最近一次 hook；补上更早已移入浮层的注解。
        annotationHandler($(".annotation-popup .annotation-content, [data-moe-annotation-popup-content]"));
        mw.hook("ext.echo.overlay.beforeShowingOverlay").add(($overlay: JQuery<Element>): void => {
            dynamicContentHandler($overlay.find(".mw-echo-state"));
        });
    });
}
