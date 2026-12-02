# Spec Delta

## Purpose

让同一账号在切换旅行时仍能理解并访问完整的跨行程对话目录，目录与实际保存记录一致。区分仅打开助手产生的空壳、用户明确创建的对话、已发送消息和草稿，保护账号边界及异步读取顺序。

## ADDED Requirements

### Requirement: Stable account wide history
系统 SHALL 默认展示当前账号全部行程的有内容对话、草稿及用户明确新建的对话，按所属行程分组；仅浏览产生的无内容空壳不因当前行程不同而时隐时现，目录明确说明范围。

#### Scenario: Switch between two saved trips
- **WHEN** 两份旅行都有已发送消息或草稿，用户来回切换并刷新
- **THEN** 目录继续显示两份旅行的记录，打开旧对话仍归属原旅行；查看不会改动当前行程，续聊回到原旅行，账号切换不泄漏其他分区

#### Scenario: Empty browsing thread
- **WHEN** 用户只打开助手而未发送、未留下草稿
- **THEN** 该自动空壳在所有目录中采用一致规则，不制造当前有一条、换行程就消失的错觉；明确新建的空对话仍可找到

### Requirement: Latest history read wins
系统 SHALL 拒绝覆盖较新目录的旧异步读取，在切换、关闭、删除及同步刷新时保持记录和归属正确；读取失败提供可恢复提示，不假装没有历史。

#### Scenario: Older cursor finishes after a newer refresh
- **WHEN** 较旧目录查询延迟返回，而新目录已包含新消息、删除或云端同步结果
- **THEN** 仅当前最新读取能更新可见目录，旧结果不会恢复已删除记录或隐藏新增记录

