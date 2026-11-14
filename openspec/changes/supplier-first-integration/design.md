# Design

## Context
参见proposal动机与2026-11-14修订计划。现有Sites为Cloudflare Worker，不能启动Node CLI；美团现有HTTP探针有效，飞猪已验证官方CLI但简化Bearer直连失败。没有新增数据供应商，Node桥接只是飞猪传输适配。

## Goals / Non-Goals
目标为真实托管调用、最小问答接入、按来源可追踪的固定题增益测试。保留四角色、地点子助手与正式Trip写入规则；不实现交易、酒店工作台或完整第二层UI重构。

## Decisions
- 新增Worker兼容 `queryTravelSupplier(request,env,options)` 与 `configuredTravelSuppliers(env)`。request含provider、tool、city、query/question、visit_date、entity、scope、topics、preferences；options含signal、timeoutMs、supplierFetch、onEvent。统一返回status、原始/结构化content、items、sources、error与metrics。缺配置立即返回，不意外联网。
- 美团使用已验证HTTP契约；飞猪通过受保护HTTPS Node桥接运行未修改的官方CLI。只允许白名单只读工具和参数，禁止任意shell或外部URL；桥接服务密钥与用户供应商Key分离。独立桥接可部署到已连接的Node托管平台，不迁移现有网站。
- runtime并行采集适用供应商，合并但保留各自来源；城市路径位于anchor前，单地点提供完整相关上下文。高德核对真实实体；未匹配只作阅读资料。Search只补主题缺口和政策核验。
- 共享取消、全轮预算与真实进度；研究路径按供应商实测耗时调整，不沿用过短截止造成假失败。无显式字数要求，完整答案不因预约后处理被覆盖。
- 固定六类题，R0基础、R1原有来源、R2美团、R3飞猪、R4组合、R5组合加按缺口Search；同一writer配置与任务上下文。先保存原始返回，再评估最终答案。可回放复用，但实时与回放耗时分别报告。
- 生产接口不向客户端暴露凭据或任意测试覆盖。评测脚本复用模块或受鉴权测试入口。供应商原始数据只进入必要证据存档，保留实际来源身份。

## Risks / Trade-offs
- 供应商AI建议可能无依据 → 区分建议与事实，对预约/菜单等补证据，不假造原始评论。
- 上游慢或不稳定 → 并行、有界超时、取消与部分成功；保留错误阶段。
- 飞猪Node托管适配不通 → 排查实际运行和认证，不将部署失败写成内容覆盖失败。
- 线上高德历史502 → 独立记录身份核对失败和供应商返回，不能让一个故障掩盖其他资料。
- 地点跨平台匹配失败 → 不自动绑定错误坐标或写Trip。

## Migration Plan
先建与验证Node桥接，再配置Sites服务端变量；运行focused tests与构建，发布后验证实际接口和回答。保留现有Site身份/访问范围。配置可关闭供应商以回退旧路径；使用前一已发布版本回滚代码。所有部署及真实测试结果以证据登记，未通过不勾选完成。
