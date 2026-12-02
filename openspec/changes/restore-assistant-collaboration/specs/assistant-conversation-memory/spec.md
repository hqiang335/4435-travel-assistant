## ADDED Requirements

### Requirement: Categorized preference entry
偏好编辑 SHALL 提供兴趣、口味、忌口、消费与节奏的分类入口以及自由文本，复用长期／本次作用域、来源、纠正、忘记及版本机制。

#### Scenario: Explicit quick preference
- **WHEN** 用户在本次行程选择“人文历史”并明确保存
- **THEN** 保存为本次明确偏好，新的同 Trip 对话可读取；其他 Trip 不继承本次要求

#### Scenario: No implicit preference
- **WHEN** 用户仅查看某分类或助手建议某种玩法
- **THEN** 不自动保存该类别，现有偏好仍由用户控制
