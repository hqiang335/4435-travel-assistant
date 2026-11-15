# 手机工作台与 Sites 发布 · 2026-11-14

手机地址：https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site

当前线上为 **版本10**：修复用户iPhone反馈的常规弹窗正文压扁。原生WebKit复现后修复，10项WebKit、28项Chrome及线上新建保存检查通过；见 [弹窗反馈修复与截图](dialog-feedback/README.md)。以下保留首轮版本9工作台适配的记录。

Sites 版本 **9** 已发布，源提交 `c55394efae4aeb0699242dbdb35bd598b8ab0dc5`，发布记录见 `deployment.json`。GitHub 实现基于 PR #45 已合并的 main `2aaa396`，在 `codex/mobile-ui-sites` 单独保留；组员 #44 不在本轮范围。Sites 源只含应用与构建所需文件，模型通过服务端环境变量配置。本文件不包含密钥。

版本9仅清理发布源码中本机依赖软链接的跟踪，应用构建产物与已实测的版本8逐字节相同（SHA-256见deployment.json）；未重复计作一轮模型实测。

## 这轮改了什么

- 打开详情、对话和历史不再扩大整页。地图详情为同一工作台内的底部面板，返回保留地图和行程。
- 桌面手机预览、320/390/430px 与横屏使用同一最大480px工作台。浮动入口不再落在浏览器边缘；地图页将入口放在行程面板标题栏，避免遮住“详情”。
- 输入区按 visualViewport 与工作台可见区域定位；长标题可换行，发送及返回仍可操作。草稿、历史和当前存档结构保留。
- 迭代修复了打开详情导致外层页面上移、地图助手按钮对比度不足、旧推荐照片加载把新回答推到屏幕下方三个问题。
- 服务工作线程缓存升级到 v22，不清除 localStorage 或 IndexedDB。

## 实际验证

| 验证 | 结果与证据 |
| --- | --- |
| 五种浏览器布局 | 1440×960、390×844、320×740、430×932、844×390。打开/关闭详情前后工作台矩形一致，面板和气泡在边界内，无页面横向溢出；草稿与历史恢复，缩短高度后发送可见。`layout-results.json`。POI 详情使用此前真实返回回放，此组只证明布局。 |
| 异步图片与长标题 | 回放本轮线上真实回答，延迟远程照片加载；短的新回答保持在可见区，320px长标题不溢出，440px可见高度仍能发送。`chat-layout-results.json`、`latest-answer-stable.png`。 |
| 线上完整应用 | 全新浏览器正常入口创建成都行程，真实搜索并添加鹤鸣茶社/宽窄巷子，加载高德地图和路线；打开地图详情，真实 DeepSeek 查询人均80元以内茶馆，点推荐地图再返回同一对话，继续询问 DAY1，刷新保留历史与草稿。零 pageerror。`live/results.json`。 |
| DAY1 样本边界 | 本轮真实两站行程已经顺路，返回“暂不调整”、合计约15分钟；没有产生新提案，也未将此样本写成接受保存测试。E03已有提案/保存回归另见原验证记录。 |
| 构建与回归 | 两次 Sites 官方 helper 构建成功（第二次为审图后修正）；服务工作线程5项、数据/记忆/安全渲染5项通过；OpenSpec strict validate通过。GitHub CI之前受账户限制，本轮未将其宣称通过。 |

最终线上截图：

- `live/01-phone-welcome.png`：手机首次入口。
- `live/02-phone-map.png`：真实地图、路线与不遮挡详情的助手入口。
- `live/03-phone-detail.png`：宽窄巷子底部详情。
- `live/04-phone-live-answer.png`：真实茶馆推荐。
- `live/05-recommendation-detail.png`：推荐地点回地图。
- `live/06-phone-day1.png`：最新 DAY1 回答保持可见。
- `live/07-desktop-contained-chat.png`：宽屏仍为居中手机工作台。

## 用户继续试用

首次打开可选“开始一份旅行”创建成都行程，再添加鹤鸣茶社和宽窄巷子。重点反馈详情的返回、输入时键盘遮挡、上下滚动、横屏和助手入口。手机与电脑本机地址的存档各自独立；本轮没有新增云同步。真机 iOS/Android、真实键盘、浏览器工具栏及添加到主屏幕后体验尚待用户反馈，本轮仅为 Chrome 手机视口与高度模拟。

开发检查命令（浏览器模块路径按本机环境设置）：

```sh
node tests/mobile-workspace-browser.cjs
node tests/mobile-chat-layout-browser.cjs
DEMO_URL=https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site node tests/mobile-site-live-browser.cjs
node --test tests/e03-data-memory.test.mjs tests/service-worker.test.mjs
npx --no-install openspec validate mobile-place-workspace --strict
```
