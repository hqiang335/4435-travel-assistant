## Why

当前行程写在浏览器的 localStorage，聊天和已保存偏好写在 IndexedDB。用户在另一台设备打开同一网址时无法接续课程演示中的旅行。此次落实 Notion E07 的个人账号和跨设备同步部分。

## What Changes

- 在原 Sites 站接入平台登录，在本地演示提供独立账号。保留游客入口，提供主动带入旧数据的操作。
- 同一账号可同步行程、修改历史、私人对话和已保存偏好。页面展示同步状态，断网后可继续编辑，恢复网络后重试。
- 更新默认分支的项目介绍、架构图、配置与实测证据，并发布到原站。
- 后续交付为独立 Node 部署提供邮箱和密码入口，可在免费课堂演示空间使用 HTTPS 网址，直接打开完整工作台。

## Capabilities

### New Capabilities
- `account-workspace` covers authenticated ownership, offline edits, migration and restoration on another device.

### Modified Capabilities

现有游客行程和对话流程继续适用。

## Impact

本地 SQLite 与线上 D1 共用表结构和同步协议。网站为同一受众提供游客和账号入口。只读分享沿用旧的 URL 快照。
