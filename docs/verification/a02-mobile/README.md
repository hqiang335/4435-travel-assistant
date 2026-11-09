# A02 首轮手机改版验收

对应 [Issue #7](https://github.com/hqiang335/4435-travel-assistant/issues/7)。对照基线是 [#41](https://github.com/hqiang335/4435-travel-assistant/pull/41) 的 215667b。截图使用同一成都样例和相同尺寸的 Chromium 手机视口。

| 手机视口 | 地图与定位 | 地点记账 |
| --- | --- | --- |
| 320 × 568 | [改前](screenshots/before-320-map.png) · [改后](screenshots/after-320-map.png) | [改前](screenshots/before-320-detail.png) · [改后](screenshots/after-320-detail.png) |
| 390 × 844 | [改前](screenshots/before-390-map.png) · [改后](screenshots/after-390-map.png) | [改前](screenshots/before-390-detail.png) · [改后](screenshots/after-390-detail.png) |

[个人预算进度](screenshots/after-320-budget.png) · [卡片记账标识](screenshots/after-320-place-expense-card.png) · [地点账单和分摊](screenshots/after-320-place-expenses.png)

## 复核步骤

在仓库根目录运行 `node scripts/preview-local.mjs --host 0.0.0.0 --port 4187`，用同一 Wi‑Fi 下的手机打开终端显示的地址。未配置高德时使用示意地图。

1. 打开成都样例，检查默认地图、日期切换、地图编号与行程卡双向选中。收起、展开或切换底栏后检查阅读位置。放大后点十字准星回到示例蓝点，缩放应保留。用旁边的总览按钮恢复全图。
2. 人民公园详情 → 记一笔 → 金额 100 元 → 全体同行人。新成都样例的住宿份额为 120 元，新增我的份额为 50 元。费用页应显示 ¥170.00 / ¥600.00，已用 28.33%。回到「今日」，点「已记 1 笔」核对备注、原金额和分摊。刷新后检查记录，撤回后检查卡片标识和预算。
3. 从「更多」新建两天的行程，在「地点」选择示例地点，排到不同日期。切日期、改起止时间、刷新并撤回，检查各天的点位和安排。
4. 在成都样例分别给人民公园和宽窄巷子延长 45 分钟。对比第一天的两种休息方案和第二天的单一顺延，检查固定预约保护和原有编辑能力。

## 验证范围

- `npm test` 共 67 项通过。
- `tests/mobile-diagram-browser.cjs` 在 320px 和 390px 通过，覆盖定位按钮、面板、记账、个人预算、新建与编辑。
- `tests/mobile-today-browser.cjs` 受控接口回归通过，覆盖旧行程迁移、交通重试、预约冲突和撤回。
- 本轮地图和定位验收使用示意数据。真实高德、GPS 和生产构建待验证，本机安装生产构建所需依赖时 npm 下载超时。
