# Spec Delta

## Purpose

让旅行者用清晰、少量的辅助入口完成分享、备份和安装，理解账号与同步状态，在需要帮助时找到真实可执行的下一步。普通操作回到所属页面，异常说明只在发生异常时出现，保留既有存档和同步保护。

## ADDED Requirements

### Requirement: Focused auxiliary menu
系统 SHALL 仅在“更多”保留分享、下载备份、安装与帮助，已在行程、日期、费用和助手偏好中存在的操作继续通过原入口使用；只读分享仍不得编辑。

#### Scenario: Four useful actions
- **WHEN** 用户打开普通浏览器中的“更多”
- **THEN** 菜单最多四项，不重复列出行程切换、新建、日期、每日时间、预算、偏好、撤销和重做，原页面入口仍可操作

### Requirement: Legible account and sync state
系统 SHALL 按身份、同步与游客资料管理组织账号页，只在真实冲突时展示副本说明与关闭提醒动作；关闭提醒不删除副本。失败或离线不得显示同步成功，重试和导入沿用已有存档保护。

#### Scenario: Synced without phantom conflict
- **WHEN** 已登录账号正常同步完成
- **THEN** 页面显示账号和清晰同步说明，不显示隐藏的冲突按钮或误导性的“已查看副本”

#### Scenario: Review before dismissing conflict
- **WHEN** 两端同时修改产生保留副本
- **THEN** 说明副本产生原因、在行程列表或对话历史的位置，关闭提醒只清除通知，两个版本继续保留

#### Scenario: Offline and guest import
- **WHEN** 设备离线或同步失败，或用户主动带入游客资料
- **THEN** 提示本机数据状态和恢复方式；重新连接可重试，导入不删除游客原件且不重复创建已导入资料

### Requirement: Task based help
系统 SHALL 用实际例子说明讨论草案、可接受预览与已保存行程的差异，解释编辑、撤回、位置、预算和存储方式，并提供可用的主要操作入口；从帮助跳转后不被残留弹窗阻挡。

#### Scenario: Follow guidance into a real task
- **WHEN** 用户从帮助选择打开助手或进入地点、费用页面
- **THEN** 帮助关闭，目标界面可操作；文案正确说明接受后才保存、费用与位置的实际边界

### Requirement: Capability aware installation
系统 SHALL 优先使用可用的浏览器安装能力，否则提供 Android、iPhone／iPad、桌面 Chrome／Edge、Mac Safari 和不支持场景的可执行说明；独立应用窗口、内嵌页面和非安全连接有准确反馈，不把取消或失败当作成功。

#### Scenario: Native prompt accepted dismissed or failed
- **WHEN** 浏览器提供安装提示，用户接受、取消或提示调用失败
- **THEN** 分别显示确认待完成、取消后继续网页或可恢复说明；不重复使用已经消费的提示，只在浏览器确认安装完成后宣告成功

#### Scenario: Platform and hosting fallbacks
- **WHEN** 没有原生安装提示，或用户在已安装应用、内嵌页面、HTTP 局域网及不支持的浏览器中查看安装方式
- **THEN** 根据当前设备给出优先说明并允许查看其他平台，不强制所有用户换到 Safari，也不保证每个浏览器都能安装完整应用；保留书签或独立页面的替代操作

### Requirement: Current architecture documentation
仓库 SHALL 以当前实际入口、运行状态图、存储分区和工具逻辑说明产品，使用本轮实际截图替换首页过期展示；区分代码版本、历史验收和已部署版本。同步 GitHub 与合并 main 不得顺带部署魔搭。

#### Scenario: Read and verify the current release
- **WHEN** 用户阅读 README 或开发者按其中命令启动和验证
- **THEN** 能找到真实的讨论与提交路径、预算语义、账号及安装说明、当前架构流程图和测试证据，主分支可读到本轮内容，旧线上站不被声称已更新
