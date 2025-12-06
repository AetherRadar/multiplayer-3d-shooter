import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { heroes } from './skills/skills.js';

// 游戏配置
const config = {
    moveSpeed: 8,
    jumpHeight: 8,
    gravity: -25,
    playerHeight: 1.6,
    playerRadius: 0.4,
    maxHealth: 100,
    respawnTime: 3000,
    weaponDamage: 25,
};

// 游戏状态
class Game {
    constructor() {
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.controls = null;
        this.players = new Map();
        this.myPlayerId = null;
        this.ws = null;
        this.maxHealth = config.maxHealth;
        this.health = this.maxHealth;
        this.isDead = false;
        this.hero = null;
        this.selectedHeroKey = localStorage.getItem('heroKey') || null;
        this.abilityUsesLeft = 0;

        // 碰撞物体列表
        this.colliders = [];

        // 武器和手部
        this.weaponGroup = null;
        this.currentWeapon = 0;
        this.weapons = ['pistol', 'rifle', 'shotgun', 'knife'];

        // 刀攻击状态
        this.isKnifeSwinging = false;
        this.knifeDamage = 50; // 刀伤害较高
        this.knifeRange = 2.5; // 近战范围

        // 移动状态
        this.moveState = {
            forward: false,
            backward: false,
            left: false,
            right: false,
        };

        this.velocity = new THREE.Vector3();
        this.canJump = true;

        this.clock = new THREE.Clock();
        this.lastSendTime = 0;
        this.sendInterval = 50; // 50ms发送一次位置

        // 射击冷却
        this.canShoot = true;
        this.shootCooldown = 200;
        this.baseShootCooldown = 200;

        // 动态属性(可被技能修改)
        this.moveSpeed = config.moveSpeed;
        this.jumpHeight = config.jumpHeight;
        this.gravity = config.gravity;

        this.init();
    }

    init() {
        this.setupScene();
        this.setupLights();
        this.setupControls();
        this.setupMap();
        this.setupWeapon();
        this.setupHeroSelection();
        this.setupWebSocket();
        this.setupEventListeners();
        this.updateSkillUI();
        this.animate();
    }

    setupScene() {
        // 场景
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x87ceeb);
        this.scene.fog = new THREE.Fog(0x87ceeb, 0, 150);

        // 摄像机 - 初始位置远离所有障碍物
        this.camera = new THREE.PerspectiveCamera(
            75,
            window.innerWidth / window.innerHeight,
            0.1,
            1000
        );
        // 选择一个安全的出生点，远离木箱和建筑
        this.camera.position.set(40, config.playerHeight, 0);

        // 渲染器
        this.renderer = new THREE.WebGLRenderer({
            canvas: document.getElementById('gameCanvas'),
            antialias: true
        });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    setupLights() {
        // 环境光
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
        this.scene.add(ambientLight);

        // 平行光(太阳)
        const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
        directionalLight.position.set(50, 100, 50);
        directionalLight.castShadow = true;
        directionalLight.shadow.mapSize.width = 4096;
        directionalLight.shadow.mapSize.height = 4096;
        directionalLight.shadow.camera.near = 0.5;
        directionalLight.shadow.camera.far = 500;
        directionalLight.shadow.camera.left = -100;
        directionalLight.shadow.camera.right = 100;
        directionalLight.shadow.camera.top = 100;
        directionalLight.shadow.camera.bottom = -100;
        this.scene.add(directionalLight);

        // 半球光
        const hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x228b22, 0.3);
        this.scene.add(hemiLight);
    }

    setupMap() {
        // 地面 - 更大的地图
        const groundGeometry = new THREE.PlaneGeometry(200, 200);
        const groundMaterial = new THREE.MeshStandardMaterial({
            color: 0x3d5c3d,
            roughness: 0.9,
            metalness: 0.1,
        });
        const ground = new THREE.Mesh(groundGeometry, groundMaterial);
        ground.rotation.x = -Math.PI / 2;
        ground.receiveShadow = true;
        this.scene.add(ground);

        // 创建一些建筑物和掩体
        this.createBuildings();
        this.createCrates();
        this.createWalls();
    }

    createBuildings() {
        const buildingMaterial = new THREE.MeshStandardMaterial({ color: 0x808080 });

        // 中央建筑
        const building1 = this.createBox(10, 8, 10, 0, 4, 0, buildingMaterial);

        // 四角建筑
        const positions = [
            [-30, 3, -30], [30, 3, -30], [-30, 3, 30], [30, 3, 30]
        ];
        positions.forEach(pos => {
            this.createBox(8, 6, 8, pos[0], pos[1], pos[2], buildingMaterial);
        });
    }

    createCrates() {
        const crateMaterial = new THREE.MeshStandardMaterial({ color: 0x8b4513 });

        // 随机放置木箱
        const cratePositions = [
            [-15, 1, 0], [15, 1, 0], [0, 1, -15], [0, 1, 15],
            [-20, 1, -20], [20, 1, 20], [-20, 1, 20], [20, 1, -20],
            [-10, 1, 10], [10, 1, -10], [-5, 1, -25], [5, 1, 25],
        ];

        cratePositions.forEach(pos => {
            this.createBox(2, 2, 2, pos[0], pos[1], pos[2], crateMaterial);
        });

        // 堆叠的箱子
        this.createBox(2, 2, 2, -15, 3, 0, crateMaterial);
        this.createBox(2, 2, 2, 15, 3, 0, crateMaterial);
    }

    createWalls() {
        const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x696969 });

        // 长墙作为掩体
        this.createBox(20, 3, 1, -25, 1.5, 0, wallMaterial);
        this.createBox(20, 3, 1, 25, 1.5, 0, wallMaterial);
        this.createBox(1, 3, 20, 0, 1.5, -25, wallMaterial);
        this.createBox(1, 3, 20, 0, 1.5, 25, wallMaterial);

        // 边界墙
        this.createBox(200, 10, 1, 0, 5, -100, wallMaterial);
        this.createBox(200, 10, 1, 0, 5, 100, wallMaterial);
        this.createBox(1, 10, 200, -100, 5, 0, wallMaterial);
        this.createBox(1, 10, 200, 100, 5, 0, wallMaterial);
    }

    createBox(w, h, d, x, y, z, material) {
        const geometry = new THREE.BoxGeometry(w, h, d);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);

        // 添加到碰撞列表
        mesh.userData.isCollider = true;
        mesh.userData.size = { w, h, d };
        this.colliders.push(mesh);

        return mesh;
    }

    setupWeapon() {
        // 创建武器组(会跟随摄像机)
        this.weaponGroup = new THREE.Group();

        // 手臂材质
        const armMaterial = new THREE.MeshStandardMaterial({ color: 0xffdbac }); // 肤色

        // 右手臂 - 前臂（更长，从屏幕右下角伸出）
        const rightForearmGeometry = new THREE.BoxGeometry(0.08, 0.08, 0.35);
        const rightForearm = new THREE.Mesh(rightForearmGeometry, armMaterial);
        rightForearm.position.set(0.35, -0.38, -0.25);
        rightForearm.rotation.x = Math.PI / 8;
        rightForearm.rotation.y = -0.2;
        this.weaponGroup.add(rightForearm);

        // 右手（球形）
        const handGeometry = new THREE.SphereGeometry(0.05, 8, 8);
        const rightHand = new THREE.Mesh(handGeometry, armMaterial);
        rightHand.position.set(0.32, -0.35, -0.45);
        this.weaponGroup.add(rightHand);

        // 左手臂 - 支撑枪托的手（从左下角伸出）
        const leftForearmGeometry = new THREE.BoxGeometry(0.07, 0.07, 0.25);
        const leftForearm = new THREE.Mesh(leftForearmGeometry, armMaterial);
        leftForearm.position.set(0.1, -0.42, -0.35);
        leftForearm.rotation.x = Math.PI / 6;
        leftForearm.rotation.y = 0.3;
        this.weaponGroup.add(leftForearm);

        // 左手
        const leftHand = new THREE.Mesh(handGeometry, armMaterial);
        leftHand.position.set(0.15, -0.38, -0.5);
        this.weaponGroup.add(leftHand);

        // 枪械
        this.createGun();

        this.camera.add(this.weaponGroup);
        this.scene.add(this.camera);
    }

    createGun() {
        // 移除旧枪械
        const oldGun = this.weaponGroup.getObjectByName('gun');
        if (oldGun) {
            this.weaponGroup.remove(oldGun);
        }

        const gunGroup = new THREE.Group();
        gunGroup.name = 'gun';

        const gunMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2a2a });
        const gunMetalMaterial = new THREE.MeshStandardMaterial({
            color: 0x4a4a4a,
            metalness: 0.8,
            roughness: 0.2
        });

        if (this.currentWeapon === 0) {
            // 手枪
            // 枪身
            const body = new THREE.Mesh(
                new THREE.BoxGeometry(0.04, 0.1, 0.18),
                gunMaterial
            );
            body.position.set(0, 0, 0);
            gunGroup.add(body);

            // 枪管
            const barrel = new THREE.Mesh(
                new THREE.BoxGeometry(0.03, 0.03, 0.15),
                gunMetalMaterial
            );
            barrel.position.set(0, 0.02, -0.15);
            gunGroup.add(barrel);

            // 握把
            const grip = new THREE.Mesh(
                new THREE.BoxGeometry(0.035, 0.12, 0.06),
                gunMaterial
            );
            grip.position.set(0, -0.1, 0.04);
            grip.rotation.x = 0.3;
            gunGroup.add(grip);

            gunGroup.position.set(0.3, -0.32, -0.5);
            gunGroup.rotation.y = -0.1;

        } else if (this.currentWeapon === 1) {
            // 步枪
            // 枪身
            const body = new THREE.Mesh(
                new THREE.BoxGeometry(0.05, 0.08, 0.5),
                gunMaterial
            );
            gunGroup.add(body);

            // 枪管
            const barrel = new THREE.Mesh(
                new THREE.CylinderGeometry(0.015, 0.015, 0.3, 8),
                gunMetalMaterial
            );
            barrel.rotation.x = Math.PI / 2;
            barrel.position.set(0, 0.01, -0.4);
            gunGroup.add(barrel);

            // 弹匣
            const mag = new THREE.Mesh(
                new THREE.BoxGeometry(0.04, 0.15, 0.08),
                gunMaterial
            );
            mag.position.set(0, -0.1, 0.05);
            gunGroup.add(mag);

            // 枪托
            const stock = new THREE.Mesh(
                new THREE.BoxGeometry(0.04, 0.1, 0.2),
                gunMaterial
            );
            stock.position.set(0, -0.02, 0.35);
            gunGroup.add(stock);

            gunGroup.position.set(0.22, -0.3, -0.5);

        } else if (this.currentWeapon === 2) {
            // 霰弹枪
            // 枪管
            const barrel1 = new THREE.Mesh(
                new THREE.CylinderGeometry(0.025, 0.025, 0.6, 8),
                gunMetalMaterial
            );
            barrel1.rotation.x = Math.PI / 2;
            barrel1.position.set(0.02, 0, -0.1);
            gunGroup.add(barrel1);

            const barrel2 = new THREE.Mesh(
                new THREE.CylinderGeometry(0.025, 0.025, 0.6, 8),
                gunMetalMaterial
            );
            barrel2.rotation.x = Math.PI / 2;
            barrel2.position.set(-0.02, 0, -0.1);
            gunGroup.add(barrel2);

            // 枪身
            const body = new THREE.Mesh(
                new THREE.BoxGeometry(0.08, 0.08, 0.25),
                gunMaterial
            );
            body.position.set(0, -0.02, 0.2);
            gunGroup.add(body);

            // 枪托
            const stock = new THREE.Mesh(
                new THREE.BoxGeometry(0.06, 0.12, 0.2),
                gunMaterial
            );
            stock.position.set(0, -0.04, 0.42);
            gunGroup.add(stock);

            gunGroup.position.set(0.25, -0.28, -0.45);
        } else if (this.currentWeapon === 3) {
            // 战术刀
            const knifeGroup = new THREE.Group();

            // 刀柄材质 - 深色橡胶握把
            const handleMaterial = new THREE.MeshStandardMaterial({
                color: 0x1a1a1a,
                roughness: 0.9,
                metalness: 0.1
            });

            // 刀刃材质 - 亮银色金属
            const bladeMaterial = new THREE.MeshStandardMaterial({
                color: 0xc0c0c0,
                metalness: 0.95,
                roughness: 0.1
            });

            // 护手材质
            const guardMaterial = new THREE.MeshStandardMaterial({
                color: 0x333333,
                metalness: 0.7,
                roughness: 0.3
            });

            // 刀柄 - 圆柱形握把
            const handleGeometry = new THREE.CylinderGeometry(0.025, 0.028, 0.15, 8);
            const handle = new THREE.Mesh(handleGeometry, handleMaterial);
            handle.rotation.x = Math.PI / 2;
            handle.position.set(0, 0, 0.08);
            knifeGroup.add(handle);

            // 握把纹理 - 横向凹槽
            for (let i = 0; i < 4; i++) {
                const groove = new THREE.Mesh(
                    new THREE.TorusGeometry(0.028, 0.003, 4, 8),
                    handleMaterial
                );
                groove.rotation.y = Math.PI / 2;
                groove.position.set(0, 0, 0.03 + i * 0.035);
                knifeGroup.add(groove);
            }

            // 护手 - 横向金属片
            const guardGeometry = new THREE.BoxGeometry(0.08, 0.015, 0.025);
            const guard = new THREE.Mesh(guardGeometry, guardMaterial);
            guard.position.set(0, 0, -0.01);
            knifeGroup.add(guard);

            // 刀刃主体 - 使用自定义形状模拟战术刀
            const bladeShape = new THREE.Shape();
            bladeShape.moveTo(0, 0);
            bladeShape.lineTo(0.04, 0);
            bladeShape.lineTo(0.035, -0.22);  // 刀尖略微收窄
            bladeShape.lineTo(0.01, -0.25);   // 刀尖
            bladeShape.lineTo(0, -0.22);
            bladeShape.lineTo(0, 0);

            const bladeExtrudeSettings = {
                steps: 1,
                depth: 0.008,
                bevelEnabled: true,
                bevelThickness: 0.002,
                bevelSize: 0.002,
                bevelSegments: 2
            };

            const bladeGeometry = new THREE.ExtrudeGeometry(bladeShape, bladeExtrudeSettings);
            const blade = new THREE.Mesh(bladeGeometry, bladeMaterial);
            blade.rotation.y = Math.PI;
            blade.rotation.x = Math.PI / 2;
            blade.position.set(0.02, 0.004, -0.02);
            knifeGroup.add(blade);

            // 刀背加强筋
            const spineGeometry = new THREE.BoxGeometry(0.006, 0.005, 0.2);
            const spine = new THREE.Mesh(spineGeometry, guardMaterial);
            spine.position.set(0.018, 0.008, -0.12);
            knifeGroup.add(spine);

            // 刀柄尾部 - 金属尾锤
            const pommelGeometry = new THREE.CylinderGeometry(0.02, 0.025, 0.02, 8);
            const pommel = new THREE.Mesh(pommelGeometry, guardMaterial);
            pommel.rotation.x = Math.PI / 2;
            pommel.position.set(0, 0, 0.16);
            knifeGroup.add(pommel);

            knifeGroup.position.set(0.35, -0.25, -0.4);
            knifeGroup.rotation.x = -0.3;
            knifeGroup.rotation.y = -0.5;

            gunGroup.add(knifeGroup);
            gunGroup.position.set(0, 0, 0);
        }

        this.weaponGroup.add(gunGroup);
        this.updateWeaponUI();
    }

    updateWeaponUI() {
        const slots = document.querySelectorAll('.weapon-slot');
        slots.forEach((slot, index) => {
            slot.classList.toggle('active', index === this.currentWeapon);
        });
    }

    setupControls() {
        this.controls = new PointerLockControls(this.camera, document.body);

        const startScreen = document.getElementById('startScreen');

        this.controls.addEventListener('lock', () => {
            startScreen.style.display = 'none';
            console.log('游戏开始');
        });

        this.controls.addEventListener('unlock', () => {
            if (!this.isDead) {
                startScreen.style.display = 'flex';
            }
        });
    }

    setupHeroSelection() {
        const heroContainer = document.getElementById('heroCards');
        const startBtn = document.querySelector('#startScreen .start-btn');
        if (!heroContainer || !startBtn) return;

        const selectHero = (key) => {
            this.selectedHeroKey = key;
            localStorage.setItem('heroKey', key);
            const cards = heroContainer.querySelectorAll('.hero-card');
            cards.forEach(card => card.classList.toggle('active', card.dataset.key === key));
            this.hero = heroes.find(h => h.key === key) || null;
            this.resetAbilityForLife();
            this.updateSkillUI();
        };

        heroes.forEach(hero => {
            const card = document.createElement('div');
            card.className = 'hero-card';
            card.dataset.key = hero.key;
            card.innerHTML = `
                <div class="hero-name">${hero.name}</div>
                <div class="hero-role">${hero.role}</div>
                <div class="hero-ability">${hero.ability.name}</div>
                <div class="hero-desc">${hero.ability.desc}</div>
            `;
            card.addEventListener('click', () => selectHero(hero.key));
            heroContainer.appendChild(card);
        });

        if (this.selectedHeroKey) {
            selectHero(this.selectedHeroKey);
        }

        startBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!this.selectedHeroKey) {
                this.showMessage('请选择英雄再开始');
                return;
            }
            if (!this.hero) {
                selectHero(this.selectedHeroKey);
            }
            this.resetAbilityForLife();
            this.updateSkillUI();
            this.controls.lock();
        });
    }

    setupWebSocket() {
        // 如果已有连接，先关闭
        if (this.ws) {
            this.ws.onclose = null; // 防止触发重连
            this.ws.onerror = null;
            if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
                this.ws.close();
            }
        }

        // 防止快速重连
        if (this.wsConnecting) {
            return;
        }
        this.wsConnecting = true;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        // 不再从localStorage恢复ID，每次刷新都作为新玩家
        // 这可以避免重连冲突

        try {
            this.ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
        } catch (e) {
            console.error('创建WebSocket失败:', e);
            this.wsConnecting = false;
            return;
        }

        this.ws.onopen = () => {
            console.log('已连接到游戏服务器');
            this.wsConnecting = false;
            document.getElementById('connectionStatus').textContent = '已连接';
            document.getElementById('connectionStatus').style.color = '#44ff44';
        };

        this.ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                this.handleServerMessage(msg);
            } catch (e) {
                console.error('解析消息失败:', e);
            }
        };

        this.ws.onclose = (event) => {
            console.log('与服务器断开连接, code:', event.code);
            this.wsConnecting = false;
            document.getElementById('connectionStatus').textContent = '已断开';
            document.getElementById('connectionStatus').style.color = '#ff4444';
            // 不自动重连，让用户刷新页面
        };

        this.ws.onerror = (error) => {
            console.error('WebSocket错误:', error);
            this.wsConnecting = false;
        };
    }

    handleServerMessage(msg) {
        switch (msg.type) {
            case 'init':
                this.myPlayerId = msg.data.playerId;
                console.log('我的玩家ID:', this.myPlayerId);
                document.getElementById('connectionStatus').textContent = '已连接';
                document.getElementById('connectionStatus').style.color = '#44ff44';

                // 清除旧玩家，重新创建
                this.players.forEach((player, id) => {
                    this.scene.remove(player.group);
                });
                this.players.clear();

                // 创建其他已存在的玩家
                if (msg.data.players) {
                    Object.values(msg.data.players).forEach(playerData => {
                        if (playerData.id !== this.myPlayerId) {
                            this.createPlayer(playerData);
                        }
                    });
                }
                this.updatePlayerCount();
                break;

            case 'playerJoined':
                if (msg.data.player.id !== this.myPlayerId) {
                    // 如果玩家已存在，先移除再创建（处理重连情况）
                    if (this.players.has(msg.data.player.id)) {
                        this.removePlayer(msg.data.player.id);
                    }
                    this.createPlayer(msg.data.player);
                    this.showMessage(`玩家 ${msg.data.player.id.slice(-4)} 加入了游戏`);
                    this.updatePlayerCount();
                }
                break;

            case 'playerLeft':
                // 忽略自己的离开消息，只处理其他玩家
                if (msg.data.playerId !== this.myPlayerId && this.players.has(msg.data.playerId)) {
                    this.removePlayer(msg.data.playerId);
                    this.showMessage(`玩家 ${msg.data.playerId.slice(-4)} 离开了游戏`);
                    this.updatePlayerCount();
                }
                break;

            case 'playerMove':
                if (msg.playerId !== this.myPlayerId) {
                    this.updatePlayerPosition(msg.playerId, msg.data);
                }
                break;

            case 'playerShoot':
                if (msg.playerId !== this.myPlayerId) {
                    this.showShootEffect(msg.playerId, msg.data);
                }
                break;

            case 'playerHit':
                if (msg.playerId === this.myPlayerId) {
                    const rawHealth = typeof msg.data.health === 'number'
                        ? msg.data.health
                        : this.health - config.weaponDamage;
                    const newHealth = Math.max(0, Math.round(rawHealth));
                    this.health = newHealth;
                    this.updateHealthUI();
                    this.showHitEffect();
                    if (newHealth <= 0) {
                        this.health = 0;
                        this.die(msg.data.shooterId);
                    }
                }
                this.showHitMarker(msg.playerId);
                break;

            case 'playerDied':
                if (msg.playerId === this.myPlayerId) {
                    this.die(msg.data.killerId);
                }
                break;

            case 'playerRespawn':
                if (msg.playerId === this.myPlayerId) {
                    this.respawn();
                }
                break;

            case 'playerAbility':
                if (msg.playerId !== this.myPlayerId) {
                    this.spawnAbilityEffect(msg.data);
                }
                break;
        }
    }

    createPlayer(playerData) {
        // 创建玩家模型组
        const playerGroup = new THREE.Group();

        const hue = Math.random();
        const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.6 });
        const shirtMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.6, 0.55) });
        const pantsMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue + 0.1, 0.5, 0.25) });
        const bootMaterial = new THREE.MeshStandardMaterial({ color: 0x111111 });

        // 胸部/上衣
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(0.6, 0.75, 0.35),
            shirtMaterial
        );
        body.position.y = 1.15;
        body.castShadow = true;
        playerGroup.add(body);

        // 盆骨/裤腰
        const pelvis = new THREE.Mesh(
            new THREE.BoxGeometry(0.5, 0.25, 0.32),
            pantsMaterial
        );
        pelvis.position.y = 0.8;
        pelvis.castShadow = true;
        playerGroup.add(pelvis);

        // 头部
        const head = new THREE.Mesh(
            new THREE.BoxGeometry(0.36, 0.42, 0.36),
            skinMaterial
        );
        head.position.y = 1.65;
        head.castShadow = true;
        playerGroup.add(head);

        // 眼睛
        const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x222222 });
        const eyeWhiteMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff });
        const eyeGeo = new THREE.SphereGeometry(0.04, 8, 8);
        const eyeWhiteGeo = new THREE.SphereGeometry(0.055, 8, 8);

        // 左眼白
        const leftEyeWhite = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMaterial);
        leftEyeWhite.position.set(-0.09, 1.7, -0.16);
        playerGroup.add(leftEyeWhite);
        // 左眼珠
        const leftEye = new THREE.Mesh(eyeGeo, eyeMaterial);
        leftEye.position.set(-0.09, 1.7, -0.19);
        playerGroup.add(leftEye);

        // 右眼白
        const rightEyeWhite = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMaterial);
        rightEyeWhite.position.set(0.09, 1.7, -0.16);
        playerGroup.add(rightEyeWhite);
        // 右眼珠
        const rightEye = new THREE.Mesh(eyeGeo, eyeMaterial);
        rightEye.position.set(0.09, 1.7, -0.19);
        playerGroup.add(rightEye);

        // 双臂 (上衣颜色)
        const armGeometry = new THREE.BoxGeometry(0.16, 0.55, 0.18);
        const leftArm = new THREE.Mesh(armGeometry, shirtMaterial);
        leftArm.position.set(-0.45, 1.2, 0);
        leftArm.castShadow = true;
        playerGroup.add(leftArm);

        const rightArm = new THREE.Mesh(armGeometry, shirtMaterial);
        rightArm.position.set(0.45, 1.2, 0);
        rightArm.castShadow = true;
        playerGroup.add(rightArm);

        // 手
        const handGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
        const leftHand = new THREE.Mesh(handGeo, skinMaterial);
        leftHand.position.set(-0.45, 0.9, 0);
        playerGroup.add(leftHand);
        const rightHand = new THREE.Mesh(handGeo, skinMaterial);
        rightHand.position.set(0.45, 0.9, 0);
        playerGroup.add(rightHand);

        // 双腿
        const legGeometry = new THREE.BoxGeometry(0.18, 0.6, 0.2);
        const leftLeg = new THREE.Mesh(legGeometry, pantsMaterial);
        leftLeg.position.set(-0.15, 0.4, 0);
        leftLeg.castShadow = true;
        playerGroup.add(leftLeg);

        const rightLeg = new THREE.Mesh(legGeometry, pantsMaterial);
        rightLeg.position.set(0.15, 0.4, 0);
        rightLeg.castShadow = true;
        playerGroup.add(rightLeg);

        // 鞋子
        const shoeGeo = new THREE.BoxGeometry(0.2, 0.1, 0.26);
        const leftShoe = new THREE.Mesh(shoeGeo, bootMaterial);
        leftShoe.position.set(-0.15, 0.05, 0.05);
        playerGroup.add(leftShoe);
        const rightShoe = new THREE.Mesh(shoeGeo, bootMaterial);
        rightShoe.position.set(0.15, 0.05, 0.05);
        playerGroup.add(rightShoe);

        // 名字标签
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 32px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(playerData.id.slice(-4), 128, 40);

        const texture = new THREE.CanvasTexture(canvas);
        const spriteMaterial = new THREE.SpriteMaterial({ map: texture });
        const sprite = new THREE.Sprite(spriteMaterial);
        sprite.position.y = 2;
        sprite.scale.set(1, 0.25, 1);
        playerGroup.add(sprite);

        playerGroup.position.set(playerData.x, playerData.y - config.playerHeight, playerData.z);
        playerGroup.rotation.y = playerData.rotationY || 0;

        this.scene.add(playerGroup);
        this.players.set(playerData.id, {
            group: playerGroup,
            body: body,
            head: head,
            leftLeg: leftLeg,
            rightLeg: rightLeg,
            data: playerData
        });
    }

    removePlayer(playerId) {
        const player = this.players.get(playerId);
        if (player) {
            this.scene.remove(player.group);
            this.players.delete(playerId);
        }
    }

    updatePlayerPosition(playerId, data) {
        const player = this.players.get(playerId);
        if (player) {
            // 平滑插值
            player.group.position.lerp(
                new THREE.Vector3(data.x, data.y - config.playerHeight, data.z),
                0.3
            );
            player.group.rotation.y = data.rotationY || 0;
        }
    }

    showShootEffect(playerId, data) {
        const player = this.players.get(playerId);
        if (player) {
            const origin = player.group.position.clone();
            origin.y += 1.2;

            const direction = new THREE.Vector3(data.dirX, data.dirY, data.dirZ);

            // 创建子弹轨迹
            const points = [
                origin,
                origin.clone().add(direction.multiplyScalar(100))
            ];
            const lineGeometry = new THREE.BufferGeometry().setFromPoints(points);
            const lineMaterial = new THREE.LineBasicMaterial({
                color: 0xffff00,
                transparent: true,
                opacity: 0.8
            });
            const line = new THREE.Line(lineGeometry, lineMaterial);
            this.scene.add(line);

            // 枪口火焰
            const flashGeometry = new THREE.SphereGeometry(0.1, 8, 8);
            const flashMaterial = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
            const flash = new THREE.Mesh(flashGeometry, flashMaterial);
            flash.position.copy(origin);
            this.scene.add(flash);

            setTimeout(() => {
                this.scene.remove(line);
                this.scene.remove(flash);
            }, 50);
        }
    }

    showHitMarker(targetId) {
        // 显示击中标记
        const hitMarker = document.getElementById('hitMarker');
        hitMarker.style.opacity = '1';
        setTimeout(() => {
            hitMarker.style.opacity = '0';
        }, 100);
    }

    showHitEffect() {
        const damageOverlay = document.getElementById('damageOverlay');
        damageOverlay.style.opacity = '0.5';
        setTimeout(() => {
            damageOverlay.style.opacity = '0';
        }, 200);
    }

    takeDamage(amount, shooterId) {
        if (this.isDead) return;

        this.health -= amount;
        this.updateHealthUI();
        this.showHitEffect();

        if (this.health <= 0) {
            this.health = 0;
            this.die(shooterId);
        }
    }

    die(killerId) {
        this.isDead = true;
        this.controls.unlock();

        const deathScreen = document.getElementById('deathScreen');
        deathScreen.style.display = 'flex';

        if (killerId) {
            document.getElementById('killerInfo').textContent =
                `被玩家 ${killerId.slice(-4)} 击杀`;
        }

        // 自动重生
        setTimeout(() => {
            this.sendMessage('respawn', {});
            this.respawn();
        }, config.respawnTime);
    }

    respawn() {
        this.isDead = false;
        this.health = this.maxHealth;
        this.updateHealthUI();
        this.resetAbilityForLife();
        this.updateSkillUI();

        // 随机重生位置 - 确保远离障碍物
        const spawnPoints = [
            { x: 40, z: 0 }, { x: -40, z: 0 },
            { x: 0, z: 40 }, { x: 0, z: -40 },
            { x: 40, z: 40 }, { x: -40, z: -40 },
        ];
        const spawn = spawnPoints[Math.floor(Math.random() * spawnPoints.length)];
        this.camera.position.set(spawn.x, config.playerHeight, spawn.z);

        document.getElementById('deathScreen').style.display = 'none';
        this.controls.lock();
    }

    updateHealthUI() {
        document.getElementById('health').textContent = Math.max(0, Math.round(this.health));
        const healthBar = document.getElementById('healthBar');
        healthBar.style.width = `${(this.health / this.maxHealth) * 100}%`;

        if (this.health > this.maxHealth * 0.6) {
            healthBar.style.background = 'linear-gradient(90deg, #44ff44, #22cc22)';
        } else if (this.health > this.maxHealth * 0.3) {
            healthBar.style.background = 'linear-gradient(90deg, #ffff44, #cccc22)';
        } else {
            healthBar.style.background = 'linear-gradient(90deg, #ff4444, #cc2222)';
        }
    }

    showMessage(text) {
        const messagesDiv = document.getElementById('messages');
        const msg = document.createElement('div');
        msg.textContent = text;
        msg.style.cssText = 'padding: 5px; background: rgba(0,0,0,0.5); margin: 2px 0; border-radius: 3px;';
        messagesDiv.appendChild(msg);

        setTimeout(() => {
            msg.remove();
        }, 5000);

        // 限制消息数量
        while (messagesDiv.children.length > 5) {
            messagesDiv.removeChild(messagesDiv.firstChild);
        }
    }

    setupEventListeners() {
        // 键盘按下
        document.addEventListener('keydown', (e) => {
            if (this.isDead) return;

            switch (e.code) {
                case 'KeyW': this.moveState.forward = true; break;
                case 'KeyS': this.moveState.backward = true; break;
                case 'KeyA': this.moveState.left = true; break;
                case 'KeyD': this.moveState.right = true; break;
                case 'KeyQ': this.useAbility(); break;
                case 'Space':
                    if (this.canJump && this.controls.isLocked) {
                        this.velocity.y = this.jumpHeight;
                        this.canJump = false;
                    }
                    break;
                case 'Digit1': this.switchWeapon(0); break;
                case 'Digit2': this.switchWeapon(1); break;
                case 'Digit3': this.switchWeapon(2); break;
                case 'Digit4': this.switchWeapon(3); break;
                case 'KeyR': this.reload(); break;
            }
        });

        // 键盘松开
        document.addEventListener('keyup', (e) => {
            switch (e.code) {
                case 'KeyW': this.moveState.forward = false; break;
                case 'KeyS': this.moveState.backward = false; break;
                case 'KeyA': this.moveState.left = false; break;
                case 'KeyD': this.moveState.right = false; break;
            }
        });

        // 鼠标点击 - 射击
        document.addEventListener('mousedown', (e) => {
            if (e.button === 0 && this.controls.isLocked && !this.isDead) {
                this.shoot();
            }
        });

        // 滚轮切换武器
        document.addEventListener('wheel', (e) => {
            if (!this.controls.isLocked) return;

            if (e.deltaY > 0) {
                this.switchWeapon((this.currentWeapon + 1) % 4);
            } else {
                this.switchWeapon((this.currentWeapon + 3) % 4);
            }
        });

        // 窗口大小调整
        window.addEventListener('resize', () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(window.innerWidth, window.innerHeight);
        });
    }

    switchWeapon(index) {
        if (index === this.currentWeapon) return;
        this.currentWeapon = index;
        this.createGun();
    }

    reload() {
        // 播放换弹动画
        this.showMessage('换弹中...');
    }

    shoot() {
        if (!this.canShoot || this.isDead) return;

        // 刀武器使用不同的攻击方式
        if (this.currentWeapon === 3) {
            this.knifeAttack();
            return;
        }

        this.canShoot = false;
        setTimeout(() => {
            this.canShoot = true;
        }, this.shootCooldown);

        // 后坐力动画
        this.weaponGroup.position.z += 0.05;
        setTimeout(() => {
            this.weaponGroup.position.z = 0;
        }, 50);

        const direction = new THREE.Vector3();
        this.camera.getWorldDirection(direction);

        // 射线检测 - 检测玩家和物体
        const raycaster = new THREE.Raycaster(this.camera.position.clone(), direction);
        raycaster.camera = this.camera;

        // 检测击中玩家 - 将不同部位纳入判定
        const targetParts = [];
        this.players.forEach((p, id) => {
            if (p.head) targetParts.push({ id, part: 'head', mesh: p.head });
            if (p.body) targetParts.push({ id, part: 'body', mesh: p.body });
            if (p.leftLeg) targetParts.push({ id, part: 'leg', mesh: p.leftLeg });
            if (p.rightLeg) targetParts.push({ id, part: 'leg', mesh: p.rightLeg });
        });
        const playerIntersects = raycaster.intersectObjects(targetParts.map(t => t.mesh), false);

        // 检测击中物体
        const objectIntersects = raycaster.intersectObjects(this.colliders);

        // 发送射击消息
        const shootData = {
            x: this.camera.position.x,
            y: this.camera.position.y,
            z: this.camera.position.z,
            dirX: direction.x,
            dirY: direction.y,
            dirZ: direction.z,
        };

        // 检查是否击中玩家(且没有被物体挡住)
        if (playerIntersects.length > 0) {
            const playerHitDist = playerIntersects[0].distance;
            const objectHitDist = objectIntersects.length > 0 ? objectIntersects[0].distance : Infinity;

            if (playerHitDist < objectHitDist) {
                // 找到被击中的玩家ID和部位
                const hitObj = playerIntersects[0].object;
                const hitInfo = targetParts.find(t => t.mesh === hitObj);

                if (hitInfo) {
                    this.sendMessage('hit', { targetId: hitInfo.id, part: hitInfo.part });
                    this.showHitMarker(hitInfo.id);
                }
            }
        }

        this.sendMessage('shoot', shootData);

        // 本地射击效果
        this.createMuzzleFlash();
    }

    createMuzzleFlash() {
        const flash = document.getElementById('muzzleFlash');
        flash.style.opacity = '1';
        setTimeout(() => {
            flash.style.opacity = '0';
        }, 50);
    }

    knifeAttack() {
        if (this.isKnifeSwinging) return;

        this.isKnifeSwinging = true;
        this.canShoot = false;

        // 刀的挥砍动画
        const gun = this.weaponGroup.getObjectByName('gun');
        if (gun) {
            // 保存原始位置和旋转
            const originalPos = gun.position.clone();
            const originalRot = gun.rotation.clone();

            // 挥砍动画 - 从右向左横扫
            let swingProgress = 0;
            const swingDuration = 200; // 毫秒
            const startTime = Date.now();

            const animateSwing = () => {
                const elapsed = Date.now() - startTime;
                swingProgress = Math.min(elapsed / swingDuration, 1);

                // 使用缓动函数让动画更流畅
                const easeOut = 1 - Math.pow(1 - swingProgress, 3);

                if (swingProgress < 0.5) {
                    // 向前挥砍
                    const t = easeOut * 2;
                    gun.rotation.z = originalRot.z - t * 1.2;
                    gun.rotation.y = originalRot.y + t * 0.8;
                    gun.position.x = originalPos.x - t * 0.15;
                    gun.position.z = originalPos.z - t * 0.1;
                } else {
                    // 收回
                    const t = (easeOut - 0.5) * 2;
                    gun.rotation.z = originalRot.z - 1.2 + t * 1.2;
                    gun.rotation.y = originalRot.y + 0.8 - t * 0.8;
                    gun.position.x = originalPos.x - 0.15 + t * 0.15;
                    gun.position.z = originalPos.z - 0.1 + t * 0.1;
                }

                if (swingProgress < 1) {
                    requestAnimationFrame(animateSwing);
                } else {
                    // 动画结束，恢复原位
                    gun.position.copy(originalPos);
                    gun.rotation.copy(originalRot);
                    this.isKnifeSwinging = false;

                    // 刀的冷却时间较短
                    setTimeout(() => {
                        this.canShoot = true;
                    }, 100);
                }
            };

            animateSwing();
        }

        // 近战范围检测
        const direction = new THREE.Vector3();
        this.camera.getWorldDirection(direction);

        // 检测前方扇形范围内的玩家
        const myPos = this.camera.position.clone();
        let closestHit = null;
        let closestDist = this.knifeRange;

        this.players.forEach((player, id) => {
            const playerPos = player.group.position.clone();
            playerPos.y += 1; // 调整到身体中心高度

            const toPlayer = playerPos.clone().sub(myPos);
            const distance = toPlayer.length();

            if (distance <= this.knifeRange) {
                // 检查是否在前方扇形范围内（约90度）
                toPlayer.normalize();
                const dot = direction.dot(toPlayer);

                if (dot > 0.5) { // cos(60°) ≈ 0.5，即前方120度范围
                    if (distance < closestDist) {
                        closestDist = distance;
                        closestHit = { id, part: 'body' };
                    }
                }
            }
        });

        // 发送刀攻击消息
        const knifeData = {
            x: this.camera.position.x,
            y: this.camera.position.y,
            z: this.camera.position.z,
            dirX: direction.x,
            dirY: direction.y,
            dirZ: direction.z,
            weapon: 'knife'
        };

        if (closestHit) {
            this.sendMessage('hit', { targetId: closestHit.id, part: 'knife' });
            this.showHitMarker(closestHit.id);
            this.showKnifeHitEffect();
        }

        this.sendMessage('shoot', knifeData);
        this.showKnifeSwingEffect();
    }

    showKnifeSwingEffect() {
        // 创建挥刀弧线效果
        const swingArc = document.createElement('div');
        swingArc.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            width: 150px;
            height: 150px;
            transform: translate(-50%, -50%);
            border: 3px solid rgba(200, 200, 200, 0.6);
            border-radius: 50%;
            clip-path: polygon(50% 50%, 100% 0%, 100% 100%);
            pointer-events: none;
            z-index: 99;
            animation: knifeSwing 0.2s ease-out forwards;
        `;
        document.body.appendChild(swingArc);

        setTimeout(() => {
            swingArc.remove();
        }, 200);
    }

    showKnifeHitEffect() {
        // 刀击中时的特殊效果 - 更强烈的视觉反馈
        const hitEffect = document.createElement('div');
        hitEffect.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            width: 100px;
            height: 100px;
            transform: translate(-50%, -50%);
            background: radial-gradient(circle, rgba(255, 100, 100, 0.8) 0%, transparent 70%);
            pointer-events: none;
            z-index: 100;
        `;
        document.body.appendChild(hitEffect);

        setTimeout(() => {
            hitEffect.remove();
        }, 150);
    }

    updatePlayerCount() {
        const count = this.players.size + 1;
        document.getElementById('playerCount').textContent = count;

        // 更新玩家列表
        const playerListDiv = document.getElementById('players');
        playerListDiv.innerHTML = '';

        // 添加自己
        const myDiv = document.createElement('div');
        myDiv.textContent = `你 (${this.myPlayerId ? this.myPlayerId.slice(-4) : '...'})`;
        myDiv.style.color = '#44ff44';
        playerListDiv.appendChild(myDiv);

        // 添加其他玩家
        this.players.forEach((player, id) => {
            const div = document.createElement('div');
            div.textContent = id.slice(-4);
            playerListDiv.appendChild(div);
        });
    }

    updateSkillUI() {
        const nameEl = document.getElementById('skillName');
        const descEl = document.getElementById('skillDesc');
        const usesEl = document.getElementById('skillUses');
        if (!nameEl || !descEl) return;

        if (this.hero) {
            nameEl.textContent = `${this.hero.name} · ${this.hero.ability.name}`;
            descEl.textContent = this.hero.ability.desc;
            if (usesEl) {
                usesEl.textContent = `剩余次数: ${this.abilityUsesLeft}`;
            }
        } else {
            nameEl.textContent = '请选择英雄';
            descEl.textContent = '每名英雄携带一次性技能 (Q键)';
            if (usesEl) {
                usesEl.textContent = '';
            }
        }
    }

    resetAbilityForLife() {
        if (!this.hero) return;
        this.moveSpeed = config.moveSpeed;
        this.jumpHeight = config.jumpHeight;
        this.gravity = config.gravity;
        this.shootCooldown = this.baseShootCooldown;
        this.abilityUsesLeft = this.hero.ability.uses || 1;
    }

    useAbility() {
        if (!this.hero || this.isDead || !this.controls.isLocked || this.abilityUsesLeft <= 0) {
            if (this.hero && this.abilityUsesLeft <= 0) {
                this.showMessage('技能次数已用完');
            }
            return;
        }

        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);
        const origin = this.camera.position.clone();

        this.performAbilityEffect(this.hero.ability.type, origin, dir, true);

        this.sendMessage('ability', {
            ability: this.hero.ability.type,
            position: { x: origin.x, y: origin.y, z: origin.z },
            dir: { x: dir.x, y: dir.y, z: dir.z }
        });

        this.abilityUsesLeft = Math.max(0, this.abilityUsesLeft - 1);
        this.updateSkillUI();
    }

    performAbilityEffect(type, position, direction, isSelf = false) {
        const dir = direction ? direction.clone().normalize() : new THREE.Vector3(0, 0, -1);
        const origin = position ? position.clone() : this.camera.position.clone();

        switch (type) {
            case 'smoke': {
                const pos = origin.clone().add(dir.multiplyScalar(6));
                // 创建多层烟雾效果，更浓密
                const smokeGroup = new THREE.Group();
                const smokeColors = [0x333333, 0x444444, 0x555555];
                for (let i = 0; i < 5; i++) {
                    const size = 2 + Math.random() * 1.5;
                    const smokeGeo = new THREE.SphereGeometry(size, 12, 12);
                    const smokeMat = new THREE.MeshStandardMaterial({
                        color: smokeColors[Math.floor(Math.random() * smokeColors.length)],
                        transparent: true,
                        opacity: 0.75,
                        roughness: 1
                    });
                    const smokePart = new THREE.Mesh(smokeGeo, smokeMat);
                    smokePart.position.set(
                        (Math.random() - 0.5) * 2,
                        (Math.random() - 0.5) * 2,
                        (Math.random() - 0.5) * 2
                    );
                    smokeGroup.add(smokePart);
                }
                smokeGroup.position.copy(pos);
                this.scene.add(smokeGroup);
                setTimeout(() => {
                    this.scene.remove(smokeGroup);
                }, 7000);
                if (isSelf) this.showMessage('投出烟雾弹');
                break;
            }
            case 'shield': {
                const pos = origin.clone().add(dir.multiplyScalar(4));
                const shieldGroup = new THREE.Group();

                // 主护盾面板 - 使用 MeshBasicMaterial 确保颜色鲜艳
                const shieldGeo = new THREE.BoxGeometry(4, 3, 0.3);
                const shieldMat = new THREE.MeshBasicMaterial({
                    color: 0x00ccff,
                    transparent: true,
                    opacity: 0.85,
                    side: THREE.DoubleSide
                });
                const shield = new THREE.Mesh(shieldGeo, shieldMat);
                shieldGroup.add(shield);

                // 护盾边框 - 更亮的边框
                const edgeGeo = new THREE.EdgesGeometry(shieldGeo);
                const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 3 });
                const edges = new THREE.LineSegments(edgeGeo, edgeMat);
                shieldGroup.add(edges);

                // 添加内发光层
                const glowGeo = new THREE.BoxGeometry(4.1, 3.1, 0.35);
                const glowMat = new THREE.MeshBasicMaterial({
                    color: 0x0088ff,
                    transparent: true,
                    opacity: 0.4,
                    side: THREE.DoubleSide
                });
                const glow = new THREE.Mesh(glowGeo, glowMat);
                shieldGroup.add(glow);

                shieldGroup.position.copy(pos);
                shieldGroup.rotation.y = Math.atan2(dir.x, dir.z);
                this.scene.add(shieldGroup);

                // 只添加主护盾到碰撞体
                shield.position.copy(pos);
                shield.rotation.y = Math.atan2(dir.x, dir.z);
                this.colliders.push(shield);

                setTimeout(() => {
                    this.scene.remove(shieldGroup);
                    this.colliders = this.colliders.filter(c => c !== shield);
                }, 8000);
                if (isSelf) this.showMessage('部署能量护盾');
                break;
            }
            case 'heal': {
                if (isSelf) {
                    const healAmount = 40;
                    this.health = Math.min(this.maxHealth, this.health + healAmount);
                    this.updateHealthUI();
                    this.showMessage(`治疗 +${healAmount}`);
                }
                // 简单的绿色脉冲效果
                const pulseGeo = new THREE.RingGeometry(0.2, 2.5, 32);
                const pulseMat = new THREE.MeshBasicMaterial({ color: 0x55ff99, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
                const pulse = new THREE.Mesh(pulseGeo, pulseMat);
                pulse.rotation.x = -Math.PI / 2;
                pulse.position.copy(origin);
                this.scene.add(pulse);
                let scale = 1;
                const pulseInterval = setInterval(() => {
                    scale += 0.15;
                    pulse.scale.set(scale, scale, scale);
                    pulse.material.opacity = Math.max(0, pulse.material.opacity - 0.05);
                    if (pulse.material.opacity <= 0.05) {
                        clearInterval(pulseInterval);
                        this.scene.remove(pulse);
                    }
                }, 50);
                break;
            }
        }
    }

    spawnAbilityEffect(data) {
        const ability = data.ability;
        const pos = data.position ? new THREE.Vector3(data.position.x, data.position.y, data.position.z) : null;
        const dir = data.dir ? new THREE.Vector3(data.dir.x, data.dir.y, data.dir.z) : null;
        this.performAbilityEffect(ability, pos, dir, false);
    }

    sendMessage(type, data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type, data }));
        }
    }

    checkCollision(newPosition) {
        // 使用更小的碰撞半径避免卡墙
        const checkRadius = config.playerRadius * 0.8;

        for (const collider of this.colliders) {
            const colliderBox = new THREE.Box3().setFromObject(collider);

            // 扩展碰撞盒以考虑玩家半径
            const expandedBox = colliderBox.clone();
            expandedBox.min.x -= checkRadius;
            expandedBox.min.z -= checkRadius;
            expandedBox.max.x += checkRadius;
            expandedBox.max.z += checkRadius;

            // 只检查玩家位置点是否在扩展盒内
            if (newPosition.x >= expandedBox.min.x && newPosition.x <= expandedBox.max.x &&
                newPosition.z >= expandedBox.min.z && newPosition.z <= expandedBox.max.z &&
                newPosition.y - config.playerHeight < colliderBox.max.y &&
                newPosition.y > colliderBox.min.y) {
                return true;
            }
        }

        return false;
    }

    update() {
        const delta = this.clock.getDelta();

        if (this.controls.isLocked && !this.isDead) {
            // 重力
            this.velocity.y += this.gravity * delta;

            // 获取摄像机方向
            const direction = new THREE.Vector3();
            this.camera.getWorldDirection(direction);
            direction.y = 0;

            // 安全检查：如果方向向量长度为0，使用默认方向
            if (direction.length() < 0.001) {
                direction.set(0, 0, -1);
            } else {
                direction.normalize();
            }

            // 计算右方向
            const right = new THREE.Vector3();
            right.crossVectors(direction, new THREE.Vector3(0, 1, 0)).normalize();

            // 计算移动向量
            const moveVector = new THREE.Vector3();

            if (this.moveState.forward) {
                moveVector.add(direction);
            }
            if (this.moveState.backward) {
                moveVector.sub(direction);
            }
            if (this.moveState.right) {
                moveVector.add(right);
            }
            if (this.moveState.left) {
                moveVector.sub(right);
            }

            // 归一化并应用速度
            if (moveVector.length() > 0) {
                moveVector.normalize();
                moveVector.multiplyScalar(this.moveSpeed * delta);

                // 分轴碰撞检测，避免穿过掩体
                const tryPosX = new THREE.Vector3(
                    this.camera.position.x + moveVector.x,
                    this.camera.position.y,
                    this.camera.position.z
                );
                if (!this.checkCollision(tryPosX)) {
                    this.camera.position.x = tryPosX.x;
                }

                const tryPosZ = new THREE.Vector3(
                    this.camera.position.x,
                    this.camera.position.y,
                    this.camera.position.z + moveVector.z
                );
                if (!this.checkCollision(tryPosZ)) {
                    this.camera.position.z = tryPosZ.z;
                }
            }

            // 垂直移动
            this.camera.position.y += this.velocity.y * delta;

            // 地面检测
            if (this.camera.position.y <= config.playerHeight) {
                this.camera.position.y = config.playerHeight;
                this.velocity.y = 0;
                this.canJump = true;
            }

            // 边界检测
            this.camera.position.x = Math.max(-95, Math.min(95, this.camera.position.x));
            this.camera.position.z = Math.max(-95, Math.min(95, this.camera.position.z));

            // 发送位置更新(节流)
            const now = Date.now();
            if (now - this.lastSendTime > this.sendInterval) {
                this.sendMessage('move', {
                    x: this.camera.position.x,
                    y: this.camera.position.y,
                    z: this.camera.position.z,
                    rotationY: this.camera.rotation.y,
                });
                this.lastSendTime = now;
            }
        }
    }

    animate() {
        requestAnimationFrame(() => this.animate());
        this.update();
        this.renderer.render(this.scene, this.camera);
    }
}

// 启动游戏
const game = new Game();
