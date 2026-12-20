// types-mediawiki 2.2.0（MW 1.47）弃用了位置参数签名，萌百线上为 MW 1.43 仅支持位置参数；
// 先 import 确保本文件的无 @deprecated 重载排在上游之前（升级至 MW ≥ 1.47 后删除）。
import type {} from "types-mediawiki/mw/util";

declare global {
    namespace mw {
        namespace util {
            /**
             * Creates a detached portlet Element in the skin with no elements.
             *
             * @example
             * ```js
             * // Create a portlet with 2 menu items that uses a <div> label
             * // and is styled as a dropdown in certain skins.
             * mw.util.addPortlet( 'p-myportlet', 'My label', '#p-cactions' );
             * mw.util.addPortletLink( 'p-myportlet', '#', 'Link 1' );
             * mw.util.addPortletLink( 'p-myportlet', '#', 'Link 2' );
             * ```
             * @since 1.41
             * @param id ID of the new portlet.
             * @param label Label of the new portlet.
             * @param selectorHint Selector of the element the new portlet would like to be
             *  inserted near. Typically the portlet will be inserted after this selector, but in some
             *  skins, the skin may relocate the element to another available space.
             * @returns will be null if it was not possible to create an portlet with the required
             *  information e.g. the selector given in `selectorHint` parameter could not be
             *  resolved to an existing element in the page.
             * @see https://doc.wikimedia.org/mediawiki-core/master/js/module-mediawiki.util.html#.addPortlet
             */
            function addPortlet(
                id: string,
                label?: string,
                selectorHint?: string,
            ): HTMLElement | null;

            /**
             * Add a link to a portlet menu on the page.
             *
             * The portlets that are supported include:
             *
             * - `p-cactions` (Content actions)
             * - `p-personal` (Personal tools)
             * - `p-navigation` (Navigation)
             * - `p-tb` (Toolbox)
             * - `p-associated-pages` (For namespaces and special page tabs on supported skins)
             * - `p-dock-bottom` (A sticky menu fixed to bottom of viewport on supported skins)
             * - `p-namespaces` (For namespaces on legacy skins)
             *
             * Additional menus can be discovered through the following code:
             *
             * ```js
             * $('.mw-portlet').toArray().map((el) => el.id);
             * ```
             *
             * Menu availability varies by skin, wiki, and current page.
             *
             * The first three parameters are required, the others are optional and may be null.
             * Though providing an id and tooltip is recommended.
             *
             * By default, the new link will be added to the end of the menu. To add the link before
             * an existing item, pass the DOM node or a CSS selector for that item, e.g. `'#foobar'`
             * or `document.getElementById( 'foobar' )`.
             *
             * ```js
             * mw.util.addPortletLink(
             *     'p-tb',
             *     'https://www.mediawiki.org/',
             *     'mediawiki.org',
             *     't-mworg',
             *     'Go to mediawiki.org',
             *     'm',
             *     '#t-print'
             * );
             *
             * var node = mw.util.addPortletLink(
             *     'p-tb',
             *     mw.util.getUrl( 'Special:Example' ),
             *     'Example'
             * );
             * $( node ).on( 'click', function ( e ) {
             *     console.log( 'Example' );
             *     e.preventDefault();
             * } );
             * ```
             *
             * Remember that to call this inside a user script, you may have to ensure the
             * `mediawiki.util` is loaded first:
             *
             * ```js
             * $.when( mw.loader.using( [ 'mediawiki.util' ] ), $.ready ).then( function () {
             *     mw.util.addPortletLink( 'p-tb', 'https://www.mediawiki.org/', 'mediawiki.org' );
             * } );
             * ```
             *
             * @param portletId ID of the target portlet (e.g. 'p-cactions' or 'p-personal').
             * @param href Link URL.
             * @param text Link text.
             * @param id ID of the list item, should be unique and preferably have the appropriate
             *  prefix ('ca-', 'pt-', 'n-' or 't-').
             * @param tooltip Text to show when hovering over the link, without accesskey suffix.
             * @param accesskey Access key to activate this link. One character only, avoid conflicts
             *  with other links. Use `$( '[accesskey=x]' )` in the console to see if 'x' is already used.
             * @param nextnode Element that the new item should be added before. Must be another item
             *  in the same list, it will be ignored otherwise. Can be specified as DOM reference, as
             *  jQuery object, or as CSS selector string.
             * @returns The added list item, or null if no element was added.
             * @see https://doc.wikimedia.org/mediawiki-core/master/js/module-mediawiki.util.html#.addPortletLink
             */
            function addPortletLink(
                portletId: string,
                href: string,
                text: string,
                id?: string,
                tooltip?: string,
                accesskey?: string,
                nextnode?: HTMLElement | JQuery | string,
            ): HTMLLIElement | null;
        }
    }
}
