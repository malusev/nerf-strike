import { Game } from './game/Game.js';
import { audio } from './game/Audio.js';

// Instantiate the game
const game = new Game();

// Helper to initialize sound synth on user gesture (required by browsers)
function initAudio() {
  audio.init();
  audio.resume();
}

// Progressive join flow state & nodes
let selectedTeam = null;
let selectedShape = 'titan';
let selectedMap = 'snow';

const lobbyStep0 = document.getElementById('lobby-step-0');
const lobbyStep1 = document.getElementById('lobby-step-1');
const lobbyStep2 = document.getElementById('lobby-step-2');
const lobbyContainer = document.querySelector('.lobby-container');

const mapCards = document.querySelectorAll('.map-card');
const mapConfirmBtn = document.getElementById('map-confirm-btn');
const teamsBackBtn = document.getElementById('teams-back-btn');

const btnEng = document.querySelector('.eng-btn');
const btnMgr = document.querySelector('.mgr-btn');
const shapeBackBtn = document.getElementById('shape-back-btn');
const shapeConfirmBtn = document.getElementById('shape-confirm-btn');
const usernameInput = document.getElementById('username-input');

// Bind Map selection card clicks (Step 0)
mapCards.forEach(card => {
  card.addEventListener('click', () => {
    mapCards.forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    selectedMap = card.getAttribute('data-map') || 'snow';
  });
});

// Bind Map Confirm button (Step 0)
if (mapConfirmBtn) {
  mapConfirmBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    initAudio();

    // Trigger map selection on the server so everyone shifts map context
    if (game.network && game.network.socket) {
      game.network.socket.emit('selectMap', { map: selectedMap });
    }

    // Go to step 1
    if (lobbyStep0 && lobbyStep1) {
      lobbyStep0.classList.remove('active');
      lobbyStep1.classList.add('active');
    }
  });
}

// Bind Team Back button (Step 1)
if (teamsBackBtn) {
  teamsBackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (lobbyStep0 && lobbyStep1) {
      lobbyStep1.classList.remove('active');
      lobbyStep0.classList.add('active');
    }
  });
}

// Bind team selection buttons (Step 1)
if (btnEng && btnMgr) {
  btnEng.addEventListener('click', (e) => {
    e.stopPropagation();
    initAudio(); // bootstrap sound synths
    
    selectedTeam = 'engineers';
    
    // Smooth transition to Step 2
    if (lobbyContainer) {
      lobbyContainer.classList.remove('theme-managers');
      lobbyContainer.classList.add('theme-engineers');
    }
    if (lobbyStep1 && lobbyStep2) {
      lobbyStep1.classList.remove('active');
      lobbyStep2.classList.add('active');
    }
  });

  btnMgr.addEventListener('click', (e) => {
    e.stopPropagation();
    initAudio(); // bootstrap sound synths
    
    selectedTeam = 'managers';
    
    // Smooth transition to Step 2
    if (lobbyContainer) {
      lobbyContainer.classList.remove('theme-engineers');
      lobbyContainer.classList.add('theme-managers');
    }
    if (lobbyStep1 && lobbyStep2) {
      lobbyStep1.classList.remove('active');
      lobbyStep2.classList.add('active');
    }
  });
}

// Bind back button (Step 2 to Step 1)
if (shapeBackBtn) {
  shapeBackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    selectedTeam = null;
    
    if (lobbyContainer) {
      lobbyContainer.classList.remove('theme-engineers', 'theme-managers');
    }
    if (lobbyStep1 && lobbyStep2) {
      lobbyStep2.classList.remove('active');
      lobbyStep1.classList.add('active');
    }
  });
}

// Bind confirm join button (Step 2 ENTER BATTLE)
if (shapeConfirmBtn) {
  shapeConfirmBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!selectedTeam) return;
    
    const name = usernameInput.value.trim() || (selectedTeam === 'engineers' ? 'Engineer' : 'Manager');
    game.network.joinMatch(name, selectedTeam, selectedShape);
  });
}

// Shape selector card tracking
const shapeCards = document.querySelectorAll('.shape-card');
shapeCards.forEach(card => {
  card.addEventListener('click', () => {
    shapeCards.forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    selectedShape = card.getAttribute('data-shape') || 'titan';
  });
});

// Bind Switch Mid-game Team/Map Lobby button
const btnSwitchLobby = document.getElementById('btn-switch-lobby');
if (btnSwitchLobby) {
  btnSwitchLobby.addEventListener('click', (e) => {
    e.stopPropagation();
    
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    // Hide HUD and overlay screen via active classes
    const hud = document.getElementById('hud');
    if (hud) hud.classList.remove('active');

    const lobby = document.getElementById('lobby-screen');
    if (lobby) lobby.classList.add('active');

    // Show step 0
    if (lobbyStep0) lobbyStep0.classList.add('active');
    if (lobbyStep1) lobbyStep1.classList.remove('active');
    if (lobbyStep2) lobbyStep2.classList.remove('active');
  });
}

// Initialize audio context on first screen tap just in case
document.addEventListener('click', () => {
  initAudio();
}, { once: true });

// Prevent spacebar scrolling or standard key interventions during gameplay
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    // If pointer is locked (playing) and not chatting, prevent default scrolling behaviors
    if (document.pointerLockElement === game.canvas && document.activeElement !== document.getElementById('hud-chat-input')) {
      e.preventDefault();
    }
  }
});
