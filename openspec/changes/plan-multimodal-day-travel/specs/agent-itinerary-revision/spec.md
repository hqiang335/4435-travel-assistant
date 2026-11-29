## ADDED Requirements

### Requirement: Day travel mode selection
系统 SHALL 根据行程层级、起终点、已有选择和实际可查询的出发时间为每一段评估交通，顺序比较、日程、地图及导航应使用一致的路线。

#### Scenario: Local and cross-city legs
- **WHEN** 两站属于同一景区分组，或地点相近且有便于步行的实际路线
- **THEN** 默认使用步行，较远或实际步行绕行的路段比较高德返回的公共交通及驾车耗时，保留手选方式

#### Scenario: Incomplete journey
- **WHEN** 出发时刻待定、部分方式无路线或供应商不可用
- **THEN** 指明可以核对的方式及缺口，完整总耗时只在各段都有依据时展示

#### Scenario: Explicit bicycle leg
- **WHEN** 游客把相邻两站之间的交通切换为骑行
- **THEN** 系统 SHALL 保存该路段选择，按高德自行车路线显示距离、耗时并重算后续到站时间，地图和手机导航对应骑行，刷新、撤销及重做可读回相应选择
- **AND** 骑行路线不可用时，保留手选并显示未知耗时；只有明确选择骑行的路段才会查询此方式

### Requirement: Transport-only revision
系统 SHALL 区分交通咨询、安排交通与重排地点。仅安排交通时保持既有地点顺序、停留、景区分组和固定事项，给出逐段结果。

#### Scenario: Follow-up on accepted order
- **WHEN** 游客在调整顺序后询问各站间最快通勤或要求安排交通
- **THEN** 按正式行程逐段作答，咨询只读，需要修改时以签名预览接受保存并可撤销，已一致时直接给出逐段结果

#### Scenario: Manual selection and changed origin
- **WHEN** 游客手选过方式，或交通建议对应的出发站后来改变
- **THEN** 保留手选设置，只在相应起终点继续使用助手保存的建议
