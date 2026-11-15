# 手机弹窗正文压扁修复 · 2026-11-14

已发布到原[手机试用地址](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site)，Sites **版本10**，源码 `89a07bc939ad9fd9ba008b16cc73440f4f8243dd`。发布记录见 `deployment.json`。沿用原网址、服务端环境和存档结构，服务工作线程缓存升至 v23。

## 问题与修复

用户在 iPhone 提供“新建一份行程”截图：标题与按钮可见，正文只有一条窄缝，无法正常填写。相同旧样式在本机 macOS 原生 WKWebView、390×750 视口重现：正文内容高499px，实际只有27px，整个弹窗184px高（`webkit-before.json/png`）。这说明上一轮仅用 Chromium 手机视口不足以发现这一兼容问题。

弹窗高度由内容决定，并有最大高度；正文继承 `flex:1` 的 `0%` basis，在本机 WebKit 下计算成过小的空间。共用 `.dialog-body` 改为 `flex:1 1 auto`，从内容计算初始高度，达到上限后仅正文纵向滚动；保留 `min-height:0`，增加宽度约束和长文字换行。标题、关闭及底部操作区保持可见；短提示不被强制撑满屏幕。

同一环境修复后正文高499px，弹窗656px高，城市、日期和人数完整可见（`webkit-after.json/png`）。这是实际渲染测量，未将 macOS WebKit 当作 iPhone 真机验收。CSS值含义可参考 [MDN flex-basis](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/flex-basis)。

## 验证与审图

| 检查 | 实际结果 |
| --- | --- |
| 原生 macOS WKWebView | 10项通过。新建、展开每日时段、短提示、调整时间、记账、更多菜单、创建保存；补充320×568长表单、390×440缩短高度、844×390横屏。正文可读、所有可见字段可滚动到完整显示、无横向溢出、底部操作可见。见 `webkit-results.json`。 |
| Chromium | 390×750、320×568、390×440、844×390，每种尺寸7项，共28项通过，零 pageerror。见 `chromium-results.json`。 |
| 现有地图/对话 | 五种尺寸的详情工作台边界、草稿恢复、短视口输入区检查通过；POI使用此前真实返回回放，只证明布局。见 `workspace-regression/layout-results.json`。 |
| 实际线上版本10 | 原生WebKit在原网址新建表单、320px展开长表单、创建真实空行程均通过；Chromium创建后刷新保留存档、从更多菜单再次打开表单、正文高度和零pageerror通过。见 `live-webkit-*.json/png`、`live-chromium.json/png`。 |
| 工程检查 | 官方Sites helper构建、服务工作线程5项测试、OpenSpec strict validate通过。GitHub CI账户限制未解决，不计为通过。 |

已查看原生WebKit修复前后、新建/记账/320px长表单/横屏时间窗口截图；正文、字段和按钮无遮挡。长表单截图显示滚动后的下半部分，不代表上方字段丢失。

原生 harness 使用独立非持久存储，不读取或修改用户浏览器的行程。时间和记账的布局测试用明确选择的成都演示行程，不计为新的模型、POI或路线实测。线上新建检查则通过真实入口保存普通空行程。

## 复跑

在项目根目录运行，浏览器模块按本机位置配置：

```sh
PLAYWRIGHT_MODULE_PATH=/Users/q/.codex/skills/huashu-design/node_modules/playwright node tests/dialog-layout-browser.cjs
node tests/dialog-layout-webkit.mjs
node --test tests/service-worker.test.mjs
npx --no-install openspec validate mobile-place-workspace --strict
```

WebKit脚本需要macOS、Xcode命令行工具和WindowServer访问；由 `tests/dialog-layout-webkit.swift` 创建真实WKWebView。当前Playwright版本不能在macOS13安装其WebKit浏览器，因此没有用Chrome替代WebKit断言。两个引擎复用 `tests/dialog-layout-scenarios.mjs`。

用户下一步：刷新或关闭原标签页后重新打开同一地址，再试“新建行程”和其他弹窗。无需清理浏览器数据。iPhone真机浏览器工具栏、键盘弹出和系统日期选择器仍待用户复验；本轮不把缩短视口或macOS WKWebView计作这些硬件场景已通过。
