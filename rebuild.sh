#!/bin/bash

echo "=== 停止现有容器 ==="
docker-compose down

echo ""
echo "=== 重新构建镜像 ==="
docker-compose build --no-cache

echo ""
echo "=== 启动容器 ==="
docker-compose up -d

echo ""
echo "=== 查看容器状态 ==="
docker-compose ps

echo ""
echo "=== 完成! 游戏运行在 http://localhost:8091 ==="
