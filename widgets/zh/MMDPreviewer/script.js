"use strict";
window.RLQ ||= [];
window.RLQ.push(async () => {
    window.__WIDGET_MMD_PREVIEWER_WORKER_PATH = `https://${location.hostname}${mw.config.get("wgScriptPath")}/index.php?title=MediaWiki:MMDPreviewerForMoegirl.worker.js&action=raw&ctype=text/javascript`;
    await $.getScript(`https://${location.hostname.replace(/^[^.]+(?=\.)/, "zh")}${mw.config.get("wgScriptPath")}/index.php?title=MediaWiki:MMDPreviewerForMoegirl.main.js&action=raw&ctype=text/javascript`);
    $(window.__mmdPreviewerWidgetInit);
});
