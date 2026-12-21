# 联系人结构化画像

联系人资料可以由概况逐步补成身份、背景、偏好、经历、目标、边界与观察。所有内容来自用户明确编辑；导入消息仅成为证据，不自动生成性格判断，不自动进入个人认知或任务上下文。

## 数据与接口

`Person` 兼容原有 `name/role/description/sourceIds`，新增可选 `portrait`。旧记录不会因为升级被改写为已确认事实。保存沿用 `POST /api/people`、`PUT /api/people/:id`；读取来自原有 people/bootstrap。

```json
{
  "name": "虚构联系人",
  "role": "项目同事",
  "description": "用户填写的简短概况",
  "sourceIds": [],
  "basePortraitVersion": 0,
  "portrait": {
    "schema": "hither.person.v1",
    "entries": [{
      "id": "entry-example",
      "kind": "preference",
      "statement": "希望在会议前收到议程。",
      "status": "candidate",
      "sourceIds": [],
      "privacy": "private",
      "validFrom": "2026-09",
      "note": "虚构格式示例，尚未确认。"
    }]
  }
}
```

`kind` 为 identity/background/preference/experience/goal/boundary/note。`status` 为 candidate/inferred/confirmed/superseded，新增默认为待确认。`privacy` 仅 private/sensitive，不提供公开授权标记。时效允许年份、月份或日期，拒绝无效日期与倒置区间。每份画像最多 100 条，每条最多 5000 字；每条来源最多 50 个，整份含历史最多 200 个。

后端生成条目的首次 `recordedAt`、画像 `version/updatedAt` 和不可覆盖的版本快照 `history`。JSON 不能伪造服务端历史。已有画像的保存必须带匹配 `basePortraitVersion`，不匹配返回 409。旧调用未提交 portrait 时保留已有画像；提交空 entries 表示明确清空当前条目，历史与来源引用仍保留。

关系仍由唯一 `Relationship` 记录承载，避免复制出第二套互相矛盾的关系。图谱和联系人详情可查看关系及其证据，既有关系可进入关系编辑表单。

## 界面与治理

- 图谱人物资料、联系人会话详情共用画像展示：分区条目、确认状态、敏感标记、适用时间、原始来源链接。
- 人物编辑支持分项和 JSON。JSON 需先应用到表单，才能保存人物；无效 JSON 不会丢失正在编辑的内容。
- 结构化 JSON 和历史可查看。表单修改不会改变原始聊天消息、源文件或正式个人事实。
- 去掉敏感标记、确认一条观察或执行脱敏处理仅更新本地标注状态，不授予公开或外发权限。
- 删除画像条目不会让历史证据失去引用保护；被历史引用的来源仍不能直接删除。

## 界面组件与布局实现

- **来源多选组件**：局部组件 `SourceSelectField` 封装官方 `@openai/apps-sdk-ui` 的 `Select`，供人物概况来源、画像条目来源与关系来源共用。组件通过 `fieldset/legend` 与稳定 `TriggerView` 提供可访问命名，不向 SDK 传入 `id/name`，规避 Apps SDK UI 0.2.2 `SelectTrigger` 在空数组转为首个选项时产生的受控隐藏输入告警，同时保持原始来源 ID 数组语义。
- **宽窄响应式布局**：`portrait.css` 对分类与状态选择列使用 `minmax(0, 1fr)` 加 `32px` 移除按钮列，外层禁用字段组使用显式网格间距，确保桌面与 390px 窄屏对话框内均无横向溢出。

## 测试覆盖

- `tests/person-portrait.test.mjs`：覆盖版本冲突（409）、重开持久化、修订历史保留、来源删除保护、旧调用兼容、非法状态／隐私／时效校验，以及服务端历史防伪造。
- `tests/chat-platforms.test.mjs`：覆盖 16 平台规范文件、Slack／Telegram／飞书专用格式解析与边界，配合 Instagram／通用导入回归检查。
