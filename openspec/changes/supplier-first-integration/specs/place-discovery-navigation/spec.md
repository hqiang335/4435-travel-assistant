# Spec Delta

## MODIFIED Requirements

### Requirement: Intent aware discovery
系统 SHALL 区分全城、景区内、附近、沿途，按正餐／茶馆等类别搜索并核对身份、范围和排除项，完整查询参数参与缓存；明确全城时不要求中心地点或街区，优先使用已配置且适用的美团／飞猪资料，高德核对可操作实体。

#### Scenario: Followup changes
- **WHEN** 用户在宽窄巷子找正餐与茶馆后要求人均80元以内、不要甜品、换几家
- **THEN** 类型、预算及已展示候选影响新结果，资料不足时仍展示可证实的候选和具体取舍

#### Scenario: City without anchor
- **WHEN** 用户明确询问整个成都餐厅，未选地点或上一轮选中了某家店
- **THEN** 进入成都全城推荐，不继承周边半径，不因缺街区循环追问；未知价格不标为符合硬预算

#### Scenario: Text evidence without map binding
- **WHEN** 资料明确对应城市、分店和范围，但尚未匹配高德ID
- **THEN** 可保留有来源的文字建议，不生成错误地图／导航／行程动作；实际错分店或范围外候选先排除


#### Scenario: Specialist recommendations determine the map
- **WHEN** a traveler asks for hotels or restaurants in a city, inside a site, or near a landmark, including follow-ups changing the budget
- **THEN** the assistant requests recommendations from Fliggy for lodging or Meituan for dining with the actual constraints, presents the platform answer and links once, and looks up only its named venues in AMap
- **AND** cards and markers use the same confirmed branch IDs in recommendation order; an ambiguous branch stays in the text without a map action, and a failed map lookup preserves the answer

#### Scenario: Specialist unavailable
- **WHEN** the preferred service cannot return recommendations
- **THEN** the assistant identifies the unavailable service and attributes any alternative to its actual source; a failure cannot produce unrelated nearby candidates or a fabricated room rate

#### Scenario: Different branch labels at the same location
- **WHEN** a supplier uses a landmark outlet label while AMap uses another name such as a flagship label
- **THEN** compare the actual merchant and category, city, street address or location relative to the same verified landmark, and competing branches returned by merchant-name lookup
- **AND** a supported unique alias appears with both names and the location basis; if multiple stores remain plausible show them for disambiguation without automatically binding one

#### Scenario: A numbered street address and a nearby intersection describe the same venue
- **WHEN** the supplier gives a numbered address and the same merchant is listed on the map under a nearby intersection
- **THEN** a precise geocode for the supplier's actual city and door can corroborate the outlet; the card may show the distance between the two locations
- **AND** different buildings, low-precision geocodes and routes measured by car or on foot cannot establish a matching street address
