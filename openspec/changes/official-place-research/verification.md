# Verification

## 原生联网对照补充（2026-11-20）：研究完成，生产泛化缺口仍开放

新增8题×3流程首轮及3题×3流程重复，共33次真实完整路径调用；另有5次保留原文结构的抽取诊断。首轮现有／原生普通／原生深度的后端中位数为7.454／5.049／10.898秒。普通原生联网补回部分核心信息；深度联网重复出现“周六即特定日”和欢乐谷长者120元（同哈希官网图为80元），不能将原生自由答案直接替换产品输出。

已增加对照脚本、逐例人工评估、工具事件与引用区间、来源复核、重复耗时、图片哈希及原始失败证据。结构抽取诊断找回部分产品天数，但未解决找源和完整日期范围；accepted条数不是准确率。建议原生普通模式辅助发现来源，正文／商品层级／日期校验／按需读图保留受控流程，尚未实现或完成混合流程端到端验收。没有产品代码修改、部署或新增美团／飞猪接口，既有CRITICAL缺陷与未完成项保持开放。

[实验结果、技术讨论与建议流程图](../../../docs/research/deepseek-native-web-search-2026-11-20.md) · [可复跑证据](../../../docs/verification/native-web-search-2026-11-20/README.md)。本轮脚本和文档检查范围见证据README；不以此替代产品验收。

## 最新补充：长隆流程审计仍未通过（2026-11-20）

本地度假区完整查询已执行2次Search＋3次Fetch，但最终0篇网页进入答案；线上Sites v28相同问题／地点／访问日复现5次web调用、10.742秒，只返回高德资料。不是未调用搜索。核心断点是名称窗口匹配、官网线索未保留、官网直读依赖既有绑定，以及缺少按园区／商品／票种／日期的字段级互补。具体野生动物世界对照1.664秒输出14行票价，但串入其他园区商品，仍属CRITICAL错误。人工URL对照与离线别称回放只定位问题，不计为自动检索成功。

[实际流程图与根因](../../../docs/research/chimelong-query-flow-2026-11-20.md) · [证据与耗时](../../../docs/verification/chimelong-query-flow-2026-11-20/README.md)。本轮没有产品代码变更、新接口或部署；旧验收任务不因此变成通过，修复保持待完成。

## 当前结论：五城市留出审计发现CRITICAL问题（2026-11-18）

使用`official-place-research`已有规格重新审计。完整应用入口15次真实调用及3次部署版浏览器API复测完成；**泛化验收不通过，不应按下方历史结论归档为全面验证通过**。本轮只测试和记录，没有产品修复或新部署。[详细调研](../../../docs/research/attraction-generalization-2026-11-18.md) · [证据目录](../../../docs/verification/attraction-generalization-2026-11-18/README.md)

- **Completeness**：历史实施任务10/10是此前范围的完成记录；本次票价、预约、活动信息未达到完整验收。8问存在明确错误，7问部分可用或信息不足。不得将15次成功返回等同15次事实正确。
- **Correctness / CRITICAL**：苏博把黄牛新闻金额当门票；迪士尼1日／2日／早鸟条件丢失；红山夜间活动混入普通门票；4项活动转为其他场馆的全城推荐。违反Complete scoped evidence、Date and availability boundaries、Constrained ticket presentation及Travel platform first retrieval的适用场景。苏博和迪士尼票价、迪士尼活动均在线上重现。
- **Correctness / WARNING**：苏博已Fetch到本馆指南、小河已获得同程正文，却因名称字面不符丢弃；携程游记被当票务页；第三方预约条款被称作官方说明。General attraction source discovery与来源边界尚不充分。
- **Coherence**：15问不加新接口或地点答案，保留全部失败；实现的快路径与供应商分支没有一致执行所选地点／来源条件契约。活动5问网页研究调用均为0，不能将其当成平台优先活动研究的通过记录。
- **速度**：票价／预约／活动本地中位1.089／10.549／23.175秒；线上三项2.932—40.567秒。最慢活动请求现有FlyAI等待30.692秒。18秒研究预算不是全流程SLA。
- **本轮未验证**：新的OCR样本、UI布局和真机、日期库存／实付价；没有以此次审计宣称此前309项测试重新运行。两份审计脚本静态检查及证据完整性检查另记录，不能消除上述CRITICAL问题。

历史任务勾选、发布与其他待办原样保留；此处已明确撤回“无CRITICAL”的当前适用性，缺陷修复仍待后续工作。

## 历史结论：Sites v28成都样本（2026-11-18）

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

## 2026-11-25 广州长隆实验

游玩日统一为 2026-11-26。旧版实时 6.632 秒，新版 off 7.279 秒，high 37.653 秒。三次均取得 1 份地图回复、2 份 Search 回复和 3 份 Fetch 回复。一个 Fetch 返回 404。三次写手仅收到地图来源，无票价证据。冻结同一组 6 份响应，每档复跑两次，四次均未输出金额；两次 high 的写作与复核合计使用 3,935 和 1,499 个推理 token。311 项已跟踪单测通过。验收范围为本地产品后端与真实服务端 API。

## 11 月 28 日冻结盲测结果

历史六题离线回放，六个未见运营主体、十二个独立确认的未来开售场次完成旧新版 24 次正式运行；山顶缆车另做 4 次扩展运行。有据的指定日价格与可售均为 0/12；新版一次把公示价写成选日价，一次未成稿，暂缓上线。已保留两版运行时及逐步取证记录。[完整结果与下一轮计划](../../../docs/verification/ticket-generalization-2026-11-28/README.md)


## 66 份网页的局部票价判读

五城与长隆归档逐份核对正文哈希和全部旧目录。三组分别得 36、37、40 行，新增四行对应三项独立参考价，未观察到新增错价或指定日可订断言。单元及集成 338 项通过、2 项跳过。变更文件 ESLint、OpenSpec 严格校验和生产构建通过。[逐页回放与独立评分](../../../docs/verification/ticket-context-2026-11-28/README.md)

## 2026-11-28 real chat UI acceptance

Nine places, ten questions, two held-out groups. Eight first attempts produced answers on the final local runtime. Both interrupted turns produced answers when rerun. Seasonal price, product applicability, clickable evidence and live inventory remain open quality issues. The 66-document offline corpus retained 40 rows in both versions. See the [browser evidence, counterexamples and next experiments](../../../docs/verification/travel-chat-ui-2026-11-28/README.md).
