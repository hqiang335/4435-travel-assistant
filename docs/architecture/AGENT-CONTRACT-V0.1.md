# Agent 最小契约 v0.1

日期：2026-11-13。实现基线：main/f02c60e。状态：可供接口探针使用的设计初稿；角色协议与离线示例已校验，模型、数据库、平台设备和线上接口尚未实现。

本任务将已有方案落成角色权限、共同数据、语义操作、状态转换和两条执行轨迹。它不选择最终客户端，不改现有行程存储格式或默认 UI，不发布站点。现有用户决定继续有效：手动编辑可独立使用，正式 AI 修改需用户接受，锁定/已完成事项受保护，保留后台及锁屏陪伴目标。

## 1 三种 Agent 与后端的边界

- 需求与交互 Agent：解释用户目标、询问缺条件、整理偏好和请求范围；输出 goal。它可以请求某项变化，后端从可信用户动作生成授权 grant。
- 情境推荐 Agent：用地点事实产生候选，接收规划反馈定向补找；输出 recommendations。它不承诺未查的交通、费用或营业事实。
- 行程规划与修复 Agent：消费 goal、grant、候选和快照，调用领域求解/校验，输出 proposal_draft 或 planning_feedback。
- 后端工作流：绑定可信角色与会话，分派任务，执行工具、预算/超时、有限修复及记录。角色不是由模型通过 actor 字符串自行认证。
- 领域服务：结构、身份、授权、冻结、时间、费用与证据检查；输出 validation_report。所需检查由策略决定，不能让模型自行标成不需要。
- 用户客户端：通过明确动作发 accept_request/undo_request。用户身份和动作证据来自可信会话/防重放上下文，不能接受模型填 user_confirmed=true。
- 行程服务：持有唯一正式写入口，返回 commit_result；所有 Agent 无数据库、密钥、接受或撤回工具权限。

首版工具白名单：交互角色可请求澄清/角色子任务；推荐角色可请求 resolve_places/get_place_details/后续 search_nearby/get_weather；规划角色可请求 get_routes/后续 solve_itinerary/validate_proposal。未实现工具返回不可用，不能伪造结果。角色委派和工具调用均由后端校验，默认禁止任意 URL 和任意代码执行。

## 2 不更换现有 Trip schema 2

Trip 继续使用 id/version/party/days/place_refs/activities/paid/expenses。新协议 envelope 的 contract_version=0.1.0 不等于 Trip.schema 或行程修改号。

显式映射：

- 业务输入人数 → Trip.party；日期与每日时段 → Trip.days。
- API provider_id → 地点引用 providerId；API coordinate_system → coordinateSystem。
- 提案 base_version → 快照 Trip.version；正式写入后 version 加1。
- 新支出 amount_fen 已是整数分；旧 paid.amount/Trip.budget 是元，转换需显式标单位。
- paid 与 expenses 不直接相加，先明确关联/去重；不可退实付不随删活动消失。

当前兼容差距：trip.js 接受最长96字符活动ID，core.js 当前只接受80。新消息活动ID先采用80字符可执行子集；已有长ID资料不删除，遇到时返回不支持并交后续兼容任务。当前核心仍按默认 budget=600 检查，尚未修UI。

默认600没有用户确认来源。新 ConstraintSpec/授权预算使用 unset 或 confirmed：

- unset：不编译硬预算，budget_limit 可 not_applicable；费用完整度另报 unknown，不能声称保证600以内。
- confirmed：必须有金额/每人或整组口径/是否含大交通，以及可信来源引用。

不得为了让 Agent 工作强迫所有用户填写预算。

## 3 共同 envelope 与快照

消息共同字段：contract_version、message_type、message_id、run_id、trip_id、snapshot_id、base_version、context_ref、authorization_ref、actor、payload。

goal生成时 authorization_ref 可为空：先整理请求，再由后端依据可信动作生成grant。后续推荐/规划/校验消息必须绑定相应grant，不能用尚未确认的请求范围作实际操作授权。

快照由后端取得不可变深拷贝，snapshot.trip.id 与 trip_id、snapshot.trip.version 与 base_version 必须一致。角色输出草稿和模拟应用均不修改该快照或现有正式计划。

事实另存 Evidence，至少包含 evidence_id、provider、entity_ref、field、value/unknown、retrieved_at、applicable_time、storage_policy；路线还要请求出发时刻、坐标系和提供方时间支持。地点短期资料不永久塞入Trip。

TripVersion 与 ContextVersion 独立。GPS正常更新不等于行程冲突；仅复核该候选所依赖的位置新鲜度、精度、移动范围和路线/天气证据。初始规划可不依赖GPS；“附近”任务需要有效定位或用户确认的手动选点。

推荐者和规划者通过 candidate_id 关联同一候选，并保留 provider+provider_id+city，不以名称作为身份。

新发现的地点进入后端 run_place_refs 候选注册表，附身份、证据和 selection_status；推荐者不要求候选已经在正式Trip中。已有Trip引用与运行候选分别校验。用户确认地点后才允许进入插入候选；接受时将必要轻量引用与活动在同一事务写入。未确认候选和供应商详情不提前污染正式Trip。

## 4 授权来自用户动作与后端策略

goal 中的 requested_operations/requested_activity_ids 是模型整理的请求；server_authorization 是后端确认的授权。两者分开。角色可请求新权限，但不能在消息中扩大现有 grant。

首版语义操作：

- set_duration：未锁定/未完成活动的停留时长。
- set_start：未锁定/未完成活动的手动开始时间。
- move_activity：移动允许活动至指定日期/锚点之后。
- insert_activity：从本城市已有引用或已确认的运行候选新增安排；后端保证新活动ID唯一，并在接受事务中添加缺少的轻量引用。
- remove_activity：删除明确允许删除的未冻结活动，不级联删除费用。
- set_mode：选择用户允许的交通方式。

拒绝任意 JSON path/整份Trip替换，禁止修改 version、身份/凭证、locked/done、paid/expenses 等保护字段。修改这些业务数据由独立、明确的用户操作接口承担。

目标活动当前日期与移动目的日期都需在授权范围。v0.1锚点必须来自当前快照、同日、非自身且不在同批删除/跨日移动；暂不支持引用同批新建锚点。新增活动ID不可与快照或同批新增重复。

默认只生成候选。删非必去点、改变交通方式或跨天移动没有清楚授权时，先澄清；固定预约和已完成事项不因“优化”自动解除。

## 5 候选与检查的状态

草稿状态、求解结果和检查结果分开：

- 求解结果：feasible、infeasible、unknown、timeout_no_solution；infeasible 仅针对明确已编码的候选域。
- 每项检查：pass、fail、unknown、not_applicable；包含是否为本任务接受必需、证据引用和理由。
- 接受结论：存在必需fail → blocked；存在必需unknown → needs_data；必需检查通过或按明确策略不适用 → ready。

服务器 ProposalRecord 持有 proposal_id/base_version/authorization_ref、候选补丁、校验报告、verified_scope、warnings、expires_at、status。expires_at 与所需检查由后端计算。模型草稿不直接成为已检查提案。

必需检查基线为结构、身份、授权、冻结与版本；涉及安排时还检查所需时间/路线，涉及某营业约束或用户确认预算时加入对应检查。可选字段缺失单独警告，不将“没价格”一概变成无方案，也不标为完整预算已保证。

server_acceptance_policy显式列出必需类别与允许不适用的类别；缺少必需类别的报告不能标ready。某个frozen检查通过不能替代其它基线检查。

生命周期：received → clarifying（需要时）→ collecting → planning → validating → awaiting_user → committing → accepted。blocked/needs_data 可在剩余预算内补查或澄清后重规划；取消、失败、提案到期或版本失效停止当前候选。新版本不会自动接受旧草案。

候选生成、提案有效期、用户阅读时间和接受前复查分别计时；阅读不耗尽生成超时。所有角色共享单次生成的调用预算。两轮修复是初始上限，仍需探针调试。

## 6 接受 幂等 与撤回

accept_request 只含 proposal_id、expected_version、idempotency_key；可信用户与动作上下文由服务端绑定，不通过消息自证。

处理顺序：

1. 鉴权并在用户/操作范围内查幂等记录。同key同payload的成功重试返回原结果；同key不同payload拒绝。
2. 核对提案归属、有效期、授权和所需证据；耗时补查在事务外执行。
3. 事务内再次核对版本与提案状态，以 compare-and-swap 写入新版本、ChangeRecord和幂等结果。
4. 保存实际操作、影响字段、必要before值与逆向操作。失败时原计划不变。

撤回是产生更高新版本，不把version倒退；有后续编辑时产生保留新修改的逆向建议或冲突，不能恢复整份旧快照。撤回本应用行程不撤销外部订单/支付。

本阶段只有上述协议；没有数据库事务、真实会话认证或幂等运行服务，离线检查不证明它们已实现。

## 7 消息文件与验证边界

- contracts/agent-v0.1/message.schema.json：9类结构化消息，严格拒绝额外字段和任意写路径。
- contracts/agent-v0.1/examples.json：两条合成案例，包含schema2原形快照、后端授权、消息、预期轨迹。
- contracts/agent-v0.1/verify.mjs：离线检查消息结构、引用、旧Trip兼容、操作范围及检查摘要；使用当前已安装的AJV开发依赖，无需调用API。
- contracts/agent-v0.1/package.json：独立设计检查工具的AJV 8.20.0依赖声明。当前环境复用已安装依赖；干净环境先在该目录执行npm install --ignore-scripts。未修改主应用依赖，也未将其接入产品/CI。

运行：node contracts/agent-v0.1/verify.mjs

目前校验覆盖两条案例、6条消息以及15个负例：旧快照、冻结预约、任意paid覆盖、非法时长、未授权方式、未知冒充ready、Agent声明接受请求、未知grant、未确认预算带硬金额、缺少运行候选注册、未确认地点插入、跨日越权、无效锚点、重复新增ID以及缺必需检查。

JSON Schema约束的是消息格式；实际角色、用户动作、证据真伪/新鲜度、业务可行性、事务和后台运行必须由后续服务实现。禁止把合成路线/反馈冒充真实供应商或求解器结果。校验脚本不是生产接收入口。

## 8 案例一 多停留且保留预约

合成输入：杭州一天，Trip v12，博物馆60分钟、可选休息60分钟、14:00固定预约；用户明确允许缩短休息，未确认硬预算。

1. 交互角色整理延长45分钟及授权范围，后端grant只允许修改博物馆/休息的时长。
2. 规划者草拟105分钟和15分钟，预约/实付不变。
3. 后端请求所需真实路线再校验；当前示例没有查询，因此时间检查unknown，状态needs_data，正式行程v12不变。
4. 后续工具取得事实且必需检查通过，才形成awaiting_user提案并展示差异；用户明确接受后按第6节提交v13。
5. 若预览期间用户已手动保存v13，旧候选拒绝覆盖；重新生成以最新版本为基础。

当前文件验证至needs_data分支；第4/5步为定义好的后续实现/验收要求，没有伪造真实提交结果。

## 9 案例二 餐厅与固定预约

合成输入：用户手动确认地图参考点，不声称取得GPS；Trip v12，14:00预约必须保留。

1. 交互角色确认口味与授权；推荐者产出两个本城合成候选，并引用合成资料ID。餐厅保留在run_place_refs，不预先写进快照place_refs。
2. 规划反馈示例：A按给定输入假定迟到，B尚缺路线，均不声称真实算路完成。
3. 推荐者根据具体失败条件补找；涉及用户偏好/允许修改范围时返回交互角色追问。
4. 只有经过事实、业务检查及差异预览后才进入接受流程；快照、预约、费用和版本在生成阶段保持不变。

这条案例检验角色之间的候选/拒绝原因交接；不能据此宣布附近推荐或真实排程已实现。

## 10 第一项任务的完成标准与下一步

已完成：角色与服务边界、兼容映射、授权和操作白名单、候选/提交/撤回协议、两条合成轨迹、可执行离线设计检查。

下一步可按同一契约并行做模型工具探针和平台能力探针；不要求先完成全部D1。生产探针应复用/实现后端校验，不能只引用本离线示例脚本。

当前没有必须由用户决定才能继续的契约问题。默认仅建议并由用户接受、明确授权才删除/改方式、长期偏好须确认，均沿已有决定。最终平台、模型实际能力和后台权限仍待下一步验证。
