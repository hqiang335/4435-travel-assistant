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

### Requirement: Domain routing with bounded complementary research
系统 SHALL 根据问题领域、已得材料和具体缺口选择现有来源，优先试验餐饮美团主选、飞猪按需补充，避免每问固定双源；来源失败不清空可用证据，不新增API。

#### Scenario: Restaurant primary sufficient
- **WHEN** 子非订位或宽窄美食从美团取得适用材料，剩余缺的是官方规则或当前菜单依据
- **THEN** 不为凑齐两家调用飞猪，针对依据使用已有Search／Fetch；事实未确认仍保持未知

#### Scenario: Primary content unavailable
- **WHEN** 主来源无适用实体／内容、超时或错类型，而互补来源对缺口有适用能力
- **THEN** 在本轮预算内补查并记录理由，保留其他成功资料；查空不例行写入正文

### Requirement: Claim scoped support and source identity
系统 SHALL 将内容绑定到支持片段、实体、日期和来源性质；引用ID合法不等于事实核验，供应商AI原文与未读取网页必须分开。

#### Scenario: Attribution without Meituan
- **WHEN** 本轮只有高德和飞猪材料
- **THEN** 不将任何内容称为美团提供，高德菜品标签不升级为当前菜单，供应商建议的引用定位其原文记录而不是无关POI链接

#### Scenario: Reservation and dishes boundaries
- **WHEN** 仅有订位建议、附带购票链接、旧分店菜品或一般菜系建议
- **THEN** 不断言强制／免预约、实时余位、当前在售或品牌招牌，且不因某项未知丢掉其他适用内容

### Requirement: Measured research latency and diagnosis
系统 SHALL 记录来源、基础查询、补查与成稿耗时、路由和失败阶段，复用适用资料并减少无增益等待及整篇重写。

#### Scenario: Compose once after evidence selection
- **WHEN** 研究已取得适用证据或达到明确停止条件
- **THEN** 根据筛选证据完成回答，不仅为扩写重复调两家；取消传播至后续工作，失败保留原始阶段信息

#### Scenario: Before after evaluation
- **WHEN** 比较子非、宽窄美食和第一层固定题
- **THEN** 固定证据回放与实时完整链路分别记录，不以更短答案、HTTP成功或个别快样本证明普遍质量与性能提升

#### Scenario: Conditional review failure
- **WHEN** 成稿后的条件审校未能通过格式或引用校验
- **THEN** 不自动放行可疑草稿或隐式重试，保留失败；公开响应只提供安全的阶段、原因代码与版本，不暴露模型原文或凭据

#### Scenario: Strict inside recommendation
- **WHEN** 用户明确只要景区内部餐厅
- **THEN** 每个推荐实体须有适用地图范围依据或逐店明确的场内位置说明；分店名和供应商全篇场内标题不足为证，未知范围不能混入主推荐


## ADDED Requirements

### Requirement: User-facing product and advisory scope

The assistant SHALL keep current listing prices attached to a purchasable product and preserve the distinction between a date-independent listing and selected-date inventory. The assistant SHALL use applicable supplier guidance for discovery, distinguish inside from nearby, and prioritize the options that fit the traveler's request.

#### Scenario: Search and landing page disagree

- **WHEN** a search representation and the current supported marketplace landing page disagree on a group minimum
- **THEN** the assistant uses a matching product on the cited landing page or continues to other evidence, and distinguishes the visit date from the listed amount

#### Scenario: Lodging after a dining question

- **WHEN** a traveler asks for nearby accommodation after discussing food inside a park
- **THEN** the assistant changes to lodging discovery, uses room offers when a stay is specified, and returns sourced location alternatives when a supplier is unavailable

#### Scenario: Choosing a meal inside a venue

- **WHEN** the map lists outlets and a travel supplier describes themed areas or food choices
- **THEN** the writer can use attributed qualitative guidance, seeks more evidence where location matters, and keeps unconfirmed outlets separate from map actions

### Requirement: Specialist guide authorship

The assistant SHALL use the traveler's current request, its conversational referents, scoped preferences and the applicable saved stop to select the author of a place guide. It SHALL present the specialist's useful original wording, order, named links and qualifications in the main answer. A complementary specialist or web lookup SHALL serve an identified need. A guide SHALL NOT write the itinerary or use generic nearby map discovery.

#### Scenario: Detailed sightseeing with a saved stop

- **WHEN** the traveler asks for a detailed guide with compatible trip and long-term preferences
- **THEN** the sightseeing specialist receives those conditions and the unique matching scheduled visit, and the traveler can read the useful guide sections and links without opening a source

#### Scenario: Mixed guide and changing conditions

- **WHEN** a sightseeing guide also requests specific local dining advice and a dated operating notice
- **THEN** the coordinator can consult both specialists and search for that notice, preserve attribution, and mark unverified conditions without suppressing usable advice

#### Scenario: Failed or irrelevant specialist

- **WHEN** a specialist fails or returns advice for a different place
- **THEN** the assistant tries applicable alternatives within the request budget and identifies the actual author and remaining gaps

#### Scenario: A visitor asks what performances to see and whether admission is separate

- **WHEN** the selected attraction supplies the subject and the question asks for practical choices, even without the word guide
- **THEN** the primary travel guide supplies identifiable options, location clues and trade-offs where available. Dated prices and inventory use separate evidence. The chat displays the reviewed guide text once and identifies its actual author.

#### Scenario: A selected venue table omits the platform link

- **WHEN** a selected passage names a venue in plain text and the original provider document links that same name to a single destination
- **THEN** the guide preserves the provider's named link. Venues without a matching link retain their available names and location clues.

#### Scenario: Short overlap between authenticated guide queries

- **WHEN** multiple valid guide queries reach the local FlyAI bridge while both execution slots are occupied
- **THEN** the bridge admits a bounded number of pending queries in arrival order, removes cancelled queries, and returns a rate limit when the wait expires or the queue is full. The assistant attributes any fallback answer to the provider that supplied it.

### Requirement: 供应商选店资料展示前复核
系统 SHALL 在首段展示前检验平台资料的范围、餐宿要求和来源。复合问题的行程由主模型使用已审核的资料和正式行程编排。

#### Scenario: A shop consultation returns a different itinerary
- **WHEN** 餐馆或酒店子题返回其他景点行程、未核验的天气、促销和少量有关的门店资料
- **THEN** 只选与子题及约束相符的原文与门店，将其作为候选资料。复核失败时说明缺口，任何流式或最终回答均不会采用无关攻略。
