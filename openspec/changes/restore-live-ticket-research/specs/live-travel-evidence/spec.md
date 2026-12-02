# Spec Delta

## Purpose

让旅行者在自然对话中获得可追溯的票价、开放和演出时效资料，由主模型结合实际地点、日期和已知条件选择研究工具并综合回答。保留旅游平台商品页及官网原文的读取能力，有结果可用、有缺口可解释、有入口可继续，不把攻略参考价当选日成交价。

## ADDED Requirements

### Requirement: Model directed live information lookup
系统 SHALL 向当前主对话模型提供明确的时效资料查询能力，传递原请求、研究对象、日期及资料主题；不新增每轮强制意图分类，不要求用户先把地点加入行程或切换讨论范围。

#### Scenario: Ticket lookup from a day or a different place
- **WHEN** 用户在某一天或其他地点范围下询问明确景区的当前票价、开放或演出时刻
- **THEN** 模型可以直接调用对应研究能力，按该对象及实际查询日期读资料，正式行程、预算和已保存偏好不变

#### Scenario: Mixed resort and price request
- **WHEN** 用户同时询问多个园区的玩法和票价
- **THEN** 可以结合攻略与票务工具，保留各园区的商品与来源归属，不因问题含玩法而只返回攻略参考价

### Requirement: Source backed prices and actionable booking entries
系统 SHALL 查询实际官方资料及旅游平台票务页面，区分页面当前展示、起价、票价公示和选日结果；仅真实取得选日及票种证据时声明该日价格或余票。已发现的可核对购票入口须在资料成文与主模型综合后继续可用，入口本身不证明价格或有票。

#### Scenario: Public platform offer
- **WHEN** 实际读取到旅游平台商品页及票种价格
- **THEN** 保留价格口径、条件、来源链接与查询时间，不把团体最低价套到所有产品，不将攻略中的金额升级为实时售价

#### Scenario: Dynamic or blocked booking page
- **WHEN** 购票页需要选日或不能读到正文，而已经发现与地点匹配的有效入口
- **THEN** 保留可打开的入口和真实读取状态，继续有界补查其他来源；没有日历能力时明确未取得选日结果，不伪造完成、零元或售罄

### Requirement: Freshness and bounded partial recovery
系统 SHALL 对明确时效查询读取本轮资料，隔离不同地点、日期与票种；在单个来源失败时保留其余有效结果并交回主模型，不因无关网页或单个超时丢掉全部来源。

#### Scenario: Repeated queries with a failed source
- **WHEN** 重复查询同一对象，或一个平台超时而其他页面可读取
- **THEN** 能看到本轮读取与失败记录，沿用同一主模型回答机制，部分结果及链接仍可交付，不复述旧缓存当作新查询

