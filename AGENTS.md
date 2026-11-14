# 项目开发约定

本项目使用项目内 OpenSpec Skills。团队计划在 [Notion 执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13)，当前 Agent 设计在 [E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b)。

## 开始工作

- 读取当前用户请求、相关 Notion 需求、适用规格和真实代码。先检查 Git 分支、最新基线与未提交改动；保留用户及其他任务的工作。
- 实质功能变更采用 `.agents/skills/openspec-*` 的规格工作流。先查看已有 change，复用对应变更；简单文案或局部修复按影响范围处理，不制造无用规格。
- CLI 已固定为项目开发依赖；在本目录执行 `npx --no-install openspec …`，不依赖全局安装。配置见 `openspec/config.yaml`，使用方法与来源见 `openspec/README.md`。

## 规格、实现与验证

- 对照 Notion 写 proposal、specs、必要的 design 和可验证 tasks；用户要求只设计时停留在设计，不把实现任务标为完成。
- 用户已授权实施时，按 propose → apply → verify 推进。需求变化用 update-change 更新相关文档；已有授权持续有效，不增加逐文件或逐阶段确认。
- 用户目标、数据契约与确定性校验共同约束实现。旅行助手运行时 Skills 和开发用 OpenSpec Skills 分开管理。
- 测试与影响范围相称。UI 变化用真实浏览器截图检查交互和布局；涉及真实接口时区分实测、回放及 mock，不能用示例结果声称线上能力。
- 行程接受成功须有保存与读回证据，地图、列表、时间和刷新状态一致。用版本、幂等和撤回测试检验提交路径。
- 完成后同步对应 Notion 进度和验收证据。没有完成的内容保持未完成；OpenSpec validate 仅检查文档结构，不替代代码与产品验收。
