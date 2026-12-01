# 慢行 · 版本与验收索引

[产品入口、配置与工作原理](../README.md) · [线上邮箱版](https://www.modelscope.cn/studios/hqiang335/manxing-travel?mode=full) · [原 Sites 演示站](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site) · [GitHub 构建与测试](https://github.com/hqiang335/4435-travel-assistant/actions/workflows/ci.yml)

| 版本 | 能从这个版本查到什么 |
| --- | --- |
| 12 月 1 日 · 魔搭独立邮箱站 | 同学可在网页内用邮箱注册和登录。两个独立 Chrome 会话分别创建行程和记账，另一端自动显示变动。另实测了高德、和风、飞猪、美团和 DeepSeek。[线上验收](verification/modelscope-release-2026-12-01/README.md) |
| 12 月 1 日最终版 · [PR #51](https://github.com/hqiang335/4435-travel-assistant/pull/51) · [固定标签](https://github.com/hqiang335/4435-travel-assistant/tree/manxing-final-2026-12-01) | 行程工作台、LangGraph 旅行助手和个人账号工作区。本地整库回归 626/626、两轮 Chrome 同步实测各 9/9，另验证本地 Worker 与 D1 数据读写。本地演示、线上数据范围与配置见[根 README](../README.md)。[账号同步验收](verification/account-sync-2026-12-01/README.md) · [账号与持久化规格](../openspec/changes/account-workspace-sync/specs/account-workspace/spec.md) |
| 12 月 1 日 · [原站 Sites v29](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site) | 浏览器可见 ChatGPT 登录入口，会话接口已连上 D1，游客访问私有数据会收到登录提示。线上和风查询返回 12 月 2 日广州番禺的 24 个小时。线上两台设备用同一已登录账号的双向写入仍待核验。 |
| 12 月 1 日 · 4196 课堂快照 | LangChain 和 LangGraph 接管旅行问答与排程。对照 4176 运行自动化、固定回包、三城真实问答、浏览器接受与撤回。该快照仍由当前浏览器保存个人数据。[快照分支](https://github.com/hqiang335/4435-travel-assistant/tree/snapshot/2026-12-01-langgraph-4196) · [图与验收报告](verification/langgraph-runtime-2026-12-01/README.md) |
| 12 月 1 日 · 4176 基线 | 按结果区分攻略与改程，支持长辈同行组合请求和每日出发时间调整，接入逐小时天气、预算和地图行程栏。[固定版本](https://github.com/hqiang335/4435-travel-assistant/tree/manxing-4176-2026-12-01) · [问答与行程](verification/turn-outcomes-2026-12-01/README.md) · [站点、天气、费用](verification/trip-field-tools-2026-12-01/README.md) |
| 11 月 29–30 日 | 景区玩法和票务咨询、餐宿备选、真实分店的地图定位与逐段交通。[景区问答](verification/dialogue-quality-v1/visitor-guide-nov29/README.md) · [餐宿推荐](verification/venue-recommendations-2026-11-30/README.md) |
| 11 月 13–18 日 | 高德地点与路线、记账、行程修改、工作台和供应商查证逐步发布。各记录注明当时的 Sites 版本与检验范围。[11 月 13 日](RELEASE-2026-11-13.md) · [11 月 15 日](RELEASE-2026-11-15.md) · [11 月 18 日](RELEASE-2026-11-18.md) |

复验具体能力时，请对照记录里的源版本、运行环境、真实接口或固定回包。做新的行程改动要验证接受前后的版本、地图与列表、刷新后的读回及撤回结果。[项目开发约定](../AGENTS.md) · [团队执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13)
