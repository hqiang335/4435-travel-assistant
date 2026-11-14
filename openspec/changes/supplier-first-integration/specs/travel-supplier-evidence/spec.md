# Spec Delta

## Purpose
使旅行助手通过已配置的美团和飞猪取得可追踪的旅行资料与建议，并将来源、适用范围、失败阶段和实际回答贡献清楚保留，允许用真实问题评测供应商增益而不混淆接口成功与事实正确。

## ADDED Requirements

### Requirement: Hosted supplier access
系统 SHALL 在实际应用后端调用美团与飞猪的受支持接入路径，凭据仅保留服务端，并区分未配置、鉴权失败、限流、超时、空结果和错类型。

#### Scenario: Hosted request
- **WHEN** 目标后端配置对应服务并收到只读旅行问题
- **THEN** 调用对应接口，记录提供方、工具、查询上下文与真实返回，资料进入回答链路

#### Scenario: Partial failure
- **WHEN** 一家超时或返回错误类型
- **THEN** 保留另一家可用结果和具体失败阶段，不把故障当全网无信息，不改变正式行程

### Requirement: Supplier provenance
系统 SHALL 区分供应商原文、结构化资料、平台建议和独立核验事实，保留真实来源与适用实体；来源优先级不代替证据判断。

#### Scenario: Advice without primary evidence
- **WHEN** 供应商返回推荐菜或预约建议但没有对应分店菜单或官方规则
- **THEN** 保留建议归属并按缺口补查，不冒充当前菜单、官方预约结论或原始游客评论

#### Scenario: Product and place mismatch
- **WHEN** 餐厅查询返回酒店或景区查询返回付费讲解商品
- **THEN** 区分结果类型，不当目标餐厅或基础入场票，坐标和实体未核对不得进入错误地图点

### Requirement: Traceable supplier evaluation
系统 SHALL 支持固定输入和模型规则的供应商独立、组合及Search补充对照，区分实时查询、真实返回回放与模拟失败验证。

#### Scenario: Contribution report
- **WHEN** 完成全城、攻略、预约和菜品固定问题评测
- **THEN** 报告原始返回、Agent输入、最终回答及来源贡献、错误与耗时；不以长度或HTTP成功判定通过

