# 地图提示、步行费用与酒店天气修复

基于 main `7afdd5a300ed9efaf024a594881396bcc1d86817`（#70）。按用户 2026-12-03 的三项截图反馈修复，单独提交 PR，合并及发布留待后续。

## 地图底部提示

- 移除“虚线备选 · 实线已排”图例；正常 `ready` 状态隐藏底部状态提示，不再遮挡路线。
- 加载、地点位置缺失、离线／失败时仍能显示紧凑提示。手机受控失败时提示宽约 173px，重试按钮可用；点击重试恢复 `ready` 后再次隐藏。
- 桌面 1440×1000、手机 390×844 均已截图并检查，无页面横向溢出。

## 步行预算

- 手动步行、自动选择返回步行，以及尚在查询的明确步行路段，不生成交通费用或“交通参考费用未核验”项目。
- 骑行、公交、打车缺少金额仍维持待核验；原有实付记录不受影响。
- 浏览器通过真实交通菜单将第一段从打车改为步行，参考交通合计由每人 ¥45 变为 ¥30，待核验仍为 3 个地点，无新增实付。保存版本升至 v2，刷新读回仍是步行及同一费用状态。

## 酒店天气

- 酒店起终点的停留时间为零时，仍标记到达／出发时间所在的一个小时。
- 酒店位于锦江区，17:02 到达仅高亮 17:00–18:00，计算背景为 `rgb(234, 241, 228)`；18:00 后不延续高亮。次日 09:00 从酒店出发仅高亮 09:00–10:00。
- 未知时间、普通零时长活动及当天范围之外的酒店时间不生成高亮。普通活动仍按原区间标记。

## 构建前置修正

main 原有 `lib/answer-integration.mjs` 将 `answer` 声明为 `const`，随后在规范化预览时间表时赋值，导致生产构建报 `ILLEGAL_REASSIGNMENT`。单独提交一行 `let` 修正并补回归，验证完成阅读的答案能替换时间表且保持说明正文。

## 验证

- `npm test`：759 项，757 通过、2 项既有可选 bridge CLI 完整性检查因未安装该独立包跳过，0 失败。
- `npm run build`：生产构建通过。
- 修改的 JS／MJS 及测试文件 ESLint：0 错误，1 条未修改行已有的 `options` 未使用警告。
- `npx --no-install openspec validate repair-main-acceptance --strict` 及 `integrate-trip-field-tools --strict` 通过。
- `git diff --check` 通过。

本轮使用 `agent-browser` 驱动真实 Chrome，运行实际前端模块；地图 SDK、地点、路线、天气和游客会话均为隔离的本地夹具。截图中的灰蓝区域不含在线地理底图，天气值也不是实时预报；本轮不作为生产接口或实体手机验收。

## 复现

在仓库根目录运行 `node docs/verification/map-budget-hotel-weather-2026-12-03/fixture-server.mjs "$PWD"`，打开 `http://127.0.0.1:4189/`。在隔离浏览器控制台执行以下代码导入专用行程并刷新：

```js
(async () => {
  const trip = await (await fetch('/qa-trip.json')).json();
  const {LIBRARY_KEY} = await import('/demo/trip-store.js');
  localStorage.setItem(LIBRARY_KEY, JSON.stringify({
    schema: 1, active_id: trip.id, trips: {[trip.id]: trip}, undos: {}
  }));
  location.reload();
})();
```

打开地图检查提示区域；打开天气选择锦江区检查 17:00；选择第二天检查 09:00；通过第一段交通菜单选择步行，再打开费用并刷新。夹具端点 `/qa/fail-map` 和 `/qa/healthy-map` 可切换受控地图失败／恢复，仅供本地验收。

## 截图

- [桌面正常地图](desktop-map.png)
- [桌面酒店天气](desktop-hotel-weather.png)
- [步行后的费用明细](desktop-walking-budget.png)
- [手机正常地图](mobile-map.png)
- [手机酒店天气](mobile-hotel-weather.png)
- [手机地图失败及重试](mobile-map-retry.png)
