# Spec Delta

## MODIFIED Requirements

### Requirement: Readable actionable responses
系统 SHALL 将正文、地点、路线、提案及依据按清楚层次呈现，支持地图联动，进度由实际执行事件产生；采用适用的供应商内容，按问题、证据和用户详略要求组织回答，不设显式字数／句数配额。

#### Scenario: Rich answer
- **WHEN** 助手返回候选、乘车步骤或调整建议
- **THEN** 先回答用户决策，展示有差异的建议与动作，无裸 Markdown、无依据的排名或伪造检查记录

#### Scenario: Compound place question
- **WHEN** 用户同时问特色、预约和停留时间，供应商能回答部分主题
- **THEN** 有用内容、来源和贴士进入最终答案；未知预约只影响该项，按缺口补Search，不覆盖整份回答

#### Scenario: Synthesized answer with accessible provenance
- **WHEN** 用户问订位或景区内餐饮，系统取得多个来源或部分查空
- **THEN** 正文直接回应用户决策，不例行输出平台逐家建议、查空和候选排除过程；卡片和tips不重复正文，来源与被采用的原文片段按需可访问且不执行上游HTML

