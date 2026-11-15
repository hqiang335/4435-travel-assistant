## ADDED Requirements
### Requirement: Optional daily ending time
系统 SHALL 默认不设置每日结束时间，允许用户后续指定或清除各日结束时间，保留旧有明确数值，所有排程路径遵守相同约束。
#### Scenario: Add without a deadline
- **WHEN** 新建行程未填写结束时间并添加结束晚于 18:00 的活动
- **THEN** 不因旧默认时间拒绝保存，刷新后空限制和活动均保留
#### Scenario: User chooses a deadline
- **WHEN** 用户设置或清除某天结束时间
- **THEN** 已设限制生效、清除后解除，保存支持读回与撤回，仍不能跨越当天日界线
