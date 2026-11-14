# place-discovery-navigation Specification

## Purpose

使游客利用当前地图数据完成景区内探索、餐厅与茶馆比较以及可执行导航。推荐和路线保留真实实体、商业字段与来源，追问变化能产生相关的新候选和准确乘车步骤。

## Requirements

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
