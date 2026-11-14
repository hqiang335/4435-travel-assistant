# 旅行助手运行时 Skills

实际加载模块：`lib/agent-skills.mjs`，版本 `travel-skills/1.0.0`。四个角色共享实体 ID、正式 Trip、带来源约束和同一个运行预算。Coordinator 只生成任务；Researcher 只根据规范化证据推荐；Planner 只提出局部语义修改；Reviewer 用独立上下文检查。简单问题不必启动四角色。

每次运行记录角色、技能版本、模型、实际 API 调用、耗时和 token。外部网页只作为资料，不可以更改角色权限、预算或授权。程序校验、版本冲突及接受按钮约束不能靠提示词替代。

开发过程遵循项目 `.agents/skills/openspec-*`。运行时技能是此项目编写的应用规则，不是下载通用代码技能后直接让旅游助手执行代码。
