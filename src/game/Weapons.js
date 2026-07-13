/**
 * Weapons.js - First Person Nerf Blasters
 * Models and animates the blasters in 3D, including weapon sway, recoil, reload, and muzzle flash.
 */

import * as THREE from 'https://esm.sh/three@0.160.0';
import { audio } from './Audio.js';

export class WeaponsSystem {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;

    this.weaponGroup = new THREE.Group();
    this.camera.add(this.weaponGroup); // Attach to camera for first-person perspective

    this.currentTeam = null;
    this.blasterMesh = null;
    this.stickMesh = null;
    this.balloonMesh = null;
    this.muzzleFlash = null;

    // Weapon slots: 1 = Blaster, 2 = Stick, 3 = Balloon
    this.activeSlot = 1;
    this.balloonsRemaining = 2;
    this.isSwinging = false;

    // Stick Melee specific resting transforms (First-person held position)
    this.stickRestingPos = new THREE.Vector3(0.05, -0.22, -0.35);
    this.stickRestingRot = new THREE.Euler(Math.PI / 4, -Math.PI / 6, 0, 'XYZ');
    this.swingProgress = 0;

    // Weapon stats / state
    this.maxClip = 10;
    this.clipAmmo = 10;
    this.reserveAmmo = 20;
    
    this.isReloading = false;
    this.isShooting = false;
    
    this.fireRate = 220; // ms between shots
    this.lastFireTime = 0;
    this.reloadDuration = 1500; // ms

    // Animation targets (for smooth lerping)
    this.restingPos = new THREE.Vector3(0.32, -0.35, -0.62);
    this.restingRot = new THREE.Euler(0.08, Math.PI - 0.05, -0.05, 'XYZ');
    
    this.currentPos = this.restingPos.clone();
    this.currentRot = this.restingRot.clone();

    // Bobbing / Sway trackers
    this.swayX = 0;
    this.swayY = 0;
    
    this.init();
  }

  init() {
    this.setupMuzzleFlash();
    this.setupSway();
  }

  // Create an elegant glowing particle flash at the end of the barrel
  setupMuzzleFlash() {
    const flashGeom = new THREE.SphereGeometry(0.06, 6, 6);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffaa00,
      transparent: true,
      opacity: 0
    });
    this.muzzleFlash = new THREE.Mesh(flashGeom, flashMat);
    // Position at the muzzle barrel outlet
    this.muzzleFlash.position.set(0.3, -0.25, -1.1);
    this.camera.add(this.muzzleFlash);
  }

  setupSway() {
    // Accumulate mouse movement for weapon sway
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.camera.parent) return; // ignore if not locked
      const factor = 0.00085;
      this.swayX += e.movementX * factor;
      this.swayY += e.movementY * factor;
      
      // clamp sway
      this.swayX = Math.max(-0.06, Math.min(0.06, this.swayX));
      this.swayY = Math.max(-0.06, Math.min(0.06, this.swayY));
    });
  }

  // Choose weapon slot
  switchSlot(slot) {
    if (this.isReloading || this.isShooting || this.isSwinging) return;
    this.activeSlot = slot;
    this.updateMeshVisibilities();
    this.updateHUD();
  }

  updateMeshVisibilities() {
    if (this.blasterMesh) this.blasterMesh.visible = (this.activeSlot === 1);
    if (this.stickMesh) this.stickMesh.visible = (this.activeSlot === 2);
    if (this.balloonMesh) this.balloonMesh.visible = (this.activeSlot === 3 && this.balloonsRemaining > 0);
  }

  // Builds the appropriate 3D blaster mesh based on team
  setTeamWeapon(team) {
    if (this.currentTeam === team) return;
    this.currentTeam = team;

    // Clear existing weapon meshes
    if (this.blasterMesh) this.weaponGroup.remove(this.blasterMesh);
    if (this.stickMesh) this.weaponGroup.remove(this.stickMesh);
    if (this.balloonMesh) this.weaponGroup.remove(this.balloonMesh);

    this.blasterMesh = new THREE.Group();

    if (team === 'engineers') {
      this.buildEngineerBlaster();
    } else {
      this.buildManagerBlaster();
    }

    // Enable shadows on weapon components
    this.blasterMesh.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    this.weaponGroup.add(this.blasterMesh);

    // Build alternative weapons
    this.buildMeleeStick();
    this.buildWaterBalloon();

    this.updateMeshVisibilities();
    this.updateHUD();
  }

  // 3D Model: Foam Pool Noodle Stick (Slot 2 Melee)
  buildMeleeStick() {
    this.stickMesh = new THREE.Group();

    // Grip/Handle (dark grey)
    const gripGeom = new THREE.CylinderGeometry(0.016, 0.016, 0.15, 8);
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 });
    const grip = new THREE.Mesh(gripGeom, gripMat);
    grip.position.set(0, 0.075, 0); // extend upwards from pivot (0,0,0)
    this.stickMesh.add(grip);

    // Main noodle body (long bright-blue cylinder)
    const bodyGeom = new THREE.CylinderGeometry(0.025, 0.025, 0.55, 8);
    const noodleMat = new THREE.MeshStandardMaterial({ color: 0x33bbff, roughness: 0.7, metalness: 0.1 });
    const body = new THREE.Mesh(bodyGeom, noodleMat);
    body.position.set(0, 0.15 + 0.275, 0); // sit directly on top of grip
    this.stickMesh.add(body);

    // Orange safety caps/ends (bright orange)
    const tipGeom = new THREE.CylinderGeometry(0.027, 0.027, 0.04, 8);
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xff5500, roughness: 0.5 });
    const tip = new THREE.Mesh(tipGeom, orangeMat);
    tip.position.set(0, 0.15 + 0.55 + 0.02, 0); // sits at the very tip of the noodle
    this.stickMesh.add(tip);

    // Handguard / Pommel (bottom cap, orange)
    const pommelGeom = new THREE.CylinderGeometry(0.02, 0.02, 0.02, 8);
    const pommel = new THREE.Mesh(pommelGeom, orangeMat);
    pommel.position.set(0, 0.01, 0);
    this.stickMesh.add(pommel);

    this.stickMesh.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    this.stickMesh.position.copy(this.stickRestingPos);
    this.stickMesh.rotation.copy(this.stickRestingRot);

    this.weaponGroup.add(this.stickMesh);
  }

  // 3D Model: Water Balloon (Slot 3 Tossable)
  buildWaterBalloon() {
    this.balloonMesh = new THREE.Group();

    // Balloon main sphere body
    const sphereGeom = new THREE.SphereGeometry(0.05, 12, 12);
    sphereGeom.scale(1.0, 1.15, 1.0); // oval shaped
    const waterMat = new THREE.MeshStandardMaterial({ 
      color: 0x00aaff, 
      roughness: 0.1, 
      metalness: 0.1,
      transparent: true,
      opacity: 0.95
    });
    const body = new THREE.Mesh(sphereGeom, waterMat);
    body.position.set(0, 0, -0.1);
    this.balloonMesh.add(body);

    // Knot
    const knotGeom = new THREE.CylinderGeometry(0.01, 0.015, 0.015, 8);
    const knot = new THREE.Mesh(knotGeom, waterMat);
    knot.position.set(0, 0.06, -0.1);
    this.balloonMesh.add(knot);

    this.balloonMesh.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    this.weaponGroup.add(this.balloonMesh);
  }

  generateWeaponNoiseTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);

    const imgData = ctx.getImageData(0, 0, 128, 128);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (Math.random() - 0.5) * 12;
      data[i] = Math.min(255, Math.max(0, data[i] + n));
      data[i+1] = Math.min(255, Math.max(0, data[i+1] + n));
      data[i+2] = Math.min(255, Math.max(0, data[i+2] + n));
    }
    ctx.putImageData(imgData, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 2);
    return texture;
  }

  // 3D Model: Modular Blaster (Bright Orange, Yellow details, grey grip)
  buildEngineerBlaster() {
    const weaponNoise = this.generateWeaponNoiseTexture();

    // Main Body (orange box with micro-texture)
    const bodyGeom = new THREE.BoxGeometry(0.08, 0.14, 0.38);
    const orangeMat = new THREE.MeshStandardMaterial({ 
      color: 0xff5500, 
      roughness: 0.5,
      bumpMap: weaponNoise,
      bumpScale: 0.006
    });
    const body = new THREE.Mesh(bodyGeom, orangeMat);
    body.position.set(0, 0, 0);
    this.blasterMesh.add(body);

    // Barrel (yellow cylinder protruding forward)
    const barrelGeom = new THREE.CylinderGeometry(0.026, 0.026, 0.22, 8);
    const yellowMat = new THREE.MeshStandardMaterial({ 
      color: 0xffcc00, 
      roughness: 0.4,
      bumpMap: weaponNoise,
      bumpScale: 0.004
    });
    const barrel = new THREE.Mesh(barrelGeom, yellowMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.22);
    this.blasterMesh.add(barrel);

    // Scope sight (dark grey cylinder sits on top)
    const scopeGeom = new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6);
    const greyMat = new THREE.MeshStandardMaterial({ 
      color: 0x222222, 
      roughness: 0.75,
      bumpMap: weaponNoise,
      bumpScale: 0.008
    });
    const scope = new THREE.Mesh(scopeGeom, greyMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.1, -0.05);
    this.blasterMesh.add(scope);

    // Ammo Cylinder Magazine (grey cylinder underneath)
    const magGeom = new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10);
    const mag = new THREE.Mesh(magGeom, greyMat);
    mag.rotation.z = Math.PI / 2;
    mag.position.set(0, -0.07, -0.05);
    this.blasterMesh.add(mag);

    // Pistol Grip (grey handle angled back)
    const gripGeom = new THREE.BoxGeometry(0.05, 0.14, 0.05);
    const grip = new THREE.Mesh(gripGeom, greyMat);
    grip.position.set(0, -0.11, 0.1);
    grip.rotation.x = -Math.PI / 8;
    this.blasterMesh.add(grip);
  }

  // 3D Model: Slate Navy Blue, Cyber Cyan details
  buildManagerBlaster() {
    const weaponNoise = this.generateWeaponNoiseTexture();

    // Main Sleek Frame (navy blue rounded box with fine-grained reflection)
    const bodyGeom = new THREE.BoxGeometry(0.07, 0.11, 0.44);
    const navyMat = new THREE.MeshStandardMaterial({ 
      color: 0x1a2d42, 
      roughness: 0.22, 
      metalness: 0.65,
      bumpMap: weaponNoise,
      bumpScale: 0.004
    });
    const body = new THREE.Mesh(bodyGeom, navyMat);
    body.position.set(0, 0, 0);
    this.blasterMesh.add(body);

    // Twin Laser Barrel Rails (cyan glowing blocks along sides)
    const railGeom = new THREE.BoxGeometry(0.012, 0.02, 0.28);
    const cyanMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    
    const leftRail = new THREE.Mesh(railGeom, cyanMat);
    leftRail.position.set(-0.042, 0.01, -0.15);
    this.blasterMesh.add(leftRail);

    const rightRail = leftRail.clone();
    rightRail.position.x = 0.042;
    this.blasterMesh.add(rightRail);

    // Executive Scope (chrome block on top)
    const scopeGeom = new THREE.BoxGeometry(0.03, 0.03, 0.14);
    const chromeMat = new THREE.MeshStandardMaterial({ 
      color: 0xcccccc, 
      metalness: 0.85, 
      roughness: 0.15,
      bumpMap: weaponNoise,
      bumpScale: 0.003
    });
    const scope = new THREE.Mesh(scopeGeom, chromeMat);
    scope.position.set(0, 0.07, -0.04);
    this.blasterMesh.add(scope);

    // Curved Modern Grip (slate dark grey with textured finish)
    const gripGeom = new THREE.BoxGeometry(0.045, 0.13, 0.06);
    const darkMat = new THREE.MeshStandardMaterial({ 
      color: 0x111111, 
      roughness: 0.85,
      bumpMap: weaponNoise,
      bumpScale: 0.008
    });
    const grip = new THREE.Mesh(gripGeom, darkMat);
    grip.position.set(0, -0.09, 0.14);
    grip.rotation.x = -Math.PI / 7;
    this.blasterMesh.add(grip);
  }

  // Fire currently active weapon slot
  shoot() {
    // Slot 1: Blaster
    if (this.activeSlot === 1) {
      if (this.isReloading || this.isShooting) return null;

      // Dry fire automatic reload trigger
      if (this.clipAmmo <= 0) {
        if (this.reserveAmmo > 0) {
          this.reload();
        }
        return null;
      }

      const now = Date.now();
      if (now - this.lastFireTime < this.fireRate) return null;
      this.lastFireTime = now;

      this.isShooting = true;
      this.clipAmmo--;
      this.updateHUD();

      audio.playShoot();

      // Recoil
      this.currentPos.z += 0.14;
      this.currentPos.y += 0.04;
      this.currentRot.x += 0.35;

      this.muzzleFlash.material.opacity = 1.0;
      setTimeout(() => {
        this.muzzleFlash.material.opacity = 0;
        this.isShooting = false;
      }, 45);

      const origin = new THREE.Vector3();
      const dir = new THREE.Vector3();
      this.camera.getWorldPosition(origin);
      this.camera.getWorldDirection(dir);
      origin.addScaledVector(dir, 0.7);

      this.ejectShellCasing();

      // Auto-reload immediately after the last bullet gets empty
      if (this.clipAmmo === 0 && this.reserveAmmo > 0) {
        setTimeout(() => {
          this.reload();
        }, 150);
      }

      return {
        type: 'dart',
        origin: { x: origin.x, y: origin.y, z: origin.z },
        dir: { x: dir.x, y: dir.y, z: dir.z }
      };
    }

    // Slot 2: Melee Foam Noodle Stick
    if (this.activeSlot === 2) {
      if (this.isSwinging) return null;
      const now = Date.now();
      if (now - this.lastFireTime < 450) return null; // melee speed
      this.lastFireTime = now;

      this.isSwinging = true;
      this.swingProgress = 0;
      audio.playSwish();

      return { type: 'melee' };
    }

    // Slot 3: Tossable Water Balloon
    if (this.activeSlot === 3) {
      if (this.balloonsRemaining <= 0 || this.isShooting) return null;
      const now = Date.now();
      if (now - this.lastFireTime < 600) return null; // throw speed
      this.lastFireTime = now;

      this.isShooting = true;
      this.balloonsRemaining--;
      this.updateHUD();

      // Throw animation
      if (this.balloonMesh) {
        const startPosY = this.balloonMesh.position.y;
        const startPosZ = this.balloonMesh.position.z;
        let elapsed = 0;
        const throwAnim = () => {
          elapsed += 0.05;
          if (elapsed > 0.25) {
            this.balloonMesh.position.y = startPosY;
            this.balloonMesh.position.z = startPosZ;
            this.isShooting = false;
            this.updateMeshVisibilities();
            return;
          }
          this.balloonMesh.position.y = startPosY + Math.sin(elapsed * Math.PI / 0.25) * 0.15;
          this.balloonMesh.position.z = startPosZ - Math.sin(elapsed * Math.PI / 0.25) * 0.3;
          requestAnimationFrame(throwAnim);
        };
        throwAnim();
      } else {
        this.isShooting = false;
      }

      const origin = new THREE.Vector3();
      const dir = new THREE.Vector3();
      this.camera.getWorldPosition(origin);
      this.camera.getWorldDirection(dir);
      origin.addScaledVector(dir, 0.6);

      return {
        type: 'balloon',
        origin: { x: origin.x, y: origin.y, z: origin.z },
        dir: { x: dir.x, y: dir.y, z: dir.z }
      };
    }

    return null;
  }

  ejectShellCasing() {
    // Spawn tiny colored cylinder falling out
    const shellGeom = new THREE.CylinderGeometry(0.006, 0.006, 0.03, 4);
    const shellColor = this.currentTeam === 'engineers' ? 0xffbb00 : 0x00aaff;
    const shellMat = new THREE.MeshStandardMaterial({ color: shellColor });
    const shell = new THREE.Mesh(shellGeom, shellMat);
    
    // Position near the breech eject port
    const right = new THREE.Vector3(1, 0, 0).applyEuler(this.camera.rotation);
    const up = new THREE.Vector3(0, 1, 0).applyEuler(this.camera.rotation);
    const spawnPos = this.camera.position.clone()
      .addScaledVector(this.camera.getWorldDirection(new THREE.Vector3()), 0.4)
      .addScaledVector(right, 0.15)
      .addScaledVector(up, -0.15);

    shell.position.copy(spawnPos);
    shell.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    this.scene.add(shell);

    // Animate eject velocity trajectory
    const force = 1.5;
    const vel = right.clone().addScaledVector(up, 0.8).normalize().multiplyScalar(force);
    vel.x += (Math.random() - 0.5) * 0.4;
    vel.z += (Math.random() - 0.5) * 0.4;

    const spawnTime = Date.now();
    const shellAnimate = () => {
      const elapsed = (Date.now() - spawnTime) / 1000;
      if (elapsed > 1.5) {
        this.scene.remove(shell);
        shell.geometry.dispose();
        shell.material.dispose();
        return;
      }
      // Apply simple kinematic gravity drop
      shell.position.x += vel.x * 0.016;
      shell.position.y += (vel.y - 9.8 * elapsed) * 0.016;
      shell.position.z += vel.z * 0.016;
      shell.rotation.x += 0.2;
      shell.rotation.y += 0.1;

      requestAnimationFrame(shellAnimate);
    };
    shellAnimate();
  }

  // Trigger reloading sequence
  reload() {
    if (this.activeSlot !== 1) return; // only blasters reload
    if (this.isReloading || this.clipAmmo === this.maxClip || this.reserveAmmo <= 0) return;

    this.isReloading = true;
    const prompt = document.getElementById('reload-prompt');
    prompt.classList.remove('active');

    // Drop gun downwards out of view
    this.currentPos.y = -0.9;
    this.currentRot.z = 1.0; // twist

    // Play pleasant click sounds
    setTimeout(() => {
      audio.playSpawn(); // load clip tick
    }, 600);

    setTimeout(() => {
      const needed = this.maxClip - this.clipAmmo;
      const transferred = Math.min(needed, this.reserveAmmo);
      this.clipAmmo += transferred;
      this.reserveAmmo -= transferred;

      this.isReloading = false;
      this.updateHUD();
    }, this.reloadDuration);
  }

  updateHUD() {
    const names = {
      1: this.currentTeam === 'engineers' ? 'ENG MODULAR-BLASTER' : 'MGR RAIL-BLASTER',
      2: 'FOAM POOL NOODLE',
      3: 'WATER BALLOON'
    };
    document.getElementById('hud-weapon-name').innerText = names[this.activeSlot] || 'BLASTER';

    // Highlight slots
    for (let i = 1; i <= 3; i++) {
      const card = document.getElementById(`weapon-slot-${i}`);
      if (card) {
        if (this.activeSlot === i) {
          card.classList.add('active');
        } else {
          card.classList.remove('active');
        }
      }
    }

    const clipVal = document.getElementById('ammo-clip');
    const reserveVal = document.getElementById('ammo-reserve');
    const ticksContainer = document.getElementById('ammo-dart-ticks');
    const reloadPrompt = document.getElementById('reload-prompt');

    if (this.activeSlot === 1) {
      clipVal.innerText = this.clipAmmo;
      reserveVal.innerText = this.reserveAmmo;
      
      // Highlight reloading prompt if empty
      if (this.clipAmmo === 0 && this.reserveAmmo > 0 && !this.isReloading) {
        reloadPrompt.classList.add('active');
      } else {
        reloadPrompt.classList.remove('active');
      }

      // Populate visual dart tick marks
      ticksContainer.style.display = 'flex';
      ticksContainer.innerHTML = '';
      for (let i = 0; i < this.maxClip; i++) {
        const tick = document.createElement('div');
        tick.classList.add('dart-tick');
        if (i >= this.clipAmmo) {
          tick.classList.add('spent');
        }
        ticksContainer.appendChild(tick);
      }
    } else if (this.activeSlot === 2) {
      clipVal.innerText = '∞';
      reserveVal.innerText = 'MELEE';
      reloadPrompt.classList.remove('active');
      ticksContainer.style.display = 'none';
    } else if (this.activeSlot === 3) {
      clipVal.innerText = this.balloonsRemaining;
      reserveVal.innerText = 'BALLOONS';
      reloadPrompt.classList.remove('active');
      ticksContainer.style.display = 'none';
    }
  }

  // Main tick updates sway, bobbing and recoil returning
  update(dt, isWalking, isSprinting) {
    // 1. Recover recoil (Smoothly lerp back to resting or reloading values)
    if (this.isReloading) {
      const reloadSpeed = 12.0;
      const targetReloadPos = new THREE.Vector3(this.restingPos.x, -0.9, this.restingPos.z);
      this.currentPos.lerp(targetReloadPos, reloadSpeed * dt);
      
      this.currentRot.x += (this.restingRot.x - this.currentRot.x) * reloadSpeed * dt;
      this.currentRot.y += (this.restingRot.y - this.currentRot.y) * reloadSpeed * dt;
      this.currentRot.z += (1.0 - this.currentRot.z) * reloadSpeed * dt;
    } else {
      const recoverySpeed = 11.0;
      this.currentPos.lerp(this.restingPos, recoverySpeed * dt);
      
      // Euler lerp manually to avoid gimbal flip quirks
      this.currentRot.x += (this.restingRot.x - this.currentRot.x) * recoverySpeed * dt;
      this.currentRot.y += (this.restingRot.y - this.currentRot.y) * recoverySpeed * dt;
      this.currentRot.z += (this.restingRot.z - this.currentRot.z) * recoverySpeed * dt;
    }

    // 2. Dissipate mouse aim sway
    const swayDecay = 7.0;
    this.swayX += (0 - this.swayX) * swayDecay * dt;
    this.swayY += (0 - this.swayY) * swayDecay * dt;

    // 3. Add movement walking sway bobbing
    let bobX = 0;
    let bobY = 0;
    if (isWalking && !this.isReloading) {
      const speedFactor = isSprinting ? 2.0 : 1.0;
      const time = Date.now() * 0.009 * speedFactor;
      bobX = Math.sin(time) * 0.024;
      bobY = Math.abs(Math.cos(time)) * 0.022;
    }

    // 3.5. Update stick melee swinging animation (Asymmetric high-impact slash)
    if (this.stickMesh && this.activeSlot === 2) {
      if (this.isSwinging) {
        this.swingProgress += dt * 4.2; // total duration ~ 0.24 seconds
        if (this.swingProgress >= 1.0) {
          this.isSwinging = false;
          this.swingProgress = 0;
          this.stickMesh.position.copy(this.stickRestingPos);
          this.stickMesh.rotation.copy(this.stickRestingRot);
        } else {
          const t = this.swingProgress;
          
          let wave, forward;
          if (t < 0.35) {
            // Fast downward slash (cubic ease-out)
            const p = t / 0.35;
            wave = Math.sin(p * Math.PI * 0.5);
            forward = p;
          } else {
            // Smooth, springy recovery back to resting pose
            const p = (t - 0.35) / 0.65;
            wave = Math.cos(p * Math.PI * 0.5);
            forward = 1.0 - p;
          }

          // Gorgeous, high-impact slashing sweep coordinates (moving top-right to bottom-left)
          this.stickMesh.position.set(
            this.stickRestingPos.x - wave * 0.45 + forward * 0.1,
            this.stickRestingPos.y + wave * 0.25 - forward * 0.45,
            this.stickRestingPos.z - wave * 0.25 + forward * 0.3
          );

          // Kinetic rotation sweep representing the slash tilt & yaw arc
          this.stickMesh.rotation.set(
            this.stickRestingRot.x - wave * 1.2 + forward * 0.5,
            this.stickRestingRot.y + wave * 2.8 - forward * 1.5,
            this.stickRestingRot.z + wave * 1.8
          );
        }
      } else {
        this.stickMesh.position.copy(this.stickRestingPos);
        this.stickMesh.rotation.copy(this.stickRestingRot);
      }
    }

    // Apply combined positions and rotations to the entire weapon group
    this.weaponGroup.position.set(
      this.currentPos.x - this.swayX * 0.6 + bobX,
      this.currentPos.y + this.swayY * 0.6 - bobY,
      this.currentPos.z
    );

    this.weaponGroup.rotation.set(
      this.currentRot.x - this.swayY * 0.4,
      this.currentRot.y - this.swayX * 0.4,
      this.currentRot.z + this.swayX * 0.8
    );
  }
}
