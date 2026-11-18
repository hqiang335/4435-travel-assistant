## ADDED Requirements
### Requirement: Explicit place actions and stable discussion
系统 SHALL 区分地点详情、排入表单和路线查询；讨论范围仅在用户主动选择后改变，并支持整程、单日、当日活动及搜索地点。
#### Scenario: Add a recommendation
- **WHEN** 用户点击推荐的排入行程
- **THEN** 直接显示日期、停留、类型及交通表单，保留原讨论范围
#### Scenario: Route selection
- **WHEN** 用户点击查路线
- **THEN** 明示起终点、出发时间与方式，支持行程或搜索起点；同点不查询，未指定方式不默认为步行
#### Scenario: Open another detail
- **WHEN** 用户查看另一地点详情
- **THEN** 原讨论范围不被静默替换，新的路线操作不沿用上一轮改程意图
