# 多人3D枪战游戏

基于Go + WebSocket + Three.js的多人在线3D射击游戏,支持局域网联机。

## 功能特性

- 🎮 第一人称3D视角
- 🏃 WASD移动控制
- 🔫 鼠标瞄准和射击
- 👥 实时多人联机
- 🌐 局域网支持
- 🐳 Docker容器化部署

## 技术栈

- **后端**: Go + gorilla/websocket
- **前端**: Three.js + ES6 Modules
- **部署**: Docker + Docker Compose

## 快速开始

### 方式1: Docker Compose (推荐)

```bash
# 构建并启动
docker-compose up -d

# 查看日志
docker-compose logs -f

# 停止服务
docker-compose down
```

### 方式2: 本地运行

```bash
# 安装依赖
go mod download

# 运行服务器
go run main.go
```

服务器启动后,访问 `http://localhost:8091` 开始游戏(可通过环境变量 `PORT` 覆盖)。

## 局域网联机

1. 启动服务器后,查看服务器IP地址
2. 其他玩家在同一局域网内访问 `http://[服务器IP]:8091` (如修改了 `PORT`, 这里也要对应修改)
3. 点击屏幕锁定鼠标,开始游戏!

## 游戏操作

- **WASD** - 移动
- **鼠标** - 控制视角
- **左键** - 射击
- **Q** - 释放英雄一次性技能 (如烟雾/护盾/治疗)
- **空格** - 跳跃
- **ESC** - 解锁鼠标

## 英雄与技能

- 启动游戏前在开始界面选择英雄，每个英雄携带一次性技能(按 `Q` 释放)。
- 当前内置英雄定义在 `static/skills/skills.js`，可在该目录添加/调整技能与描述。
- 释放技能会广播给所有玩家(烟雾/护盾可阻挡他人视线或移动)。

## 项目结构

```
.
├── main.go              # Go服务器主程序
├── go.mod               # Go依赖管理
├── Dockerfile           # Docker镜像配置
├── docker-compose.yml   # Docker Compose配置
├── static/              # 前端静态文件
│   ├── index.html       # 游戏页面
│   └── game.js          # 游戏逻辑
└── README.md            # 项目说明
```

## 开发说明

### 自定义配置

修改 [main.go](main.go) 中的端口:
```go
port := os.Getenv(\"PORT\")
if port == \"\" {
    port = \"8091\"
}
log.Fatal(http.ListenAndServe(\":\"+port, nil))
```

修改 [static/game.js](static/game.js) 中的游戏参数:
```javascript
const config = {
    moveSpeed: 5,      // 移动速度
    jumpHeight: 5,     // 跳跃高度
    gravity: -15,      // 重力
    playerHeight: 1.6, // 玩家高度
};
```

## 许可证

MIT License
