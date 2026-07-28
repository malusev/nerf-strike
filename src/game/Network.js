/**
 * Network.js - Multiplayer State Sync & Interpolation
 * Integrates Socket.io, smooth lerp interpolation for other players,
 * stylized 3D avatar generation (Hat/Tie/Glasses), dart rendering, particle bursts and HUD updates.
 */

import { io } from 'https://esm.sh/socket.io-client@4.7.5';
import * as THREE from 'https://esm.sh/three@0.160.0';
import { audio } from './Audio.js';

export class NetworkManager {
  constructor(scene, gameInstance) {
    this.scene = scene;
    this.game = gameInstance;
    this.socket = null;
    this.localId = null;

    this.remotePlayers = {}; // id -> { mesh, targetPos, targetYaw, targetPitch, name, team, status }
    this.activeDarts = {};   // id -> mesh
    this.activeBalloons = {}; // id -> mesh
    this.ammoPackMeshes = {}; // id -> mesh
    this.isRoundEndScoreboardVisible = false;
    
    this.pingInterval = null;
    this.pingStart = 0;

    this.init();
  }

  init() {
    // Connect to Socket.io server running on the same host/port
    const serverUrl = window.location.origin;
    this.socket = io(serverUrl);

    this.setupListeners();
    this.startPingMeasure();
    this.setupChatUI();
  }

  setupListeners() {
    // 1. Initial Connection & Registration
    this.socket.on('init', (data) => {
      this.localId = data.id;
      this.game.obstacles = data.obstacles;
      
      const activeMap = data.match.map || 'snow';
      
      // Update local player physics configurations dynamically
      if (this.game.player) {
        this.game.player.obstacles = data.obstacles;
        this.game.player.setMapPhysics(activeMap);
      }
      
      // Rebuild environmental meshes & textures for the active map
      if (this.game.map) {
        this.game.map.rebuildMap(activeMap, data.obstacles);
      }

      // Draw the ammo packs
      this.ammoPackMeshes = {};
      if (data.ammoPacks) {
        this.syncAmmoPacks(data.ammoPacks);
      }
      
      // Update match HUD
      this.updateScoresAndState(data.match);
      
      // Hide connecting loader, show lobby team selection
      document.getElementById('connecting-screen').classList.remove('active');
      document.getElementById('lobby-screen').classList.add('active');
    });

    // 2. Another Player Joined
    this.socket.on('playerJoined', (data) => {
      if (data.player.id === this.localId) return;
      this.spawnRemotePlayer(data.player);
      this.updateScoreboard(this.remotePlayers);
    });

    // 3. Dynamic Network Game State Broadcast (45Hz)
    this.socket.on('stateUpdate', (data) => {
      this.updateScoresAndState(data.match);

      // A. Sync and interpolate remote players
      for (const id in data.players) {
        if (id === this.localId) {
          // Update local health and handle local death
          const s = data.players[id];
          if (s.health !== this.game.player.health) {
            this.game.player.health = s.health;
            if (s.status === 'dead' && !this.game.player.isDead) {
              this.game.player.isDead = true;
              this.game.player.takeDamage(100); // trigger death UI
              audio.playElimination();
            }
            this.game.weapons.updateHUD();
            document.getElementById('health-bar').style.width = s.health + '%';
            document.getElementById('health-value').innerText = s.health;
          }
          continue;
        }

        const state = data.players[id];
        
        // Skip spectator state
        if (state.team === 'spectators') continue;

        let remote = this.remotePlayers[id];
        if (!remote) {
          // Player joined before we connected, spawn them
          remote = this.spawnRemotePlayer(state);
        }

        // Cache server target values to enable smooth lerped rendering
        remote.targetPos.set(state.x, state.y, state.z);
        remote.targetYaw = state.yaw;
        remote.targetPitch = state.pitch;
        remote.status = state.status;
        remote.health = state.health;
        remote.kills = state.kills;
        remote.deaths = state.deaths;
        remote.ping = state.ping;

        // Toggle visibility based on dead status
        remote.mesh.visible = (state.status === 'alive');

        // Update weapon replicas visibility based on activeSlot
        const rWeaponGroup = remote.mesh.getObjectByName('weaponGroup');
        if (rWeaponGroup) {
          const rGun = rWeaponGroup.getObjectByName('replicaGun');
          const rSec = rWeaponGroup.getObjectByName('replicaSecondary');
          const rStick = rWeaponGroup.getObjectByName('replicaStick');
          const rBalloon = rWeaponGroup.getObjectByName('replicaBalloon');
          const slot = state.activeSlot || 1;
          
          if (rGun) rGun.visible = (slot === 1);
          if (rSec) rSec.visible = (slot === 2);
          if (rStick) rStick.visible = (slot === 3);
          if (rBalloon) rBalloon.visible = (slot === 4);
        }
      }

      // Remove players who disconnected
      for (const id in this.remotePlayers) {
        if (!data.players[id]) {
          this.scene.remove(this.remotePlayers[id].mesh);
          delete this.remotePlayers[id];
        }
      }

      // B. Update scoreboard tables
      this.updateScoreboard(data.players);

      // C. Render server-authoritative nerf darts
      this.syncDarts(data.darts);

      // D. Render server-authoritative water balloons
      this.syncBalloons(data.balloons);

      // E. Render server-authoritative ammo packs
      this.syncAmmoPacks(data.ammoPacks);
    });

    // 4. Someone shot a projectile
    this.socket.on('playerShot', (data) => {
      // Spawn local muzzle flash on remote player if it's a blaster shot
      if (data.type !== 'balloon') {
        const remote = this.remotePlayers[data.shooterId];
        if (remote && remote.mesh.visible) {
          this.triggerRemoteMuzzleFlash(remote.mesh);
        }
      }
    });

    // 5. Projectile impacted an object/player
    this.socket.on('dartHit', (data) => {
      // Play satisfying pop sound
      if (data.type === 'player') {
        audio.playHitPlayer();
        this.createParticleSplash(data.x, data.y, data.z, 0xff00ff);
      } else {
        audio.playHitWall();
        this.createParticleSplash(data.x, data.y, data.z, 0xffffff);
      }
    });

    // 6. Local Player got hit and damaged
    this.socket.on('damageReceived', (data) => {
      this.game.player.takeDamage(20); // triggers HUD red flash vignette
      audio.playHitPlayer();
    });

    // 7. Kill Message Broadcast
    this.socket.on('killMessage', (data) => {
      this.pushKillFeed(data.killer, data.killerTeam, data.victim, data.victimTeam);
    });

    // 8. Round Initiated
    this.socket.on('roundStart', (data) => {
      audio.playSpawn();
      
      // Auto-hide round end scoreboard when new round starts
      this.isRoundEndScoreboardVisible = false;
      if (!this.game.isScoreboardTabHeld) {
        document.getElementById('scoreboard-overlay').classList.remove('active');
      }
      
      // Respawn local player
      const localState = data.players[this.localId];
      if (localState) {
        this.game.player.respawn(new THREE.Vector3(localState.x, localState.y, localState.z));
        this.game.weapons.clipAmmo = this.game.weapons.maxClip;
        this.game.weapons.reserveAmmo = 20;
        this.game.weapons.balloonsRemaining = 2;
        this.game.weapons.switchSlot(1);
        this.game.weapons.updateHUD();
      }

      // Reset UI elements
      document.getElementById('health-bar').style.width = '100%';
      document.getElementById('health-value').innerText = '100';

      // Flash centered notification
      this.flashStatusMessage('ROUND ACTIVE', 'ELIMINATE THE OPPOSING DEPARTMENT!');
    });

    // 9. Round Terminated
    this.socket.on('roundEnd', (data) => {
      const winner = data.winner;
      
      // Auto-show scoreboard at the end of the round
      this.isRoundEndScoreboardVisible = true;
      document.getElementById('scoreboard-overlay').classList.add('active');
      
      if (winner === this.game.playerTeam) {
        audio.playWin();
        this.flashStatusMessage('VICTORY', 'YOUR DEPARTMENT HAS SURPLUSED THEIR QUOTAS!', 'victory');
      } else if (winner === null) {
        audio.playLoss();
        this.flashStatusMessage('ROUND DRAW', 'MEETING ADJOURNED WITHOUT CONCLUSION.');
      } else {
        audio.playLoss();
        this.flashStatusMessage('DEFEAT', 'YOUR DEPARTMENT WAS OUT-BUDGETED!', 'defeat');
      }
    });

    // 10. Player disconnect cleanups
    this.socket.on('playerLeft', (data) => {
      const remote = this.remotePlayers[data.id];
      if (remote) {
        this.scene.remove(remote.mesh);
        delete this.remotePlayers[data.id];
        this.updateScoreboard(this.remotePlayers);
      }
    });

    // 11. Water Balloon Detonated
    this.socket.on('balloonExplode', (data) => {
      audio.playSplash();
      const color = data.team === 'engineers' ? 0xff3355 : 0x00ccff;
      this.createWaterSplash(data.x, data.y, data.z, color);
    });

    // 12. Solid Wall Server Coordinate Reset
    this.socket.on('forcePosition', (data) => {
      this.game.player.position.set(data.x, data.y, data.z);
    });

    // 13. Ammo Pack Picked Up
    this.socket.on('ammoPickedUp', (data) => {
      const mesh = this.ammoPackMeshes[data.packId];
      if (mesh) {
        mesh.visible = false;
      }
      
      const pId = data.playerId;
      if (pId === this.localId) {
        audio.playSpawn(); // ding
        this.createParticleSplash(this.game.player.position.x, this.game.player.position.y + 0.5, this.game.player.position.z, 0x39ff14);
      } else {
        const remote = this.remotePlayers[pId];
        if (remote) {
          audio.playSpawn();
          this.createParticleSplash(remote.mesh.position.x, remote.mesh.position.y + 0.5, remote.mesh.position.z, 0x39ff14);
        }
      }
    });

    // 14. Ammo Pack Respawned
    this.socket.on('ammoRespawned', (data) => {
      const mesh = this.ammoPackMeshes[data.id];
      if (mesh) {
        mesh.visible = true;
        this.createParticleSplash(mesh.position.x, mesh.position.y, mesh.position.z, 0x39ff14);
      }
    });

    // 15. Local Ammo Refilled
    this.socket.on('ammoBonus', (data) => {
      // Refill primary reserve ammo only (Weapon 1)
      this.game.weapons.primaryReserve = Math.min(20, this.game.weapons.primaryReserve + data.ammo);

      this.game.weapons.balloonsRemaining = Math.min(2, this.game.weapons.balloonsRemaining + data.balloons);
      this.game.weapons.updateHUD();
      this.game.weapons.updateMeshVisibilities();
    });

    // 16. Remote Player Melee Swing
    this.socket.on('playerMeleeSwing', (data) => {
      const remote = this.remotePlayers[data.shooterId];
      if (remote && remote.mesh.visible) {
        audio.playSwish();
        // Trigger swing rotation on remote weaponGroup
        const rWeaponGroup = remote.mesh.getObjectByName('weaponGroup');
        if (rWeaponGroup) {
          const startRotX = rWeaponGroup.rotation.x;
          let elapsed = 0;
          const swing = () => {
            elapsed += 0.05;
            if (elapsed > 0.3) {
              rWeaponGroup.rotation.x = startRotX;
              return;
            }
            rWeaponGroup.rotation.x = startRotX + Math.sin(elapsed * Math.PI / 0.3) * 0.8;
            requestAnimationFrame(swing);
          };
          swing();
        }
      }
    });

    // 17. Remote Melee Hit Confirmed
    this.socket.on('meleeHitConfirm', (data) => {
      audio.playSlap();
      this.createParticleSplash(data.x, data.y, data.z, 0xffaa00);
    });

    // 18. Local Join Match Approved
    this.socket.on('joinApproved', (data) => {
      this.isRoundEndScoreboardVisible = false;
      const overlay = document.getElementById('scoreboard-overlay');
      if (overlay) overlay.classList.remove('active');

      const lobby = document.getElementById('lobby-screen');
      if (lobby) lobby.classList.remove('active');
      
      const hud = document.getElementById('hud');
      if (hud) {
        hud.classList.remove('team-engineers', 'team-managers');
        hud.classList.add('active', `team-${data.team}`);
      }
      
      this.game.playerTeam = data.team;
      this.game.weapons.setTeamWeapon(data.team, data.secondaryWeapon);
      
      // Respawn locally to the server's approved coordinates
      if (this.game.player) {
        this.game.player.respawn(new THREE.Vector3(data.x, data.y, data.z));
      }
      
      this.game.startRunning();
    });

    // 19. Local Join Match Rejected due to team balance
    this.socket.on('joinRejected', (data) => {
      const errorMsg = document.getElementById('lobby-error-msg');
      if (errorMsg) {
        errorMsg.innerText = data.message;
        errorMsg.classList.add('active');
        audio.playHitWall(); // Play a warning sound
        
        // Hide error message after 4 seconds
        if (this.errorTimeout) clearTimeout(this.errorTimeout);
        this.errorTimeout = setTimeout(() => {
          errorMsg.classList.remove('active');
        }, 4000);
      }

      // Smoothly reset UI steps back to Step 1 so player can choose the balanced team
      const step1 = document.getElementById('lobby-step-1');
      const step2 = document.getElementById('lobby-step-2');
      const step3 = document.getElementById('lobby-step-3');
      if (step1) step1.classList.add('active');
      if (step2) step2.classList.remove('active');
      if (step3) step3.classList.remove('active');
      const lobbyContainer = document.querySelector('.lobby-container');
      if (lobbyContainer) {
        lobbyContainer.classList.remove('theme-engineers', 'theme-managers');
      }
    });

    // 20. Match Terminated & Victory Podium Display
    this.socket.on('matchEnd', (data) => {
      this.isRoundEndScoreboardVisible = false;
      document.getElementById('scoreboard-overlay').classList.remove('active');

      // Play victory or defeat sound
      const winner = data.winner;
      if (winner === this.game.playerTeam) {
        audio.playWin();
      } else {
        audio.playLoss();
      }

      // Display Victory / Defeat Header Title
      const titleEl = document.getElementById('gameover-winner-title');
      if (winner === 'engineers') {
        titleEl.innerText = 'ENGINEERS WIN THE MATCH!';
        titleEl.style.color = 'var(--eng-color)';
        titleEl.style.textShadow = '0 0 20px var(--eng-glow)';
      } else if (winner === 'managers') {
        titleEl.innerText = 'MANAGERS WIN THE MATCH!';
        titleEl.style.color = 'var(--mgr-color)';
        titleEl.style.textShadow = '0 0 20px var(--mgr-glow)';
      } else {
        titleEl.innerText = 'MATCH DRAWN!';
        titleEl.style.color = '#fff';
        titleEl.style.textShadow = 'none';
      }

      // Render top 3 players on the podium
      const top = data.topPlayers || [];
      for (let rank = 1; rank <= 3; rank++) {
        const player = top[rank - 1];
        const prefix = `podium-${rank}`;
        const nameEl = document.getElementById(`${prefix}-name`);
        const scoreEl = document.getElementById(`${prefix}-score`);
        const teamEl = document.getElementById(`${prefix}-team`);
        const slotEl = document.getElementById(prefix);

        if (player) {
          nameEl.innerText = player.name;
          scoreEl.innerText = `${player.kills} Kills (${player.deaths} d)`;
          teamEl.innerText = player.team;
          teamEl.className = `podium-team ${player.team}`;
          if (slotEl) slotEl.style.opacity = '1';
        } else {
          nameEl.innerText = 'Empty Seat';
          scoreEl.innerText = '0 Kills';
          teamEl.innerText = '-';
          teamEl.className = 'podium-team';
          if (slotEl) slotEl.style.opacity = '0.4';
        }
      }

      // Show the Game Over Screen
      const goScreen = document.getElementById('gameover-screen');
      if (goScreen) goScreen.classList.add('active');

      // Stop local gameplay loop and release pointer lock
      this.game.isRunning = false;
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }

      // Start local countdown
      let countdown = 15;
      const countdownEl = document.getElementById('gameover-timer');
      countdownEl.innerText = `Next match starting in ${countdown}s...`;

      if (this.matchEndInterval) clearInterval(this.matchEndInterval);
      this.matchEndInterval = setInterval(() => {
        countdown--;
        if (countdown <= 0) {
          clearInterval(this.matchEndInterval);
        } else {
          countdownEl.innerText = `Next match starting in ${countdown}s...`;
        }
      }, 1000);
    });

    // 21. Match Reset and Cleanups
    this.socket.on('matchReset', (data) => {
      // Clear timers
      if (this.matchEndInterval) {
        clearInterval(this.matchEndInterval);
        this.matchEndInterval = null;
      }

      // Hide game over screen
      const goScreen = document.getElementById('gameover-screen');
      if (goScreen) goScreen.classList.remove('active');

      // Put player back into lobby selection screen
      const lobby = document.getElementById('lobby-screen');
      if (lobby) {
        lobby.classList.add('active');
        const step0 = document.getElementById('lobby-step-0');
        const step1 = document.getElementById('lobby-step-1');
        const step2 = document.getElementById('lobby-step-2');
        const step3 = document.getElementById('lobby-step-3');
        if (step0) step0.classList.add('active');
        if (step1) step1.classList.remove('active');
        if (step2) step2.classList.remove('active');
        if (step3) step3.classList.remove('active');
      }

      const hud = document.getElementById('hud');
      if (hud) hud.classList.remove('active', 'team-engineers', 'team-managers');

      // Stop game running loop to prevent movement
      this.game.isRunning = false;
      if (this.game.player) {
        this.game.player.velocity.set(0, 0, 0);
      }
    });

    // 22. Map Changed Broadcast
    this.socket.on('mapChanged', (data) => {
      console.log('Map changed to:', data.map);
      
      // Update local obstacles lists dynamically!
      this.game.obstacles = data.obstacles;
      if (this.game.player) {
        this.game.player.obstacles = data.obstacles;
        this.game.player.setMapPhysics(data.map);
      }

      // Rebuild environmental geometry & textures
      if (this.game.map) {
        this.game.map.rebuildMap(data.map, data.obstacles);
      }

      // Clear old ammo pack meshes from Three.js scene
      for (const id in this.ammoPackMeshes) {
        const mesh = this.ammoPackMeshes[id];
        if (mesh) this.scene.remove(mesh);
      }
      this.ammoPackMeshes = {};

      // Draw the new ones!
      if (data.ammoPacks) {
        this.syncAmmoPacks(data.ammoPacks);
      }

      // Flash centered notification
      this.flashStatusMessage('MAP CHANGED', `ARENA TRANSITIONED TO ${data.map.toUpperCase()}`, 'victory');
    });

    // 23. Chat Message Broadcast
    this.socket.on('chatMessage', (data) => {
      this.addChatMessage(data.senderName, data.senderTeam, data.text);
    });
  }

  // Choose a team and register username
  joinMatch(name, team, shape, secondaryWeapon) {
    this.socket.emit('joinTeam', { name, team, shape, secondaryWeapon });
  }

  // Tell the server we performed an action
  sendShootEvent(shootData) {
    if (shootData.type === 'melee') {
      this.socket.emit('meleeSwing');
    } else {
      this.socket.emit('shoot', shootData);
    }
  }

  // --- LERP-BASED SMOOTH RENDERING OF OTHER PLAYERS ---
  update(dt) {
    const lerpFactor = 12.0 * dt; // FPS-independent smooth movement lerp rate

    // Spin floating ammo packs
    for (const id in this.ammoPackMeshes) {
      const mesh = this.ammoPackMeshes[id];
      if (mesh && mesh.visible) {
        mesh.rotation.y += 1.5 * dt;
        mesh.position.y = 0.5 + Math.sin(Date.now() * 0.0035) * 0.08; // float
      }
    }

    for (const id in this.remotePlayers) {
      const remote = this.remotePlayers[id];
      if (!remote.mesh.visible) continue;

      // 1. Smoothly interpolate Position
      const prevPos = remote.mesh.position.clone();
      remote.mesh.position.lerp(remote.targetPos, lerpFactor);

      // Determine movement speed to trigger walk animation
      const distanceMovedSq = prevPos.distanceToSquared(remote.mesh.position);
      const isMoving = distanceMovedSq > 0.0001;

      // 2. Smoothly interpolate Rotation (Slerping/Lerping horizontal Yaw)
      let diffYaw = remote.targetYaw - remote.mesh.rotation.y;
      while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
      while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
      remote.mesh.rotation.y += diffYaw * lerpFactor;

      // 3. Smoothly rotate the remote gun pitch (vertical aim angle)
      const gunGroup = remote.mesh.getObjectByName('weaponGroup');
      if (gunGroup) {
        gunGroup.rotation.x = remote.targetPitch;
      }

      // 4. Custom Humanoid Limb Walk Cycle & Micro-Animations
      const leftLeg = remote.mesh.getObjectByName('leftLeg');
      const rightLeg = remote.mesh.getObjectByName('rightLeg');
      const leftArm = remote.mesh.getObjectByName('leftArm');
      const rightArm = remote.mesh.getObjectByName('rightArm');

      if (isMoving) {
        const time = Date.now() * 0.012;
        const swing = Math.sin(time) * 0.45;
        if (leftLeg) leftLeg.rotation.x = swing;
        if (rightLeg) rightLeg.rotation.x = -swing;
        if (leftArm) leftArm.rotation.x = -swing * 0.8;
        if (rightArm) rightArm.rotation.x = swing * 0.8;
      } else {
        // Return limbs back to vertical rest smoothly
        const restLerp = 8.0 * dt;
        if (leftLeg) leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, 0, restLerp);
        if (rightLeg) rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, 0, restLerp);
        if (leftArm) leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, 0, restLerp);
        if (rightArm) rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, 0, restLerp);
      }

      // 5. Shape Specific Base Animations (Float / Rotate)
      if (remote.shape === 'hoverorb') {
        const hoverBody = remote.mesh.getObjectByName('hoverBody');
        if (hoverBody) {
          const offsetSeed = id.charCodeAt(0) % 10;
          hoverBody.position.y = 0.78 + Math.sin(Date.now() * 0.0035 + offsetSeed) * 0.07;
        }
      } else if (remote.shape === 'octacore') {
        const halo = remote.mesh.getObjectByName('crystalHalo');
        if (halo) {
          halo.rotation.z += 1.8 * dt;
        }
      }
    }
  }

  // Create a stylized 3D avatar mesh for other players
  spawnRemotePlayer(state) {
    const group = new THREE.Group();
    group.position.set(state.x, state.y, state.z);

    const shape = state.shape || 'titan';
    const color = state.team === 'engineers' ? 0xff5500 : 0x0088ff;

    if (shape === 'titan') {
      // Torso: Big, wide Box
      const bodyGeom = new THREE.BoxGeometry(0.7, 1.1, 0.7);
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, flatShading: true });
      const body = new THREE.Mesh(bodyGeom, bodyMat);
      body.position.y = 0.55;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Heavy left/right shoulder pads
      const padGeom = new THREE.BoxGeometry(0.22, 0.35, 0.45);
      const padMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, flatShading: true });
      
      const leftPad = new THREE.Mesh(padGeom, padMat);
      leftPad.position.set(-0.46, 0.85, 0);
      leftPad.castShadow = true;
      group.add(leftPad);

      const rightPad = new THREE.Mesh(padGeom, padMat);
      rightPad.position.set(0.46, 0.85, 0);
      rightPad.castShadow = true;
      group.add(rightPad);

      // Humanoid Arms
      const armGeom = new THREE.BoxGeometry(0.18, 0.5, 0.18);
      const leftArm = new THREE.Mesh(armGeom, bodyMat);
      leftArm.name = 'leftArm';
      leftArm.position.set(-0.46, 0.55, 0);
      leftArm.castShadow = true;
      group.add(leftArm);

      const rightArm = new THREE.Mesh(armGeom, bodyMat);
      rightArm.name = 'rightArm';
      rightArm.position.set(0.46, 0.55, 0);
      rightArm.castShadow = true;
      group.add(rightArm);

      // Humanoid Legs
      const legGeom = new THREE.BoxGeometry(0.2, 0.5, 0.2);
      const leftLeg = new THREE.Mesh(legGeom, bodyMat);
      leftLeg.name = 'leftLeg';
      leftLeg.position.set(-0.2, 0.25, 0);
      leftLeg.castShadow = true;
      group.add(leftLeg);

      const rightLeg = new THREE.Mesh(legGeom, bodyMat);
      rightLeg.name = 'rightLeg';
      rightLeg.position.set(0.2, 0.25, 0);
      rightLeg.castShadow = true;
      group.add(rightLeg);

      // Head: Flat cylinder cap
      const headGeom = new THREE.CylinderGeometry(0.24, 0.24, 0.2, 8);
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xffdbac, roughness: 0.8, flatShading: true });
      const head = new THREE.Mesh(headGeom, skinMat);
      head.position.y = 1.25;
      head.castShadow = true;
      group.add(head);

      // Team accessories
      if (state.team === 'engineers') {
        const hatGroup = new THREE.Group();
        hatGroup.position.set(0, 1.35, 0);

        const domeGeom = new THREE.SphereGeometry(0.26, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const hatMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
        const dome = new THREE.Mesh(domeGeom, hatMat);
        hatGroup.add(dome);

        const brimGeom = new THREE.CylinderGeometry(0.33, 0.33, 0.02, 8);
        const brim = new THREE.Mesh(brimGeom, hatMat);
        brim.position.y = 0.01;
        hatGroup.add(brim);

        group.add(hatGroup);
      } else {
        const glassesGeom = new THREE.BoxGeometry(0.42, 0.08, 0.1);
        const glassesMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
        const glasses = new THREE.Mesh(glassesGeom, glassesMat);
        glasses.position.set(0, 1.25, -0.22);
        group.add(glasses);

        const tieGeom = new THREE.BoxGeometry(0.08, 0.32, 0.02);
        const tieMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const tie = new THREE.Mesh(tieGeom, tieMat);
        tie.position.set(0, 0.85, -0.36);
        tie.rotation.x = Math.PI / 20;
        group.add(tie);
      }
    } 
    else if (shape === 'vector') {
      // Torso: Sharp triangular cone pointing up
      const bodyGeom = new THREE.ConeGeometry(0.38, 1.2, 4);
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, flatShading: true });
      const body = new THREE.Mesh(bodyGeom, bodyMat);
      body.position.y = 0.6;
      body.rotation.y = Math.PI / 4; // face-diamond alignment
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Back wings / thruster foils
      const wingGeom = new THREE.BoxGeometry(0.06, 0.6, 0.3);
      const wingMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, flatShading: true });
      
      const leftWing = new THREE.Mesh(wingGeom, wingMat);
      leftWing.position.set(-0.24, 0.75, 0.18);
      leftWing.rotation.set(0.15, -0.3, -0.25);
      leftWing.castShadow = true;
      group.add(leftWing);

      const rightWing = new THREE.Mesh(wingGeom, wingMat);
      rightWing.position.set(0.24, 0.75, 0.18);
      rightWing.rotation.set(0.15, 0.3, 0.25);
      rightWing.castShadow = true;
      group.add(rightWing);

      // Humanoid Arms
      const armGeom = new THREE.CylinderGeometry(0.06, 0.04, 0.55, 5);
      const leftArm = new THREE.Mesh(armGeom, bodyMat);
      leftArm.name = 'leftArm';
      leftArm.position.set(-0.35, 0.7, 0);
      leftArm.castShadow = true;
      group.add(leftArm);

      const rightArm = new THREE.Mesh(armGeom, bodyMat);
      rightArm.name = 'rightArm';
      rightArm.position.set(0.35, 0.7, 0);
      rightArm.castShadow = true;
      group.add(rightArm);

      // Humanoid Legs
      const legGeom = new THREE.CylinderGeometry(0.08, 0.04, 0.6, 5);
      const leftLeg = new THREE.Mesh(legGeom, bodyMat);
      leftLeg.name = 'leftLeg';
      leftLeg.position.set(-0.16, 0.3, 0);
      leftLeg.castShadow = true;
      group.add(leftLeg);

      const rightLeg = new THREE.Mesh(legGeom, bodyMat);
      rightLeg.name = 'rightLeg';
      rightLeg.position.set(0.16, 0.3, 0);
      rightLeg.castShadow = true;
      group.add(rightLeg);

      // Head: Elongated capsule sphere
      const headGeom = new THREE.SphereGeometry(0.22, 8, 8);
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xffdbac, roughness: 0.8 });
      const head = new THREE.Mesh(headGeom, skinMat);
      head.scale.set(1.0, 1.4, 1.0);
      head.position.y = 1.35;
      head.castShadow = true;
      group.add(head);

      // Team accessories
      if (state.team === 'engineers') {
        const hatGroup = new THREE.Group();
        hatGroup.position.set(0, 1.48, 0);

        const domeGeom = new THREE.SphereGeometry(0.24, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const hatMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
        const dome = new THREE.Mesh(domeGeom, hatMat);
        hatGroup.add(dome);

        const brimGeom = new THREE.CylinderGeometry(0.3, 0.3, 0.02, 8);
        const brim = new THREE.Mesh(brimGeom, hatMat);
        brim.position.y = 0.01;
        hatGroup.add(brim);

        group.add(hatGroup);
      } else {
        const glassesGeom = new THREE.BoxGeometry(0.38, 0.08, 0.1);
        const glassesMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
        const glasses = new THREE.Mesh(glassesGeom, glassesMat);
        glasses.position.set(0, 1.35, -0.19);
        group.add(glasses);

        const tieGeom = new THREE.BoxGeometry(0.07, 0.32, 0.02);
        const tieMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const tie = new THREE.Mesh(tieGeom, tieMat);
        tie.position.set(0, 0.82, -0.22);
        tie.rotation.x = Math.PI / 7; // angled chest flow
        group.add(tie);
      }
    } 
    else if (shape === 'voxbot') {
      // Torso: Large boxy cube
      const bodyGeom = new THREE.BoxGeometry(0.55, 0.85, 0.55);
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, flatShading: true });
      const body = new THREE.Mesh(bodyGeom, bodyMat);
      body.position.y = 0.52;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Humanoid Arms
      const armGeom = new THREE.BoxGeometry(0.15, 0.45, 0.15);
      const leftArm = new THREE.Mesh(armGeom, bodyMat);
      leftArm.name = 'leftArm';
      leftArm.position.set(-0.38, 0.65, 0);
      leftArm.castShadow = true;
      group.add(leftArm);

      const rightArm = new THREE.Mesh(armGeom, bodyMat);
      rightArm.name = 'rightArm';
      rightArm.position.set(0.38, 0.65, 0);
      rightArm.castShadow = true;
      group.add(rightArm);

      // Humanoid Legs
      const legGeom = new THREE.BoxGeometry(0.18, 0.45, 0.18);
      const leftLeg = new THREE.Mesh(legGeom, bodyMat);
      leftLeg.name = 'leftLeg';
      leftLeg.position.set(-0.16, 0.22, 0);
      leftLeg.castShadow = true;
      group.add(leftLeg);

      const rightLeg = new THREE.Mesh(legGeom, bodyMat);
      rightLeg.name = 'rightLeg';
      rightLeg.position.set(0.16, 0.22, 0);
      rightLeg.castShadow = true;
      group.add(rightLeg);

      // Head: Pure cubic box
      const headGeom = new THREE.BoxGeometry(0.35, 0.35, 0.35);
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xffdbac, roughness: 0.8, flatShading: true });
      const head = new THREE.Mesh(headGeom, skinMat);
      head.position.y = 1.15;
      head.castShadow = true;
      group.add(head);

      // Glowing digital pixel eye bar
      const eyeGeom = new THREE.BoxGeometry(0.28, 0.05, 0.04);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x00ff44 });
      const eyeBar = new THREE.Mesh(eyeGeom, eyeMat);
      eyeBar.position.set(0, 1.15, -0.185);
      group.add(eyeBar);

      // Antenna on head
      const antGroup = new THREE.Group();
      antGroup.position.set(0, 1.325, 0);
      
      const antStemGeom = new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6);
      const antStemMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.4 });
      const antStem = new THREE.Mesh(antStemGeom, antStemMat);
      antStem.position.y = 0.11;
      antGroup.add(antStem);

      const antTipGeom = new THREE.SphereGeometry(0.04, 6, 6);
      const antTipMat = new THREE.MeshBasicMaterial({ color: 0xff3333 });
      const antTip = new THREE.Mesh(antTipGeom, antTipMat);
      antTip.position.y = 0.22;
      antGroup.add(antTip);
      
      group.add(antGroup);

      // Team accessories
      if (state.team === 'engineers') {
        const hatGroup = new THREE.Group();
        hatGroup.position.set(0, 1.325, 0);

        const domeGeom = new THREE.SphereGeometry(0.25, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const hatMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
        const dome = new THREE.Mesh(domeGeom, hatMat);
        hatGroup.add(dome);

        const brimGeom = new THREE.CylinderGeometry(0.32, 0.32, 0.02, 8);
        const brim = new THREE.Mesh(brimGeom, hatMat);
        brim.position.y = 0.01;
        hatGroup.add(brim);

        group.add(hatGroup);
      } else {
        const glassesGeom = new THREE.BoxGeometry(0.42, 0.08, 0.1);
        const glassesMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
        const glasses = new THREE.Mesh(glassesGeom, glassesMat);
        glasses.position.set(0, 1.2, -0.19);
        group.add(glasses);

        const tieGeom = new THREE.BoxGeometry(0.08, 0.32, 0.02);
        const tieMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const tie = new THREE.Mesh(tieGeom, tieMat);
        tie.position.set(0, 0.72, -0.28);
        tie.rotation.x = Math.PI / 20;
        group.add(tie);
      }
    } 
    else if (shape === 'hoverorb') {
      // Torso: High-gloss floating Sphere
      const bodyGeom = new THREE.SphereGeometry(0.48, 12, 12);
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.8 });
      const body = new THREE.Mesh(bodyGeom, bodyMat);
      body.position.y = 0.78;
      body.name = 'hoverBody';
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Base: Glowing horizontal Torus ring simulating anti-gravity propulsion
      const ringGeom = new THREE.TorusGeometry(0.24, 0.04, 6, 16);
      const glowColor = state.team === 'engineers' ? 0xffbb00 : 0x00ffff;
      const ringMat = new THREE.MeshBasicMaterial({ color: glowColor });
      const glowRing = new THREE.Mesh(ringGeom, ringMat);
      glowRing.position.y = 0.22;
      glowRing.rotation.x = Math.PI / 2;
      group.add(glowRing);

      // Humanoid Claw Arms
      const armGeom = new THREE.BoxGeometry(0.12, 0.4, 0.12);
      const leftArm = new THREE.Mesh(armGeom, bodyMat);
      leftArm.name = 'leftArm';
      leftArm.position.set(-0.38, 0.78, 0);
      leftArm.castShadow = true;
      group.add(leftArm);

      const rightArm = new THREE.Mesh(armGeom, bodyMat);
      rightArm.name = 'rightArm';
      rightArm.position.set(0.38, 0.78, 0);
      rightArm.castShadow = true;
      group.add(rightArm);

      // Anti-Gravity Stabilizers (as legs)
      const stabGeom = new THREE.CylinderGeometry(0.06, 0.02, 0.35, 6);
      const leftLeg = new THREE.Mesh(stabGeom, bodyMat);
      leftLeg.name = 'leftLeg';
      leftLeg.position.set(-0.18, 0.35, 0);
      leftLeg.rotation.z = Math.PI / 12;
      leftLeg.castShadow = true;
      group.add(leftLeg);

      const rightLeg = new THREE.Mesh(stabGeom, bodyMat);
      rightLeg.name = 'rightLeg';
      rightLeg.position.set(0.18, 0.35, 0);
      rightLeg.rotation.z = -Math.PI / 12;
      rightLeg.castShadow = true;
      group.add(rightLeg);

      // Head: Sleek dome shell
      const headGeom = new THREE.SphereGeometry(0.24, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xffdbac, roughness: 0.8 });
      const head = new THREE.Mesh(headGeom, skinMat);
      head.position.y = 1.22;
      head.castShadow = true;
      group.add(head);

      // Team accessories
      if (state.team === 'engineers') {
        const hatGroup = new THREE.Group();
        hatGroup.position.set(0, 1.28, 0);

        const domeGeom = new THREE.SphereGeometry(0.26, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const hatMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
        const dome = new THREE.Mesh(domeGeom, hatMat);
        hatGroup.add(dome);

        const brimGeom = new THREE.CylinderGeometry(0.32, 0.32, 0.02, 8);
        const brim = new THREE.Mesh(brimGeom, hatMat);
        brim.position.y = 0.01;
        hatGroup.add(brim);

        group.add(hatGroup);
      } else {
        const glassesGeom = new THREE.BoxGeometry(0.38, 0.08, 0.1);
        const glassesMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
        const glasses = new THREE.Mesh(glassesGeom, glassesMat);
        glasses.position.set(0, 1.28, -0.22);
        group.add(glasses);

        const tieGeom = new THREE.BoxGeometry(0.08, 0.32, 0.02);
        const tieMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const tie = new THREE.Mesh(tieGeom, tieMat);
        tie.position.set(0, 0.85, -0.44);
        tie.rotation.x = Math.PI / 8; // lean to match sphere surface
        group.add(tie);
      }
    } 
    else if (shape === 'octacore') {
      // Torso: Dual-cone Octahedron scaled vertically
      const bodyGeom = new THREE.OctahedronGeometry(0.48, 0);
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.2, metalness: 0.9, flatShading: true });
      const body = new THREE.Mesh(bodyGeom, bodyMat);
      body.scale.set(1.0, 1.35, 1.0);
      body.position.y = 0.72;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Outer Halo Ring
      const haloGeom = new THREE.TorusGeometry(0.62, 0.015, 4, 18);
      const glowColor = state.team === 'engineers' ? 0xffaa00 : 0x00ffff;
      const haloMat = new THREE.MeshBasicMaterial({ color: glowColor });
      const halo = new THREE.Mesh(haloGeom, haloMat);
      halo.name = 'crystalHalo';
      halo.position.y = 0.72;
      halo.rotation.x = Math.PI / 3;
      group.add(halo);

      // Humanoid Shard Arms
      const armGeom = new THREE.BoxGeometry(0.12, 0.48, 0.12);
      const leftArm = new THREE.Mesh(armGeom, bodyMat);
      leftArm.name = 'leftArm';
      leftArm.position.set(-0.34, 0.8, 0);
      leftArm.rotation.z = Math.PI / 12;
      leftArm.castShadow = true;
      group.add(leftArm);

      const rightArm = new THREE.Mesh(armGeom, bodyMat);
      rightArm.name = 'rightArm';
      rightArm.position.set(0.34, 0.8, 0);
      rightArm.rotation.z = -Math.PI / 12;
      rightArm.castShadow = true;
      group.add(rightArm);

      // Humanoid Shard Legs
      const legGeom = new THREE.BoxGeometry(0.16, 0.55, 0.16);
      const leftLeg = new THREE.Mesh(legGeom, bodyMat);
      leftLeg.name = 'leftLeg';
      leftLeg.position.set(-0.16, 0.28, 0);
      leftLeg.castShadow = true;
      group.add(leftLeg);

      const rightLeg = new THREE.Mesh(legGeom, bodyMat);
      rightLeg.name = 'rightLeg';
      rightLeg.position.set(0.16, 0.28, 0);
      rightLeg.castShadow = true;
      group.add(rightLeg);

      // Head: Smaller diamond octahedron
      const headGeom = new THREE.OctahedronGeometry(0.18, 0);
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xffdbac, roughness: 0.8, flatShading: true });
      const head = new THREE.Mesh(headGeom, skinMat);
      head.scale.set(1.0, 1.3, 1.0);
      head.position.y = 1.38;
      head.castShadow = true;
      group.add(head);

      // Team accessories
      if (state.team === 'engineers') {
        const hatGroup = new THREE.Group();
        hatGroup.position.set(0, 1.5, 0);

        const domeGeom = new THREE.SphereGeometry(0.22, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const hatMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
        const dome = new THREE.Mesh(domeGeom, hatMat);
        hatGroup.add(dome);

        const brimGeom = new THREE.CylinderGeometry(0.28, 0.28, 0.02, 8);
        const brim = new THREE.Mesh(brimGeom, hatMat);
        brim.position.y = 0.01;
        hatGroup.add(brim);

        group.add(hatGroup);
      } else {
        const glassesGeom = new THREE.BoxGeometry(0.35, 0.08, 0.1);
        const glassesMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
        const glasses = new THREE.Mesh(glassesGeom, glassesMat);
        glasses.position.set(0, 1.38, -0.16);
        group.add(glasses);

        const tieGeom = new THREE.BoxGeometry(0.07, 0.32, 0.02);
        const tieMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const tie = new THREE.Mesh(tieGeom, tieMat);
        tie.position.set(0, 0.88, -0.26);
        tie.rotation.x = Math.PI / 10;
        group.add(tie);
      }
    }

    // 4. Attach replica weapon group
    const weaponGroup = new THREE.Group();
    weaponGroup.name = 'weaponGroup';
    weaponGroup.position.set(0.3, 1.0, -0.3); // right hand height

    // A. Gun replica
    const gunGeom = new THREE.BoxGeometry(0.06, 0.09, 0.28);
    const gunMat = new THREE.MeshStandardMaterial({ color: state.team === 'engineers' ? 0xffbb00 : 0x00ffff });
    const gun = new THREE.Mesh(gunGeom, gunMat);
    gun.name = 'replicaGun';
    gun.position.z = -0.14;
    weaponGroup.add(gun);

    // B. Secondary replica
    const secGeom = new THREE.BoxGeometry(0.05, 0.07, 0.32);
    const secMat = new THREE.MeshStandardMaterial({ color: state.team === 'engineers' ? 0xffbb00 : 0x00ffff });
    const secondary = new THREE.Mesh(secGeom, secMat);
    secondary.name = 'replicaSecondary';
    secondary.position.z = -0.16;
    secondary.visible = false;
    weaponGroup.add(secondary);

    // C. Stick replica
    const stickGeom = new THREE.CylinderGeometry(0.016, 0.016, 0.32, 6);
    const stickMat = new THREE.MeshStandardMaterial({ color: 0x33bbff });
    const stick = new THREE.Mesh(stickGeom, stickMat);
    stick.name = 'replicaStick';
    stick.rotation.x = Math.PI / 2;
    stick.position.z = -0.16;
    stick.visible = false;
    weaponGroup.add(stick);

    // D. Balloon replica
    const balloonGeom = new THREE.SphereGeometry(0.045, 6, 6);
    const balloonMat = new THREE.MeshStandardMaterial({ color: 0x00aaff });
    const balloon = new THREE.Mesh(balloonGeom, balloonMat);
    balloon.name = 'replicaBalloon';
    balloon.position.z = -0.05;
    balloon.visible = false;
    weaponGroup.add(balloon);

    // Muzzle flash dot
    const flashGeom = new THREE.SphereGeometry(0.05, 5, 5);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0 });
    const remFlash = new THREE.Mesh(flashGeom, flashMat);
    remFlash.name = 'muzzleFlash';
    remFlash.position.set(0, 0, -0.32);
    weaponGroup.add(remFlash);

    group.add(weaponGroup);

    // 5. Add name tag
    const nameTag = this.createNameTag(state.name, state.team);
    group.add(nameTag);

    this.scene.add(group);

    // Add to mapping
    this.remotePlayers[state.id] = {
      mesh: group,
      targetPos: new THREE.Vector3(state.x, state.y, state.z),
      targetYaw: state.yaw,
      targetPitch: state.pitch,
      name: state.name,
      team: state.team,
      shape: shape,
      status: state.status
    };

    return this.remotePlayers[state.id];
  }

  // Create an elegant billboarding 3D name tag above remote players
  createNameTag(name, team) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    // 1. Draw glassmorphic/rounded backdrop
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw background bubble
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.strokeStyle = team === 'engineers' ? '#ffaa00' : '#00ccff';
    ctx.lineWidth = 6;
    
    // Draw rounded rect
    const r = 30; // corner radius
    const x = 32;
    const y = 16;
    const w = canvas.width - 64;
    const h = canvas.height - 32;
    
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. Text styling
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    // Add text shadow
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 8;
    
    // Draw the name
    ctx.fillText(name, canvas.width / 2, canvas.height / 2);

    // 3. Create Three.js Texture & Sprite
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const spriteMaterial = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: true
    });
    const sprite = new THREE.Sprite(spriteMaterial);
    
    // Scale appropriately (width ratio to keep text from stretching)
    sprite.scale.set(1.5, 0.375, 1.0);
    sprite.position.y = 1.95; // position above head height
    sprite.name = 'nameTag';

    return sprite;
  }

  triggerRemoteMuzzleFlash(mesh) {
    const gunGroup = mesh.getObjectByName('weaponGroup');
    if (gunGroup) {
      const flash = gunGroup.getObjectByName('muzzleFlash');
      if (flash) {
        flash.material.opacity = 1.0;
        setTimeout(() => {
          flash.material.opacity = 0;
        }, 45);
      }
    }
  }

  // --- project syncing ---
  syncDarts(serverDarts) {
    const activeIds = {};

    serverDarts.forEach(sd => {
      activeIds[sd.id] = true;
      let mesh = this.activeDarts[sd.id];

      if (!mesh) {
        const group = new THREE.Group();
        const color = sd.team === 'engineers' ? 0xff8800 : 0x00ccff;
        
        const cylGeom = new THREE.CylinderGeometry(0.03, 0.03, 0.25, 5);
        const cylMat = new THREE.MeshBasicMaterial({ color });
        const cylinder = new THREE.Mesh(cylGeom, cylMat);
        cylinder.rotation.x = Math.PI / 2;
        group.add(cylinder);

        const tipGeom = new THREE.SphereGeometry(0.04, 5, 5);
        const tipMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const tip = new THREE.Mesh(tipGeom, tipMat);
        tip.position.z = -0.13;
        group.add(tip);

        group.position.set(sd.x, sd.y, sd.z);
        this.scene.add(group);
        
        this.activeDarts[sd.id] = group;
        mesh = group;
      } else {
        mesh.position.set(sd.x, sd.y, sd.z);
      }
    });

    for (const id in this.activeDarts) {
      if (!activeIds[id]) {
        this.scene.remove(this.activeDarts[id]);
        delete this.activeDarts[id];
      }
    }
  }

  syncBalloons(serverBalloons) {
    if (!serverBalloons) return;
    const activeIds = {};

    serverBalloons.forEach(sb => {
      activeIds[sb.id] = true;
      let mesh = this.activeBalloons[sb.id];

      if (!mesh) {
        const geom = new THREE.SphereGeometry(0.12, 8, 8);
        geom.scale(1.0, 1.15, 1.0);
        const color = sb.team === 'engineers' ? 0xff3355 : 0x0088ff;
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.1 });
        const sphere = new THREE.Mesh(geom, mat);
        sphere.position.set(sb.x, sb.y, sb.z);
        this.scene.add(sphere);
        
        this.activeBalloons[sb.id] = sphere;
        mesh = sphere;
      } else {
        mesh.position.set(sb.x, sb.y, sb.z);
      }
    });

    for (const id in this.activeBalloons) {
      if (!activeIds[id]) {
        this.scene.remove(this.activeBalloons[id]);
        delete this.activeBalloons[id];
      }
    }
  }

  syncAmmoPacks(serverPacks) {
    if (!serverPacks) return;
    serverPacks.forEach(sp => {
      let mesh = this.ammoPackMeshes[sp.id];
      if (!mesh) {
        // Floating green chevron cube
        const group = new THREE.Group();
        group.position.set(sp.x, sp.y, sp.z);

        const boxGeom = new THREE.BoxGeometry(0.4, 0.4, 0.4);
        const boxMat = new THREE.MeshStandardMaterial({ color: 0x39ff14, roughness: 0.4 }); // Neon Green
        const box = new THREE.Mesh(boxGeom, boxMat);
        box.castShadow = true;
        group.add(box);

        const strapGeom = new THREE.BoxGeometry(0.42, 0.08, 0.12);
        const strapMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
        const strap1 = new THREE.Mesh(strapGeom, strapMat);
        group.add(strap1);

        const strap2 = strap1.clone();
        strap2.rotation.y = Math.PI / 2;
        group.add(strap2);

        this.scene.add(group);
        this.ammoPackMeshes[sp.id] = group;
        mesh = group;
      }

      mesh.visible = sp.active;
    });
  }

  // Particles
  createParticleSplash(x, y, z, color) {
    const particleCount = 15;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(particleCount * 3);
    const velocities = [];

    for (let i = 0; i < particleCount; i++) {
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;

      velocities.push({
        x: (Math.random() - 0.5) * 4.0,
        y: (Math.random() - 0.2) * 5.0, // burst upwards
        z: (Math.random() - 0.5) * 4.0
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: color,
      size: 0.12,
      transparent: true,
      opacity: 1.0
    });

    const particles = new THREE.Points(geom, mat);
    this.scene.add(particles);

    const startTime = Date.now();
    const animateParticles = () => {
      const elapsed = (Date.now() - startTime) / 1000;
      if (elapsed > 0.6) {
        this.scene.remove(particles);
        geom.dispose();
        mat.dispose();
        return;
      }

      const pArr = geom.attributes.position.array;
      for (let i = 0; i < particleCount; i++) {
        const v = velocities[i];
        pArr[i * 3] += v.x * 0.016;
        pArr[i * 3 + 1] += (v.y - 9.8 * elapsed) * 0.016; // gravity drop
        pArr[i * 3 + 2] += v.z * 0.016;
      }
      geom.attributes.position.needsUpdate = true;
      mat.opacity = 1.0 - (elapsed / 0.6); // fade out

      requestAnimationFrame(animateParticles);
    };
    animateParticles();
  }

  createWaterSplash(x, y, z, color) {
    const particleCount = 50;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(particleCount * 3);
    const velocities = [];

    for (let i = 0; i < particleCount; i++) {
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;

      // Disperse wider
      velocities.push({
        x: (Math.random() - 0.5) * 8.0,
        y: (Math.random() - 0.1) * 9.0, // burst upwards strongly
        z: (Math.random() - 0.5) * 8.0
      });
    }

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: color || 0x00ccff,
      size: 0.18,
      transparent: true,
      opacity: 1.0
    });

    const particles = new THREE.Points(geom, mat);
    this.scene.add(particles);

    const startTime = Date.now();
    const animateParticles = () => {
      const elapsed = (Date.now() - startTime) / 1000;
      if (elapsed > 0.8) {
        this.scene.remove(particles);
        geom.dispose();
        mat.dispose();
        return;
      }

      const pArr = geom.attributes.position.array;
      for (let i = 0; i < particleCount; i++) {
        const v = velocities[i];
        pArr[i * 3] += v.x * 0.016;
        pArr[i * 3 + 1] += (v.y - 12.0 * elapsed) * 0.016; // heavier gravity (12)
        pArr[i * 3 + 2] += v.z * 0.016;
      }
      geom.attributes.position.needsUpdate = true;
      mat.opacity = 1.0 - (elapsed / 0.8);

      requestAnimationFrame(animateParticles);
    };
    animateParticles();
  }


  // --- UI HUD UPDATES COORDINATORS ---
  updateScoresAndState(m) {
    document.getElementById('score-eng').innerText = m.scoreEng;
    document.getElementById('score-mgr').innerText = m.scoreMgr;
    document.getElementById('sb-score-eng').innerText = m.scoreEng;
    document.getElementById('sb-score-mgr').innerText = m.scoreMgr;

    // Timer formatting (mm:ss)
    const minutes = Math.floor(m.roundTime / 60);
    const seconds = Math.floor(m.roundTime % 60);
    const formatTime = (minutes < 10 ? '0' : '') + minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    document.getElementById('match-timer').innerText = formatTime;
    document.getElementById('match-round-state').innerText = 'ROUND ' + m.roundNumber;
  }

  flashStatusMessage(title, subtitle, extraClass = '') {
    const flash = document.getElementById('flash-message');
    const t = document.getElementById('flash-title');
    const s = document.getElementById('flash-subtitle');

    t.innerText = title;
    s.innerText = subtitle;

    // Reset styles
    flash.className = 'flash-message active';
    if (extraClass) {
      flash.classList.add(extraClass);
    }

    setTimeout(() => {
      flash.classList.remove('active');
    }, 3500);
  }

  pushKillFeed(killer, killerTeam, victim, victimTeam) {
    const feed = document.getElementById('kill-feed');
    const item = document.createElement('div');
    item.classList.add('kill-item');

    const kSpan = document.createElement('span');
    kSpan.classList.add('kill-killer', killerTeam === 'engineers' ? 'eng' : 'mgr');
    kSpan.innerText = killer;

    const actionText = document.createTextNode(' tagged out ');

    const vSpan = document.createElement('span');
    vSpan.classList.add('kill-victim', victimTeam === 'engineers' ? 'eng' : 'mgr');
    vSpan.innerText = victim;

    const wSpan = document.createElement('span');
    wSpan.classList.add('kill-weapon');
    wSpan.innerText = 'NERF';

    item.appendChild(kSpan);
    item.appendChild(actionText);
    item.appendChild(vSpan);
    item.appendChild(document.createTextNode(' with '));
    item.appendChild(wSpan);

    feed.appendChild(item);

    // Auto delete after 4 seconds
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transform = 'translateX(20px)';
      item.style.transition = 'all 0.3s';
      setTimeout(() => {
        feed.removeChild(item);
      }, 300);
    }, 4000);
  }

  updateScoreboard(allPlayers) {
    const engList = document.getElementById('sb-eng-list');
    const mgrList = document.getElementById('sb-mgr-list');

    engList.innerHTML = '';
    mgrList.innerHTML = '';

    let totalCount = 0;

    // Filter out spectators and convert to array
    const playersArray = Object.values(allPlayers).filter(p => p.team !== 'spectators');
    totalCount = playersArray.length;

    // Sort players: kills descending, then deaths ascending
    playersArray.sort((a, b) => {
      if (b.kills !== a.kills) {
        return b.kills - a.kills;
      }
      return a.deaths - b.deaths;
    });

    playersArray.forEach(p => {
      const tr = document.createElement('tr');
      if (p.id === this.localId) {
        tr.classList.add('row-self');
      }

      // Handle custom local names mapping
      const pName = p.id === this.localId ? p.name + ' (YOU)' : p.name;

      const tdName = document.createElement('td');
      tdName.innerText = pName;

      const tdKills = document.createElement('td');
      tdKills.innerText = p.kills;

      const tdDeaths = document.createElement('td');
      tdDeaths.innerText = p.deaths;

      const tdPing = document.createElement('td');
      tdPing.innerText = p.ping + 'ms';

      const tdStatus = document.createElement('td');
      tdStatus.innerText = p.status === 'alive' ? 'ALIVE' : 'DEPARTER';
      tdStatus.classList.add(p.status === 'alive' ? 'status-alive' : 'status-dead');

      tr.appendChild(tdName);
      tr.appendChild(tdKills);
      tr.appendChild(tdDeaths);
      tr.appendChild(tdPing);
      tr.appendChild(tdStatus);

      if (p.team === 'engineers') {
        engList.appendChild(tr);
      } else {
        mgrList.appendChild(tr);
      }
    });

    // Update count in upper left HUD
    document.getElementById('hud-players-count').innerText = `${totalCount}/24`;
  }

  // Periodic network latency checker
  startPingMeasure() {
    this.pingInterval = setInterval(() => {
      this.pingStart = Date.now();
      this.socket.emit('pingLatency', { ping: this.game.currentPing });
    }, 2500);

    this.socket.on('pongLatency', () => {
      const latency = Date.now() - this.pingStart;
      this.game.currentPing = latency;
      document.getElementById('hud-ping').innerText = latency + 'ms';
    });
  }

  // Periodic positions push to server (45Hz)
  sendPlayerState(x, y, z, yaw, pitch, activeSlot) {
    if (!this.socket) return;
    this.socket.emit('playerMove', { x, y, z, yaw, pitch, activeSlot, reserveAmmo: this.game.weapons.reserveAmmo });
  }

  setupChatUI() {
    const chatContainer = document.getElementById('hud-chat');
    const chatInput = document.getElementById('hud-chat-input');

    if (!chatInput) return;

    window.addEventListener('keydown', (e) => {
      // If user presses Enter
      if (e.code === 'Enter') {
        e.stopPropagation();

        // If we are currently NOT playing, ignore
        if (!this.game.isRunning) return;

        const isChatting = chatContainer.classList.contains('active');

        if (!isChatting) {
          // Open Chat
          chatContainer.classList.add('active');
          chatInput.value = '';
          chatInput.focus();
        } else {
          // Close and Send Chat
          const text = chatInput.value.trim();
          if (text.length > 0) {
            this.socket.emit('chatMessage', { text: text });
          }
          chatInput.value = '';
          chatInput.blur();
          chatContainer.classList.remove('active');

          // Refocus canvas/game screen to resume pointer input
          if (this.game.canvas) {
            this.game.canvas.focus();
            this.game.canvas.requestPointerLock();
          }
        }
      }
    });

    // Also bind Escape key to cancel typing
    chatInput.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        e.stopPropagation();
        chatInput.value = '';
        chatInput.blur();
        chatContainer.classList.remove('active');
        if (this.game.canvas) this.game.canvas.requestPointerLock();
      }
    });
  }

  addChatMessage(sender, team, text) {
    const chatMsgsContainer = document.getElementById('hud-chat-messages');
    if (!chatMsgsContainer) return;

    // Create message element
    const msgDiv = document.createElement('div');
    msgDiv.className = `hud-chat-msg ${team === 'engineers' ? 'eng' : 'mgr'}`;

    // Sender node
    const senderSpan = document.createElement('span');
    senderSpan.className = `hud-chat-sender ${team}`;
    senderSpan.innerText = `${sender}:`;

    // Text node
    const textSpan = document.createElement('span');
    textSpan.className = 'hud-chat-text';
    textSpan.innerText = text;

    msgDiv.appendChild(senderSpan);
    msgDiv.appendChild(textSpan);

    chatMsgsContainer.appendChild(msgDiv);

    // Limit to max 6 messages
    while (chatMsgsContainer.children.length > 6) {
      chatMsgsContainer.removeChild(chatMsgsContainer.firstChild);
    }

    // Auto-scroll to bottom of chat
    chatMsgsContainer.scrollTop = chatMsgsContainer.scrollHeight;

    // Disappear after 10 seconds (10000ms) with a nice CSS fade-out transition
    setTimeout(() => {
      msgDiv.classList.add('fade-out');
      // Remove from DOM after fade-out transition completes
      setTimeout(() => {
        if (msgDiv.parentNode === chatMsgsContainer) {
          chatMsgsContainer.removeChild(msgDiv);
        }
      }, 500); // 500ms transition time matching CSS
    }, 10000);
  }

  dispose() {
    clearInterval(this.pingInterval);
    if (this.socket) {
      this.socket.close();
    }
  }
}
