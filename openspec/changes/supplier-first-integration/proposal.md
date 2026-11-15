# Proposal

## Why

第一层起点是美团、飞猪仅完成开发机探针且全城问题被缺中心点阻断；该层已在da9e4bd／Sites v15完成接入与实测。新的真实反馈显示双源等待、重复成稿、平台口吻堆叠、来源语义归属与预约／菜单依据仍需改善。用户现明确授权按第二层计划实施，不新增接口，并用子非订位、宽窄美食及原六题前后对照。

## What Changes

- 增加美团HTTP与飞猪官方客户端服务端适配，凭据隔离，保留原文、类型、来源和失败阶段。
- 打通城市请求、单地点攻略／预约／菜品的最小供应商回答路径，保留只读边界和高德实体核对。
- 共享原始能力与回答评测入口，固定问题对照独立供应商、组合和Search补充，保存真实与回放区别。
- 删除显式回答字数要求，保留完整主题及已有信息，未知预约不吞掉其他答案。
- 在实际托管后端验证并交付增益与能力边界报告；不接第三家新数据源，不扩大到交易。
- 第二层按领域主选和真实缺口补充，试验餐饮美团主选／飞猪按需；逐条保留证据与来源，预约和菜品按依据限定；前台综合信息并减少重复、内部过程与等待。

## Capabilities

### New Capabilities
- `travel-supplier-evidence`: 供应商调用、证据身份、故障处理、可追踪回答与能力评测。

### Modified Capabilities
- `place-discovery-navigation`: 增加城市范围且不依赖锚点；供应商候选核对后可操作。
- `assistant-conversation-memory`: 回答利用供应商资料、保留复合主题和来源，不以字数规定详略。

## Impact

影响 lib供应商适配、独立Node桥接、travel-assistant／place-assistant／skills、城市发现、受控评测脚本和现有回答渲染。保留现有Trip schema与接受保存链。源码基线7c81042；旧的未跟踪副本不处理。

需求版本为 docs/plans/2026-11-14-agent-capability-improvement-plan.md 的供应商优先修订版及本轮实施授权。Notion背景：[E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b)、[执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13)，读取时最后编辑于2026-11-14；旧来源优先级由当前请求替代。

第二层执行依据为docs/plans/2026-11-14-agent-layer-two-improvement-plan.md及用户本轮授权；第一层历史任务和证据保持原状，新增实施和实测单列。调用优先级是可回退策略，不是平台权威等级。
