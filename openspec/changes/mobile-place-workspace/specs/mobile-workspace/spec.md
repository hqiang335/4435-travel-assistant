# Spec Delta

## Purpose

让游客在真实手机和桌面手机预览中获得连续一致的旅行工作台。地图、地点资料与助手会话共用可操作的屏幕范围，在打开、返回、横屏及可见高度变化时仍能阅读内容并触及主要按钮。

## ADDED Requirements

### Requirement: Stable workspace boundaries
系统 SHALL 在打开地点详情和助手时保留工作台的宽度、位置和地图容器，叠层与浮动入口不得脱离工作台边界。

#### Scenario: Map place details
- **WHEN** 用户从地图点击地点详情，再关闭详情
- **THEN** 地图和底部导航宽度不变，详情以同一工作台内的底部面板显示，选中地点和行程继续保留

#### Scenario: Desktop phone preview
- **WHEN** 用户在宽屏浏览器打开详情、AI 会话或历史
- **THEN** 界面维持居中的手机工作台，浮动助手按钮不会跑到浏览器边缘，也不自动切成桌面左右分栏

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
