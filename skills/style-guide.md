# iNoteBook 统一规范

## 环境约束

- 操作系统: Windows 11 64 位。
- 网络代理端口: 7890。
- 可选 Python 环境: C:/softwares/python312。

## 代码规范

- 使用 TypeScript 严格模式与显式类型。
- 采用 fail-fast 原则，不静默吞错；错误必须可诊断。
- Electron 默认开启 contextIsolation 和 sandbox。
- 业务逻辑与持久化逻辑分层，避免在 UI 层直接拼接 SQL。

## 提交规范

- 每个阶段在 toDoList 生成一份 phase 记录。
- 变更说明必须包含: 目标、实现、验证结果、待办。
