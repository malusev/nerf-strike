/**
 * server.js - Authoritative Multiplayer Game Server (Updated with Melee, Water Balloons, Ammo Pickups & Solid Walls)
 * Hosts Express file server, Socket.io WebSockets, and runs the physics & round loop.
 */

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;

// Serve static files from the root directory
app.use(express.static(__dirname));

// Fallback to serving index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// --- GAME CONFIGURATION ---
const DART_DAMAGE = 20; // 5 hits to eliminate

const MAPS = {
  snow: {
    size: 60,
    gravity: 7.0,
    balloonGravity: 11.0,
    statusMessage: 'SNOW ARENA',
    obstacles: [
      // Outer Boundaries
      { name: 'South Wall', min: { x: -31, y: 0, z: 30 }, max: { x: 31, y: 10, z: 31 } },
      { name: 'North Wall', min: { x: -31, y: 0, z: -31 }, max: { x: 31, y: 10, z: -30 } },
      { name: 'West Wall',  min: { x: -31, y: 0, z: -31 }, max: { x: -30, y: 10, z: 31 } },
      { name: 'East Wall',  min: { x: 30, y: 0, z: -31 }, max: { x: 31, y: 10, z: 31 } },

      // Center Server Room Arch (Tall Obstacle)
      { name: 'Center Core', min: { x: -3, y: 0, z: -3 }, max: { x: 3, y: 6, z: 3 } },
      { name: 'Center Left Wing', min: { x: -10, y: 0, z: -2 }, max: { x: -5, y: 4, z: 2 } },
      { name: 'Center Right Wing', min: { x: 5, y: 0, z: -2 }, max: { x: 10, y: 4, z: 2 } },

      // Scattered Blocks / Cover points (Engineers Hardware vs Managers Desks)
      { name: 'Crate NW', min: { x: -16, y: 0, z: -16 }, max: { x: -12, y: 3, z: -12 } }, // Filing Cabinet stack
      { name: 'Crate NE', min: { x: 12, y: 0, z: -16 }, max: { x: 16, y: 3, z: -12 } },  // Whiteboard stand
      { name: 'Crate SW', min: { x: -16, y: 0, z: 12 }, max: { x: -12, y: 3, z: 16 } },  // Server rack stack
      { name: 'Crate SE', min: { x: 12, y: 0, z: 12 }, max: { x: 16, y: 3, z: 16 } },   // Hardware storage box

      // Midfield defensive walls
      { name: 'Shield North', min: { x: -4, y: 0, z: -14 }, max: { x: 4, y: 2.5, z: -12.5 } },
      { name: 'Shield South', min: { x: -4, y: 0, z: 12.5 }, max: { x: 4, y: 2.5, z: 14 } },
      
      // Left and Right flank barriers
      { name: 'Pillar Left', min: { x: -22, y: 0, z: -4 }, max: { x: -19, y: 5, z: 4 } },
      { name: 'Pillar Right', min: { x: 19, y: 0, z: -4 }, max: { x: 22, y: 5, z: 4 } }
    ],
    ammoPacks: [
      { id: 'pack1', x: -18, y: 0.5, z: 0, active: true, respawnTimer: 0 },
      { id: 'pack2', x: 18, y: 0.5, z: 0, active: true, respawnTimer: 0 },
      { id: 'pack3', x: 0, y: 0.5, z: -18, active: true, respawnTimer: 0 },
      { id: 'pack4', x: 0, y: 0.5, z: 18, active: true, respawnTimer: 0 }
    ]
  },
  desert: {
    size: 70,
    gravity: 9.8,
    balloonGravity: 14.0,
    statusMessage: 'DESERT OUTPOST',
    obstacles: [
      // Outer Boundaries (Size 70 -> -35 to 35)
      { name: 'South Wall', min: { x: -36, y: 0, z: 35 }, max: { x: 36, y: 12, z: 36 } },
      { name: 'North Wall', min: { x: -36, y: 0, z: -36 }, max: { x: 36, y: 12, z: -35 } },
      { name: 'West Wall',  min: { x: -36, y: 0, z: -36 }, max: { x: -35, y: 12, z: 36 } },
      { name: 'East Wall',  min: { x: 35, y: 0, z: -36 }, max: { x: 36, y: 12, z: 36 } },

      // Mid Double Doors
      { name: 'Double Doors', min: { x: -2, y: 0, z: -10 }, max: { x: 2, y: 5, z: -8 } },
      
      // B-Site Crate Stack
      { name: 'B Stack', min: { x: -18, y: 0, z: -18 }, max: { x: -12, y: 4, z: -12 } },
      { name: 'B Cover', min: { x: -22, y: 0, z: -14 }, max: { x: -19, y: 2, z: -11 } },

      // A-Site platform / ramp
      { name: 'A Platform', min: { x: 15, y: 0, z: 15 }, max: { x: 25, y: 2, z: 25 } },
      { name: 'A Crate 1', min: { x: 17, y: 2, z: 17 }, max: { x: 20, y: 4.5, z: 20 } },
      { name: 'A Crate 2', min: { x: 21, y: 2, z: 21 }, max: { x: 24, y: 5, z: 24 } },

      // Long A wall and mid walls
      { name: 'Long Wall', min: { x: 10, y: 0, z: -15 }, max: { x: 12, y: 5, z: 5 } },
      { name: 'Mid Wall Left', min: { x: -25, y: 0, z: 2 }, max: { x: -12, y: 4, z: 4 } },
      { name: 'Mid Wall Right', min: { x: 12, y: 0, z: -4 }, max: { x: 25, y: 4, z: -2 } },

      // Scattered crate covers
      { name: 'Crate Mid', min: { x: 5, y: 0, z: 12 }, max: { x: 8, y: 3, z: 15 } },
      { name: 'Crate Tunnel', min: { x: -5, y: 0, z: 18 }, max: { x: -2, y: 3, z: 21 } },
      { name: 'Crate Long', min: { x: 18, y: 0, z: -18 }, max: { x: 22, y: 3, z: -14 } },

      // --- VERTICALITY ADDITIONS ---
      // Elevated Sniper Walkway (North Deck)
      { name: 'North Bridge Walkway', min: { x: -20, y: 4, z: -25 }, max: { x: 20, y: 4.6, z: -21 } },
      { name: 'Support Column Left', min: { x: -18, y: 0, z: -24 }, max: { x: -16, y: 4, z: -22 } },
      { name: 'Support Column Right', min: { x: 16, y: 0, z: -24 }, max: { x: 18, y: 4, z: -22 } },
      
      // Step crates to climb the North Bridge Walkway (Left)
      { name: 'North Bridge Steps L1', min: { x: -24, y: 0, z: -24 }, max: { x: -21, y: 1.5, z: -22 } },
      { name: 'North Bridge Steps L2', min: { x: -21, y: 0, z: -24 }, max: { x: -19, y: 3.0, z: -22 } },
      
      // Step crates to climb the North Bridge Walkway (Right)
      { name: 'North Bridge Steps R1', min: { x: 21, y: 0, z: -24 }, max: { x: 24, y: 1.5, z: -22 } },
      { name: 'North Bridge Steps R2', min: { x: 19, y: 0, z: -24 }, max: { x: 21, y: 3.0, z: -22 } },

      // Center Lookout Sniper Tower
      { name: 'Center Tower Base', min: { x: -3, y: 0, z: 5 }, max: { x: 3, y: 5, z: 11 } },
      { name: 'Center Tower Deck', min: { x: -4, y: 5, z: 4 }, max: { x: 4, y: 5.6, z: 12 } },
      
      // Climbing crates on back of Lookout Tower
      { name: 'Tower Climbing Box 1', min: { x: -2, y: 0, z: 12 }, max: { x: 2, y: 1.8, z: 15 } },
      { name: 'Tower Climbing Box 2', min: { x: -2, y: 0, z: 15 }, max: { x: 2, y: 3.6, z: 18 } }
    ],
    ammoPacks: [
      { id: 'pack1', x: -22, y: 0.5, z: -12, active: true, respawnTimer: 0 }, // B site
      { id: 'pack2', x: 20, y: 2.5, z: 20, active: true, respawnTimer: 0 },  // A site platform
      { id: 'pack3', x: 0, y: 0.5, z: -4, active: true, respawnTimer: 0 },    // Mid doors
      { id: 'pack4', x: 16, y: 0.5, z: -16, active: true, respawnTimer: 0 },  // Long A
      { id: 'pack5', x: 0, y: 5.6, z: -23, active: true, respawnTimer: 0 },   // Elevated North Bridge Center
      { id: 'pack6', x: 0, y: 6.6, z: 8, active: true, respawnTimer: 0 }      // Elevated Tower Top Center
    ]
  },
  space: {
    size: 80,
    gravity: 3.5,
    balloonGravity: 5.5,
    statusMessage: 'SPACE ARENA',
    obstacles: [
      // Outer Boundaries (Size 80 -> -40 to 40)
      { name: 'South Wall', min: { x: -41, y: 0, z: 40 }, max: { x: 41, y: 15, z: 41 } },
      { name: 'North Wall', min: { x: -41, y: 0, z: -41 }, max: { x: 41, y: 15, z: -40 } },
      { name: 'West Wall',  min: { x: -41, y: 0, z: -41 }, max: { x: -40, y: 15, z: 41 } },
      { name: 'East Wall',  min: { x: 40, y: 0, z: -41 }, max: { x: 41, y: 15, z: 41 } },

      // High Center Floating Station
      { name: 'Center Floating Station', min: { x: -6, y: 3.5, z: -6 }, max: { x: 6, y: 4.5, z: 6 } },
      { name: 'Center Column', min: { x: -2, y: 0, z: -2 }, max: { x: 2, y: 3.5, z: 2 } },

      // Left and Right floating decks
      { name: 'Left Deck', min: { x: -22, y: 2.5, z: -8 }, max: { x: -14, y: 3.5, z: 8 } },
      { name: 'Right Deck', min: { x: 14, y: 2.5, z: -8 }, max: { x: 22, y: 3.5, z: 8 } },

      // Floating Barriers NW/SE
      { name: 'NW Floating Box', min: { x: -18, y: 1.5, z: -18 }, max: { x: -14, y: 4, z: -14 } },
      { name: 'SE Floating Box', min: { x: 14, y: 1.5, z: 18 }, max: { x: 18, y: 4, z: 14 } },

      // Neon columns
      { name: 'Pillar SW', min: { x: -28, y: 0, z: -28 }, max: { x: -25, y: 8, z: -25 } },
      { name: 'Pillar NE', min: { x: 25, y: 0, z: -28 }, max: { x: 28, y: 8, z: -25 } },
      { name: 'Pillar NW', min: { x: -28, y: 0, z: 25 }, max: { x: -25, y: 8, z: 28 } },
      { name: 'Pillar SE', min: { x: 25, y: 0, z: 25 }, max: { x: 28, y: 8, z: 28 } }
    ],
    ammoPacks: [
      { id: 'pack1', x: 0, y: 5.0, z: 0, active: true, respawnTimer: 0 },     // On top of center floating station
      { id: 'pack2', x: -18, y: 4.0, z: 0, active: true, respawnTimer: 0 },   // Left floating deck
      { id: 'pack3', x: 18, y: 4.0, z: 0, active: true, respawnTimer: 0 },    // Right floating deck
      { id: 'pack4', x: 0, y: 0.5, z: -25, active: true, respawnTimer: 0 }    // Low ground north
    ]
  }
};

// --- GAME SERVER STATE ---
let players = {};   // socket.id -> player state
let darts = [];     // Active nerf projectiles
let balloons = [];  // Active water balloon projectiles
let ammoPacks = JSON.parse(JSON.stringify(MAPS.snow.ammoPacks));

let match = {
  scoreEng: 0,
  scoreMgr: 0,
  roundState: 'waiting', // 'waiting', 'active', 'ended'
  roundTime: 120,        // 2 minutes per round
  roundNumber: 1,
  statusMessage: 'WAITING FOR EMPLOYEES',
  statusSub: 'Need at least 2 players to start',
  map: 'snow'            // active map
};

let lastTickTime = Date.now();

// --- HELPER: Random range ---
function randomRange(min, max) {
  return Math.random() * (max - min) + min;
}

// --- HELPER: Get Spawns ---
function getSpawnPoint(team) {
  const currentMap = MAPS[match.map || 'snow'];
  const size = currentMap.size;
  const bound = size / 2;
  
  if (team === 'engineers') {
    return {
      x: randomRange(-bound * 0.5, bound * 0.5),
      y: (match.map === 'space') ? 1.0 : 0.0,
      z: randomRange(bound * 0.7, bound * 0.9)
    };
  } else {
    return {
      x: randomRange(-bound * 0.5, bound * 0.5),
      y: (match.map === 'space') ? 1.0 : 0.0,
      z: randomRange(-bound * 0.9, -bound * 0.7)
    };
  }
}

// Check AABB collision of a point
function checkPointCollision(p) {
  const currentMap = MAPS[match.map || 'snow'];
  for (const obs of currentMap.obstacles) {
    if (p.x >= obs.min.x && p.x <= obs.max.x &&
        p.y >= obs.min.y && p.y <= obs.max.y &&
        p.z >= obs.min.z && p.z <= obs.max.z) {
      return obs;
    }
  }
  // Ground check
  if (p.y <= 0) {
    return { name: 'Ground' };
  }
  return null;
}

// Check cylinder collision against obstacles (radius 0.75, height 2.0)
function checkCylinderCollision(x, y, z) {
  const r = 0.75;
  const h = 2.0;
  const testMinY = y;
  const testMaxY = y + h;
  const currentMap = MAPS[match.map || 'snow'];

  for (const obs of currentMap.obstacles) {
    if (testMaxY >= obs.min.y && testMinY <= obs.max.y) {
      const closestX = Math.max(obs.min.x, Math.min(x, obs.max.x));
      const closestZ = Math.max(obs.min.z, Math.min(z, obs.max.z));

      const dx = x - closestX;
      const dz = z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < r * r) {
        return obs;
      }
    }
  }

  // boundary limit check
  const maxBound = (currentMap.size / 2) - 0.5;
  if (Math.abs(x) > maxBound || Math.abs(z) > maxBound) {
    return { name: 'Boundary' };
  }

  return null;
}

// Check team elimination status
function checkRoundEndConditions() {
  if (match.roundState !== 'active') return;

  const engs = Object.values(players).filter(p => p.team === 'engineers');
  const mgrs = Object.values(players).filter(p => p.team === 'managers');

  if (engs.length === 0 || mgrs.length === 0) return;

  const aliveEngs = engs.filter(p => p.status === 'alive');
  const aliveMgrs = mgrs.filter(p => p.status === 'alive');

  if (aliveEngs.length === 0) {
    endRound('managers', 'ALL ENGINEERS ELIMINATED');
  } else if (aliveMgrs.length === 0) {
    endRound('engineers', 'ALL MANAGERS ELIMINATED');
  }
}

function startRound() {
  match.roundState = 'active';
  match.roundTime = 120;
  match.statusMessage = 'ROUND ' + match.roundNumber;
  match.statusSub = 'ELIMINATE THE OPPOSING DEPARTMENT!';
  darts = [];
  balloons = [];

  // Reset and respawn all players
  for (const id in players) {
    const p = players[id];
    const spawn = getSpawnPoint(p.team);
    p.x = spawn.x;
    p.y = spawn.y;
    p.z = spawn.z;
    p.health = 100;
    p.status = 'alive';
    p.activeSlot = 1;
    p.reserveAmmo = 20;
  }

  io.emit('roundStart', {
    match,
    players
  });
}

function endRound(winner, reason) {
  match.roundState = 'ended';
  let title = 'ROUND DRAW';
  let subtitle = reason || 'Time expired!';

  if (winner === 'engineers') {
    match.scoreEng++;
    title = 'ENGINEERS WIN';
    subtitle = reason || 'Managers eliminated.';
  } else if (winner === 'managers') {
    match.scoreMgr++;
    title = 'MANAGERS WIN';
    subtitle = reason || 'Engineers sidelined.';
  }

  match.statusMessage = title;
  match.statusSub = subtitle;
  match.roundNumber++;

  io.emit('roundEnd', {
    winner,
    match,
    players
  });

  // Check if one team reaches 21 wins to end the match
  const matchEnded = (match.scoreEng >= 21 || match.scoreMgr >= 21);

  if (matchEnded) {
    match.roundState = 'matchEnded';
    const finalWinner = match.scoreEng >= 21 ? 'engineers' : 'managers';
    match.statusMessage = finalWinner.toUpperCase() + ' WIN THE MATCH!';
    match.statusSub = '21 Wins reached!';

    // Calculate top 3 best players across both teams based on kills (and deaths as a tie-breaker)
    const topPlayers = Object.values(players)
      .filter(p => p.team === 'engineers' || p.team === 'managers')
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .slice(0, 3)
      .map(p => ({
        id: p.id,
        name: p.name,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths
      }));

    io.emit('matchEnd', {
      winner: finalWinner,
      match,
      topPlayers,
      players
    });

    // Automatically reset back to 0 and start again after 15 seconds
    setTimeout(() => {
      // Reset match scores and state
      match.scoreEng = 0;
      match.scoreMgr = 0;
      match.roundNumber = 1;

      // Reset all player stats
      for (const id in players) {
        const p = players[id];
        p.kills = 0;
        p.deaths = 0;
        p.health = 100;
        p.status = 'dead'; // puts them back in lobby/spawn selection state
      }

      const activeCount = Object.values(players).filter(p => p.team === 'engineers' || p.team === 'managers').length;
      if (activeCount >= 2) {
        startRound();
      } else {
        match.roundState = 'waiting';
        match.statusMessage = 'WAITING FOR EMPLOYEES';
        match.statusSub = 'Need at least 2 players to start';
        io.emit('stateUpdate', { match, players, darts, balloons, ammoPacks });
      }

      io.emit('matchReset', {
        match,
        players
      });
    }, 15000);

    return; // Prevent standard 5-second round restart timer
  }

  setTimeout(() => {
    const activeCount = Object.values(players).filter(p => p.team === 'engineers' || p.team === 'managers').length;

    if (activeCount >= 2) {
      startRound();
    } else {
      match.roundState = 'waiting';
      match.statusMessage = 'WAITING FOR EMPLOYEES';
      match.statusSub = 'Need at least 2 players to start';
      io.emit('stateUpdate', { match, players, darts, balloons, ammoPacks });
    }
  }, 5000);
}

// Detonates a water balloon projectile
function detonateBalloon(balloon) {
  const radius = 7.5; // Increased splash radius to 7.5 units
  const maxDamage = 65; // Increased splash damage to 65 max

  io.emit('balloonExplode', {
    x: balloon.x,
    y: balloon.y,
    z: balloon.z,
    team: balloon.team
  });

  // Calculate and apply damage to surrounding players
  for (const id in players) {
    const p = players[id];
    if (p.status !== 'alive') continue;

    // Friendly fire check (damage self and enemies only)
    if (p.team === balloon.team && p.id !== balloon.ownerId) continue;

    const dx = p.x - balloon.x;
    const dy = (p.y + 1.0) - balloon.y; // check player center
    const dz = p.z - balloon.z;
    const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);

    if (dist < radius) {
      // Linear falloff damage
      const damage = Math.round(maxDamage * (1.0 - dist / radius));
      if (damage > 0) {
        p.health = Math.max(p.health - damage, 0);

        if (p.health <= 0) {
          p.status = 'dead';
          const killer = players[balloon.ownerId];
          if (killer && killer.id !== p.id) killer.kills++;
          p.deaths++;

          io.emit('killMessage', {
            killer: killer ? killer.name : 'Water Balloon',
            killerTeam: killer ? killer.team : 'engineers',
            victim: p.name,
            victimTeam: p.team,
            weapon: 'Water Balloon'
          });

          checkRoundEndConditions();
        } else {
          io.to(p.id).emit('damageReceived', {
            health: p.health,
            shooterId: balloon.ownerId
          });
        }
      }
    }
  }
}

// --- SERVER PHYSICS TICK (60 FPS) ---
function gamePhysicsTick() {
  const now = Date.now();
  const dt = Math.min((now - lastTickTime) / 1000, 0.1);
  lastTickTime = now;

  const currentMap = MAPS[match.map || 'snow'];
  const gravity = currentMap.gravity;
  const balloonGravity = currentMap.balloonGravity;
  const mapSize = currentMap.size / 2;

  // 1. Process active nerf darts
  let remainingDarts = [];
  for (const dart of darts) {
    dart.vy -= gravity * dt;
    dart.x += dart.vx * dt;
    dart.y += dart.vy * dt;
    dart.z += dart.vz * dt;
    dart.life -= dt;

    if (Math.abs(dart.x) > mapSize || Math.abs(dart.z) > mapSize || dart.y < -5 || dart.life <= 0) {
      continue;
    }

    // A. Prioritize player hitboxes FIRST to avoid wall/ground collision interception near structures
    let playerHit = false;
    for (const id in players) {
      const p = players[id];
      if (p.status !== 'alive' || id === dart.ownerId || p.team === dart.team) continue;

      const dx = dart.x - p.x;
      const dz = dart.z - p.z;
      const horizontalDistSq = dx * dx + dz * dz;

      // Generous hitbox (radius 0.9, height -0.2 to 2.2) to ensure hits register reliably
      if (horizontalDistSq < 0.81 && dart.y >= p.y - 0.2 && dart.y <= p.y + 2.2) {
        playerHit = true;
        const damage = dart.damage !== undefined ? dart.damage : DART_DAMAGE;
        p.health = Math.max(p.health - damage, 0);
        
        io.emit('dartHit', {
          x: dart.x, y: dart.y, z: dart.z,
          type: 'player',
          targetId: p.id,
          shooterId: dart.ownerId
        });

        if (p.health <= 0) {
          p.status = 'dead';
          const killer = players[dart.ownerId];
          if (killer) killer.kills++;
          p.deaths++;

          io.emit('killMessage', {
            killer: killer ? killer.name : 'Blaster',
            killerTeam: killer ? killer.team : 'engineers',
            victim: p.name,
            victimTeam: p.team,
            weapon: 'Nerf Blaster'
          });

          checkRoundEndConditions();
        } else {
          io.to(p.id).emit('damageReceived', {
            health: p.health,
            shooterId: dart.ownerId
          });
        }
        break;
      }
    }

    if (playerHit) {
      continue;
    }

    // B. Check wall/ground obstacles ONLY if no player was hit
    const hitObj = checkPointCollision(dart);
    if (hitObj) {
      io.emit('dartHit', {
        x: dart.x, y: dart.y, z: dart.z,
        type: 'wall'
      });
      continue;
    }

    remainingDarts.push(dart);
  }
  darts = remainingDarts;

  // 2. Process active water balloons
  let remainingBalloons = [];
  for (const b of balloons) {
    b.vy -= balloonGravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.life -= dt;

    if (Math.abs(b.x) > mapSize || Math.abs(b.z) > mapSize || b.y < -5 || b.life <= 0) {
      continue;
    }

    // A. Prioritize player hitboxes FIRST
    let bHit = false;
    for (const id in players) {
      const p = players[id];
      if (p.status !== 'alive' || id === b.ownerId || p.team === b.team) continue;

      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const horizontalDistSq = dx*dx + dz*dz;

      // Generous balloon direct-impact hitbox
      if (horizontalDistSq < 0.81 && b.y >= p.y - 0.2 && b.y <= p.y + 2.2) {
        bHit = true;
        detonateBalloon(b);
        break;
      }
    }

    if (bHit) {
      continue;
    }

    // B. Check wall/ground obstacles ONLY if no player was hit
    const hitObj = checkPointCollision(b);
    if (hitObj) {
      detonateBalloon(b);
      continue;
    }

    remainingBalloons.push(b);
  }
  balloons = remainingBalloons;

  // 3. Update Ammo Packs respawn and check pickups
  for (const pack of ammoPacks) {
    if (!pack.active) {
      pack.respawnTimer -= dt;
      if (pack.respawnTimer <= 0) {
        pack.active = true;
        io.emit('ammoRespawned', { id: pack.id });
      }
    } else {
      for (const id in players) {
        const p = players[id];
        if (p.status !== 'alive') continue;

        // Skip if holding ammo is already at limit of 20
        const currentReserve = p.reserveAmmo !== undefined ? p.reserveAmmo : 20;
        if (currentReserve >= 20) continue;

        const dx = p.x - pack.x;
        const dz = p.z - pack.z;
        const distSq = dx*dx + dz*dz;

        // Generous pickup detection (within 2.5 horizontal units and 2.5 vertical units)
        if (distSq < 6.25 && Math.abs(p.y - pack.y) < 2.5) {
          pack.active = false;
          pack.respawnTimer = 15.0; // 15 second delay

          io.emit('ammoPickedUp', {
            packId: pack.id,
            playerId: p.id
          });

          // Send refill package to player
          io.to(p.id).emit('ammoBonus', {
            ammo: 20,
            balloons: 1
          });
          break;
        }
      }
    }
  }

  // 4. Match clock tick
  if (match.roundState === 'active') {
    match.roundTime -= dt;
    if (match.roundTime <= 0) {
      match.roundTime = 0;
      
      const aliveEngs = Object.values(players).filter(p => p.team === 'engineers' && p.status === 'alive').length;
      const aliveMgrs = Object.values(players).filter(p => p.team === 'managers' && p.status === 'alive').length;

      if (aliveEngs > aliveMgrs) {
        endRound('engineers', 'TIME EXPIRED - ENGINEERS OUT-VOTED');
      } else if (aliveMgrs > aliveEngs) {
        endRound('managers', 'TIME EXPIRED - MANAGERS OUT-BUDGETED');
      } else {
        endRound(null, 'TIME EXPIRED - DRAWN MEETING');
      }
    }
  }
}

// --- NETWORK CLIENTS HANDLING ---
io.on('connection', (socket) => {
  if (Object.keys(players).length >= 24) {
    socket.emit('joinRejected', { message: 'Server is full! (24 players maximum)' });
    socket.disconnect(true);
    return;
  }

  console.log(`[SOCKET CONNECT] New client: ${socket.id}`);

  players[socket.id] = {
    id: socket.id,
    name: 'Spectator',
    team: 'spectators',
    x: 0, y: 0, z: 0,
    yaw: 0, pitch: 0,
    health: 100,
    kills: 0, deaths: 0,
    ping: 0,
    status: 'dead',
    activeSlot: 1,
    reserveAmmo: 20
  };

  socket.emit('init', {
    id: socket.id,
    match,
    players,
    obstacles: MAPS[match.map || 'snow'].obstacles,
    ammoPacks
  });

  socket.on('selectMap', (data) => {
    const selectedMap = data.map;
    if (MAPS[selectedMap]) {
      match.map = selectedMap;
      const mapConfig = MAPS[selectedMap];
      
      // Reset match state and load map-specific config
      match.scoreEng = 0;
      match.scoreMgr = 0;
      match.roundNumber = 1;
      match.roundState = 'waiting';
      match.statusMessage = mapConfig.statusMessage;
      match.statusSub = 'Need at least 2 players to start';
      match.roundTime = 120;
      
      ammoPacks = JSON.parse(JSON.stringify(mapConfig.ammoPacks));
      darts = [];
      balloons = [];
      
      // Reset all players to spectating/dead status on map change
      for (const id in players) {
        players[id].status = 'dead';
        players[id].kills = 0;
        players[id].deaths = 0;
        players[id].health = 100;
      }
      
      io.emit('mapChanged', {
        map: selectedMap,
        match,
        obstacles: mapConfig.obstacles,
        ammoPacks,
        players
      });
      
      console.log(`[MAP CHANGE] Active map changed to: ${selectedMap}`);
    }
  });

  socket.on('chatMessage', (data) => {
    const p = players[socket.id];
    if (!p) return;
    
    // Support both raw strings and text field objects
    const rawText = (typeof data === 'string') ? data : (data && data.text ? data.text : '');
    const text = rawText.trim().substring(0, 80);
    if (!text) return;
    
    io.emit('chatMessage', {
      senderId: socket.id,
      senderName: p.name,
      senderTeam: p.team,
      text: text
    });
  });

  socket.on('joinTeam', (data) => {
    const p = players[socket.id];
    if (!p) return;

    const targetTeam = data.team;
    if (targetTeam === 'engineers' || targetTeam === 'managers') {
      const activePlayersCount = Object.values(players).filter(pl => pl.team === 'engineers' || pl.team === 'managers').length;
      if (activePlayersCount >= 24) {
        socket.emit('joinRejected', { message: 'Battle is full! (24 players maximum)' });
        return;
      }

      const engineers = Object.values(players).filter(pl => pl.team === 'engineers' && pl.id !== socket.id).length;
      const managers = Object.values(players).filter(pl => pl.team === 'managers' && pl.id !== socket.id).length;

      if (targetTeam === 'engineers' && engineers - managers >= 2) {
        socket.emit('joinRejected', { message: 'Engineers team has too many players! Choose Managers for team balance.' });
        return;
      }
      if (targetTeam === 'managers' && managers - engineers >= 2) {
        socket.emit('joinRejected', { message: 'Managers team has too many players! Choose Engineers for team balance.' });
        return;
      }
    }

    p.name = data.name.trim().substring(0, 12) || 'Employee';
    p.team = data.team;
    p.shape = data.shape || 'titan'; // Store shape selection
    p.secondaryWeapon = data.secondaryWeapon || 'smg'; // Store secondary weapon selection
    
    const spawn = getSpawnPoint(p.team);
    p.x = spawn.x;
    p.y = spawn.y;
    p.z = spawn.z;
    p.yaw = 0;
    p.pitch = 0;
    p.health = 100;
    p.status = 'alive';
    p.activeSlot = 1;
    p.reserveAmmo = 20;

    console.log(`[TEAM JOIN] ${p.name} joined team ${p.team} (shape: ${p.shape}, secondary: ${p.secondaryWeapon})`);

    // Let the specific joining client know they are approved
    socket.emit('joinApproved', { team: p.team, shape: p.shape, secondaryWeapon: p.secondaryWeapon, x: p.x, y: p.y, z: p.z });

    io.emit('playerJoined', {
      player: p,
      match
    });

    const activeCount = Object.values(players).filter(pl => pl.team === 'engineers' || pl.team === 'managers').length;

    if (match.roundState === 'waiting' && activeCount >= 2) {
      match.roundNumber = 1;
      startRound();
    }
  });

  // Authoritative movement receiver
  socket.on('playerMove', (data) => {
    const p = players[socket.id];
    if (!p) return;

    // SOLID WALL ENFORCEMENT: Server checks if player position falls inside any obstacle bounding box
    const wallObstacle = checkCylinderCollision(data.x, data.y, data.z);
    
    if (wallObstacle && p.status === 'alive') {
      // Wall hack rejected! Force the client back to their last valid recorded server-side position
      socket.emit('forcePosition', { x: p.x, y: p.y, z: p.z });
    } else {
      p.x = data.x;
      p.y = data.y;
      p.z = data.z;
    }
    p.yaw = data.yaw;
    p.pitch = data.pitch;
    p.activeSlot = data.activeSlot || 1;
    p.reserveAmmo = data.reserveAmmo !== undefined ? data.reserveAmmo : 20;
  });

  // Handle firing projectiles (darts and water balloons)
  socket.on('shoot', (data) => {
    const p = players[socket.id];
    if (!p || p.status !== 'alive') return;

    if (data.type === 'balloon') {
      const speed = 25.0; // Water balloons travel slower and heavier
      const b = {
        id: Math.random().toString(36).substr(2, 9),
        ownerId: socket.id,
        team: p.team,
        x: data.origin.x,
        y: data.origin.y,
        z: data.origin.z,
        vx: data.dir.x * speed,
        vy: data.dir.y * speed,
        vz: data.dir.z * speed,
        life: 4.0
      };
      balloons.push(b);

      socket.broadcast.emit('playerShot', {
        shooterId: socket.id,
        origin: data.origin,
        dir: data.dir,
        team: p.team,
        type: 'balloon'
      });
    } else if (data.type === 'shotgun') {
      // Shotgun shoots 5 darts spread across with short range (20% wider spread = 0.102)
      const speed = 35.0;
      const spreadStrength = 0.102;

      for (let i = 0; i < 5; i++) {
        // Add random spread noise to direction vector
        const dx = data.dir.x + (Math.random() - 0.5) * spreadStrength;
        const dy = data.dir.y + (Math.random() - 0.5) * spreadStrength;
        const dz = data.dir.z + (Math.random() - 0.5) * spreadStrength;

        // Re-normalize direction vector
        const len = Math.sqrt(dx*dx + dy*dy + dz*dz);
        const nx = dx / len;
        const ny = dy / len;
        const nz = dz / len;

        const dart = {
          id: Math.random().toString(36).substr(2, 9),
          ownerId: socket.id,
          team: p.team,
          x: data.origin.x,
          y: data.origin.y,
          z: data.origin.z,
          vx: nx * speed,
          vy: ny * speed,
          vz: nz * speed,
          life: 0.45, // Short range (only lives for 0.45 seconds)
          damage: 20 // Each pellet deals 20 damage
        };
        darts.push(dart);
      }

      socket.broadcast.emit('playerShot', {
        shooterId: socket.id,
        origin: data.origin,
        dir: data.dir,
        team: p.team,
        type: 'shotgun'
      });
    } else if (data.type === 'assault') {
      // Long range assault gun has faster nerf darts (20% faster: 55 * 1.2 = 66.0, higher damage = 30, longer range = 7.0)
      const speed = 66.0; // 20% faster darts
      const dart = {
        id: Math.random().toString(36).substr(2, 9),
        ownerId: socket.id,
        team: p.team,
        x: data.origin.x,
        y: data.origin.y,
        z: data.origin.z,
        vx: data.dir.x * speed,
        vy: data.dir.y * speed,
        vz: data.dir.z * speed,
        life: 7.0, // Longer range (7.0 seconds duration)
        damage: 30 // Increased damage from 20 to 30
      };
      darts.push(dart);

      socket.broadcast.emit('playerShot', {
        shooterId: socket.id,
        origin: data.origin,
        dir: data.dir,
        team: p.team,
        type: 'assault'
      });
    } else if (data.type === 'smg') {
      // Medium range SMG shoots at normal speed
      const speed = 40.0;
      const dart = {
        id: Math.random().toString(36).substr(2, 9),
        ownerId: socket.id,
        team: p.team,
        x: data.origin.x,
        y: data.origin.y,
        z: data.origin.z,
        vx: data.dir.x * speed,
        vy: data.dir.y * speed,
        vz: data.dir.z * speed,
        life: 4.5,
        damage: 20
      };
      darts.push(dart);

      socket.broadcast.emit('playerShot', {
        shooterId: socket.id,
        origin: data.origin,
        dir: data.dir,
        team: p.team,
        type: 'smg'
      });
    } else {
      // Standard Nerf Dart (Type 'dart')
      const speed = 40.0;
      const dart = {
        id: Math.random().toString(36).substr(2, 9),
        ownerId: socket.id,
        team: p.team,
        x: data.origin.x,
        y: data.origin.y,
        z: data.origin.z,
        vx: data.dir.x * speed,
        vy: data.dir.y * speed,
        vz: data.dir.z * speed,
        life: 5.0,
        damage: 20
      };
      darts.push(dart);

      socket.broadcast.emit('playerShot', {
        shooterId: socket.id,
        origin: data.origin,
        dir: data.dir,
        team: p.team,
        type: 'dart'
      });
    }
  });

  // Handle Melee Swing
  socket.on('meleeSwing', () => {
    const p = players[socket.id];
    if (!p || p.status !== 'alive') return;

    // More generous reach and dot product cone for satisfying melee registration
    const reach = 3.2;
    const damage = 50;

    socket.broadcast.emit('playerMeleeSwing', { shooterId: socket.id });

    // Check all other players for hit
    for (const id in players) {
      if (id === socket.id) continue;
      const target = players[id];
      if (target.status !== 'alive' || target.team === p.team) continue;

      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const dz = target.z - p.z;
      const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);

      if (dist <= reach) {
        // Front-facing ~60 degree cone check using dot product
        const fx = -Math.sin(p.yaw);
        const fz = -Math.cos(p.yaw);
        
        const tx = dx / dist;
        const tz = dz / dist;
        const dot = fx * tx + fz * tz;

        if (dot > 0.5) { // within aim cone (widened from 0.64)
          target.health = Math.max(target.health - damage, 0);

          io.emit('meleeHitConfirm', {
            x: target.x,
            y: target.y + 1.2,
            z: target.z,
            targetId: target.id,
            shooterId: p.id
          });

          if (target.health <= 0) {
            target.status = 'dead';
            p.kills++;
            target.deaths++;

            io.emit('killMessage', {
              killer: p.name,
              killerTeam: p.team,
              victim: target.name,
              victimTeam: target.team,
              weapon: 'Foam Stick'
            });

            checkRoundEndConditions();
          } else {
            io.to(target.id).emit('damageReceived', {
              health: target.health,
              shooterId: p.id
            });
          }
          break; // hit first valid target
        }
      }
    }
  });

  socket.on('pingLatency', (data) => {
    const p = players[socket.id];
    if (p) {
      p.ping = data.ping;
    }
    socket.emit('pongLatency');
  });

  socket.on('disconnect', () => {
    const p = players[socket.id];
    if (p) {
      console.log(`[DISCONNECT] Player left: ${p.name} (${socket.id})`);
      io.emit('playerLeft', { id: socket.id });
      delete players[socket.id];
    }

    const engs = Object.values(players).filter(p => p.team === 'engineers');
    const mgrs = Object.values(players).filter(p => p.team === 'managers');

    if (match.roundState === 'active' && (engs.length === 0 || mgrs.length === 0)) {
      match.roundState = 'waiting';
      match.statusMessage = 'WAITING FOR EMPLOYEES';
      match.statusSub = 'One department went offline';
      io.emit('stateUpdate', { match, players, darts, balloons, ammoPacks });
    }
  });
});

// Start physics update loop (60 FPS)
setInterval(gamePhysicsTick, 1000 / 60);

// Broadcast state update to all clients (45 FPS)
setInterval(() => {
  io.emit('stateUpdate', {
    match,
    players,
    darts: darts.map(d => ({
      id: d.id, x: d.x, y: d.y, z: d.z, team: d.team
    })),
    balloons: balloons.map(b => ({
      id: b.id, x: b.x, y: b.y, z: b.z, team: b.team
    })),
    ammoPacks: ammoPacks.map(p => ({
      id: p.id, active: p.active, x: p.x, y: p.y, z: p.z
    }))
  });
}, 1000 / 45);

// --- LOCAL IP DISCOVERY ---
function printServerURLs() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push({ name, address: net.address });
      }
    }
  }

  console.log('\n==================================================');
  console.log('   🔫  NERF-STRIKE MULTIPLAYER HOST SERVER READY   ');
  console.log('==================================================');
  console.log(`  🌐  Localhost (This PC):  http://localhost:${PORT}`);
  
  if (addresses.length > 0) {
    console.log('  🏠  Discovered Local Network IP Addresses:');
    addresses.forEach(item => {
      let label = 'Network Interface';
      if (item.name.toLowerCase().includes('en0') || item.name.toLowerCase().includes('en1') || item.name.toLowerCase().includes('wlan')) {
        label = 'Local Wi-Fi / LAN';
      } else if (item.address.startsWith('100.')) {
        label = 'VPN Tunnel / Tailscale';
      } else if (item.address.startsWith('192.168.') || item.address.startsWith('10.')) {
        label = 'Local LAN';
      }
      console.log(`      ↳  http://${item.address}:${PORT}  (${label} [${item.name}])`);
    });
  } else {
    console.log('  🏠  Local Network Play: http://127.0.0.1:3000');
  }
  console.log('==================================================');
  console.log('  👉  Invite other players on your Wi-Fi/Ethernet ');
  console.log('      network to enter the Local Wi-Fi / LAN IP.');
  console.log('==================================================\n');
}

httpServer.listen(PORT, '0.0.0.0', () => {
  printServerURLs();
});
