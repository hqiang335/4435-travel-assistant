# Proposal

## Why

以 4176 发布提交 `5b6465f` 为对照，使整日改程与只读咨询的终止、补查及确认路径可以独立检查，并验证迁移前后的产品行为。承接 [E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b) 的角色分工和实际写入要求。

## What Changes

用 LangGraph 管理对话与地点工具循环以及改程的执行顺序。用 LangChain 接入项目配置的模型和工具，移除原 Agent SDK。复用现有排程、来源、签名、存储与界面协议。在独立分支保存架构图与多维对照证据。

## Capabilities

### New Capabilities

- `travel-agent-orchestration` 定义运行路径、工具边界、迁移验收与版本对照。

### Modified Capabilities

- 对外行程、对话与地图的数据契约沿用当前规格。

## Impact

影响服务端 Agent 和依赖锁文件。旅行数据、前端读回和上游接口继续使用现有格式。
