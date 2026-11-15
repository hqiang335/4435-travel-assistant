# Verification Report: responsive follow-up

当前验收见 `docs/verification/mobile-workspace/responsive/README.md`。用户新要求取代首轮桌面480px约束；现为≥960px全宽桌面、窄屏移动布局。手机聊天直接使用visualViewport，隔离地图；真实成都行程、可拖动气泡、面板动效、临时标记取消均已实现。

107项Node测试、8尺寸浏览器回归、6项原生WKWebView、地图选择生命周期、本地真实高德与DeepSeek三问及即时刷新保存通过。正式构建、TypeScript、OpenSpec strict、diff检查通过。原技能来源、截图和实测边界记录在当前报告。Sites版本12已发布，原网址双端布局复验通过（真实POI记录回放）；线上首次7站与路线成功，后续地点接口502超时，完整线上三问未通过。

| 维度 | 当前结果 |
| --- | --- |
| 完整性 | 7项新增需求均有实现；4.7包含发布、验收记录与同步，不等于所有外部服务可用性通过 |
| 正确性 | 工作台、表单、键盘隔离、拖动/动效、临时选择、真实模板有浏览器/单测证据；HTTPS部署确认成功；实体手机键盘与此次线上完整对话尚未验证 |
| 一致性 | 保留原生JS/CSS结构，≥960px桌面与窄屏移动重排，地点身份和父子关系复用既有校验；旧存档兼容 |

需求对应：Stable workspace boundaries → style.css/ui-interactions.js；Usable visible mobile viewport →共用dialog-body/响应式样式；Real hosted mobile trial →部署版本12与线上记录；Isolated keyboard-safe conversation → travel-chat.js；Direct manipulation and motion → ui-interactions.js；Temporary map selection lifecycle → map.js/app.js；Real starter trip → starter-trip.js及starter-trip.test.mjs。

保留WARNING：真实iPhone软键盘、地址栏变化、主屏幕模式尚由用户复验。macOS WKWebView和visualViewport模拟均不作真机证明。Sites到高德的超时与完整线上对话需复验；真实复合问题回答覆盖不足另记Agent质量后续，不夸大为完全达到参考产品。该变更保留打开，不归档。

---
以下为首轮及表单修复的历史验收记录；其中480px桌面方案和可见视口交集已被本轮替代。

# Verification Report: mobile-place-workspace

## Summary

| Dimension | Status |
| --- | --- |
| Completeness | 6项实施任务；原4项及新增2项手机反馈修复已完成；3项需求有实现，无删除或重命名需求 |
| Correctness | 3项需求映射到代码与浏览器证据；真机键盘/系统浏览器场景部分未验证，已交用户继续试用 |
| Coherence | 共用480px工作台与可见视口设计已实现；两个审图修正及地图入口调整已同步design；沿用项目JS/CSS与浏览器测试惯例 |

## Requirement implementation mapping

| Requirement | 实现 | 场景证据 |
| --- | --- | --- |
| Stable workspace boundaries | `public/demo/style.css:4`共享边界、`:102`固定工作台、`:437`对话、`:476`详情；`public/demo/travel-chat.js:15`地图入口复用 | 五种尺寸开关详情/对话前后矩形一致、气泡边界与对比度、线上详情返回同一会话 |
| Usable visible mobile viewport | `public/demo/travel-chat.js:27`工作台与visualViewport交集，resize/scroll监听；CSS安全区/长标题/正文滚动；`public/demo/assistant-blocks.js:24`图片保留空间 | 320/390/430、横屏、440px缩短高度、长标题、草稿重开、延迟照片后新回答可见；硬件键盘尚未验证 |
| Real hosted mobile trial | 当前Sites版本10，既有project_id与公开访问、服务端模型环境；`public/sw.js:1`缓存v23 | 首轮线上地点/模型证据保留；`docs/verification/mobile-workspace/dialog-feedback/deployment.json`与`live-*`补充版本10表单、创建和刷新保存验证 |

## Issues and limits

没有发现已验证范围内的阻断问题。保留1项 WARNING：真实 iOS/Android 键盘、浏览器工具栏与主屏幕模式未由硬件测试覆盖。后续按用户手机截图核对 `travel-chat.js` 可见视口、详情footer与安全区域，不能将Chrome尺寸测试算作真机通过。

本轮DAY1两站已顺路，真实返回不调整；没有重新计入提案接受/撤回测试。上线完整保留E03已有逻辑，其原工程证据独立保留。GitHub CI仍是既有账户限制，未宣称通过。

结论：实施和线上试用交付完成。通过的检查未发现阻断项；硬件场景部分未验证，变更保持可继续迭代，不自动归档。Notion E03、总计划、执行清单均已同步版本9、检查结果和真机待反馈。

## 追加反馈复验：常规弹窗正文

用户iPhone截图暴露首轮未覆盖的WebKit高度问题。在macOS原生WKWebView复现499px正文仅显示27px；`.dialog-body`由继承`flex:1`改为`flex:1 1 auto`，并约束宽度及长文字换行。修复后同尺寸正文499px，超出最大高度时正文滚动，标题及底部操作可见。

`Content-sized forms in a modal`场景映射到共用CSS与`tests/dialog-layout-scenarios.mjs`。原生WebKit10项、Chromium28项、原地图/对话5种布局、缓存5项及OpenSpec strict检查通过。已审查原生修复前后、新建/记账/320px展开长表单/横屏时间截图。版本10原网址复验WebKit新建、展开、创建，以及Chrome保存刷新和菜单重开成功。证据见`docs/verification/mobile-workspace/dialog-feedback/README.md`。

Notion E03、总计划和执行清单追加此反馈及版本10状态，PR #46保持草稿。仍保留真机iPhone键盘/系统选择器WARNING，不能用macOS WKWebView或缩短视口替代；用户刷新原网址继续验收。未改行程存储，123个原有未跟踪文件按哈希确认保留。
