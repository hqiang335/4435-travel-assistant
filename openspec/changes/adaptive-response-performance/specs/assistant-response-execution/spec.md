# Spec Delta

## Purpose

让旅行问答依据任务复杂度、现有证据与事实风险选择执行步骤，在保持实体、出处、日期和关键约束准确性的前提下减少重复查询与串行等待，并提供可复核的实际性能证据。

## ADDED Requirements

### Requirement: Adaptive execution
系统 SHALL 对明确字段、上下文提取及确定选点问题使用无需额外协调的路径；复杂任务保留必要研究与行程校验，模糊请求不得误入快速路径。

#### Scenario: Known context
- **WHEN** 用户打招呼、询问刚才第二家名称、查询选中地点电话或要求整理上一答
- **THEN** 不重新执行完整供应商研究；需要语言转换时仅使用必要的模型调用

#### Scenario: Risk is independent of length
- **WHEN** 用户询问明天必须预约与否或修改行程
- **THEN** 即使问题很短仍执行对应的证据时效、语义或行程检查

### Requirement: Scoped evidence reuse
系统 SHALL 仅复用服务端保存的原始证据，保留实体分店、来源性质、采集时间、主题和适用日期；缓存有容量与时间上限，缺失或失效安全地重新查询。

#### Scenario: Follow up and invalidation
- **WHEN** 连续追问同一地点，或切换分店、日期、人数、预算及忌口
- **THEN** 相同有效资料复用，只补缺口；改变的条件重新判断，不把历史回答或客户端材料当事实缓存

#### Scenario: Dynamic facts
- **WHEN** 询问实时余位、库存或特定日期价格
- **THEN** 不以旧缓存保证当前有效，刷新动态材料并保留真实未知项

### Requirement: Risk based publication
系统 SHALL 始终检查引用与号码等确定字段，并仅对存在实质风险或冲突的段落执行额外语义审校；未核实的高风险草稿不得提前发布。

#### Scenario: Ordinary and sensitive content
- **WHEN** 一份回答同时包含有依据的景点看点与预约断言
- **THEN** 普通段落可先展示，预约段落需检查后展示；供应商原文存在本身不强制全文模型审校

#### Scenario: Review failure
- **WHEN** 审校超时、格式错误或支持关系校验失败
- **THEN** 区分失败原因，保留已验证内容及有效证据，重试复用成功阶段，不无条件放行草稿

### Requirement: Measured performance
系统 SHALL 记录路径、阶段、模型与工具次数、token、可获得的模型缓存与业务缓存、状态及有用内容首显、完整耗时与失败；报告重复样本的 p50/p95 及样本限制。

#### Scenario: Honest comparison
- **WHEN** 比较优化前后效果
- **THEN** 分开标记冻结资料、模拟运输、真实接口与真实浏览器，失败仍保留，不把加载提示计为正文或编造未测目标
