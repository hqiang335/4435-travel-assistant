## ADDED Requirements

### Requirement: Trip requirements and travel profile
系统 SHALL 以当前旅行和本机长期偏好为两个可独立管理的范围。长期偏好跨行程可用，本次要求在原行程内跨对话可用。本次例外优先于冲突的长期偏好。

#### Scenario: One message with two scopes
- **WHEN** 游客同时说明平常的出行习惯和本次同行人的特别要求
- **THEN** 分别记录两条有来源的要求，并显示各自范围。换一趟同城旅行只继承长期偏好。

#### Scenario: View and change without chat
- **WHEN** 游客在行程设置或更多中添加、修改、删除要求，或调整其范围
- **THEN** 能查看保存结果，刷新后仍有效。删除本次例外可恢复原来的长期习惯。

#### Scenario: Correct or forget by conversation
- **WHEN** 游客明确更正或要求忘记某条记忆，随后重试或在另一标签打开先前的会话
- **THEN** 更新一次，过期的提案及摘要无法继续使用失效要求。纯提问、假设和助手的建议不自动成为用户偏好。

#### Scenario: Use in recommendations and planning
- **WHEN** 用户在新对话里找餐馆或统筹多日
- **THEN** 建议使用适用范围的最新要求，明确出发下限的时刻约束进入可接受方案的排程，原有固定预约获保护。

#### Scenario: Failed storage
- **WHEN** 偏好识别、存储或并发版本校验失败
- **THEN** 界面指明保存状态，保留可恢复的原记录，用户仍能手动管理。
