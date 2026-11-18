## ADDED Requirements
### Requirement: Targeted duration without lock operations
系统 SHALL 允许对未完成活动定向修改停留，无须解锁；仅改变目标时长，保持日期、顺序、开始时间、车票、预约时限、账目和其他活动字段，复算完整当天交通及后续时间。通用重排保留真实时间锚点；返程缓冲通过返程安排编辑。
#### Scenario: Extend a hotel stay
- **WHEN** 用户要求已设置到店时间的酒店多停留一小时
- **THEN** 从原停留加 60 分钟，保留到店与最晚到店，完整预览；冲突时不提交并解释冲突
#### Scenario: Accept and reload
- **WHEN** 用户接受通过验证的提案并刷新
- **THEN** 保存后读回一致，版本增加，可撤回；过期版本或偏好变化拒绝旧提案
#### Scenario: Legacy unlocked arrangement
- **WHEN** 打开有旧锁定字段或解锁残留时间的行程
- **THEN** 不要求重新解锁，保留实际安排时间与消费，直接编辑
