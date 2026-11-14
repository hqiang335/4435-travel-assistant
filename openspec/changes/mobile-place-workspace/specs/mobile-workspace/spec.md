# Spec Delta

## Purpose

让游客在真实手机和桌面宽屏中获得连续一致的旅行工作台。地图、地点资料与助手会话共用可操作的屏幕范围，在打开、返回、横屏及可见高度变化时仍能阅读内容并触及主要按钮。

## ADDED Requirements

### Requirement: Stable workspace boundaries
系统 SHALL 在打开地点详情和助手时保留工作台的宽度、位置和地图容器，叠层与浮动入口不得脱离工作台边界。

#### Scenario: Map place details
- **WHEN** 用户从地图点击地点详情，再关闭详情
- **THEN** 地图和底部导航宽度不变，详情在手机以底部面板、桌面以右侧面板显示，选中地点和行程继续保留

#### Scenario: Desktop workspace
- **WHEN** 用户在至少960px宽的浏览器打开应用、详情、AI会话或历史
- **THEN** 页面使用完整宽屏，行程在左、地图居中、资料或助手在右；没有480px手机外壳，开关面板不使地图画布跳变

### Requirement: Usable visible mobile viewport
系统 SHALL 在窄屏、横屏和键盘导致可见高度变化时保持关闭、返回及发送按钮可触达，正文可独立滚动且不产生页面横向溢出。

#### Scenario: Narrow and short viewport
- **WHEN** 使用 320px 手机宽度、横屏或缩短可见高度并输入长问题
- **THEN** 标题和正文可换行，输入和发送区留在可见范围，返回后草稿及会话保留

#### Scenario: Content-sized forms in a modal
- **WHEN** 用户在WebKit或Chromium打开新建行程、编辑时间、记账或简短提示弹窗
- **THEN** 正文按内容获得可读高度；内容较多时仅正文纵向滚动，表单字段不会横向撑开面板，关闭及底部操作保持可触达

### Requirement: Real hosted mobile trial
系统 SHALL 提供已部署的 HTTPS Sites 地址供手机访问，并保留既有站点身份、访问范围和浏览器存储兼容性。

#### Scenario: Open on a separate phone
- **WHEN** 用户通过发布的链接在手机打开站点
- **THEN** 可新建旅行、查看真实地点并打开助手；不会声称手机已拥有本机地址的行程，也不会把电脑视口测试称为真机验收

### Requirement: Isolated keyboard-safe conversation
系统 SHALL 在手机聊天打开时隔离底层页面，按实际可见视口定位输入区。
#### Scenario: Keyboard pans and shrinks viewport
- **WHEN** 聚焦输入导致visualViewport同时缩短并产生offsetTop
- **THEN** 聊天覆盖整个可见区域，消息仍可滚动，发送和返回可用，地图和底部导航不可见；收起键盘和返回不丢草稿

### Requirement: Direct manipulation and motion
系统 SHALL 提供可拖动入口和尊重减少动画偏好的过渡。
#### Scenario: Move the launcher
- **WHEN** 用户拖动助手入口到另一侧或用箭头键移动
- **THEN** 入口留在安全边界内，松手贴边且不误开对话；点击仍可打开
#### Scenario: Open and close panels
- **WHEN** 用户打开或关闭资料、聊天或改变行程面板高度
- **THEN** 播放短促可打断过渡，不因流式回答重复播放；减少动态效果时不播放

### Requirement: Temporary map selection lifecycle
系统 SHALL 将临时查看标记与行程标记分离。
#### Scenario: Dismiss a selected place
- **WHEN** 关闭地点卡或点击地图空白处
- **THEN** 临时绿色名称消失，原行程编号保留，先前未完成查询不会重新打开卡片

### Requirement: Real starter trip
系统 SHALL 通过真实POI详情建立成都两日推荐行程，并使用实际路线服务。
#### Scenario: Create from recommendation
- **WHEN** 用户选择推荐行程与日期并创建
- **THEN** 每站具有可核验的高德ID和坐标，茶社与书店展示真实父子关系；交通不使用示例15分钟，预订和支出为空
#### Scenario: Provider unavailable
- **WHEN** 关键POI获取失败或身份不符
- **THEN** 不创建半成品或模拟行程，旧行程保留并可重试
