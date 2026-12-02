## ADDED Requirements
### Requirement: Retain last successful matching route
系统 SHALL 保留同一查询的最后成功路线及其耗时。更新失败或过期时标明旧查询及恢复入口；不同地点、方式和必要时间条件不得串用结果。
#### Scenario: Refresh fails
- **WHEN** 已有成功路线后更新超时或服务失败
- **THEN** 原路线保持可见，明确提示使用上次结果并可重试
#### Scenario: Query changes
- **WHEN** 起终点或交通方式改变
- **THEN** 不借用不匹配的上次路线，不伪造核验成功
