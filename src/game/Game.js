/**
 * Game.js - Core Three.js WebGL Orchestrator
 * Spawns the scene, renderer, camera, manages the update tick, resizing, shooting, and scoreboard TAB triggers.
 */

import * as THREE from 'https://esm.sh/three@0.160.0';
import { GameMap } from './Map.js';
import { PlayerController } from './Player.js';
import { WeaponsSystem } from './Weapons.js';
import { NetworkManager } from './Network.js';

export class Game {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.clock = new THREE.Clock();

    // Game states
    this.isRunning = false;
    this.currentPing = 0;
    this.playerTeam = null;
    this.isScoreboardTabHeld = false;

    // Sub-components
    this.map = null;
    this.player = null;
    this.weapons = null;
    this.network = null;
    this.obstacles = []; // Received from server on init

    this.init();
  }

  init() {
    // 1. Scene setup
    this.scene = new THREE.Scene();

    // 2. Camera setup (Standard FPS 70 deg Field of View)
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);
    this.scene.add(this.camera);

    // 3. WebGL Renderer with Shadow maps
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: "high-performance"
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // limit to 2 for performance
    
    // Enable premium shadow rendering
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 4. Listeners
    window.addEventListener('resize', () => this.onWindowResize());
    this.setupInputs();

    // 5. Build Map Geometry
    this.map = new GameMap(this.scene);

    // 6. Spawn Controllers
    this.player = new PlayerController(this.camera, this.canvas, this.obstacles);
    this.weapons = new WeaponsSystem(this.camera, this.scene);
    this.network = new NetworkManager(this.scene, this);

    // Start rendering frame loop (always running even during spectating)
    this.animate();
  }

  setupInputs() {
    // Tab scoreboard hold trigger
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        this.isScoreboardTabHeld = true;
        document.getElementById('scoreboard-overlay').classList.add('active');
      }
      
      // Reload R trigger
      if (e.code === 'KeyR' && this.isRunning && !this.player.isDead) {
        this.weapons.reload();
      }

      // Weapon selection slot trigger
      if ((e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4') && this.isRunning && !this.player.isDead) {
        const slot = parseInt(e.code.replace('Digit', ''));
        this.weapons.switchSlot(slot);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Tab') {
        this.isScoreboardTabHeld = false;
        if (!this.network || !this.network.isRoundEndScoreboardVisible) {
          document.getElementById('scoreboard-overlay').classList.remove('active');
        }
      }
    });

    // Handle weapon firing click
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.player.isLocked && this.isRunning && !this.player.isDead) {
        const shootData = this.weapons.shoot();
        if (shootData) {
          // Send projectile trajectory to Server
          this.network.sendShootEvent(shootData);
        }
      }
    });
  }

  startRunning() {
    this.isRunning = true;
    this.clock.getDelta(); // flush clock
  }

  onWindowResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  // Unified RequestAnimationFrame loop
  animate() {
    requestAnimationFrame(() => this.animate());

    const dt = Math.min(this.clock.getDelta(), 0.1); // Clamp delta to 100ms to prevent jumping on tab focus loss

    // 1. Update snowfall particles
    this.map.update(dt);

    if (this.isRunning) {
      // 2. Update local player movements
      this.player.update(dt);

      // Check if player is currently moving/running for gun bobbing
      const isWalking = (this.player.keys.forward || this.player.keys.backward || 
                        this.player.keys.left || this.player.keys.right) && this.player.isOnGround;
      const isSprinting = this.player.keys.sprint;

      // 3. Update local blaster recoil & bobbing animations
      this.weapons.update(dt, isWalking, isSprinting);

      // 4. Send our position back to Server (45Hz interval inside Network class)
      this.network.sendPlayerState(
        this.player.position.x,
        this.player.position.y,
        this.player.position.z,
        this.player.rotation.y,
        this.player.rotation.x,
        this.weapons.activeSlot
      );
    }

    // 5. Interpolate other players smooth positions
    this.network.update(dt);

    // 6. Draw WebGL frame
    this.renderer.render(this.scene, this.camera);
  }
}
