# Developer Tutorial

## 1. 项目目标

- 在线时: 用 Electron 包裹 NotebookLM 网页。
- 离线时: 进入本地知识工作区，支持富格式渲染与本地持久化。

## 2. 启动开发环境

### npm

1. npm install
2. npm run dev

### pnpm

1. pnpm install
2. pnpm run dev

## 3. 打包为 exe

1. npm run build:win
2. 或 pnpm run build:win
3. 在 release/ 目录获取安装包或便携版。

## 4. 关键实现说明

- src/main/main.cjs: 窗口生命周期、在线探测、模式切换、IPC 注册。
- src/main/preload.cjs: 将离线数据能力暴露给渲染层。
- src/storage/db.cjs: SQLite 初始化与 CRUD。
- src/renderer/: React 离线工作区与富渲染。
- scripts/generate_icon.py: 使用你指定的 Python 3.12 环境生成 png/ico 图标资源。

## 5. 离线富渲染要求

离线页面至少支持:
- Markdown 标题、列表、任务列表、表格。
- 代码高亮。
- KaTeX 公式。
- Mermaid 图表。

## 6. 离线导入与搜索

- 支持导入 md、txt、pdf。
- 导入流程支持多选、按类型约束筛选、全选/全不选。
- PDF 走 Node 侧解析；若后续碰到 Node 生态不稳定的格式，可切换到 C:/softwares/python312 处理。
- 搜索基于 SQLite 本地模糊匹配，当前检索范围包含标题、正文、源文件路径。

## 7. 导出能力

- 支持导出当前笔记为 md、txt、html、pdf。
- html/pdf 默认优先使用当前预览区 HTML，确保渲染效果尽量一致。

## 8. 网络与代理

- 默认代理参数走 7890 端口。
- 可通过环境变量 INOTEBOOK_PROXY 覆盖默认代理。

## 9. Python 说明

当前图标生成已使用 C:/softwares/python312 与 Pillow。
若后续接入更多文档解析链路，可继续沿用该环境。
