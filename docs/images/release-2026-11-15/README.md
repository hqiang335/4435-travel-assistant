# README 效果截图来源

图片未经内容改绘，均为实际产品界面；显示宽度只由 README 的 HTML 控制。浏览器手机视口不等于手机真机测试。

| 图片 | 来源与条件 |
| --- | --- |
| `desktop-workspace.png` | 2026-11-15，在原 Sites v25 的隔离浏览器中，通过“试试成都两日慢游 → 创建这份行程”创建。1440×960，真实高德地点、照片、底图与路线，无网络 mock。 |
| `mobile-map.png` | 同一真实行程切至 390×844，点击“行程总览”后拍摄。7 个活动、2 个园内子活动，`route_source=amap`。 |
| `daily-time.png` | 同一行程在 390×844 打开“每日时间”。DAY1／DAY2 结束时间实际输入值均为空，未为截图修改页面内容。 |
| `assistant-duration.png` | 原图 [v25 真实 UI](../../verification/response-performance/live-ui-v25/duration-390.png)。成都欢乐谷“大概逛多久？”的实际模型与来源回答；独立测试旅行通过持久化 API 初始化，问答未 mock。仅表示当次输出，不能据图保证所有日期的游玩信息。 |
| `agent-proposal.png` | 原图 [E03 第二轮反馈验收](../../verification/e03/feedback2/01-named-add-proposal.png)。真实“把方所加入 DAY1”调整预览，展示用户确认保存流程；这是 E03 阶段截图，不冒充 v25 新跑的模型规划结果。 |

当前网站：<https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site>。线上 v25 发布源码 `fde516f20d276df6012e273bf5e1b1fd6a101892`；模型、供应商、地图返回会随时间变化。截图不含本机密钥、登录令牌或私人行程。
