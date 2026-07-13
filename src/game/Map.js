/**
 * Map.js - Dynamic 3D Environment Generation (Three.js)
 * Builds different maps: Snow Arena, Desert Dust II, and Quake Space Arena.
 */

import * as THREE from 'https://esm.sh/three@0.160.0';

export class GameMap {
  constructor(scene) {
    this.scene = scene;
    
    // Root group for all map-specific objects
    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);

    this.obstaclesMeshes = [];
    this.snowParticles = null;
    this.snowGeom = null;
    this.snowCount = 1200;
    this.snowRange = 60;
    this.snowSpeeds = [];

    this.starParticles = null;
    this.starGeom = null;
    this.starCount = 1000;
    
    this.activeMapName = 'snow';

    // Textures cash to avoid leaking memory
    this.textures = {};
  }

  // Parse custom hex colors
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

  // Generate dynamic canvas noise texture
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

  // Generates CS-style wood planks
  generateWoodTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#c25e00';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#9e4600';
    for (let i = 0; i < 256; i += 64) {
      ctx.fillRect(i, 0, 4, 256);
    }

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

  // Generates futuristic space neon grid canvas texture
  generateSpaceGridTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    // Translucent black base
    ctx.fillStyle = '#060214';
    ctx.fillRect(0, 0, 128, 128);

    // Neon grid border line
    ctx.strokeStyle = '#bc00ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, 128, 128);

    // Thin inner cyan lines
    ctx.strokeStyle = '#00f6ff';
    ctx.lineWidth = 1;
    ctx.strokeRect(32, 32, 64, 64);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  // --- REBUILD AND DISPOSAL PIPELINE ---
  disposeGroup(group) {
    if (!group) return;
    group.traverse(child => {
      if (child.isMesh) {
        if (child.geometry) child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach(m => m.dispose());
        } else if (child.material) {
          child.material.dispose();
        }
      }
    });
    this.scene.remove(group);
  }

  rebuildMap(mapName, obstaclesList) {
    this.activeMapName = mapName || 'snow';

    // Dispose old elements
    if (this.mapGroup) {
      this.disposeGroup(this.mapGroup);
    }

    // Allocate new group
    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);

    this.obstaclesMeshes = [];
    this.snowParticles = null;
    this.snowGeom = null;
    this.starParticles = null;
    this.starGeom = null;

    // 1. Build Atmosphere
    this.buildEnvironment(this.activeMapName);

    // 2. Ground
    this.buildGround(this.activeMapName);

    // 3. Obstacles
    if (obstaclesList && obstaclesList.length > 0) {
      this.buildObstacles(obstaclesList, this.activeMapName);
    }

    // 4. Scenery Trees/Cacti/Cores
    this.buildScenery(this.activeMapName);

    // 5. Sky Weather / Starfields
    if (this.activeMapName === 'snow') {
      this.buildSnowStorm();
    } else if (this.activeMapName === 'space') {
      this.buildSpaceSkybox();
    }
  }

  // --- ENVIRONMENT / ATMOSPHERE CREATION ---
  buildEnvironment(mapName) {
    let skyColor, ambientIntensity, sunColor, sunIntensity;

    if (mapName === 'snow') {
      skyColor = 0xb5c4df;
      ambientIntensity = 0.65;
      sunColor = 0xffffff;
      sunIntensity = 0.8;
      
      this.scene.background = new THREE.Color(skyColor);
      this.scene.fog = new THREE.FogExp2(skyColor, 0.028);

    } else if (mapName === 'desert') {
      skyColor = 0xdeb887; // desert sand beige
      ambientIntensity = 0.75;
      sunColor = 0xffeab3; // yellowish strong sunlight
      sunIntensity = 1.0;

      this.scene.background = new THREE.Color(skyColor);
      this.scene.fog = new THREE.FogExp2(skyColor, 0.024);

    } else if (mapName === 'space') {
      skyColor = 0x010006; // black space background
      ambientIntensity = 0.35;
      sunColor = 0xbb80ff; // magenta cosmic rays
      sunIntensity = 0.4;

      this.scene.background = new THREE.Color(skyColor);
      this.scene.fog = null; // pure vacuum has no fog!
    }

    // Add Ambient Light to group
    const ambientLight = new THREE.AmbientLight(skyColor, ambientIntensity);
    this.mapGroup.add(ambientLight);

    // Add Primary Directional Light
    const sunLight = new THREE.DirectionalLight(sunColor, sunIntensity);
    sunLight.position.set(25, 45, -15);
    sunLight.castShadow = true;
    
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 150;
    
    const d = 50;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;

    this.mapGroup.add(sunLight);

    // Space Map specific cosmic spot glows
    if (mapName === 'space') {
      const cosmicSpot = new THREE.PointLight(0x00f0ff, 2.5, 45);
      cosmicSpot.position.set(0, 10, 0);
      this.mapGroup.add(cosmicSpot);

      const cosmicSpot2 = new THREE.PointLight(0xff00d2, 1.8, 40);
      cosmicSpot2.position.set(-20, 8, 20);
      this.mapGroup.add(cosmicSpot2);
    }
  }

  // --- GROUND VISUALS ---
  buildGround(mapName) {
    let size, geometry, material;

    if (mapName === 'snow') {
      size = 62;
      geometry = new THREE.PlaneGeometry(size, size, 24, 24);
      
      const pos = geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const zOffset = Math.sin(vx * 0.15) * Math.cos(vy * 0.15) * 0.15 + Math.sin(vx * 0.05) * 0.12;
        pos.setZ(i, zOffset);
      }
      geometry.computeVertexNormals();

      const snowNoise = this.generateNoiseTexture('#ffffff', '#e2e7f3', 512, 512, 8);
      snowNoise.repeat.set(16, 16);

      material = new THREE.MeshStandardMaterial({
        color: 0xf5f7fb,
        roughness: 0.8,
        bumpMap: snowNoise,
        bumpScale: 0.02,
        flatShading: true
      });

    } else if (mapName === 'desert') {
      size = 72;
      geometry = new THREE.PlaneGeometry(size, size, 32, 32);

      const pos = geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        // Sand dunes wavy bumps
        const zOffset = Math.sin(vx * 0.08) * Math.cos(vy * 0.08) * 0.45 + Math.cos(vx * 0.03) * 0.2;
        pos.setZ(i, zOffset);
      }
      geometry.computeVertexNormals();

      const sandNoise = this.generateNoiseTexture('#dfb07a', '#c3955d', 512, 512, 16);
      sandNoise.repeat.set(12, 12);

      material = new THREE.MeshStandardMaterial({
        color: 0xdeb887,
        roughness: 0.95,
        bumpMap: sandNoise,
        bumpScale: 0.04,
        flatShading: true
      });

    } else if (mapName === 'space') {
      size = 82;
      geometry = new THREE.PlaneGeometry(size, size, 1, 1);
      
      const neonGrid = this.generateSpaceGridTexture();
      neonGrid.repeat.set(24, 24);

      material = new THREE.MeshStandardMaterial({
        color: 0x0b061e,
        roughness: 0.15,
        metalness: 0.9,
        map: neonGrid,
        emissive: 0x1d083c,
        emissiveIntensity: 0.5
      });
    }

    const ground = new THREE.Mesh(geometry, material);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.mapGroup.add(ground);
  }

  // --- COMPONENT PLACEMENT ---
  buildObstacles(obstacles, mapName) {
    const metalNoise = this.generateNoiseTexture('#ffffff', '#dbe2ef', 256, 256, 16);
    metalNoise.repeat.set(4, 4);

    const concreteNoise = this.generateNoiseTexture('#eeeeee', '#cccccc', 256, 256, 32);
    concreteNoise.repeat.set(4, 4);

    const sandstoneNoise = this.generateNoiseTexture('#deb887', '#b8860b', 256, 256, 24);
    sandstoneNoise.repeat.set(4, 4);

    const woodTexture = this.generateWoodTexture();
    const spaceGrid = this.generateSpaceGridTexture();

    obstacles.forEach(obs => {
      const width = obs.max.x - obs.min.x;
      const height = obs.max.y - obs.min.y;
      const depth = obs.max.z - obs.min.z;

      const cx = obs.min.x + width / 2;
      const cy = obs.min.y + height / 2;
      const cz = obs.min.z + depth / 2;

      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      let geometry = new THREE.BoxGeometry(width, height, depth);
      let material;

      if (mapName === 'snow') {
        // Snow Visual Styling
        if (obs.name.includes('Wall')) {
          material = new THREE.MeshStandardMaterial({
            color: 0xdde3ed,
            roughness: 0.85,
            bumpMap: concreteNoise,
            bumpScale: 0.02
          });
        } else if (obs.name.includes('Core') || obs.name.includes('Wing')) {
          material = new THREE.MeshStandardMaterial({
            color: 0x1e272e, // carbon grey
            roughness: 0.45,
            metalness: 0.8,
            bumpMap: metalNoise,
            bumpScale: 0.015
          });
          // Add cyan / orange stripes
          const glowColor = obs.name.includes('Core') ? 0xff4d00 : 0x00a2ff;
          const glowMat = new THREE.MeshBasicMaterial({ color: glowColor });
          const stripeGeom = new THREE.BoxGeometry(width + 0.04, 0.15, depth + 0.04);
          const stripe = new THREE.Mesh(stripeGeom, glowMat);
          stripe.position.y = 0.5;
          group.add(stripe);
        } else {
          // Standard wooden crates
          material = new THREE.MeshStandardMaterial({
            map: woodTexture,
            roughness: 0.85
          });
        }

      } else if (mapName === 'desert') {
        // CS Desert Sandbox Styling
        if (obs.name.includes('Wall') || obs.name.includes('Doors')) {
          material = new THREE.MeshStandardMaterial({
            color: 0xd2b48c, // sandstone tan
            roughness: 0.9,
            bumpMap: sandstoneNoise,
            bumpScale: 0.035
          });
          if (obs.name.includes('Doors')) {
            // Draw central line on double doors
            const doorStripeGeom = new THREE.BoxGeometry(0.1, height, depth + 0.02);
            const doorStripeMat = new THREE.MeshStandardMaterial({ color: 0x3d2314, roughness: 0.9 });
            const stripe = new THREE.Mesh(doorStripeGeom, doorStripeMat);
            group.add(stripe);
          }
        } else {
          // Rusty dust-covered boxes
          material = new THREE.MeshStandardMaterial({
            map: woodTexture,
            color: 0xd4a373, // desert sand tint
            roughness: 0.9
          });
        }

      } else if (mapName === 'space') {
        // Sci-fi floating neon arenas styling
        if (obs.name.includes('Pillar')) {
          geometry = new THREE.CylinderGeometry(width / 2, width / 2, height, 8);
          material = new THREE.MeshStandardMaterial({
            color: 0x0f1123,
            roughness: 0.2,
            metalness: 0.9,
            emissive: 0x00f0ff,
            emissiveIntensity: 0.2
          });
          // Vertical neon bands
          const ribbonG = new THREE.CylinderGeometry(width/2 + 0.02, width/2 + 0.02, 0.15, 8);
          const ribbonM = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
          const ribbon = new THREE.Mesh(ribbonG, ribbonM);
          ribbon.position.y = height/4;
          group.add(ribbon);
          const ribbon2 = ribbon.clone();
          ribbon2.position.y = -height/4;
          group.add(ribbon2);
        } else if (obs.name.includes('Wall')) {
          // Arena boundaries are glowing energy translucent forcefields
          material = new THREE.MeshStandardMaterial({
            color: 0x5c00ff,
            transparent: true,
            opacity: 0.25,
            roughness: 0.1,
            metalness: 0.8,
            map: spaceGrid,
            emissive: 0x3c00a6,
            emissiveIntensity: 0.8
          });
        } else {
          // Floating metal platform decks
          material = new THREE.MeshStandardMaterial({
            color: 0x141829,
            roughness: 0.3,
            metalness: 0.8,
            bumpMap: metalNoise,
            bumpScale: 0.01
          });
          // Neon trim underneath
          const trimG = new THREE.BoxGeometry(width + 0.05, 0.2, depth + 0.05);
          const trimM = new THREE.MeshBasicMaterial({ color: 0xff00b7 });
          const trim = new THREE.Mesh(trimG, trimM);
          trim.position.y = -height/2 + 0.1;
          group.add(trim);
        }
      }

      const mainMesh = new THREE.Mesh(geometry, material);
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      group.add(mainMesh);

      // Add a snow cap for snow items
      if (mapName === 'snow' && obs.name.includes('Wall')) {
        const capGeom = new THREE.BoxGeometry(width + 0.04, 0.2, depth + 0.04);
        const capMat = new THREE.MeshStandardMaterial({ color: 0xfbffff, roughness: 0.8 });
        const cap = new THREE.Mesh(capGeom, capMat);
        cap.position.y = height / 2 + 0.1;
        group.add(cap);
      }

      this.mapGroup.add(group);
      this.obstaclesMeshes.push(group);
    });
  }

  // --- SCENERY ---
  buildScenery(mapName) {
    if (mapName === 'snow') {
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

    } else if (mapName === 'desert') {
      const cactusPositions = [
        { x: -30, z: -30 }, { x: -32, z: -26 },
        { x: 30, z: -30 }, { x: 28, z: -32 },
        { x: -30, z: 30 }, { x: -27, z: 31 },
        { x: 30, z: 30 }, { x: 31, z: 27 },
        { x: -33, z: 0 }, { x: 33, z: 0 }
      ];
      cactusPositions.forEach(pos => {
        this.spawnLowPolyCactus(pos.x, pos.z);
      });

    } else if (mapName === 'space') {
      const pylonPositions = [
        { x: -35, z: -35, color: 0x00f0ff },
        { x: 35, z: -35, color: 0xff00d2 },
        { x: -35, z: 35, color: 0xff00d2 },
        { x: 35, z: 35, color: 0x00f0ff }
      ];
      pylonPositions.forEach(pos => {
        this.spawnSpaceCorePylon(pos.x, pos.z, pos.color);
      });
    }
  }

  spawnLowPolyTree(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // Trunk
    const trunkHeight = 1.4 + Math.random() * 0.7;
    const trunkGeom = new THREE.CylinderGeometry(0.18, 0.28, trunkHeight, 5);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
    const trunk = new THREE.Mesh(trunkGeom, trunkMat);
    trunk.position.y = trunkHeight / 2;
    trunk.castShadow = true;
    group.add(trunk);

    // Pine Foliage cones
    const levels = 3;
    let baseWidth = 1.8;
    let foliageHeight = 1.5;
    let startY = trunkHeight - 0.2;

    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x145a32,
      roughness: 0.9,
      flatShading: true
    });

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xfbffff,
      roughness: 0.85
    });

    for (let i = 0; i < levels; i++) {
      const leafGeom = new THREE.ConeGeometry(baseWidth, foliageHeight, 5);
      const leaf = new THREE.Mesh(leafGeom, leafMat);
      leaf.position.y = startY + foliageHeight / 2;
      leaf.castShadow = true;
      group.add(leaf);

      // Snow Cap
      const capGeom = new THREE.ConeGeometry(baseWidth * 0.75, foliageHeight * 0.75, 5);
      const cap = new THREE.Mesh(capGeom, snowMat);
      cap.position.y = leaf.position.y + 0.12;
      cap.scale.set(1.02, 1.02, 1.02);
      cap.castShadow = true;
      group.add(cap);

      baseWidth *= 0.7;
      foliageHeight *= 0.8;
      startY += foliageHeight * 0.85;
    }

    group.rotation.y = Math.random() * Math.PI;
    const scale = 0.85 + Math.random() * 0.3;
    group.scale.set(scale, scale, scale);

    this.mapGroup.add(group);
  }

  spawnLowPolyCactus(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const mainHeight = 2.0 + Math.random() * 1.5;
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.9, flatShading: true });

    // Main stem
    const stemGeom = new THREE.CylinderGeometry(0.25, 0.32, mainHeight, 6);
    const stem = new THREE.Mesh(stemGeom, cactusMat);
    stem.position.y = mainHeight / 2;
    stem.castShadow = true;
    group.add(stem);

    // Cactus arms (L and R)
    if (mainHeight > 2.5) {
      // Right Arm
      const rArmGroup = new THREE.Group();
      rArmGroup.position.set(0.3, mainHeight * 0.5, 0);
      
      const armHoriz = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.6, 5), cactusMat);
      armHoriz.rotation.z = Math.PI / 2;
      armHoriz.position.x = 0.2;
      rArmGroup.add(armHoriz);

      const armVertHeight = 0.8 + Math.random() * 0.5;
      const armVert = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, armVertHeight, 5), cactusMat);
      armVert.position.set(0.45, armVertHeight / 2, 0);
      rArmGroup.add(armVert);

      group.add(rArmGroup);

      // Left Arm
      const lArmGroup = new THREE.Group();
      lArmGroup.position.set(-0.3, mainHeight * 0.65, 0);

      const lArmHoriz = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.5, 5), cactusMat);
      lArmHoriz.rotation.z = -Math.PI / 2;
      lArmHoriz.position.x = -0.15;
      lArmGroup.add(lArmHoriz);

      const lArmVertHeight = 0.6 + Math.random() * 0.4;
      const lArmVert = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, lArmVertHeight, 5), cactusMat);
      lArmVert.position.set(-0.35, lArmVertHeight / 2, 0);
      lArmGroup.add(lArmVert);

      group.add(lArmGroup);
    }

    group.rotation.y = Math.random() * Math.PI;
    this.mapGroup.add(group);
  }

  spawnSpaceCorePylon(x, z, colorHex) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // Glowing metal base pylon
    const baseG = new THREE.CylinderGeometry(0.4, 0.8, 2.5, 6);
    const baseM = new THREE.MeshStandardMaterial({ color: 0x1c1d2e, roughness: 0.3, metalness: 0.8 });
    const base = new THREE.Mesh(baseG, baseM);
    base.position.y = 1.25;
    group.add(base);

    // Floating crystal core on top!
    const crystalG = new THREE.OctahedronGeometry(0.6);
    const crystalM = new THREE.MeshBasicMaterial({ color: colorHex });
    const crystal = new THREE.Mesh(crystalG, crystalM);
    crystal.position.y = 3.6;
    group.add(crystal);

    // Light flare
    const light = new THREE.PointLight(colorHex, 1.8, 15);
    light.position.y = 3.6;
    group.add(light);

    // Keep reference to animate crystal later
    group.userData = { crystal: crystal, baseTime: Math.random() * 100 };

    this.mapGroup.add(group);
  }

  // --- WEATHER EFFECTS ---
  buildSnowStorm() {
    this.snowGeom = new THREE.BufferGeometry();
    const positions = new Float32Array(this.snowCount * 3);
    const speeds = [];

    for (let i = 0; i < this.snowCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * this.snowRange;
      positions[i * 3 + 1] = Math.random() * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * this.snowRange;

      speeds.push({
        y: 0.8 + Math.random() * 1.2,
        x: (Math.random() - 0.5) * 0.4,
        z: (Math.random() - 0.5) * 0.4
      });
    }

    this.snowGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.snowSpeeds = speeds;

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
      size: 0.22,
      map: texture,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    });

    this.snowParticles = new THREE.Points(this.snowGeom, snowMaterial);
    this.mapGroup.add(this.snowParticles);
  }

  buildSpaceSkybox() {
    this.starGeom = new THREE.BufferGeometry();
    const positions = new Float32Array(this.starCount * 3);

    for (let i = 0; i < this.starCount; i++) {
      // Distribute stars on a wide shell sphere
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0);
      const r = 140 + Math.random() * 40; // distance range

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.sin(phi) * Math.sin(theta)) + 5; // keep them in top sky dome
      positions[i * 3 + 2] = r * Math.cos(phi);
    }

    this.starGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const starMaterial = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.45,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending
    });

    this.starParticles = new THREE.Points(this.starGeom, starMaterial);
    this.mapGroup.add(this.starParticles);
  }

  // --- GAME ANIMATION LOOPS ---
  update(dt) {
    // 1. Snow Weather Animation
    if (this.activeMapName === 'snow' && this.snowParticles) {
      const positions = this.snowGeom.attributes.position.array;
      const count = this.snowCount;

      for (let i = 0; i < count; i++) {
        const speed = this.snowSpeeds[i];
        const idx = i * 3;

        positions[idx + 1] -= speed.y * dt;
        positions[idx] += speed.x * dt;
        positions[idx + 2] += speed.z * dt;

        if (positions[idx + 1] < 0) {
          positions[idx + 1] = 20;
          positions[idx] = (Math.random() - 0.5) * this.snowRange;
          positions[idx + 2] = (Math.random() - 0.5) * this.snowRange;
        }
      }
      this.snowGeom.attributes.position.needsUpdate = true;
    }

    // 2. Twinkle Stars / Levitate Crystals
    if (this.activeMapName === 'space' && this.mapGroup) {
      this.mapGroup.traverse(child => {
        if (child.userData && child.userData.crystal) {
          const crystal = child.userData.crystal;
          child.userData.baseTime += dt;
          const time = child.userData.baseTime;

          // Levitate float
          crystal.position.y = 3.6 + Math.sin(time * 2.0) * 0.15;
          // Spin
          crystal.rotation.y += dt * 0.8;
          crystal.rotation.x += dt * 0.4;
        }
      });
    }
  }
}
