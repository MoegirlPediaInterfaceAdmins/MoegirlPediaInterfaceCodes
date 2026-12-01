/*
 * 站点运行时提供的扩展类型，由 packages 下各小工具共用：
 *   —— mw.widgets：types-mediawiki 有意不收录 mediawiki.widgets 的两个联想输入框；
 *   —— OO.ui.ProcessDialog.$body 与 getEscapeAction：@types/oojs-ui 只在文档注释里提过。
 * 本文件是全局脚本声明（不带 import/export），声明才能并入全局命名空间。
 */

declare namespace mw.widgets {
    /**
     * 带标题联想的页面标题输入框（ResourceLoader 模块 mediawiki.widgets）。
     * $overlay 由 mediawiki.widgets 在运行时透传给内部菜单，但 @types/oojs-ui 未声明。
     */
    class TitleInputWidget extends OO.ui.TextInputWidget {
        /**
         * @param options 配置项，suggestions 开启标题联想，required 标记为必填
         */
        constructor(
            options: OO.ui.TextInputWidget.ConfigOptions & {
                suggestions?: boolean;
                required?: boolean;
                $overlay?: JQuery;
            },
        );
    }

    /**
     * 带用户名联想的输入框（ResourceLoader 模块 mediawiki.widgets.UserInputWidget）。
     * 内部按前缀查 action=query&list=allusers，$overlay 同样由 LookupElement 混入消费。
     */
    class UserInputWidget extends OO.ui.TextInputWidget {
        /**
         * @param options 配置项，limit 控制候选条数
         */
        constructor(
            options: OO.ui.TextInputWidget.ConfigOptions & {
                limit?: number;
                $overlay?: JQuery;
            },
        );
    }
}

declare namespace OO.ui {
    /**
     * 补充 @types/oojs-ui 未声明的 ProcessDialog 实例成员：$body 是对话框内容区
     * （OOUI 运行时真实存在，见 oojs-ui-windows.js；类型定义里只出现在示例注释中）。
     * $overlay / $content / $frame 已由 Window.Props 声明，无需重复补充。
     */
    interface ProcessDialog {
        /** 对话框内容区域的 jQuery 节点 */
        $body: JQuery;
        /** 返回按 Esc 时触发的动作名；返回 null 可阻止 Esc 关闭对话框 */
        getEscapeAction(): string | null;
    }
}
