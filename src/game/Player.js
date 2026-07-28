/**
 * Player.js - First Person Player Controller & Kinematics
 * Handles Pointer Lock aiming, keyboard movement (WASD/Jump/Sprint), and custom AABB sliding physics.
 */

import * as THREE from 'https://esm.sh/three@0.160.0';

export class PlayerController {
  constructor(camera, canvas, obstaclesList) {
    this.camera = camera;
    this.canvas = canvas;
    this.obstacles = obstaclesList; // Array of AABBs

    // Kinematic settings
    this.position = new THREE.Vector3(0, 0, 15); // Starting spawn
    this.velocity = new THREE.Vector3();
    this.rotation = new THREE.Euler(0, 0, 0, 'YXZ'); // pitch-yaw order
    
    this.playerHeight = 2.0;
    this.playerRadius = 0.75; // Bounding radius
    this.eyeHeight = 1.65; // Eye height from floor

    this.speedWalk = 7.0;
    this.speedSprint = 11.0;
    this.gravity = 24.0; // Acceleration downwards
    this.jumpStrength = 9.5;
    this.mapSize = 60; // Dynamic map size boundary limit
    
    this.isOnGround = false;
    this.health = 100;
    this.isDead = false;

    // Movement inputs state
    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      jump: false,
      sprint: false
    };

    // Camera head bobbing variables
    this.bobTimer = 0;
    this.bobSpeed = 12.0;
    this.bobAmount = 0.08;

    this.isLocked = false;
    this.camera.rotation.order = 'YXZ';

    this.init();
  }

  init() {
    this.setupPointerLock();
    this.setupKeyListeners();
  }

  setupPointerLock() {
    // Enable Pointer Lock on canvas click
    this.canvas.addEventListener('click', () => {
      if (!this.isDead) {
        this.canvas.requestPointerLock();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.canvas;
      const crosshair = document.getElementById('crosshair');
      if (this.isLocked) {
        crosshair.style.display = 'flex';
      } else {
        crosshair.style.display = 'none';
      }
    });

    // Handle mouse movement to rotate camera
    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked || this.isDead) return;

      const sensitivityX = 0.0022;
      const sensitivityY = 0.0025; // slightly higher vertical sensitivity for touchpad ease
      this.rotation.y -= e.movementX * sensitivityX; // Yaw (look horizontal)
      this.rotation.x -= e.movementY * sensitivityY; // Pitch (look vertical)

      // Clamp vertical pitch to prevent back-flipping (85 degrees)
      this.rotation.x = Math.max(-Math.PI / 2.1, Math.min(Math.PI / 2.1, this.rotation.x));
    });

    // Shield pointer lock state from touchpad gestures and two-finger scroll freezes
    window.addEventListener('wheel', (e) => {
      if (this.isLocked) {
        e.preventDefault();
      }
    }, { passive: false });

    window.addEventListener('gesturestart', (e) => {
      if (this.isLocked) e.preventDefault();
    });
    window.addEventListener('gesturechange', (e) => {
      if (this.isLocked) e.preventDefault();
    });
    window.addEventListener('gestureend', (e) => {
      if (this.isLocked) e.preventDefault();
    });
  }

  setupKeyListeners() {
    window.addEventListener('keydown', (e) => {
      if (!this.isLocked || this.isDead) return;
      if (document.activeElement === document.getElementById('hud-chat-input')) return;
      this.handleKey(e.code, true);
    });

    window.addEventListener('keyup', (e) => {
      if (document.activeElement === document.getElementById('hud-chat-input')) return;
      this.handleKey(e.code, false);
    });
  }

  handleKey(code, isPressed) {
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        this.keys.forward = isPressed;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.keys.backward = isPressed;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.keys.left = isPressed;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.keys.right = isPressed;
        break;
      case 'Space':
        this.keys.jump = isPressed;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keys.sprint = isPressed;
        break;
    }
  }

  // Check if player cylinder at (x, z) with height [y, y + height] collides with any map AABB obstacle
  checkCollisions(testPos) {
    const r = this.playerRadius;
    const h = this.playerHeight;
    const testMinY = testPos.y;
    const testMaxY = testPos.y + h;

    for (const obs of this.obstacles) {
      // 1. Vertical range overlap check
      if (testMaxY >= obs.min.y && testMinY <= obs.max.y) {
        
        // 2. Horizontal circle vs 2D box collision check
        // Find closest point on 2D box to the circle center (testPos.x, testPos.z)
        const closestX = Math.max(obs.min.x, Math.min(testPos.x, obs.max.x));
        const closestZ = Math.max(obs.min.z, Math.min(testPos.z, obs.max.z));

        const dx = testPos.x - closestX;
        const dz = testPos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        // If distance is less than radius, we are intersecting this obstacle
        if (distSq < r * r) {
          return obs; // Collision found!
        }
      }
    }

    // Border limit check
    const maxB = (this.mapSize / 2) - 0.8;
    if (Math.abs(testPos.x) > maxB || Math.abs(testPos.z) > maxB) {
      return { name: 'Boundary Border' };
    }

    return null;
  }

  respawn(pos) {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.rotation.set(0, 0, 0);
    this.health = 100;
    this.isDead = false;
    
    // Update camera immediately
    this.camera.position.set(this.position.x, this.position.y + this.eyeHeight, this.position.z);
    this.camera.rotation.copy(this.rotation);
  }

  takeDamage(amount) {
    if (this.isDead) return;
    this.health = Math.max(this.health - amount, 0);

    // Update health DOM immediately to prevent client-prediction UI desync
    const bar = document.getElementById('health-bar');
    if (bar) bar.style.width = this.health + '%';
    const val = document.getElementById('health-value');
    if (val) val.innerText = this.health;

    // Dynamic red damage vignette flash
    const vignette = document.getElementById('damage-vignette');
    if (vignette) vignette.classList.add('active');
    setTimeout(() => {
      if (vignette) vignette.classList.remove('active');
    }, 150);

    if (this.health <= 0) {
      this.isDead = true;
      document.exitPointerLock();
    }
  }

  update(dt) {
    if (this.isDead) return;

    // --- 1. HANDLE JUMPING & GRAVITY ---
    if (!this.isOnGround) {
      this.velocity.y -= this.gravity * dt;
    } else if (this.keys.jump) {
      this.velocity.y = this.jumpStrength;
      this.isOnGround = false;
    }

    // --- 2. HANDLE KEYBOARD MOVEMENT VECTOR ---
    const activeSpeed = this.keys.sprint && this.isOnGround ? this.speedSprint : this.speedWalk;
    
    // Direction vectors based on yaw (horizontal rotation)
    const forwardVec = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotation.y);
    const rightVec = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotation.y);
    
    const moveDir = new THREE.Vector3();
    if (this.keys.forward) moveDir.add(forwardVec);
    if (this.keys.backward) moveDir.sub(forwardVec);
    if (this.keys.right) moveDir.add(rightVec);
    if (this.keys.left) moveDir.sub(rightVec);

    moveDir.normalize();

    this.velocity.x = moveDir.x * activeSpeed;
    this.velocity.z = moveDir.z * activeSpeed;

    // --- 3. APPLY KINEMATIC RESOLUTION WITH WALL SLIDING ---
    const nextPos = this.position.clone();

    // A. Resolve vertical movement (Y)
    nextPos.y += this.velocity.y * dt;
    
    if (nextPos.y <= 0) {
      // Landed on ground
      nextPos.y = 0;
      this.velocity.y = 0;
      this.isOnGround = true;
    } else {
      // Check if landed on top of an obstacle
      const hitObj = this.checkCollisions(nextPos);
      if (hitObj) {
        if (this.velocity.y < 0) {
          // Falling onto obstacle top
          nextPos.y = hitObj.max.y;
          this.velocity.y = 0;
          this.isOnGround = true;
        } else if (this.velocity.y > 0) {
          // Hitting ceiling bottom of an obstacle
          nextPos.y = hitObj.min.y - this.playerHeight;
          this.velocity.y = 0;
        }
      } else {
        this.isOnGround = false;
      }
    }
    this.position.y = nextPos.y;

    // B. Resolve horizontal sliding (split X and Z to enable sliding along walls!)
    // Test X movement separately
    const testPosX = this.position.clone();
    testPosX.x += this.velocity.x * dt;
    if (!this.checkCollisions(testPosX)) {
      this.position.x = testPosX.x;
    } else {
      this.velocity.x = 0; // stop moving in X
    }

    // Test Z movement separately
    const testPosZ = this.position.clone();
    testPosZ.z += this.velocity.z * dt;
    if (!this.checkCollisions(testPosZ)) {
      this.position.z = testPosZ.z;
    } else {
      this.velocity.z = 0; // stop moving in Z
    }

    // --- 4. APPLY HEAD BOBBING ---
    let currentBobY = 0;
    const isMoving = (this.keys.forward || this.keys.backward || this.keys.left || this.keys.right) && this.isOnGround;

    if (isMoving) {
      // Speed up bob frequency when sprinting
      const activeBobSpeed = this.keys.sprint ? this.bobSpeed * 1.4 : this.bobSpeed;
      this.bobTimer += activeBobSpeed * dt;
      currentBobY = Math.sin(this.bobTimer) * this.bobAmount;
    } else {
      this.bobTimer = 0;
    }

    // --- 5. SYNC CAMERA ---
    this.camera.position.x = this.position.x;
    this.camera.position.y = this.position.y + this.eyeHeight + currentBobY;
    this.camera.position.z = this.position.z;

    this.camera.rotation.set(0, 0, 0); // clear
    this.camera.rotation.y = this.rotation.y; // horizontal yaw
    this.camera.rotation.x = this.rotation.x; // vertical pitch
  }

  setMapPhysics(mapName) {
    if (mapName === 'space') {
      this.gravity = 12.0;       // Floatier space physics!
      this.jumpStrength = 7.0;    // Balanced lower gravity jump
      this.mapSize = 80;
    } else if (mapName === 'desert') {
      this.gravity = 28.0;       // Stronger gravity feel
      this.jumpStrength = 10.0;
      this.mapSize = 70;
    } else { // 'snow'
      this.gravity = 24.0;
      this.jumpStrength = 9.5;
      this.mapSize = 60;
    }
  }
}
