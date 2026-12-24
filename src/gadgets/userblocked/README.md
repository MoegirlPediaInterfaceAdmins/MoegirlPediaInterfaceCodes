# userblocked 用户封禁标记

默认在用户名旁显示 `[封+]` 或 `[限+]`，并以波浪线或点状下划线标记封禁状态。可在个人 `common.js` 中配置：

```js
window.userBlockedStrike = true; // 删除线模式（默认 false）
window.userBlockedMarkUserTalk = true; // 用户讨论页链接（默认 false）
window.userBlockedMarkContributions = true; // 用户贡献页链接（默认 false）
```

删除线模式：临时全站封禁为删除线及 70% 不透明度；无限期全站封禁为删除线、斜体及 40% 不透明度；部分封禁为点状下划线。鼠标悬停链接可查看完整封禁信息，不另插入徽标。该模式也识别正文中的普通用户页链接。仅查询当前站点，不将部分封禁信息跨站复用。

两种模式复用同一封禁查询、分页重试与 30 分钟缓存，不需要同时加载其他封禁标记脚本。
