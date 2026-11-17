# Spec Delta

## Purpose

让游客查询景点的价格、预约、开放及活动时，取得绑定正确地点的官网资料，保留完整条件和来源；在信息不可得或日期不适用时表达明确边界，减少无增益检索等待，且能复用于其他城市和地点。

## ADDED Requirements

### Requirement: Topic directed official research
系统 SHALL 对具体地点的官方事实问题优先读取已核验官网相关栏目；未知官网不得凭搜索标题升级信任，栏目失败可用现有搜索有界回退。

#### Scenario: Known official column
- **WHEN** 用户询问有已核验栏目地点的票价、预约或当期活动
- **THEN** 先读相关栏目，不等待美团／飞猪生成同类资料；攻略及餐饮原有能力仍可用

#### Scenario: Unlisted place and unsafe page
- **WHEN** 新地点未在目录内或页面跳转到非许可地址／返回验证码
- **THEN** 通用搜索仍可返回相关原文，但不得把可疑页当官方事实，不发送服务端凭据至网页

### Requirement: Complete scoped evidence
系统 SHALL 按完整段落、标题和表格条件选取资料，保留来源及读取时间；不得把别的地点、票种、人群或时段混入目标事实。

#### Scenario: Long price page
- **WHEN** 价格及预约天数位于长简介之后，或票价表有合并单元格
- **THEN** 目标字段及条件进入回答证据，成人、学生、团体及下午场保持原始对应关系

#### Scenario: Shared domain and other venue
- **WHEN** 同一官网包含两个景区或一篇文章列出多个分店
- **THEN** 只使用与目标身份匹配的内容；仅页脚提到目标不能证明正文属于目标

### Requirement: Conditional image reading
系统 SHALL 仅在相关文字不足且官方页面存在相关图片时传入实际像素，保留转录原文及条件，限制单次读取及等待，失败时不补造数字。

#### Scenario: Image price table and fine print
- **WHEN** 官网票价在图片而正文只有团体价格
- **THEN** 图片价格、票名和小字条件一起提取并引用；完整文字价格不重复读图

#### Scenario: Failed image or cancellation
- **WHEN** 图片下载／识别失败、过大或请求取消
- **THEN** 有限等待后返回已取得的有效资料或取消，不重复无限重试、不缓存失败为已确认事实

### Requirement: Date and availability boundaries
系统 SHALL 校验活动有效期、出行日期、星期停演与明确例外；未知适用性不得声称已确认。官网公布票价不等于指定日期在售价或余票。

#### Scenario: Ranged exhibition and performance exception
- **WHEN** 页面包含过期展览、未来演出列以及本周停演例外
- **THEN** 确定不适用条目排除；明确例外覆盖一般停演规则，日期与星期一致

#### Scenario: Published price without inventory
- **WHEN** 已读取官网票价但没有授权库存接口结果
- **THEN** 回答可提供公布价格及入口，不声称已确认余票、可预订状态或实付价

### Requirement: Measured reusable regression
系统 SHALL 保存三个目标景点和其他地点的准确性回归及调用耗时，标记真实接口、固定材料与未验证项；不通过地点专属答案满足测试。

#### Scenario: Comparable regression
- **WHEN** 完成工作流优化
- **THEN** 同题比较票价、预约、活动事实和耗时，失败样本保留，正文／图片／日期条件均有检查
