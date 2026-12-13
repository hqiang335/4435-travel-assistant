# 慢行系统架构与工作原理

本文按 GitHub `main` 的 `d40b9a3` 整理，描述默认网页中一次提问如何读取行程、调用旅行工具并交付回答或改程预览。三组图各带一张英文 Report 简图和一张可展开的中文详图。[源码基线](https://github.com/hqiang335/4435-travel-assistant/commit/d40b9a35e3dfa476798434e835bfdf7d0847b6b7)

## 实际系统架构

<img src="system-report.svg" alt="系统架构简图，展示浏览器、共用服务、模型和旅行 API、以及账号存储" width="520">

系统架构简图可直接作为 Report 的系统设计图。[SVG](system-report.svg) · [Mermaid 源文件](system-report.mmd)

- **浏览器工作台。** 「今日」「地图」「地点」「费用」和旅行助手由 `public/demo` 的 ES modules 驱动。正式行程与撤销历史记录在当前工作区的浏览器存储中。对话、偏好和草案状态使用 IndexedDB。[界面入口](../../../public/demo/app.js) · [行程存储](../../../public/demo/trip-store.js) · [对话存储](../../../public/demo/assistant-memory.js)
- **共用服务。** 本地与魔搭独立版由 Node HTTP 直接提供页面及 API。Cloudflare Workers 版通过 Vinext 承载 React 页面壳和 API 路由，加载同一套工作台。两种入口共用 `lib` 中的对话、地图、地点、路线及改程校验逻辑。[Node 入口](../../../scripts/preview-local.mjs) · [React 页面壳](../../../app/page.tsx) · [Worker 入口](../../../worker/index.ts)
- **账号存储。** 游客使用当前浏览器的记录。登录后，工作区同步在本地保存之外运行。Node 版使用邮箱账号和 SQLite，Sites Worker 版使用 ChatGPT 身份和 D1。工作区同步遇到并行编辑时，按文档合并或保留冲突副本。[工作区同步](../../../public/demo/workspace-sync.js) · [账号 API](../../../lib/account-workspace.mjs) · [本地数据库](../../../scripts/local-account-db.mjs)

<details>
<summary>展开系统架构详图</summary>

![系统架构详图，展示浏览器中的独立存储、共用业务、外部服务和两种账号适配](system.svg)

浏览器通过 HTTP 访问共享业务。一般问答可流式返回处理进度及回答，改程接受接口复核预览并返回候选 Trip。账号持久化通过工作区 API 同步。[详图 Mermaid 源文件](system.mmd) · [对话与接受 API](../../../lib/travel-assistant.mjs#L1275)

</details>

## 主对话逻辑

![主对话简图，展示根据当前行程理解请求、按需查资料、交付回答或改程预览，确认后保存](conversation-report.svg)

主对话简图展示一次请求的完整交互，适合作为 Report 正文的核心流程图。[SVG](conversation-report.svg) · [Mermaid 源文件](conversation-report.mmd)

1. **用最新行程解释原话。** 浏览器发送选中的旅行、日期或地点、当前时刻表、相关对话和有效偏好，也会携带当前草案或预览的状态。用户本轮的明确要求优先于已有偏好。相对日期按查询当天解析，行程日期单独取自 Trip。[请求组装](../../../public/demo/travel-chat.js#L334) · [上下文构建](../../../lib/travel-assistant.mjs#L315)
2. **在适合的路径处理请求。** 默认网页使用 `conversation_protocol=1`。符合条件的多地点营业时间查询可直接读取匹配的高德地点资料。涉及已有日程的明确请求可复用按日草案或待接受预览。一般对话由主模型决定是直接回答、继续追问还是调用旅行工具。[营业时间直读](../../../lib/travel-assistant.mjs#L415) · [默认对话入口](../../../lib/travel-assistant.mjs#L528)
3. **按需用工具，然后交付结果。** 模型选工具，LangGraph 执行有参数约束的调用，再让模型根据结果决定下一步。浏览器通过 NDJSON 接收进度、草案状态和回答，保存对话上下文。下一次提问重新读取当时的正式行程，并沿用相关对话与草案状态。[工具循环](../../../lib/conversation-tools.mjs#L249) · [浏览器流处理](../../../public/demo/assistant-stream.js)

<details>
<summary>展开主对话详图与工具分工</summary>

![主对话详图，展示上下文、营业时间直读、草案承接、模型和工具循环以及结果交付](conversation.svg)

[详图 Mermaid 源文件](conversation.mmd)

| 任务 | 当前实现 |
| --- | --- |
| 读取旅行事实 | 地点与路线主要通过高德，天气通过和风。攻略、餐宿与票务可使用旅游平台或公开网页。有明确票务条件时，按场所、日期、票种和来源区分公示价、平台展示价与可核对的选日价。[旅行资料工具](../../../lib/conversation-tools.mjs#L142) |
| 推荐餐馆 | 餐馆候选可先从地图核对实际分店，再用美团资料补充适用的推荐信息。[餐饮推荐实现](../../../lib/venue-recommendations.mjs) |
| 生成草案与预览 | `create_itinerary_draft` 生成用于讨论的建议。`plan_itinerary` 处理需要统筹的安排，`preview_changes` 核算目标日的具体变更。模型可以基于工具的成功结果、缺项或失败原因继续工作。[工具定义](../../../lib/conversation-tools.mjs#L136) |
| 结束本轮 | 工具结果可以形成最终交付，也可以回到模型继续补查或整合。工具循环受时限和调用预算约束，提交给浏览器的是回答、地点或证据卡片、讨论草案、或可接受的预览。[工具图](../../../lib/conversation-tools.mjs#L249) · [运行预算](../../../lib/agent-runtime.mjs) |

代码另有旧协议兼容路径和环境变量开启的 DSH 票务、攻略实验。上图对应默认网页的 LangGraph 路径。[助手 HTTP 入口](../../../lib/travel-assistant.mjs#L1275)

</details>

## 改程预览、确认与保存

<img src="acceptance-report.svg" alt="改程确认简图，展示预览、用户确认、版本复核、保存读回及刷新地图" width="410">

保存简图适合说明用户确认和行程一致性。[SVG](acceptance-report.svg) · [Mermaid 源文件](acceptance-report.mmd)

一个典型请求是「保留周六下午的预约，把午餐排进两个景点之间」。助手按目标日继承已有安排，从已核对的地点和路段生成候选。规划器检查时间冲突、固定项、交通及用餐段，通过后生成有签名和期限的预览。多日草案可以合并计算，联合核算遇阻时可先交付满足条件的单日预览。[按日核算](../../../lib/travel-assistant.mjs#L465) · [草案延续与餐段规则](../../../openspec/changes/restore-discussion-draft-continuity/specs/assistant-conversation-memory/spec.md)

用户点击「接受并更新行程」或明确确认保存当前方案后，浏览器走同一提交流程。服务端复核当前预览、签名、期限和基础行程版本并返回候选。浏览器在锁内再次比对行程和偏好版本，写入 TripStore 后读回。地图和「今日」随后读取同一份正式行程。登录时还会后台同步，用户可从历史中撤销或重做。[对话确认入口](../../../public/demo/travel-chat.js#L386) · [接受校验](../../../lib/trip-planner.mjs#L479) · [浏览器提交](../../../public/demo/app.js#L1296)

<details>
<summary>展开改程确认与保存详图</summary>

![改程确认与保存详图，展示联合与单日预览、过期分支、浏览器加锁写入和读回](acceptance.svg)

过期的预览可以按最新状态重新核算。已接受的预览有标识，浏览器再次遇到同一预览时会识别已经保存的结果。保存状态以浏览器读回为准。[详图 Mermaid 源文件](acceptance.mmd) · [提交流程](../../../public/demo/app.js#L1296)

</details>

## Report 选图

正文只放一张时，推荐 **主对话逻辑简图**。从提问到查证、回答或确认改程的两条路径都能在一张图中说明。系统设计一节可配系统架构简图，讨论用户控制和版本校验时可引用改程确认简图。[主对话逻辑简图 SVG](conversation-report.svg)

> **Figure. Manxing assistant workflow.** The assistant interprets a request in the context of the selected trip and retrieves travel information as needed. It returns an answer or draft, or previews proposed itinerary changes for the user to confirm before saving.

## 更新架构图

相邻的 `.mmd` 是可编辑源文件。改动后可用现有渲染脚本重新导出六张 SVG。先按根 README 启动本地工作台，并准备 `agent-browser`。

```sh
npm install --prefix /tmp/manxing-readme-diagrams --no-save --no-package-lock --ignore-scripts mermaid@11.4.1
node scripts/render-readme-diagrams.mjs --bundle /tmp/manxing-readme-diagrams/node_modules/mermaid/dist/mermaid.min.js --url http://127.0.0.1:4206
```
