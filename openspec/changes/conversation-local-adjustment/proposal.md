# Proposal
## Why
用户已于2026-11-28验收现有AI改程，授权第二步同一天范围内的对话式多站调整。当前单站操作和8轮循环无法稳定完成复杂需求；交通缓存失效后清空显示，偏好和图片交互也需完善。E03与执行清单读取仍404，以本轮用户确认方案为需求版本。
## What Changes
- 保留模型主导工具调用及现有上下文，扩展范围草案、多操作预览、持续修改、明确接受与撤回。
- 自动续接工具循环，保存阶段结果，区分中断原因并保留停止；交通后台更新不清空同一路段上次结果。
- 各类偏好加其他（500字），图片查看器、候选去重；支持保持天数整段改期，账目真实日期保留，移除演示入口。
## Capabilities
### New Capabilities
- `local-itinerary-adjustment`: 同一天明确范围的多站对话草案与受控提交。
- `travel-plan-refinement`: 后台交通、图片偏好与保持天数的计划改期。
### Modified Capabilities
无；旧单站能力继续保留，本变更增加联合流程要求。
## Impact
lib/conversation-agent、agent-runtime、trip-planner及局部校验模块；demo路线、聊天、偏好、图库和改期入口。复用现有地图/天气、TripStore及签名接受，不添加依赖，不改变分享隔离。
