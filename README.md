# 4435旅游助手

两人协作开发的旅游 Agent，目前从原型 v1（界面暂名“慢行”）继续迭代。演示城市为成都、两日、两人；这些是测试默认值。

仓库地址：[hqiang335/4435-travel-assistant](https://github.com/hqiang335/4435-travel-assistant)。当前代码已有的功能与日程中计划新增的功能分别记录，不能将日程当作完成状态。

## 11月5日手机界面候选

运行 `node scripts/preview-design-demos.mjs`，打开 <http://127.0.0.1:4185/design-demos/> 比较「A 今日慢行」和「B 地图随行」。Windows 可双击 `scripts/start-design-demos.cmd`；不需安装依赖或配置密钥。手机同 Wi-Fi 体验、研究材料、截图和待共同填写的选型记录见 [设计比较说明](docs/design/2026-11-05/README.md)。两版是独立设计 Demo，未替换当前 v1，未接真实地图或 LLM。

## 项目资料与协作

- [项目现状](docs/PROJECT_STATUS.md)：当前能力、待实现内容和资料优先级，开工时先读。
- [每日 Schedule](docs/planning/SCHEDULE.md)：第二轮日程的可搜索版本，附 [Word 原件](docs/planning/旅游Agent_每日Schedule_11月_第二轮调整.docx)。
- [协作流程](docs/planning/COLLABORATION.md)：Issue、分支、PR、互查、合并与交接，附 [Word 原件](docs/planning/旅游Agent_GitHub协作流程.docx)。
- [PRD](Midterm_2026-10-23/02_Product_PRD.md) 与 [调研报告](Midterm_2026-10-23/01_Research_Review.md)：按日程中的需求编号、验收编号和章节定位。

领取 Issue → 更新 main 并建立任务分支 → 实现与自测 → 提 PR → 另一人检查 → 合并并验证体验版本。仓库提供任务和 PR 模板；每日 Issues 另按确认后的日程创建。

## 已实现范围

- 当日行程与高德地图双向选中，地图点位按高德 JS 地点服务在线查询。
- 手动添加、删除、排序、修改时长、跨天移动；已完成事项和锁定预约保护。
- “多停留 45 分钟”规则候选，最多两个方案；差异预览、接受、保留原计划和持久化最近一次撤回。
- 本机保存、只读快照链接、复制、导出、恢复示例；不提供账号同步或实时共编。
- PWA 图标和安装说明；离线仅显示本机行程及自有界面，不缓存第三方地图、地点或代理响应。

## 真实与模拟的边界

高德底图和查询到的真实地点位置为在线资料。人民公园附近的休息、午餐和住宿是自建模拟活动，只标记示例区域。地图虚线表达游览顺序，不代表道路、步行或公交路线。

停留时长、交通、费用、预约与 Agent 建议均为自建合成输入。天气、自由对话模型、实际票务、真实导航及营业时间核验尚未接通。未知交通时间向后续排程传播待核验状态；未知费用不当作 0。

## 本地配置

先安装 Node.js 24 LTS，再克隆并安装依赖：

```sh
git clone https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
```

将 `.env.example` 的两个变量填写在 `.env.local` 中：`AMAP_JS_KEY` 和 `AMAP_SECURITY_JS_CODE`。前者是 Web端 JS API Key，后者是配套 securityJsCode。该文件不进入 Git。托管环境通过 Sites 环境变量配置，安全密钥只用于同源服务代理，不进入浏览器资源。

网页 Key 与 Web 服务 Key 不可互换，因此示例地点通过 `AMap.PlaceSearch.getDetails` 查询，而不是拿网页 Key 直接调用普通 REST 接口。生产部署域名确定后，应在高德控制台核对域名限制与服务权限。

## 运行与验证

```sh
node scripts/preview-local.mjs
```

保持预览进程运行，另开一个终端执行检查：

```sh
npm test
npm run build
```

本机预览为 http://127.0.0.1:4173 。标准开发命令为 `npm run dev`；当前电脑的 macOS 版本不能启动 Cloudflare 本地运行时，兼容预览使用相同的浏览器源码和地图代理逻辑。实际云端路由在发布后另行验证。

浏览器检查脚本为 `tests/browser.cjs`，使用当前环境已有的 Playwright；截图在被忽略的 `qa/` 目录。新设备上需设置自己的 Playwright 安装位置后运行。

GitHub 的 CI 在 PR 和 main 更新时运行现有单元测试及构建，无需地图密钥；真实地图和手机交互仍需人工体验。现有浏览器检查脚本含原开发机的 Playwright 路径，迁移到其他电脑前需适配。

## 手机上体验

1. 打开发布链接，选人民公园，点地图标记和行程卡确认双向联动。
2. 修改停留时长或顺序，再选择“多停留 45 分钟”。
3. 查看两个方案的差异，分别尝试保留、接受和撤回。
4. 在“更多”中选择添加到主屏幕。iPhone 可从 Safari 的分享菜单添加。
5. 重开检查本机行程；离线时应显示离线说明，地图不伪装成已更新。

发布版本沿用 `.openai/hosting.json` 中已有站点身份；访问方式按已确认的“免登录体验链接”设置。研究资料与问卷不属于公开发布内容。
