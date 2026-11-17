# Proposal

## Why

使用反馈4及11月16日真实对照发现：已取回的官网价格被裁剪，栏目检索漏掉展览／演出，价格图片没有进入模型；同域不同景区、票种及适用日期也会混用。用户于2026-11-17授权优化并回归三个景点，要求可推广且不增加美团／飞猪接口。

## What Changes

- 票价、预约、开放与当期活动优先读取经地点绑定的官网栏目；普通攻略和餐饮维持已有供应商策略。
- 保留完整相关段落、表头及条件；栏目链接按主题发现，失败有界回退到现有Search／Fetch。
- 仅在目标字段缺失且官网含相关图片时传入实际图片，用已有DeepSeek模型读图，保留识别限制。
- 用程序校验地点归属、票种条件、日期区间和演出停演例外；公开票价与实时可售／余位分开。
- 保存同题真实接口及冻结材料回归，分开衡量检索、成稿和总耗时；以其他地点样本验证通用性。

## Capabilities

### New Capabilities
- `official-place-evidence`: 官网资料发现、读取、按需视觉提取和有条件事实进入回答的规则。

### Modified Capabilities
无。已有会话与改程行为不变；本次细化研究资料入口。

## Impact

影响place-research、supplier-routing、research-evidence、共享回答入口、测试及研究文档；不修改Trip schema，不接入新交易接口。基线main 1f8bcc3，既有未跟踪副本保留。

需求背景：[E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b)、[执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13)，2026-11-17读取；旧“景点一律飞猪优先”仅在本次官方事实问题范围内由用户最新授权替代。旧supplier-first-integration质量任务4.3不因此关闭。
