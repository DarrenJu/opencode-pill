# opencode-pill

置顶紧凑悬浮窗，实时显示**所有** opencode 窗口及对话状态。

## 特性

- 自动发现并同时监控所有运行中的 opencode 实例（通过 `ps` 扫描 `opencode --port N`）
- 彩色状态圆点：蓝=运行中（脉冲）/ 黄=待授权 / 红=错误 / 绿=空闲 / 灰=离线
- 紧凑胶囊显示窗口数 + 当前最紧急的活动会话标题
- 点击展开，列出每个端口/工作目录及其活动会话
- 窗口位置记忆，托盘菜单，状态变化系统通知
- 零运行时依赖（仅 Electron 本身）

## 运行

```bash
npm install
npm start
```

## 工作原理

```
ps (每5s) → 发现所有 opencode 端口
                ↓ 并发 (每2s)
每个端口: /path + /session/status
                ↓
任一端口每10s: /session (全局会话元数据，所有窗口共享)
                ↓
           聚合 → 悬浮窗
```

会话历史在所有 opencode 窗口间是全局共享的；各窗口真正独立的是 `/session/status`（该窗口当前正在运行的会话）。

## 文件结构

```
main.js              主进程：窗口/托盘/轮询/IPC
preload.js           contextBridge
src/scanner.js       扫描所有 opencode 端口
src/aggregator.js    并发轮询与状态聚合
renderer/            悬浮窗 UI (HTML/CSS/JS)
```

## 配置

配置自动保存在 `~/Library/Application Support/opencode-pill/config.json`（窗口位置、通知开关）。
