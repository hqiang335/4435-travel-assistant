# v12 发布记录（2026-11-28）

已发布至原固定网址：https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site

- 版本：v12；现有public访问范围保持。
- Site：appgprj_6af6aedc4b94819186e2fca30c81c3d5
- 源码提交：1b8b831d94c091c31bb969fcd399731263fa7a33
- 版本ID：appgprj_6af6aedc4b94819186e2fca30c81c3d5~appgver_0937728f156c8191a27128da65b4cc34
- 部署ID：appgdep_6b0ade9c00648191bd30bcc58f1370da
- 原生发布工具返回：succeeded；环境修订3。
- 构建：Sites source helper完成构建、源码推送与归档，归档SHA256 de3cc10efac757153c68e959262204ce997e1b29b7ebcb22349ecf1790624489。仅同步到此Site来源仓库，未推送GitHub。

## 线上验证

production.json保留线上请求和核算摘要。

1. 新local-adjustment、photo-viewer、reschedule入口、撤回状态校验模块均HTTP200且包含本轮实现。
2. 首次双站联合预览一次成功，人民公园45分钟、宽窄巷子40分钟，酒店原样，运行规则2.1.0，真实模型3次调用、地图5次调用。
3. 线上签名接受HTTP200，返回version=2且活动与预览完全一致。正式浏览器持久化、刷新读回及撤回另由本地同版GUI验收覆盖；不把无状态API返回等同于用户浏览器已经保存。
4. 已接受后的只读核对HTTP200，45/40分钟正确，没有新提案或行程修改。

## 验证边界

内置浏览器自动打开生产域名时30秒超时，未取得生产GUI截图；未将该项记为通过。线上静态资产、模型、路线与接受API验证均通过；手机和桌面GUI验收使用同一源代码的本地服务，截图见acceptance.md。Notion两页重新读取仍404，未同步其进度。

开发与自验已完成；用户正式验收待进行。建议按acceptance.md的五组流程检查，尤其关注两站→看图介绍→仅换一站→接受→刷新/撤回，以及固定预约/车票冲突的取舍。
