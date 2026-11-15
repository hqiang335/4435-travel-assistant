# Spec Delta

## MODIFIED Requirements

### Requirement: Readable actionable responses
系统 SHALL 将正文、地点、路线、提案及依据按清楚层次呈现，支持地图联动，进度由实际执行事件产生。回答按信息价值决定详略，结论优先，避免过期无关详情及重复提醒；安全内容渐进显示，小标题、列表、表格和引用在手机端可读。

#### Scenario: Rich answer
- **WHEN** 助手返回候选、乘车步骤或调整建议
- **THEN** 先回答用户决策，展示有差异的建议与动作，无裸 Markdown、无依据的排名或伪造检查记录，不设固定字数或推荐数量配额

#### Scenario: Streaming lifecycle
- **WHEN** 正文分段到达，用户上滑阅读、取消、断线或重新打开历史
- **THEN** 已确认内容不重复、不静默改写、不强抢滚动；未完成状态可辨认，来源仍对应本消息，历史和业务按钮保持可用

#### Scenario: Safe formatting
- **WHEN** 回答含小标题、混合列表、表格、外链及不完整 Markdown
- **THEN** 正确呈现层次与序号，表格局部滚动，HTML和危险链接不执行，整体页面不横向溢出
