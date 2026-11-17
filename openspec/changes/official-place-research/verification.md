# Verification

日期：2026-11-18。变更：`official-place-research`。本地实现与验证完成，随后已推送 PR #47 并发布 Sites v26；未归档。详细结果见 [回归报告](../../../docs/verification/official-place-research/RESULTS.md)，后续线上证据见该报告第 8 节。

## Completeness

- 实施任务 7/7 完成。第3.3项先被外部写入审批拒绝；用户明确批准精简摘要后，两页Notion均成功追加，未改原有待办。
- 5项新增要求均有实现，9个场景均有代码／自动测试／真实回归证据。
- 最终298/298 Node测试通过；相关ESLint、构建、OpenSpec严格结构验证和git diff检查通过。结构验证不替代事实核对。

## Correctness

| Requirement | 实现位置 | 场景证据 |
| --- | --- | --- |
| Topic directed official research | `lib/official-sources.mjs`、`official-research.mjs`、`supplier-routing.mjs` | 已知栏目先读；未知站点不升级；验证码／跨域／取消测试；最终9问0次平台生成调用 |
| Complete scoped evidence | `official-document.mjs`、`research-excerpts.mjs`、`research-evidence.mjs` | 熊猫完整55／27／14条件；合并表格；不同城市／POI／熊猫谷；目标章节及展览表格行 |
| Conditional image reading | `official-vision.mjs`、`official-image-detail.mjs` | 文字足够不读图；图片失败不缓存；最大体积、内容哈希、实际像素、同请求细节图；真实workerd合成传输通过 |
| Date and availability boundaries | `place-fact-validation.mjs`、`official-answer-check.mjs` | 跨年／季节／离散日期／周三例外；7个适用节目；168指定日周五条件；图片专名未知；公布价不证明库存 |
| Measured reusable regression | `scripts/verify-official-place-research.mjs`、`tests/official-place-evidence.test.mjs` | 同配置9问基线与优化；完整失败记录；合成跨城市留出；机器指标、逐项判断与最后确定性回放分开 |

共享研究模块用于现有地点助手的共享回答分支和全局研究流程；原工具流程也复用新的researchPlace。本地九问只覆盖本机地点后端；后续另有三次线上 API 和一次真实浏览器／Coordinator 问答，证据与计时分开。

## Coherence

- 目录只保存实体和栏目，不保存价格答案；通用段落／表格／日期逻辑处理新地点。
- 使用现有DeepSeek凭据与Search/Fetch，按需加一个视觉请求；不新增美团／飞猪接口。
- 公开网页无凭据，有页数、字节、并发、超时和缓存边界；18秒是研究阶段预算，不是全链路SLA。
- 未改UI布局、未处理已有副本、未关闭其他OpenSpec／Notion待办；用户随后授权的 Sites v26 发布另有记录。

## Remaining limits

无阻塞本地交付的CRITICAL问题。以下WARNING保留，不计为事实已核实：

1. **视觉小字仍会误识别**：最终金额10/10不是小字全对；图片专名缺少官方文字佐证时输出未知，不能凭模型自评保证可读。
2. **来源覆盖不完整**：川博动态展览直读失败、第三方补充缺一个展厅；欢乐谷完整预约与熊猫当日活动未核实；实时库存全未核实。
3. **性能样本有限**：最终九问中位21.239→8.175秒，非多轮随机统计；最后图片专名保护仅做真实结果的确定性回放，0网络，不混入实时计时。
4. **上线验收有限**：Sites v26 发布及三项 API／一次浏览器抽查完成，尚无真实移动端或第四地点回归；线上本次仍没有调用供应商生成接口，不能据此证明 FlyAI 全链路正常。

无需额外更改模型或供应商才能使用本次改进；上述缺口只能继续以来源与明确未知呈现。
