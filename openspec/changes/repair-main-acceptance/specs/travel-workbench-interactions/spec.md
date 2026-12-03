## Purpose
使旅行工作台的地图、活动时长、地点照片和未知参考费用支持清晰可操作的交互，保留 main 工作台已有能力，并恢复用户已在 v15 验收的必要可用性。
## ADDED Requirements
### Requirement: Focused workbench interactions
界面 SHALL 保留地图侧栏，使用灰蓝底图；地图正常加载后不显示遮挡路线的底部图例及状态长条，加载、缺少位置及失败时保留紧凑状态和必要的重试入口；简单添加时长使用小时与分钟。
#### Scenario: Add a visit
- **WHEN** 用户添加一小时十五分钟的活动
- **THEN** 保存为75分钟，地图仍有侧栏，正常状态下不显示底部提示长条，今日仍能改期
### Requirement: Inspect photos and unknown costs
界面 SHALL 支持地点及助手照片查看，支持展开全部未知参考费用并进入对应地点记账。
#### Scenario: Inspect a photo
- **WHEN** 点击任一地点或助手照片
- **THEN** 展示大图，可切换和关闭
#### Scenario: Inspect unknown estimates
- **WHEN** 点击另有若干项费用待核验
- **THEN** 展开项目及日期，并区分参考费用缺失与实际账目
#### Scenario: Switch a transfer to walking
- **WHEN** 用户将路段改为步行，或自动方式选中步行路线
- **THEN** 步行不产生交通预计费用或待核验费用项，原有实际账目保持不变，其他收费方式缺少票价仍列为待核验

### Requirement: Simple manual place insertion
手动排入行程 SHALL 只要求停留时间及日期，不显示安排方式或新增一餐，不因已有待定午晚餐自动替换输入时长或填充餐段。助手中明确选店补全同一餐的能力继续保留。
#### Scenario: Insert an attraction or restaurant
- **WHEN** 用户打开景点或餐馆的排入行程表单，包括当天存在待定餐段的情况
- **THEN** 仅显示小时、分钟和日期；保存使用填写的停留时间与所选日期，现有待定餐段保持原样
