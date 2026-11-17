# Verification

## 当前结论：Sites v28（2026-11-18）

按用户最新要求改为旅游平台优先、官网补缺；本次10/10任务完成，8项要求及15个场景均有实现／测试或真实回归证据。下方v26记录保留其历史结论，当前范围以下述新增检查及[最终证据目录](../../../docs/verification/attraction-source-fallback/README.md)为准。

| 新增要求 | 实现 | 验证 |
| --- | --- | --- |
| General attraction source discovery | `lib/attraction-web-research.mjs`、`place-research.mjs` | 未配置官网、薄摘要补读、同名异地、评论／套餐／VR父商品过滤；真实动物园及无官网配置实验 |
| Constrained ticket presentation | `lib/ticket-presentation.mjs`、`assistant-research.mjs`、`agent-skills.mjs`、`assistant-fast-path.mjs` | 两人不等于两成人；泛问票价列出已找到的票种，未问合计不计算；保留起价、图片条件、日期及引用；复合问题仍使用一般流程 |
| Travel platform first retrieval | `lib/attraction-web-research.mjs` | 一次平台Search优先；足够则不读官网；缺已发现票种金额／优惠资格时补查；完整套餐页不重复Fetch；18秒研究预算不等于端到端SLA |

- **完整性**：最终309/309 Node测试、相关ESLint、OpenSpec严格校验、生产构建及差异检查通过。真实workerd合成传输检查通过，不代表所有图片小字准确。
- **准确性**：动物园及原三景点真实接口回归保存；中间套餐错价、VR错价和慢请求也保留。v27线上发现学生商品无价格时提前停止的缺口，v28已增加自动回归并修复。
- **界面与速度**：动物园v27手机宽度真实流程3.272秒；v28欢乐谷完整流程11.484秒、后端9.573秒，输出8收费票＋2免票，0成稿模型调用、1次图片识别，旧缓存未命中。390/320像素无横向溢出，未进行真机测试。最终v28本地动物园／欢乐谷为0.961／3.829秒，不与线上混算。
- **发布与同步**：Sites v28已发布原网址；PR #47承载修改，未合入main；获用户授权的两页Notion摘要追加成功。GitHub Actions仍有startup_failure、0 jobs，不能称为CI通过。
- **一致性**：没有新增美团／飞猪接口，没有新增动物园专属URL或价格答案。保留原来的完整正文、官网栏目、按需读图及日期校验；既有无关副本和其他任务保持不变。

当前没有阻塞此次实现交付的CRITICAL问题。WARNING保留：平台与官网价格不证明日期库存；平台登录页覆盖不完整；OCR小字及活动专名仍有限制；预约／活动和复合回答仍有措辞冗余，活动目录不完整；地图卡原有一致性任务未纳入本次解决；PR仍待独立验收及可运行的远端CI。

## 历史结论：v26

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
