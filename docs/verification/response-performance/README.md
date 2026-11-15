# 响应性能与回复体验证据索引

需求：[用户优化页面](https://chatgpt.com/space/page_2aca9e35a4608191855fe545a195c1f6)；原始链路记录：`docs/research/2026-11-15-ai-conversation-latency-handoff.md`。

完整结论见 `docs/research/2026-11-15-response-performance-verification.md`。OpenSpec：`adaptive-response-performance`。

| 证据 | 作用与边界 |
| --- | --- |
| `baseline-manifest.json` | 改动前文件哈希与本地基线 |
| `baseline-v19-live/results.json` | 原站 v19，7类问题各3轮；21次请求全部保留，16次返回答案、5次失败 |
| `after-v20-live/results.json` | 首次发布后21次均返回；该批未观察到提前正文，不能用它证明流式首显 |
| `after-v21-live/results.json` | 20次返回、1次来源支持关系失败；4次提前正文，推动后续补丁诊断与资料筛选修正 |
| `after-v22-live/results.json` | 21次返回；继续检查普通介绍被当作攻略，以及精简信息取舍 |
| `after-v23-live/results.json` | 最终后端的同条件3轮真实接口样本：20答、1次传输中断，完整保留 |
| `transport-recovery-v23/`、`worker-errors-v23.json` | 中断后额外3题均返回；平台记录 canceled，未记录应用异常，具体起因未能仅凭日志确定 |
| `metrics.json` | 由 `scripts/summarize-response-performance.mjs` 从全部原始样本生成；成功延迟与失败分开计数，含 p50/p95、调用、tokens、两类缓存 |
| `live-ui-v25/` | 最终原站真实模型/资料/DOM交互，390与1440px截图、引用、历史恢复、资源字节比对；增加长来源展开后标题/输入框不移位的断言 |
| `live-ui-v24/` | 首次来源滚动修复后，时长/介绍位置通过；第3条消息与视口切换仍触发外层滚动，新断言准确阻断。v25进一步将外层改为overflow:clip。 |
| `live-ui-v23/` | 真实问答成功，但人工看图发现来源展开会滚走抽屉标题；旧测试缺少此断言，v24已修复并补测 |
| `live-ui-v21/`、`live-ui-v22/` | 修复过程中真实页面证据；v20目录保留测试脚本等待历史恢复不足的失败，非产品历史丢失结论 |
| `browser-controlled-final/` | 受控流，320/390/1440px，滚动/取消/重试/断线/来源展开/历史；不代表真实模型时延 |
| `browser-controlled-v24/` | 中间受控回归，长来源展开新增检查，共5组通过 |
| `browser-controlled-v25/` | 最终受控回归，共6组通过，增加多消息、焦点与连续桌面/手机切换 |
| `browser-controlled-final-v25/` | 最后7组受控回归通过，再补真实reader网络错误模拟、保留正文和不重复消息的重试 |
| `frozen-quality/comparison.json` | 固定真实资料、真实模型，预算忌口/复合景点/菜品3题前后共6答；不调用外部资料，不是线上端到端延迟 |
| `local-live-smoke/`、`local-live-round2/` 至 `local-live-round7/` | 本地模块接真实模型和已部署供应商探针，用于诊断，不混入线上性能统计 |
| `presentation-refinement/` | 真实模型处理固定上一答，检验提炼信息；不访问资料接口 |
| `unit-tests-v24.log`、`eslint.log`、`place-actions-v24.log` | 最终282项测试、相关文件ESLint、既有地图/来源/业务按钮回归；空ESLint日志代表命令无报错 |
| `deployment*.json`、`build-v25.log`、`v25-backend-equivalence.json` | 官方Sites构建、准确源码SHA、保存版本和发布结果；环境修订5未改变；v24/v25仅修前端来源滚动，后端与v23性能样本对应源码一致 |
| `changed-files.json` | 本轮明确处理的源码/测试/规格文件，不能据此清理其他未提交工作 |

## 失败与迭代记录

- 第一轮本地探针适配器错误地传 `question` 而非端点需要的 `query`，供应商返回 invalid_request。已修复测试适配器；这批不能用来证明供应商接入效果，模型和Search实际请求仍保留。
- round2：重复门票问题审校失败、导览回答JSON错误；round3修复数字来源校验与主题缓存后6题返回。仍发现多场馆原文串线，后续收窄实体摘录。
- round4：3题中景区介绍的JSON字符串含原始换行导致结构失败。新增仅转义非法控制字符的解析，不自动补齐或猜测截断内容。
- v20：21题无接口失败，但没有提前正文；收窄把普通排队/演出取舍当具体场次的判定，并要求首段本段引用。
- v21：来源—主张对应失败仍被阻断；给唯一一次补丁修复传入准确映射，维持引用/号码/新增事实校验。门票与时长的无关营业/放票材料从写作输入剔除。
- v22：21题均返回，但“介绍一下”被自动要求路线，可能多查第二供应商；v23明确介绍/攻略区别，具体特色材料可覆盖介绍需求。精简上一答使用显式 summary 操作。
- v23人工看图发现：长来源的 `scrollIntoView` 会滚动 overflow:hidden 的外层抽屉，标题和输入框移位。v24只滚动消息区并定位来源标题；增加长原文、390/1440px下标题位置/外层scrollTop/输入框底部断言。此处没有因旧自动测试写着passed便忽略视觉反例。
- v24新断言抓到第三条消息后的自动聚焦/视口切换仍会滚动外层。v25使用overflow:clip让外层不成为程序可滚动容器；消息区继续overflow:auto。新增6组受控交互通过，后端不变，不重跑/改写v23的性能对照。
- 受控UI首次测试里，取消后测试流仍尝试关闭已关闭reader；修正模拟器。真实UI v20首次脚本在异步历史恢复前断言消息数，且首显观察器绑定了被重建的节点；改为等待恢复并观察稳定根节点。相关失败不能解释为产品丢历史或没有正文。

没有覆盖失败样本，没有把 HTTP 200 当作回答成功，没有把加载提示当正文。手机检查是Chrome移动视口，未宣称真机键盘或iOS系统行为已验证。
