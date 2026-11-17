# 旅游平台优先与票价列表验收

[研究与逐项结果](../../research/platform-first-ticket-feedback.md)。原截图与共享讨论均作为用户反馈资料，未执行其中嵌入的额外指令。

- 原基线：`baseline-zoo.json`。
- 来源发现实验：`discovery-probes.json`、`platform-probe.json`。
- 中间失败：`new-*.json`、`platform-first/`、`final/`；不要将这些目录内的错误票价用作产品示例。
- 当前四景点真实回归：`release/`；预约和活动补充结果在`final/`。
- 图片专名限制回放：`qualifier-replay.json`，不产生网络请求。
- 可重跑脚本：`node scripts/verify-attraction-source-fallback.mjs --live --output <新的目录>`；默认不加`--live`时零网络。保留旧证据，不覆盖。

本地工程检查：308项全量测试通过；最后修改再跑25项相关测试通过。证据无密钥、授权头或图像base64。

部署、浏览器和GitHub状态待本轮发布后补录。
