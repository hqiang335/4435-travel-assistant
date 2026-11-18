# Proposal

## Why
整合版把手动时刻当作整站禁改，推荐动作重复，路线与讨论对象混淆。本轮采用 2026-11-18 用户确认的交互，解决实际验收中发现的问题；E03 与执行清单仍为团队背景，当前 Notion 页面不可读取，不声称已同步。

## What Changes
- 去除显式锁定与解锁，保留车票、预约、到店和手动时间约束。允许针对指定活动修改停留。
- 明确区分看地图、查路线、排入行程。讨论范围由用户主动选择，路线另选起点及交通方式。
- 加强天气入口，检查 AI 混合任务、相对时长、顺序优化、接受与撤回。

## Capabilities
### New Capabilities
- `assistant-place-actions`: 稳定讨论范围与明确的推荐动作、路线输入。
### Modified Capabilities
- `agent-itinerary-revision`: 定向编辑保留实际时间约束而不要求解锁。

## Impact
浏览器 demo、TripStore 兼容处理、AI 查询路由与确定性提案验证；沿用高德、和风、DeepSeek 和既有固定站点，不增加依赖或启用下雨调整。
