# Tasks

## 1. 供应商后端适配
- [x] 1.1 实现美团HTTP与飞猪桥接客户端、统一来源与错误分类；focused tests覆盖配置缺失、空结果、超时、错误类型和取消。证据：tests/travel-suppliers.test.mjs、tests/flyai-bridge.test.mjs共16项通过。
- [x] 1.2 实现受鉴权Node官方CLI桥接并在目标托管环境验证景点与语义真实请求；记录版本、部署及失败证据，不泄漏Key。证据：hosted-v14/smoke-poi.json与live-chat-v14/city_restaurants.json，实际Sites→Vercel→官方CLI通过，原文进入聊天。

## 2. 最小回答链路
- [x] 2.1 城市请求在anchor前分流，供应商结果进入Researcher及单地点子助手；测试全城与复合问题、部分失败、Search补充、只读不改Trip。证据：tests/supplier-assistant.test.mjs 12项及既有相关31项通过。
- [x] 2.2 来源、供应商原文与有用贴士在回答/前端可见，移除显式篇幅约束；浏览器检查真实结果及历史兼容。证据：browser/drawer-replay.json、table-rendering/、live-chat-v15/；50处引用生成链接，不代表外部目标逐一打开或事实已独立核验。

## 3. 实测与交付
- [x] 3.1 实现固定六类问题与R0–R5对照脚本，保留raw→Agent输入→answer；验证默认不调用、实时与回放标记及失败归因。证据：scripts/verify-supplier-integration.mjs、tests/supplier-integration-harness.test.mjs；真实执行结果另行验收。
- [x] 3.2 在实际后端完成美团/飞猪独立与组合、按缺口Search的真实样本；人工核对全城、攻略、预约、菜品增益并保存边界报告。证据：hosted-v14/六题，HOSTED-COMPARISON.md六题×六组，35答案/1writer失败；实际聊天证据另列。官方预约/当前菜单未可靠补齐，不计作能力已全通过。
- [x] 3.3 运行适用回归、构建及OpenSpec严格校验，发布并验证原网址真实供应商回答链路；记录部署与未通过项。证据：169项Node回归、真实workerd兼容、相关ESLint/构建/严格校验、版本15发布及真实UI重点复测；v13失败保留。
- [x] 3.4 交付测试结果、运行说明、能力边界与对应Notion进度；完成状态均以证据为准。证据：docs/verification/supplier-integration/RESULTS.md、README.md、DEPLOYMENT.md，Notion E03及执行清单已同步。
