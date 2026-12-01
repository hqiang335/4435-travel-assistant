# 慢行 · LangChain 与 LangGraph 迁移验收

验收日期为 2026 年 12 月 1 日。迁移分支是 `feature/langgraph-agent-runtime`，对照版本是 4176 的固定标签 `manxing-4176-2026-12-01`，起点提交为 `5b6465f6e642ce830e1b42a549c5bd65f6fb95b2`。两个版本使用相同的旅行数据结构、模型配置和供应商。[4176 基线](https://github.com/hqiang335/4435-travel-assistant/tree/manxing-4176-2026-12-01) · [迁移分支](https://github.com/hqiang335/4435-travel-assistant/tree/feature/langgraph-agent-runtime)

## 一句话怎样变成答案或行程卡

![从旅客原话到回答或已保存行程](architecture.png)

主图同时读取原话、选中的景点、行程日期、正式活动和当前对话。比如“进去坐着看川剧要买票吗”需要带地点和来源的回答。“同行有老人，中午想在附近吃饭，下午想在园里坐一会，帮我更新行程”需要能接受的时间表。第二条会分别调查各站游玩用时、附近午餐和园内休息，再汇合到排程。工具暂时找到一家茶馆时，整日任务仍继续执行。[主图](../../../lib/travel-assistant.mjs) · [整日改程](../../../lib/paced-day.mjs) · [矢量架构图](architecture.svg)

| 程序中的位置 | 执行方式 | 能检查什么 |
| --- | --- | --- |
| 旅行主图 | LangGraph 的 14 个节点覆盖上下文、意图、工具对话、地点、单日及跨天排程 | 这轮授权了什么，最后交付了什么 |
| 主协调器 | LangGraph 根据每轮真实工具结果继续、结束或达到预算。LangChain 接收结构化工具参数 | 资料返回后有没有继续完成原请求，空转能否停止 |
| 景点攻略、旅行资料、选店 | 三张图分别负责专家查询与补查、写作与证据复核、门店建议与地图核对 | 景点、商家、价格依据以及平台异常时采用的来源 |
| 慢节奏改程、排程复核 | 一张图合并三条调查结果，另一张图执行方案复核，最多返修一次 | 时间、顺序、餐歇、锁定项、实际路线和冲突 |
| 地点助手 | 供应商已配置时进入资料图。仅配置模型和地图时，LangChain 的 `createAgent` 运行受限的五个地点工具，模型最多调用四次 | 地点身份、工具选择、资料来源和终止条件 |
| 模型接入 | LangChain 聊天模型适配 DeepSeek 与通义的兼容协议。请求取消、超时、思考参数、流结束检查和用量统计由现有运行时执行 | 可在同一入口注入回放，也可调用真实服务 |

共七张显式状态图，加上一套 `createAgent` 地点助手。基于 4176 的差异统计，`lib/` 净增 497 行，包含模型适配、显式分支、资料补查和校验。这次简化主要体现在可以直接沿节点追踪任务。原 Vercel AI SDK 和 `ToolLoopAgent` 已从运行代码和直接依赖移除。LangChain 负责模型消息和工具接口，LangGraph 负责执行顺序。行程版本、签名、时间推算、地点核对和写入仍由项目中的确定性代码负责。[模型适配](../../../lib/langchain-chat.mjs) · [主协调器](../../../lib/conversation-tools.mjs) · [地点助手](../../../lib/place-assistant.mjs) · [证据复核](../../../lib/assistant-research.mjs)

## 保存和恢复

聊天接口逐行把进度和结果发给浏览器，使用 NDJSON。支持流式输出的上游模型使用 SSE。改程先产生签名预览，独立的接受接口复核当前版本后，由浏览器保存正式行程。系统能够读回已保存的行程、历史和撤回版本。进程中断时，重试会启动新一轮执行。本分支没有启用服务端图检查点、账号同步或跨设备数据库。[接受接口](../../../app/api/assistant/accept/route.ts) · [排程与签名](../../../lib/trip-planner.mjs)

## 验收结果

| 验收维度 | 测到了什么 | 结果 |
| --- | --- | --- |
| 自动化回归 | 原有行为，另加图分支、取消、并发隔离、返修上限、费用及门店身份等 18 项 | 4176 为 592/592，迁移版为 610/610，均无跳过。[检查摘要](checks.json) |
| 三地真实咨询与操作 | 成都、广州、苏州共 17 个题目，包含攻略、现场演出、纯票务、限价餐馆、长辈改程、只给建议、临时取消及跨天分配 | 最后两轮串行各 17/17。七轮完整记录与独立重试均保留。[逐题实测](live-cases.json) |
| 准确使用地点工具 | 同一景点及地址问题，对照已配置供应商和仅配置模型、高德两种运行方式 | 两版各 2/2。基础地点 Agent 的首次调用均为 `get_place_details`，用了两次模型，返回高德来源，行程只读。[地点对照](place-agent.json) |
| 签名、确认、刷新与撤回 | 真实 Chrome 的成都行程，验收长辈改程与改变出发时间，比较地图和列表 | 接受前保持原行程，接受后刷新读回，重复提交返回 409。撤回恢复原始时间，版本依次为 1、2、3。[浏览器记录](browser.json) · [出发时间地图截图](departure-map.png) |
| Workers 兼容性 | 本地运行生产构建。实测“只改第二天”、沿用前文、相对提前、固定活动冲突、只问建议及多时间歧义 | 6/6。逐项核对预览中的时间或确认没有预览。[Workers 记录](worker-departures.json) |
| 构建、类型、静态检查 | 生产构建、TypeScript、三项 OpenSpec 严格校验及 ESLint | 构建、类型、规格均通过。两版 ESLint 均有 86 个错误及 26 个警告，按文件、级别、规则与消息逐项相同。[检查摘要](checks.json) |

**你原来举的长辈行程**从三张默认 60 分钟的卡开始。一次独立浏览器验收中，熊猫基地安排了 150 分钟，安排了有名字的附近午餐点和 75 分钟午餐。杜甫草堂安排了 90 分钟游览，另在 14:19–14:49 留出半小时休息，宽窄巷子安排了 90 分钟。接受后的列表、四个地图点和三段交通相互对应。手机视宽下，宽窄巷子的川剧问法直接显示两处有来源的演出地点和两个可点链接。[保存后的行程](senior-saved.png) · [手机攻略](mobile-guide.png)

**真实服务有波动。** 较早的一轮两题并发验收为 15/17，限价午餐改程与两家餐馆查询超时。限价午餐单独重试通过。选店单独重试那次，两次供应商查询都只核实了一家，仍记失败。最终一次选店实测，首查定位一家，补查取得两家，参考人均分别为 45 元和 98 元。对两次各核实不同门店的情况，回归还逐一检查了地图 ID、对应商户链接和预算。外部接口持续失效时，产品会说明缺口或保留已安排的休息时段。[每轮及独立重试](live-cases.json)

## 同题比较与耗时

固定回包对照在同一 Node 进程内交替调用两个版本。表中取构建和自动化测试结束后单独运行的数据，JSON 同时保留了与构建并行时更高的耗时。每个版本、每题先预热两次，再测二十次。逐次比对回答文本、预览、活动、来源选择和调用次数。耗时包括本机请求及编排，不含网络等待。[固定回包结果](comparison-frozen.json)

| 固定回包任务 | 4176 中位数 / P95 | 迁移版中位数 / P95 |
| --- | --- | --- |
| 需要澄清 | 0.54 / 0.85 ms | 2.22 / 3.56 ms |
| 修改出发时间 | 1.92 / 3.34 ms | 4.14 / 5.41 ms |
| 固定活动产生冲突 | 1.43 / 2.57 ms | 3.34 / 4.55 ms |

真实对照使用另一组四个改写问法。三次对照都给两个版本相同的旅行快照、日期、上下文和问题，逐题交替谁先执行。每轮每题每版本只有一次。三轮中两版各自通过 12/12 次。以下为从发出请求到完整响应的秒数，箭头从 4176 指向迁移版。[逐次记录、模型调用数与首段时间](comparison-live.json) · [对照脚本与断言](../../../tests/langgraph-comparison.mjs)

| 同题任务 | 第一轮 | 第二轮 | 最后一轮 |
| --- | --- | --- | --- |
| 选中景点，听完整川剧与收费 | 19.1 → 16.4 s | 17.7 → 16.5 s | 19.7 → 22.4 s |
| 带长辈改三站，安排午餐与休息 | 20.2 → 18.0 s | 20.1 → 19.0 s | 22.0 → 21.4 s |
| 只问长辈怎样慢逛 | 15.8 → 16.4 s | 19.9 → 50.3 s | 18.9 → 16.8 s |
| 第二天改十点出发 | 1.47 → 1.36 s | 1.45 → 1.60 s | 2.40 → 1.62 s |

第二轮只问建议时，4176 调模型两次、工具一次，迁移版调模型六次、工具两次。相同输入也可能走更长的资料路径。固定回包的中位开销约增加 2 ms，真实体验主要取决于实际调用多少服务和上游等待时间。现有数据支持这批场景的功能对等性，样本量不足以断言任意旅行问题都会更快或更智能。

## 复验

在各自工作树使用 Node 22.13 或以上，按根目录 README 配置本机服务。两个版本分别启动在空闲端口。运行真实用例会调用已配置的供应商。浏览器脚本使用独立 Chrome 配置创建测试行程。

```sh
npm ci
npm ci --prefix services/flyai-bridge
npm test
npm run build
npx --no-install tsc --noEmit --incremental false
npx --no-install openspec validate migrate-agent-langgraph --strict
```

下列命令中的目录和端口可自行替换。安装在项目之外的 Playwright 可通过 `PLAYWRIGHT_MODULE_PATH` 指向其入口文件。

```sh
export DEMO_URL=http://127.0.0.1:4196
EVIDENCE_DIR=/tmp/manxing-live node tests/turn-outcomes-live.mjs
EVIDENCE_DIR=/tmp/manxing-departure node tests/day-departure-live.mjs
EVIDENCE_DIR=/tmp/manxing-browser node tests/turn-outcomes-browser.mjs
EVIDENCE_DIR=/tmp/manxing-departure-browser node tests/day-departure-browser.mjs

BASELINE_ROOT=/path/to/4176 CANDIDATE_ROOT=. EVIDENCE_FILE=/tmp/manxing-frozen.json node tests/langgraph-comparison.mjs frozen
BASELINE_URL=http://127.0.0.1:4176 CANDIDATE_URL=http://127.0.0.1:4196 EVIDENCE_FILE=/tmp/manxing-comparison.json node tests/langgraph-comparison.mjs live
```

验证两种地点配置时，给比较脚本同时提供两版根目录、各自的服务地址和本机模型及高德环境变量，使用 `node tests/langgraph-comparison.mjs place`。该脚本分别请求已配置供应商的服务，以及仅传模型和地图配置的同一入口。

真实模型验收使用 DeepSeek。通义兼容参数和消息通过自动化测试，此次没有用通义账号做真实对照。Workers 测试在本机生产构建上进行。发布到公网后的网络、冷启动与服务配额需要在相应部署环境测量。[OpenSpec 验收规格](../../../openspec/changes/migrate-agent-langgraph/specs/travel-agent-orchestration/spec.md)
