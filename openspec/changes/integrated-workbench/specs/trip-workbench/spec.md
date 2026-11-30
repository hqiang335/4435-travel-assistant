## Purpose
提供统一的旅行工作台，在本机行程与现有 AI 基础上，保留已验收的固定安排、交通比较、实付记账、删除、独立分享、小时天气及按安排日期设置时间的能力，并确保不同编辑路径遵守同样约束。

## ADDED Requirements

### Requirement: Fixed arrangements share timing semantics
系统 SHALL 在手动和 AI 排程中使用相同的最晚到达、车站首尾与返程缓冲规则；缺少开始时刻不编造午夜时间。
#### Scenario: Reservation arrival window
- **WHEN** 预计到达晚于预约开始但不晚于最晚入场
- **THEN** 允许安排并以实际到达开始；超过最晚入场则拒绝
#### Scenario: Missing first clock
- **WHEN** 每日开始和首站时刻均为空并请求 AI 调整
- **THEN** 请求补充开始时间，原计划不变

### Requirement: Actual ledger survives itinerary changes
系统 SHALL 仅统计实付预算，支持删除消费和整份本机行程；移除或替换地点保留原消费。
#### Scenario: Replace paid place
- **WHEN** 未锁定地点已有消费并被替换
- **THEN** 消费逐字保留并关联原地点，不因付款自动锁住地点

### Requirement: Private independent sharing
系统 SHALL 提供只读和独立副本分享，载荷排除账目、原个人预算和手填费用，保留父子地点关系。
#### Scenario: Share grouped itinerary
- **WHEN** 分享含景区内子地点和消费的计划
- **THEN** 接收端保留层级但没有原消费；只读无费用入口，副本独立编辑

### Requirement: Weather and contextual time inputs
系统 SHALL 保留真实小时天气的相关时段、缺项与失败提示，并按安排日期展示时间选择器。
#### Scenario: Future activity clock
- **WHEN** 在未来行程日设置车站、酒店、景点或每日时段
- **THEN** 日期为对应行程日；未设时间可定位当前时刻；取消不写入
#### Scenario: Weather missing or cancelled
- **WHEN** 天气缺失、取消或刷新失败
- **THEN** 不伪造晴天，不清空行程，匹配的旧数据明确标注可重试

### Requirement: Existing assistant and safe acceptance remain available
系统 SHALL 保留现有真实查询、导航、记忆及单日提案，接受后实际保存、读回、刷新并可撤回。
#### Scenario: Accept integrated proposal
- **WHEN** 用户接受有效且未过期的 AI 提案
- **THEN** 校验签名、版本、偏好与完整目标日，保存结果与账目并支持撤回；过期或冲突拒绝
