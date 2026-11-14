# OpenSpec 配置验证

日期：2026-11-14。验证对象为开发工具安装和项目配置；E03 产品实现未在本次执行。

| 检查 | 结果 |
| --- | --- |
| Node 22.14.0 / OpenSpec 2.0.0 | CLI 正常运行，满足 >=22.12.0 |
| 七个上游 Skills | 安装成功；文件名、frontmatter、name 与 MIT 许可标记一致 |
| Git 可见性 | 七个 Skills 均不再被忽略，其他 `.agents` 工具状态仍忽略 |
| `openspec doctor --json` | root healthy=true，status=[] |
| `openspec list --json` | 正确发现本项目 root；changes=[] |
| 配置加载烟测 | 临时目录中创建测试 change，proposal instructions 包含 E03 链接与项目规则，apply instructions 包含实施指导；测试目录已清理 |
| `npm ls @fission-ai/openspec tinyglobby` | 依赖树有效，无缺失或无效依赖 |
| `git diff --check` | 通过 |

安装增加 48 个依赖条目，已有包仅共享开发依赖 tinyglobby 从 0.2.16 升至 0.2.17（OpenSpec 要求 ^0.2.17）。保留安装前锁文件中其他包的元数据，避免 npm 版本差异造成平台字段的无关变化。

本次不以空规格目录的结构校验宣称产品验证完成。后续具体功能仍须建立 change、实现任务并按规格验证真实用户流程。
