/**
 * Map.js - 3D Snowy Arena Generation (Three.js)
 * Builds snow-covered ground, obstacles, stylized pine trees, and a falling snow particle system.
 */

import * as THREE from 'https://esm.sh/three@0.160.0';

export class GameMap {
  constructor(scene) {
    this.scene = scene;
    this.obstaclesMeshes = [];
    this.snowParticles = null;
    this.snowGeom = null;
    this.snowCount = 1500;
    this.snowRange = 60; // size of the snow boundary

    this.init();
  }

  generateNoiseTexture(color1Str, color2Str, width = 256, height = 256, noiseAmt = 12) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    
    ctx.fillStyle = color1Str;
    ctx.fillRect(0, 0, width, height);

    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    let r2 = 255, g2 = 255, b2 = 255;
    if (color2Str) {
      const parsed = this.parseHexColor(color2Str);
      if (parsed) {
        r2 = parsed.r;
        g2 = parsed.g;
        b2 = parsed.b;
      }
    }

    for (let i = 0; i < data.length; i += 4) {
      const rand = Math.random();
      const n = (rand - 0.5) * noiseAmt;
      
      if (color2Str && rand > 0.8) {
        data[i] = Math.min(255, Math.max(0, r2 + n));
        data[i+1] = Math.min(255, Math.max(0, g2 + n));
        data[i+2] = Math.min(255, Math.max(0, b2 + n));
      } else {
        data[i] = Math.min(255, Math.max(0, data[i] + n));
        data[i+1] = Math.min(255, Math.max(0, data[i+1] + n));
        data[i+2] = Math.min(255, Math.max(0, data[i+2] + n));
      }
    }
    ctx.putImageData(imgData, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  parseHexColor(colorVal) {
    if (typeof colorVal === 'number') {
      return {
        r: (colorVal >> 16) & 255,
        g: (colorVal >> 8) & 255,
        b: colorVal & 255
      };
    }
    let hex = colorVal.toString();
    if (hex.startsWith('#')) hex = hex.slice(1);
    if (hex.length === 3) hex = hex.split('').map(x => x + x).join('');
    if (hex.length === 6) {
      const num = parseInt(hex, 16);
      return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255
      };
    }
    return null;
  }

  generateWoodTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // Fill base warm orange-brown wood
    ctx.fillStyle = '#c25e00';
    ctx.fillRect(0, 0, 256, 256);

    // Draw vertical planks dividers
    ctx.fillStyle = '#9e4600';
    for (let i = 0; i < 256; i += 64) {
      ctx.fillRect(i, 0, 4, 256);
    }

    // Add wood grain noise
    const imgData = ctx.getImageData(0, 0, 256, 256);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % 256;
      const y = Math.floor((i / 4) / 256);
      
      const grain = Math.sin(x * 0.1 + Math.cos(y * 0.2) * 5) * 12 + (Math.random() - 0.5) * 6;
      data[i] = Math.min(255, Math.max(0, data[i] + grain));
      data[i+1] = Math.min(255, Math.max(0, data[i+1] + grain * 0.7));
      data[i+2] = Math.min(255, Math.max(0, data[i+2] + grain * 0.4));
    }
    ctx.putImageData(imgData, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  init() {
    this.createEnvironment();
    this.createGround();
    this.createObstacles();
    this.createScenery();
    this.createSnowStorm();
  }

  // Set scene-wide fog and background colors for a premium winter feel
  createEnvironment() {
    const skyColor = 0xb5c4df; // Elegant winter sky blue-grey
    this.scene.background = new THREE.Color(skyColor);
    
    // Smooth Exp2 fog creates depth and weather haze
    this.scene.fog = new THREE.FogExp2(skyColor, 0.028);

    // Ambient light - soft cool blue
    const ambientLight = new THREE.AmbientLight(0xd9e3f0, 0.6);
    this.scene.add(ambientLight);

    // Directional light - warm sun ray casting shadows
    const sunLight = new THREE.DirectionalLight(0xffffff, 0.8);
    sunLight.position.set(30, 40, -10);
    sunLight.castShadow = true;
    
    // Shadow properties
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 150;
    
    const d = 40;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;

    this.scene.add(sunLight);
  }

  // Create snowy ground with simple bumpiness
  createGround() {
    const size = 62;
    const geometry = new THREE.PlaneGeometry(size, size, 32, 32);
    
    // Add displacement-like bumpiness to ground vertex coordinates
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      // Generate some nice snow dunes using sine waves
      const zOffset = Math.sin(vx * 0.15) * Math.cos(vy * 0.15) * 0.15 + Math.sin(vx * 0.05) * 0.12;
      pos.setZ(i, zOffset);
    }
    geometry.computeVertexNormals();

    // Semi-gloss white snow material with micro-bump noise
    const snowNoise = this.generateNoiseTexture('#ffffff', '#e2e7f3', 512, 512, 8);
    snowNoise.repeat.set(16, 16);

    const material = new THREE.MeshStandardMaterial({
      color: 0xf5f7fb,
      roughness: 0.75,
      metalness: 0.05,
      bumpMap: snowNoise,
      bumpScale: 0.025,
      flatShading: true // Gives a lovely low-poly winter landscape look
    });

    const ground = new THREE.Mesh(geometry, material);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  // Create stylized obstacle meshes that correspond exactly to server's bounding boxes
  createObstacles() {
    // List of obstacles matching server structure
    const obstacleSpecs = [
      // Symmetrical central server core / room
      { min: { x: -3, y: 0, z: -3 }, max: { x: 3, y: 6, z: 3 }, type: 'core' },
      { min: { x: -10, y: 0, z: -2 }, max: { x: -5, y: 4, z: 2 }, type: 'server' },
      { min: { x: 5, y: 0, z: -2 }, max: { x: 10, y: 4, z: 2 }, type: 'server' },

      // Stacks / filing cabinets
      { min: { x: -16, y: 0, z: -16 }, max: { x: -12, y: 3, z: -12 }, type: 'cabinet' },
      { min: { x: 12, y: 0, z: -16 }, max: { x: 16, y: 3, z: -12 }, type: 'board' },
      { min: { x: -16, y: 0, z: 12 }, max: { x: -12, y: 3, z: 16 }, type: 'server' },
      { min: { x: 12, y: 0, z: 12 }, max: { x: 16, y: 3, z: 16 }, type: 'hardware' },

      // Midfield defensive walls
      { min: { x: -4, y: 0, z: -14 }, max: { x: 4, y: 2.5, z: -12.5 }, type: 'barrier' },
      { min: { x: -4, y: 0, z: 12.5 }, max: { x: 4, y: 2.5, z: 14 }, type: 'barrier' },

      // Flank pillars
      { min: { x: -22, y: 0, z: -4 }, max: { x: -19, y: 5, z: 4 }, type: 'pillar' },
      { min: { x: 19, y: 0, z: -4 }, max: { x: 22, y: 5, z: 4 }, type: 'pillar' },

      // Boundary walls
      { min: { x: -31, y: 0, z: 30 }, max: { x: 31, y: 10, z: 31 }, type: 'wall' },
      { min: { x: -31, y: 0, z: -31 }, max: { x: 31, y: 10, z: -30 }, type: 'wall' },
      { min: { x: -31, y: 0, z: -31 }, max: { x: -30, y: 10, z: 31 }, type: 'wall' },
      { min: { x: 30, y: 0, z: -31 }, max: { x: 31, y: 10, z: 31 }, type: 'wall' }
    ];

    const metalNoise = this.generateNoiseTexture('#ffffff', '#dbe2ef', 256, 256, 16);
    metalNoise.repeat.set(4, 4);

    const concreteNoise = this.generateNoiseTexture('#eeeeee', '#cccccc', 256, 256, 32);
    concreteNoise.repeat.set(4, 4);

    const snowNoise = this.generateNoiseTexture('#ffffff', '#e2e7f3', 256, 256, 8);
    snowNoise.repeat.set(4, 4);

    const woodTexture = this.generateWoodTexture();

    obstacleSpecs.forEach(spec => {
      // Calculate sizes and centers based on bounding box specs
      const width = spec.max.x - spec.min.x;
      const height = spec.max.y - spec.min.y;
      const depth = spec.max.z - spec.min.z;

      const cx = spec.min.x + width / 2;
      const cy = spec.min.y + height / 2;
      const cz = spec.min.z + depth / 2;

      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      // 1. Create main body obstacle geometry
      const bodyGeom = new THREE.BoxGeometry(width, height, depth);
      let bodyMat;

      // Select colors & styles based on obstacle type with premium texturing
      switch (spec.type) {
        case 'core':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x1f263d, 
            roughness: 0.4, 
            metalness: 0.7,
            bumpMap: metalNoise,
            bumpScale: 0.015
          });
          break;
        case 'server':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x2e354f, 
            roughness: 0.6,
            metalness: 0.3,
            bumpMap: metalNoise,
            bumpScale: 0.02
          });
          break;
        case 'cabinet':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x3d445c, 
            roughness: 0.8,
            bumpMap: metalNoise,
            bumpScale: 0.025
          });
          break;
        case 'board':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x4e5772, 
            roughness: 0.7,
            bumpMap: metalNoise,
            bumpScale: 0.02
          });
          break;
        case 'hardware':
          bodyMat = new THREE.MeshStandardMaterial({ 
            map: woodTexture,
            roughness: 0.85,
            bumpMap: woodTexture,
            bumpScale: 0.03
          });
          break;
        case 'barrier':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x5a637a, 
            roughness: 0.85,
            bumpMap: concreteNoise,
            bumpScale: 0.04
          });
          break;
        case 'pillar':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x212738, 
            roughness: 0.75,
            bumpMap: concreteNoise,
            bumpScale: 0.035
          });
          break;
        case 'wall':
          bodyMat = new THREE.MeshStandardMaterial({ 
            color: 0x373e51, 
            roughness: 0.9,
            bumpMap: concreteNoise,
            bumpScale: 0.045
          });
          break;
        default:
          bodyMat = new THREE.MeshStandardMaterial({ color: 0x555555 });
      }

      const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      group.add(bodyMesh);

      // 2. Add Snow Caps! (A thin white box sitting on top of the obstacles with snow micro-texture)
      const capHeight = 0.12;
      const capGeom = new THREE.BoxGeometry(width + 0.05, capHeight, depth + 0.05);
      const capMat = new THREE.MeshStandardMaterial({
        color: 0xfbfffc,
        roughness: 0.8,
        metalness: 0.0,
        bumpMap: snowNoise,
        bumpScale: 0.03,
        flatShading: true
      });
      const capMesh = new THREE.Mesh(capGeom, capMat);
      capMesh.position.y = height / 2 + capHeight / 2 - 0.02;
      capMesh.receiveShadow = true;
      capMesh.castShadow = true;
      group.add(capMesh);

      // 3. For 'core' or 'servers', add custom sci-fi glowing indicators! (Very high-end look)
      if (spec.type === 'core' || spec.type === 'server') {
        const glowColor = spec.type === 'core' ? 0xff4d00 : 0x00a2ff;
        const glowMat = new THREE.MeshBasicMaterial({ color: glowColor });
        const stripGeom = new THREE.BoxGeometry(width + 0.06, 0.15, 0.15);
        const strip1 = new THREE.Mesh(stripGeom, glowMat);
        strip1.position.y = spec.type === 'core' ? 1.5 : 0.5;
        group.add(strip1);

        const strip2 = strip1.clone();
        strip2.position.y = spec.type === 'core' ? -1.5 : -0.5;
        group.add(strip2);
      }

      this.scene.add(group);
      this.obstaclesMeshes.push(group);
    });
  }

  // Populate map edges and free spaces with beautiful low-poly pine trees
  createScenery() {
    const treePositions = [
      { x: -25, z: -25 }, { x: -22, z: -27 }, { x: -27, z: -22 },
      { x: 25, z: -25 }, { x: 22, z: -27 }, { x: 27, z: -22 },
      { x: -25, z: 25 }, { x: -22, z: 27 }, { x: -27, z: 22 },
      { x: 25, z: 25 }, { x: 22, z: 27 }, { x: 27, z: 22 },
      { x: -26, z: -5 }, { x: -25, z: 5 },
      { x: 26, z: -5 }, { x: 25, z: 5 }
    ];

    treePositions.forEach(pos => {
      this.spawnLowPolyTree(pos.x, pos.z);
    });
  }

  // Builds a lovely 3D pine tree out of wooden trunk and layered green cones capped in snow
  spawnLowPolyTree(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // Trunk (wood cylinder)
    const trunkHeight = 1.5 + Math.random() * 0.8;
    const trunkGeom = new THREE.CylinderGeometry(0.2, 0.3, trunkHeight, 5);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
    const trunk = new THREE.Mesh(trunkGeom, trunkMat);
    trunk.position.y = trunkHeight / 2;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    // Pine Foliage - 3 stacked cones
    const levels = 3;
    let baseWidth = 2.0;
    let foliageHeight = 1.6;
    let startY = trunkHeight - 0.2;

    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x145a32, // pine green
      roughness: 0.9,
      flatShading: true
    });

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xfbffff, // Snow cap
      roughness: 0.85
    });

    for (let i = 0; i < levels; i++) {
      const leafGeom = new THREE.ConeGeometry(baseWidth, foliageHeight, 5);
      const leaf = new THREE.Mesh(leafGeom, leafMat);
      leaf.position.y = startY + foliageHeight / 2;
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      group.add(leaf);

      // Add a snow cap onto each level cone!
      const capGeom = new THREE.ConeGeometry(baseWidth * 0.7, foliageHeight * 0.7, 5);
      const cap = new THREE.Mesh(capGeom, snowMat);
      // Slightly lift the cap mesh so it sits on top of the foliage cone
      cap.position.y = leaf.position.y + 0.15;
      cap.scale.set(1.02, 1.02, 1.02);
      cap.castShadow = true;
      cap.receiveShadow = true;
      group.add(cap);

      // Scale values for next level up
      baseWidth *= 0.7;
      foliageHeight *= 0.8;
      startY += foliageHeight * 0.85;
    }

    // Slightly randomize rotation
    group.rotation.y = Math.random() * Math.PI;
    
    // Slight random scale
    const scale = 0.85 + Math.random() * 0.3;
    group.scale.set(scale, scale, scale);

    this.scene.add(group);
  }

  // Creates the premium swirling snow weather particle effect
  createSnowStorm() {
    this.snowGeom = new THREE.BufferGeometry();
    const positions = new Float32Array(this.snowCount * 3);
    const speeds = [];

    for (let i = 0; i < this.snowCount; i++) {
      // Random coordinates inside map cube boundaries
      positions[i * 3] = (Math.random() - 0.5) * this.snowRange;
      positions[i * 3 + 1] = Math.random() * 20; // 0 to 20 height
      positions[i * 3 + 2] = (Math.random() - 0.5) * this.snowRange;

      speeds.push({
        y: 0.8 + Math.random() * 1.2, // fall speed
        x: (Math.random() - 0.5) * 0.4, // sway speed
        z: (Math.random() - 0.5) * 0.4
      });
    }

    this.snowGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.snowSpeeds = speeds;

    // Use a soft white circular point for the snowflake
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 16);
    
    const texture = new THREE.CanvasTexture(canvas);

    const snowMaterial = new THREE.PointsMaterial({
      size: 0.18,
      map: texture,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    });

    this.snowParticles = new THREE.Points(this.snowGeom, snowMaterial);
    this.scene.add(this.snowParticles);
  }

  // Animation updates for blowing snow
  update(dt) {
    if (!this.snowParticles) return;

    const positions = this.snowGeom.attributes.position.array;
    const count = this.snowCount;

    for (let i = 0; i < count; i++) {
      const speed = this.snowSpeeds[i];
      const idx = i * 3;

      // Vertical drift
      positions[idx + 1] -= speed.y * dt;

      // Horizontal sway
      positions[idx] += speed.x * dt;
      positions[idx + 2] += speed.z * dt;

      // Wrap around when reaching floor
      if (positions[idx + 1] < 0) {
        positions[idx + 1] = 20; // reset to top height
        positions[idx] = (Math.random() - 0.5) * this.snowRange;
        positions[idx + 2] = (Math.random() - 0.5) * this.snowRange;
      }
    }

    this.snowGeom.attributes.position.needsUpdate = true;
  }
}
