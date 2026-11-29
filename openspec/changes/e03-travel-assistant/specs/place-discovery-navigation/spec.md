# Spec Delta

## Purpose

使游客利用当前地图数据完成景区内探索、餐厅与茶馆比较以及可执行导航。推荐和路线保留真实实体、商业字段与来源，追问变化能产生相关的新候选和准确乘车步骤。

## ADDED Requirements

### Requirement: Useful place facts
系统 SHALL 保留提供方实际返回的分类、评分、人均、营业、照片、父地点与入口信息，缺失字段不伪造，也不在正文堆叠无用空栏。

#### Scenario: POI versions
- **WHEN** 高德 v3 或 v5 返回商业字段
- **THEN** 详情、模型输入和卡片保留对应值，单位和来源一致

### Requirement: Intent aware discovery
系统 SHALL 区分景区内、附近、沿途，按正餐／茶馆等类别搜索并核对身份、范围和排除项，完整查询参数参与缓存。

#### Scenario: Followup changes
- **WHEN** 用户在宽窄巷子找正餐与茶馆后要求人均80元以内、不要甜品、换几家
- **THEN** 类型、预算及已展示候选影响新结果，资料不足时仍展示可证实的候选和具体取舍

### Requirement: Concrete navigation
系统 SHALL 解析用户明确的起终点及交通偏好，将真实路线的站名、方向、乘坐站数、换乘、出入口和步行段用于卡片与导航。

#### Scenario: Named destination
- **WHEN** 从鹤鸣茶社导航到宽窄巷子或成都东站
- **THEN** 正确定位目的地，卡片与地图引用同一路线，真正缺起点时只补问起点

#### Scenario: Unavailable transport
- **WHEN** 路线缺时刻支持、出入口或耗时
- **THEN** 保留已取得步骤并说明影响，不编造站点、出口或精确节省时间

### Requirement: Travel advice from the original request

The assistant SHALL interpret the traveler's original request, relevant conversation and trip state, and distinguish directions between named places, discovery around an area, a new itinerary draft and a requested change to saved activities. It SHALL bind recommendations to their own products, venues and applicable dates.

#### Scenario: Common questions before adding activities

- **WHEN** a traveler with an empty trip requests a route, one nearby restaurant or an initial walkthrough for the day
- **THEN** the corresponding read-only service returns route instructions, a suitable restaurant or a workable draft without requiring saved stops or making changes to the trip

#### Scenario: Admission and exhibition attribution

- **WHEN** a supplier lists multiple products for the same audience or describes several branches of an attraction
- **THEN** the assistant preserves the product and venue identity, verifies time-sensitive reasons for recommending a particular branch and withholds details without matching support

#### Scenario: A decision subject to party, mobility or location constraints

- **WHEN** a traveler names the group buying normal admission, supplies amounts for a budget split, asks for a public entrance, needs short walks with rests, or asks for an area to stay in
- **THEN** the assistant uses the traveler's own conditions, computes totals from applicable unit prices or quoted amounts, verifies walking legs against actual park gates and returns, and selects accommodation guidance at the requested level of detail
- **AND** unclear product identity, seasonal transport and missing route details keep their uncertainty when the answer is shown

#### Scenario: Reuse a verified geographic read

- **WHEN** a traveler opens a place detail, its automatic summary and the conversation about the same selected POI within the freshness window
- **THEN** the assistant may reuse a short-lived server-validated read bound to the same city and POI, and records actual provider attempts separately from reuse
- **AND** a change of destination, date, mode or field set remains a separate route or search, and a daily rejection stops immediate retries only for the affected service

#### Scenario: Public access to a feature within a site

- **WHEN** the map lists operating hours for an interior feature of a gated attraction
- **THEN** sightseeing recommendations and their cards omit the map hours as evidence of public entry
- **AND** a timing question distinguishes ordinary gate admission, time already inside, the feature's own schedule and separately documented sessions for the relevant date

#### Scenario: Lodging around the actual departure

- **WHEN** a traveler wants an area for local activities and onward transport
- **THEN** the current question, corrections, prior user statements and explicit departure in the saved itinerary establish the actual station or terminal
- **AND** walking and transit claims are grounded separately; an unspecified station prompts a focused question and an unavailable connection cannot be replaced with a route to another station

### Requirement: Destination guide and directory

The assistant SHALL choose sources and presentation for the current request and its conversational referents. Guide answers shall identify relevant experiences and give a practical choice. Directory counts shall state their category and geographic scope.

#### Scenario: Guide after discussing prices

- **WHEN** a traveler asks what a previously selected place contains or what is worth doing after a price question
- **THEN** the assistant retrieves venue introductions, directories or travel experiences, as appropriate to the new question, preserves the selected place and presents a compact mobile answer with working source references

#### Scenario: Distinct traveler constraints

- **WHEN** the visitor asks for relaxed choices, a specific exhibit theme, a verifiable walking route, or an actionable reservation entry
- **THEN** the assistant uses the relevant source and response type, preserves useful material across failures and labels the access actually supported by the source
