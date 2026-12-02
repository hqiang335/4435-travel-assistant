# Spec Delta

## Purpose

将飞猪、美团的专业建议及其返回的页面线索用于完整回答旅行问题，在不重复检索大量平台的前提下，定向补齐价格、开放与活动信息，并保留页面读取范围及未确认条件，避免将参考攻略误作实时售卖结果。

## ADDED Requirements

### Requirement: 由专家链接读取商品日期价格
系统 SHALL 沿飞猪本轮返回的票务与商品链接读取同一商品的公开首屏或 SKU 数据，将票种、日期区间和价格绑定；不能把未读到 HTML 日历等同没有选日数据。无需旅客手动提供商品链接。

#### Scenario: 首屏缺项但 SKU 可读
- **WHEN** 已知飞猪商品首屏组件失败或缺少价格，而公开 SKU BASIC 与价格数据可读
- **THEN** 系统取得票种对应关系，并批量读取目标日期的 SKU 价格；按分换算为元，保留资格和实际可售状态，不把内部数量声称为真实余票张数

#### Scenario: 无目标日期或需要验证
- **WHEN** 返回数据未覆盖目标日，或接口要求登录或验证
- **THEN** 系统保留具体缺口与其他有效资料，不使用其他日期冒充，不绕过登录或验证

### Requirement: Follow expert page leads before search
系统 SHALL 优先读取本轮专家返回的同地点公开链接，跟进内嵌票务页；仅对仍缺失的事项补查。默认使用最多两个旅游平台，明确比较更多平台或运营方指定唯一渠道时可按问题扩大范围并记录原因。

#### Scenario: Outer page only has venue name
- **WHEN** 飞猪返回的景点页外层只有标题、内嵌票务页有成人与学生票价
- **THEN** 助手沿内嵌页读取并绑定各自票种和金额，不先搜索其他平台，不将学生或附加项目价格当成人门票

#### Scenario: Missing field after direct read
- **WHEN** 已读页面只有攻略或部分所问字段
- **THEN** 助手保留可用内容，仅补查缺项，并在通常一至两个平台内给出可取得的结果

### Requirement: Keep page observations and reading limits distinct
系统 SHALL 区分正文读取失败、交互页面、被截取内容、被排除的不相关商品与日期未选择；页面展示价保留票种、人群、套餐和起价标记，不推断指定日期可售或余票。

#### Scenario: Display fare without selected date
- **WHEN** 页面显示成人票 55 元起但未显示请求日期的可售价格
- **THEN** 回答展示该可读票价及适用条件，集中说明未取得选日价或库存，不笼统声称无法获取任何票价

#### Scenario: Unreadable or unrelated page
- **WHEN** 链接需要验证、读取超时或仅含另一景区商品
- **THEN** 不用该页证明本景区价格；保留准确读取状态与可用入口，按缺项尝试第二个平台

### Requirement: Verify across venue types and repeated questions
稳定性验收 SHALL 覆盖不同城市、场所类型、问法与复合问题，保留真实初始结果、失败分类、修复和复测，不以单个景点成功或 HTTP 200 代替任务完成。不把无选日能力或上游访问限制伪装为已修复。

#### Scenario: Generalized fix and holdout
- **WHEN** 新景点暴露同地点商品解析、关联项目误报或任务交接缺陷
- **THEN** 增加可复现回归，修复共性代码，并用原题重复及另一城市未参与修复的场所检验，没有可用实时证据的字段保持准确未知
