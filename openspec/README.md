# 项目规格工作流

配置日期：2026-11-14。此目录用于开发协作；E03 的旅行 Agent、记忆服务与 Reviewer 当前仍是待实施设计。

[团队执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13) · [E03 当前设计与流程图](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b)

Notion 记录团队计划与产品决策；每个变更的 `proposal.md` 链接其对应页面和所采用的需求版本。OpenSpec 保存可随代码评审的规格、技术设计、任务和验证结果。两边出现差异时先核对最新用户指令与实际状态，再同步受影响内容。

## 安装与使用

CLI `@fission-ai/openspec` 已固定在 `devDependencies` 为 **2.0.0**，需要 Node >=22.12.0；当前 Node 22.14.0 已验证可运行。其他开发者安装项目依赖后即可使用，无须全局安装。

```sh
npx --no-install openspec --version
npx --no-install openspec list --json
npx --no-install openspec doctor --json
npx --no-install openspec validate --all --strict --no-interactive
```

当前仅初始化工作流，没有创建虚假的已完成产品规格。开始具体 E03 阶段时，先检查已有变更，再创建对应的 feature change。`validate` 检查规格结构；没有 specs/changes 时没有产品内容可校验。

七个官方 Skills 位于 `.agents/skills/`，可在下一轮任务中使用：

| Skill | 用途 |
| --- | --- |
| `openspec-explore` | 调查问题、比较可行设计 |
| `openspec-propose` | 生成 proposal、specs、design、tasks |
| `openspec-apply-change` | 按任务实施并记录完成证据 |
| `openspec-update-change` | 需求变化时更新关联工件 |
| `openspec-verify-change` | 检查实现、规格与场景的一致性 |
| `openspec-sync-specs` | 将已核对的变更规格同步到主规格 |
| `openspec-archive-change` | 在相应条件满足后归档变更 |

用户可以直接说“按 E03.0 开工”，开发助手按照根目录 `AGENTS.md` 选择工作流；也可显式调用相应 Skill。已有授权内持续推进，问题按实际影响处理，不要求用户逐步批准每个文件。

## 来源、版本与升级

- CLI：[@fission-ai/openspec](https://www.npmjs.com/package/@fission-ai/openspec)，2.0.0。
- Skills：[Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec/tree/d12c2817776779e06891d68230773b3bb673b106/skills)，固定提交 `d12c2817776779e06891d68230773b3bb673b106`（v2.0.0），通过官方 Skill 安装助手下载。七个文件保持上游内容。
- 许可证：MIT，见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
- 修改配置前核对本地 CLI 帮助。升级 CLI 和 Skills 时一起评审版本与变更，保留 verify-change，重新运行配置检查；避免只升级一边。
- `.gitignore` 仅放行本项目的 `openspec-*` Skills，其他本机工具状态仍忽略。不要把密钥、运行历史、用户偏好或供应商原始资料写入规格。

开发 Skills 不会自动进入旅游助手运行时。后者按 E03 设计另行实现领域技能、上下文、工具权限、版本与回归检查。
