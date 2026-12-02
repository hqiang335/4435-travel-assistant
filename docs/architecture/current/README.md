# 当前架构图

对应 2026-12-02 的当前源码与工作台整理。Mermaid 源文件和 SVG 同时保留；SVG 由相邻 `.mmd` 渲染，更新逻辑时应一起重新生成，不能只改图片。

- [系统图](system.mmd) / [SVG](system.svg)：浏览器工作台、共享业务、Node／Worker 入口、外部服务和账号存储适配。[浏览器入口](../../../public/demo/app.js)、[Node](../../../scripts/preview-local.mjs)、[Worker](../../../worker/index.ts)、[同步](../../../public/demo/workspace-sync.js)。
- [对话循环](conversation.mmd) / [SVG](conversation.svg)：当前 protocol 1 主模型直接决定工具，LangGraph 管理继续协调与结束。专家攻略先提供内容和链接，沿实际票务页面补缺项，主流程读完整稿后局部整合，实际交付全文进入会话历史。旧协议和专用 planning_action 保留兼容路径，图中描述当前网页的一般对话。[主图](../../../lib/travel-assistant.mjs)、[工具循环](../../../lib/conversation-tools.mjs)、[完整稿通读](../../../lib/answer-integration.mjs)、[规则](../../../lib/jchen-dialogue.mjs)。
- [预览接受](acceptance.mmd) / [SVG](acceptance.svg)：讨论不写 Trip，明确改程后出签名预览，接受接口只返回候选，浏览器最终落盘并确认；账号同步为随后单独的路径。[签名与约束](../../../lib/trip-planner.mjs)、[本机版本与历史](../../../public/demo/trip-store.js)。

这些是源码结构图，不代表对话进程会被云端持久恢复。实时资料仍由当前主模型按需调用。飞猪已知商品链接可以通过公开首屏／SKU 接口读取选日数据，不依赖浏览器绑定；其他交互日历仍是可选服务，当前 Sites 未配置该绑定。公示、页面展示、选日证据与可售状态分别处理。Sites 的 D1 与 Node SQLite 是不同运行适配，不会自动互相复制。

本地预览启动后，可用独立的临时 Mermaid 工具渲染，不向应用增加依赖：

```sh
npm install --prefix /tmp/manxing-readme-diagrams --no-save --no-package-lock --ignore-scripts mermaid@11.4.1
node scripts/render-readme-diagrams.mjs --bundle /tmp/manxing-readme-diagrams/node_modules/mermaid/dist/mermaid.min.js --url http://127.0.0.1:48624
```

渲染器需要本机 `agent-browser`，只允许回环地址；临时网页和 Mermaid bundle 在结束后移除。SVG 为纯文字标签，不依赖外部字体或 HTML foreignObject。
