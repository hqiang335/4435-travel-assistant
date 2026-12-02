# 工作台入口、账号与帮助验收 · 2026-12-02

对应 OpenSpec `clarify-workspace-controls`。以整合基线 `0ed1c6f` 上的当前源码进行本地验收；本轮更新 GitHub 并合并 main，不部署魔搭或 Sites。

## 实际改动

- 更多从十二项收敛为分享、下载备份、安装和帮助。旅行切换／新建、日期、每日时间、预算、偏好、撤销／重做继续使用所属页面入口。
- 账号按身份、同步、游客资料和退出组织。“已查看副本”原本被通用按钮样式覆盖 hidden 而意外显示；现在整个冲突区严格隐藏，仅真实冲突时显示副本去向与“关闭同步提醒”。
- 帮助按讨论、预览、接受保存解释操作，含可用跳转；补充手动编辑、位置、预算、同步与备份的边界。
- 安装优先调用浏览器能力，再提供各平台说明。取消、失败和安装完成分别处理，内嵌页面可打开独立页面，未把单次按钮点击称为安装成功。
- README 及三张 Mermaid / SVG 图按当前主模型工具循环、签名接受与浏览器最终保存重写；截图来自当前页面。

## 验证环境与边界

使用本地 Node / SQLite 预览 `http://127.0.0.1:48624`，数据库为隔离的内存库。Chrome 自动化会话 `workspace-before`、`workspace-peer` 使用随机生成的测试账号；不使用用户的真实账号、行程或设备坐标。桌面截图为 1920 × 1080，主要手机截图为 390 × 844。

行程样本由测试装置写入隔离账号分区，地点身份来自真实高德资料。界面截图未经拼接。README 的讨论回答来自一次真实 `/api/assistant` 请求（200，约 26 秒），以及偏好请求（200）；没有注入模型回答。问题明确要求只讨论、预算未定、不选餐馆酒店，回答显示“供讨论，尚未排入行程”。讨论前后正式 Trip 为版本 4，三站、预算为空，没有接受保存操作。

浏览器网络断开与两端冲突使用真实前端存储及本地账号接口。同步失败重试的展示另用受控组件状态验证，并不声称发生了真实服务端故障。平台 UA、安全上下文和原生安装事件为单元模拟；真实 Chrome 验证了说明页与内嵌 fallback，未执行 iOS、Android 或桌面系统的实际安装。

## 交互与数据结果

1. **更多及帮助。** DOM 动作精确为 `share / export / install / help`。帮助进入助手后弹窗关闭、输入可用；展开预算说明再进入费用页，弹窗关闭且费用页面可操作。移出的控件仍有原入口及事件处理。新页面在 390px 无文档横向溢出，讨论表格按既有可访问滚动区域横向查看。
2. **正常同步。** 账号页显示“已同步”，冲突区域 `hidden=true`、计算样式 `display:none`。身份、说明、按需导入和退出分区清楚，没有“已查看副本”。
3. **游客导入。** 同一浏览器先创建游客旅行，再登录并带入。游客原件仍为一份，账号增加对应旅行；第二次检查提示“暂无新的游客资料可带入”，没有重复创建。账号接口返回 200 并读到该文档。
4. **真实离线与冲突。** 两端基于同一版本离线修改预算为 500 和 700；先后联网后，云端主旅行保留 500，第二端另存 700 的“本机修改副本”。账号提示“有多端修改需要核对”；关闭提醒后显示“已同步”，两份 Trip 和云端 revision 3 均保留。后续资料展示测试不计为该冲突的覆盖。
5. **失败重试组件。** 实际 `accountControls` 连接受控的 error 状态，显示“同步未完成”及重试。点一次重试调用一次注入的 `workspace.sync()`，完成后显示“已同步”、隐藏重试与冲突。最初尝试的浏览器 network route 未覆盖 service worker 请求，实际仍是 200，该尝试没有计为服务端错误测试。
6. **安装。** Chrome 真实内嵌页面打开安装说明，优先展示桌面 Chrome / Edge，提供独立页面链接，五类设备／兜底说明均可展开。单元验证了 Android、iPhone、iPad 桌面 UA、Mac Safari、Windows Edge、Firefox、内嵌、HTTP、应用内浏览器、独立窗口、取消、异常、双击与 `appinstalled`。

## 当前截图与可编辑图

![桌面工作台与真实讨论草案](../../images/current/workspace-desktop.png)

<img src="../../images/current/more-mobile.png" alt="四项更多菜单" width="260"> <img src="../../images/current/help-mobile.png" alt="任务式帮助" width="260"> <img src="../../images/current/account-mobile.png" alt="正常同步的账号页" width="260">

<img src="../../images/current/discussion-mobile.png" alt="尚未保存的讨论草案" width="260"> <img src="../../images/current/install-mobile.png" alt="内嵌页面中的跨平台安装说明" width="260">

![真实冲突时说明副本位置及关闭提醒的效果](../../images/current/account-conflict-desktop.png)

[系统、对话循环及接受保存图](../../architecture/current/README.md) 保留 Mermaid 源文件与渲染后的 SVG。本轮逐张查看过原始截图与图形，未在截图中展示真实凭据。测试账号的 `example.test` 地址为生成样本。

## 工程检查

```sh
node --test tests/workspace-controls.test.mjs tests/workspace-sync.test.mjs tests/personal-budget.test.mjs
npm test
npx --no-install tsc --noEmit --incremental false
npm run build
npx --no-install openspec validate clarify-workspace-controls --strict
```

- 专项 24 / 24 通过；完整回归 707 项，705 通过、2 项可选检查跳过、0 失败。
- TypeScript、生产构建和严格规格检查通过。改动文件 ESLint 无错误；`app.js` 有四条原有警告。
- README、图说明、此验收页中的本地文件／图片链接通过检查。SVG 与 Mermaid 一一对应，不依赖 HTML foreignObject。
- Service worker 缓存升至 v54，加入两个新浏览器模块。没有改动预算计算、账号分区、冲突协议或签名提交接口。

[summary.json](summary.json) 记录范围、结果、截图及核心源码哈希。原始本地 DOM、网络观测与截图保存在被忽略的 `evidence/assistant-recovery/workspace-polish-2026-12-02/`；保留的最小公开资料为本页、汇总 JSON 及上面的当前截图，不提交测试密码或账号 Cookie。

## 规格对照

完整性：六项实施任务与五项新增需求均有实现和证据。正确性：八个场景对应上文菜单、账号三类状态、帮助导航、安装两类场景及文档发布；main 发布结果另由关联 PR 及最终 GitHub 状态确认。设计一致性：沿用共享控件、原同步逻辑、原导航和原保存机制，没有账号或数据迁移。

系统实机安装和真实远端服务故障注入没有执行；其覆盖是生命周期／平台模拟与组件状态验证，不扩大为线上成功率。规格结构检查与单元测试没有被当作真实供应商或生产发布的证明。
