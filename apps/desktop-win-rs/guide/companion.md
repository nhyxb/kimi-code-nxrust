# Kimi 娘

在[主题工坊](./themes.md)中选择 **完整陪伴**，再选 **夜曲** 或 **月光**。右下角的挂件会根据当前会话的后端事件切换表情。双击或右键点击挂件可以重新打开工坊。

## 看懂五种任务状态

| 挂件 | 状态 | 含义与操作 |
| --- | --- | --- |
| ![思考](../theme/assets/kimi-girl-state-thinking.png) | 思考中 | 会话正在处理请求，还没有开始显示回复。 |
| ![输出](../theme/assets/kimi-girl-state-streaming.png) | 输出中 | 回复正在逐段显示。 |
| ![审批](../theme/assets/kimi-girl-state-approval.png) | 待审批 | 回到会话中处理审批。单击挂件只播放提醒动画，不会批准操作。 |
| ![错误](../theme/assets/kimi-girl-state-error.png) | 命令报错 | 单击可收起错误提醒。命令不会自动重跑，到会话中查看失败原因。 |
| ![完成](../theme/assets/kimi-girl-state-complete.png) | 已完成 | 完成提示保留约 8 秒，随后回到空闲状态。 |

多个事件同时出现时，待审批优先于命令报错，报错优先于输出和思考。即使开启了[自动审批](./approval.md)，仍可能有请求需要你确认。

## 隐藏挂件

选择 **仅迎宾**，只在空白会话保留迎宾图。选择 **极简器物** 可关闭角色陪伴。这两种模式和 **原版 Classic** 都不显示五态挂件。
