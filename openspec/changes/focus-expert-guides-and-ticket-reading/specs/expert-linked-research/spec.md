# Spec Delta

## Purpose

将飞猪、美团的专业建议及其返回的页面线索用于完整回答旅行问题，在不重复检索大量平台的前提下，定向补齐价格、开放与活动信息，并保留页面读取范围及未确认条件，避免将参考攻略误作实时售卖结果。

## ADDED Requirements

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
