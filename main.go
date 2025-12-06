package main

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
}

type Player struct {
	ID        string  `json:"id"`
	X         float64 `json:"x"`
	Y         float64 `json:"y"`
	Z         float64 `json:"z"`
	RotationY float64 `json:"rotationY"`
	Health    int     `json:"health"`
	Name      string  `json:"name"`
}

type GameMessage struct {
	Type     string                 `json:"type"`
	Data     map[string]interface{} `json:"data"`
	PlayerID string                 `json:"playerId,omitempty"`
}

type Client struct {
	conn      *websocket.Conn
	playerID  string
	send      chan []byte
	writeMu   sync.Mutex // 写入锁，防止并发写入
}

type GameServer struct {
	clients            map[string]*Client // playerID -> Client
	players            map[string]*Player
	mutex              sync.RWMutex
	damagePerHit       int
	headshotMultiplier float64
}

func NewGameServer() *GameServer {
	return &GameServer{
		clients:            make(map[string]*Client),
		players:            make(map[string]*Player),
		damagePerHit:       25,
		headshotMultiplier: 2.5,
	}
}

// 安全地写入JSON消息
func (c *Client) WriteJSON(msg interface{}) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return c.conn.WriteJSON(msg)
}

// 安全地写入Ping消息
func (c *Client) WritePing() error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return c.conn.WriteMessage(websocket.PingMessage, nil)
}

func (gs *GameServer) handleConnection(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Println("升级错误:", err)
		return
	}

	// 设置连接参数
	conn.SetReadLimit(65536)
	conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	conn.SetPongHandler(func(string) error {
		conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	// 总是生成新的玩家ID，不接受客户端指定的ID
	// 这样可以避免多标签页或缓存导致的ID冲突
	playerID := generateID()

	gs.mutex.Lock()

	// 创建新玩家
	player := &Player{
		ID:        playerID,
		X:         0,
		Y:         1,
		Z:         0,
		RotationY: 0,
		Health:    100,
		Name:      "Player",
	}
	gs.players[playerID] = player

	// 创建客户端
	client := &Client{
		conn:     conn,
		playerID: playerID,
	}
	gs.clients[playerID] = client

	// 复制玩家列表
	allPlayers := make(map[string]*Player)
	for id, p := range gs.players {
		allPlayers[id] = p
	}

	gs.mutex.Unlock()

	log.Printf("玩家连接: %s\n", playerID)

	// 发送初始化消息
	initMsg := GameMessage{
		Type: "init",
		Data: map[string]interface{}{
			"playerId": playerID,
			"players":  allPlayers,
		},
	}
	if err := client.WriteJSON(initMsg); err != nil {
		log.Printf("发送init失败: %v\n", err)
		gs.removeClient(playerID)
		conn.Close()
		return
	}

	// 广播新玩家加入
	gs.broadcast(GameMessage{
		Type: "playerJoined",
		Data: map[string]interface{}{
			"player": player,
		},
	}, playerID)

	// 启动心跳goroutine
	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				if err := client.WritePing(); err != nil {
					return
				}
			case <-done:
				return
			}
		}
	}()

	// 读取消息循环
	for {
		var msg GameMessage
		if err := conn.ReadJSON(&msg); err != nil {
			log.Printf("玩家 %s 读取错误: %v\n", playerID, err)
			break
		}
		conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		gs.handleMessage(playerID, msg)
	}

	close(done)

	// 清理
	gs.mutex.Lock()
	// 只有当前连接才清理（防止新连接被误删）
	if currentClient, exists := gs.clients[playerID]; exists && currentClient.conn == conn {
		delete(gs.clients, playerID)
		delete(gs.players, playerID)
		gs.mutex.Unlock()

		gs.broadcast(GameMessage{
			Type: "playerLeft",
			Data: map[string]interface{}{
				"playerId": playerID,
			},
		}, "")
		log.Printf("玩家离开: %s\n", playerID)
	} else {
		gs.mutex.Unlock()
		log.Printf("旧连接清理（已被替换）: %s\n", playerID)
	}

	conn.Close()
}

func (gs *GameServer) removeClient(playerID string) {
	gs.mutex.Lock()
	delete(gs.clients, playerID)
	delete(gs.players, playerID)
	gs.mutex.Unlock()
}

func (gs *GameServer) handleMessage(playerID string, msg GameMessage) {
	gs.mutex.Lock()
	player := gs.players[playerID]
	gs.mutex.Unlock()

	if player == nil {
		return
	}

	switch msg.Type {
	case "move":
		gs.mutex.Lock()
		if x, ok := msg.Data["x"].(float64); ok {
			player.X = x
		}
		if y, ok := msg.Data["y"].(float64); ok {
			player.Y = y
		}
		if z, ok := msg.Data["z"].(float64); ok {
			player.Z = z
		}
		if rotation, ok := msg.Data["rotationY"].(float64); ok {
			player.RotationY = rotation
		}
		gs.mutex.Unlock()

		gs.broadcast(GameMessage{
			Type:     "playerMove",
			PlayerID: playerID,
			Data: map[string]interface{}{
				"x":         player.X,
				"y":         player.Y,
				"z":         player.Z,
				"rotationY": player.RotationY,
			},
		}, playerID)

	case "shoot":
		gs.broadcast(GameMessage{
			Type:     "playerShoot",
			PlayerID: playerID,
			Data:     msg.Data,
		}, playerID)

	case "ability":
		gs.broadcast(GameMessage{
			Type:     "playerAbility",
			PlayerID: playerID,
			Data:     msg.Data,
		}, playerID)

	case "hit":
		if targetID, ok := msg.Data["targetId"].(string); ok {
			part := "body"
			if p, ok := msg.Data["part"].(string); ok && p != "" {
				part = p
			}

			damage := gs.damagePerHit
			switch part {
			case "head":
				damage = int(float64(gs.damagePerHit) * gs.headshotMultiplier)
			case "leg":
				damage = int(float64(gs.damagePerHit) * 0.6)
			case "knife":
				damage = 50 // 刀伤害固定50
			}

			gs.mutex.Lock()
			target := gs.players[targetID]
			if target != nil {
				target.Health -= damage
				if target.Health < 0 {
					target.Health = 0
				}
			}
			gs.mutex.Unlock()

			if target != nil {
				gs.broadcast(GameMessage{
					Type:     "playerHit",
					PlayerID: targetID,
					Data: map[string]interface{}{
						"health":    target.Health,
						"part":      part,
						"damage":    damage,
						"shooterId": playerID,
					},
				}, "")
			}
		}
	}
}

func (gs *GameServer) broadcast(msg GameMessage, excludeID string) {
	gs.mutex.RLock()
	clients := make([]*Client, 0, len(gs.clients))
	for id, c := range gs.clients {
		if id != excludeID {
			clients = append(clients, c)
		}
	}
	gs.mutex.RUnlock()

	for _, c := range clients {
		c.WriteJSON(msg)
	}
}

func generateID() string {
	return "player_" + randomString(8)
}

func randomString(n int) string {
	bytes := make([]byte, n)
	rand.Read(bytes)
	return hex.EncodeToString(bytes)[:n]
}

func main() {
	gameServer := NewGameServer()

	port := os.Getenv("PORT")
	if port == "" {
		port = "8091"
	}

	http.Handle("/", http.FileServer(http.Dir("./static")))
	http.HandleFunc("/ws", gameServer.handleConnection)

	log.Printf("游戏服务器启动在 :%s\n", port)
	log.Printf("访问 http://localhost:%s 开始游戏\n", port)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
