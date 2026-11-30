# v15 GitHub交接验证 · 2026-11-30

## 基线和范围
- 独立干净worktree分支：codex/workbench-v15-handoff；业务冻结点b5d24eb，基于main 1f8bcc3，累计18个提交。
- 唯一运行修补：scripts/preview-local.mjs按路径接入现有handleLocationRequest，不改变已验收v15业务链。
- 新增端点回归，更新README/项目现状/交接文档；.openai/hosting.json与目标main逐字节一致，不把A站点绑定覆盖给B。不合并其他开放PR，不发布Sites。

## 干净副本检查
本worktree从冻结提交创建，没有复制node_modules、.env.local或原工作区未跟踪文档；使用锁文件执行npm run install:ci重新安装739个包。本机npm12的用户级allow-scripts配置与项目安装冲突，安装命令仅把NPM_CONFIG_USERCONFIG临时指向项目.npmrc，未修改全局设置或项目依赖。npm12默认阻止了未显式允许的安装脚本；在该条件下下述构建/运行仍通过，不把安装警告当成测试失败或隐瞒。

| 检查 | 结果 |
| --- | --- |
| npm test | 436项，434通过、2项既有可选FlyAI CLI完整性检查跳过、0失败 |
| npx --no-install tsc --noEmit | 退出0 |
| npm run build | 退出0，Worker入口及/api/location/convert在路由表中 |
| OpenSpec conversation-local-adjustment --strict | 通过 |
| 兼容预览端点回归 | 真实子进程启动，页面200、地图配置200、转换GET405、无效体400、缺Key明确400、跨源403 |
| 两种启动入口冒烟 | 兼容预览4196、标准dev4197均页面/地图200，转换端点返回位置格式无效400而非404 |
| git diff --check | 通过 |

没有为交接重跑全部真实供应商或真机GUI；它们的既有证据及用户验收范围见v13/v14/v15记录。端点测试不使用真实位置/密钥，也不声称重新验收物理定位精度。最终GitHub Actions以PR实际状态为准。

## 内容审查
提交前检查受跟踪文本和18个新增历史提交：常见GitHub/API令牌模式及本机已配置凭据精确值无匹配。最终加入交接提交后再次复查，结果记录在PR。该检查是文本模式与已知值审查，不声称覆盖任意未知秘密格式；11张累计产品验收图片均为定位功能之前的历史证据，没有将本次用户真实定位附件加入仓库。

原工作区未跟踪的followup-acceptance-2026-11-19.md保持原样；依赖、构建、环境配置、运行日志和部署tar位于忽略目录，不加入PR。大部分证据来自既有功能提交，交接没有额外上传全量本机日志。

## 合并与发布
组员先读docs/V15-HANDOFF.md，独立运行后，在自己的整合分支处理PR44/47/48/49重叠并复测。保留他自己的部署ID、凭据、存储和身份配置。此PR不自动合并、不自动部署，也不关闭其他PR/Issue。A线上继续保持已验收v15。
