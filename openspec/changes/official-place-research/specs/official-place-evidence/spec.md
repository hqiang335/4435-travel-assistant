# Spec Delta

## Purpose

让游客查询景点的价格、预约、开放及活动时，优先取得旅游平台整理的同地点资料，缺项再查官网；保留完整条件和来源，在信息不可得或日期不适用时表达明确边界，减少无增益检索等待，且能复用于其他城市和地点。

## ADDED Requirements

### Requirement: Topic directed official research
系统 SHALL 在旅游平台证据缺失所问事实或适用条件时，直接读取已核验官网相关栏目；未知官网不得凭搜索标题升级信任，栏目失败可用现有搜索有界回退。

#### Scenario: Known official column
- **WHEN** 用户询问有已核验栏目地点的票价、预约或当期活动，且平台正文缺项
- **THEN** 直接补读相关栏目，不等待美团／飞猪生成同类资料；攻略及餐饮原有能力仍可用

#### Scenario: Unlisted place and unsafe page
- **WHEN** 新地点未在目录内或页面跳转到非许可地址／返回验证码
- **THEN** 通用搜索仍可返回相关原文，但不得把可疑页当官方事实，不发送服务端凭据至网页

### Requirement: Complete scoped evidence
系统 SHALL 按完整段落、标题和表格条件选取资料，保留来源及读取时间；不得把别的地点、票种、人群或时段混入目标事实。

#### Scenario: Long price page
- **WHEN** 价格及预约天数位于长简介之后，或票价表有合并单元格
- **THEN** 目标字段及条件进入回答证据，成人、学生、团体及下午场保持原始对应关系

#### Scenario: Shared domain and other venue
- **WHEN** 同一官网包含两个景区或一篇文章列出多个分店
- **THEN** 只使用与目标身份匹配的内容；仅页脚提到目标不能证明正文属于目标

### Requirement: Conditional image reading
系统 SHALL 仅在相关文字不足且官方页面存在相关图片时传入实际像素，保留转录原文及条件，限制单次读取及等待，失败时不补造数字。

#### Scenario: Image price table and fine print
- **WHEN** 官网票价在图片而正文只有团体价格
- **THEN** 图片价格、票名和小字条件一起提取并引用；完整文字价格不重复读图

#### Scenario: Failed image or cancellation
- **WHEN** 图片下载／识别失败、过大或请求取消
- **THEN** 有限等待后返回已取得的有效资料或取消，不重复无限重试、不缓存失败为已确认事实

### Requirement: Date and availability boundaries
系统 SHALL 校验活动有效期、出行日期、星期停演与明确例外；未知适用性不得声称已确认。官网公布票价不等于指定日期在售价或余票。

#### Scenario: Ranged exhibition and performance exception
- **WHEN** 页面包含过期展览、未来演出列以及本周停演例外
- **THEN** 确定不适用条目排除；明确例外覆盖一般停演规则，日期与星期一致

#### Scenario: Published price without inventory
- **WHEN** 已读取官网票价但没有授权库存接口结果
- **THEN** 回答可提供公布价格及入口，不声称已确认余票、可预订状态或实付价

### Requirement: Measured reusable regression
系统 SHALL 保存三个目标景点和其他地点的准确性回归及调用耗时，标记真实接口、固定材料与未验证项；不通过地点专属答案满足测试。

#### Scenario: Comparable regression
- **WHEN** 完成工作流优化
- **THEN** 同题比较票价、预约、活动事实和耗时，失败样本保留，正文／图片／日期条件均有检查

### Requirement: General attraction source discovery
系统 SHALL 有界搜索旅游平台公开正文，缺项时补查场所网站等来源；不以存在已核验官网栏目为前提。存在搜索content字段不等于读到了票价，来源身份、平台起价和库存必须分开。

#### Scenario: Unlisted zoo with a thin search result
- **WHEN** 未配置地点的搜索结果只有标题、栏目链接或日期，没有所问价格
- **THEN** 继续读取相关正文，并可追踪相关栏目；不新增该地点专属票价或URL来通过回归

#### Scenario: Platform page without a venue website
- **WHEN** 没有官网但旅游平台存在同地点票务正文
- **THEN** 使用平台展示票价及实际链接，保留起价／票种限制；不把评论、附近景点或一日游套餐当成基础门票

### Requirement: Constrained ticket presentation
系统 SHALL 对简单票价问题输出有依据的票种列表和合并的注意事项，不按总人数推断成人数，不自动加入未请求的合计。其他问题按类型组织结构，不强制套票价模板。

#### Scenario: Generic price question with a party of two
- **WHEN** 仅知道同行2人且用户只问票价
- **THEN** 列出证据中的适用个人票种，不只列成人票、不计算两张成人票、不重复同一余票提醒

#### Scenario: Source bounds survive concise formatting
- **WHEN** 票种含下午时段、指定日及周五例外、优惠资格或平台起价
- **THEN** 这些条件随该票种保留并可追溯引用，不能为了精简改成无条件价格

### Requirement: Travel platform first retrieval
系统 SHALL 在读取官网栏目之前，优先搜索可读的旅游平台景点页和票务页。缺少票价、优惠资格或当期活动时 SHALL 从场所来源补充，不新增供应商接口。已经完整读取但仅包含套餐的页面 SHALL NOT 被当作空摘要反复补抓。

#### Scenario: Sufficient platform evidence
- **WHEN** 平台提供已绑定正确地点的普通票价及相关条件
- **THEN** 直接使用该证据，不要求地点具有官网或必须再搜索一次

#### Scenario: Platform sells only bundles
- **WHEN** 平台页面只包含门票与附加服务组合商品
- **THEN** 不把套餐价格列作普通门票，并在共享时限内寻找场所证据

### Requirement: Configurable reasoning for evidence-based answers
系统 SHALL 允许服务端为 DeepSeek 地点研究配置 off、low、high 或 max，默认 off，并按档位区分生成草稿与图片识别缓存。

#### Scenario: Selected place with high reasoning
- **WHEN** 服务端选择 high 且票价问题进入模型写作或证据复核
- **THEN** 对应请求显式启用思考并指定 high，写作与审校使用同一份已选证据边界。

#### Scenario: Existing configuration
- **WHEN** 服务端未配置思考档位
- **THEN** DeepSeek 请求保持关闭思考。

### Requirement: Ticket query scope and product provenance
系统 SHALL 区分查询时刻与游玩日期，根据具体缺项读取数据，并将票价绑定到有来源的场馆、商品、币种、计价单位与适用条件。

#### Scenario: User selects a different visit date
- **WHEN** 用户在旧行程卡明确指定新的票务游玩日
- **THEN** 研究与回答采用明确日期，仅在缺少地图身份字段时补证。

#### Scenario: Multiple ticket products with a matching amount
- **WHEN** 同一或不同页面列出相同金额的不同商品
- **THEN** 保留具有独立身份与条件的商品，并将公示、起价、选日价格、售卖状态分别取证。

### Requirement: Ticket evidence in mixed and attributed documents
景区研究 SHALL 按票种所在段落及其标题、时间范围和出处判断报价；单个歧义导航词不能否决包含有效价目表的页面。模型可提出引用原文的票价候选，但不得授予官方身份、推断指定日库存或将区间端点当成单价。

#### Scenario: Local tariff evidence survives a mixed navigation page
- **WHEN** 页面含售票区和其他服务，或新闻点名价格文件
- **THEN** 仅保留可在原文对应到所问实体、票种和适用条件的行，标注发布者性质，并单列仅供追查的线索和商品级拒绝理由

### Requirement: Evidence for each part of a place question
The assistant SHALL research each expressly named venue and requested admission or entry policy. A follow-up changing the ticket product SHALL recheck the missing product. A validated dated price and a verified sale status SHALL be tracked separately.

#### Scenario: Multiple parks and an undated public tariff
- **WHEN** a traveler asks for two named parks within a resort
- **THEN** each answer and source belong to the specific park and any unverified date or inventory remains qualified

#### Scenario: User-visible answer and citation
- **WHEN** answering a factual place question in the chat UI
- **THEN** each supported result links to a supporting page and the traveler can read it without seeing internal retrieval decisions
