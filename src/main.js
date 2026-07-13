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

const lobbyStep1 = document.getElementById('lobby-step-1');
const lobbyStep2 = document.getElementById('lobby-step-2');
const lobbyContainer = document.querySelector('.lobby-container');

const btnEng = document.querySelector('.eng-btn');
const btnMgr = document.querySelector('.mgr-btn');
const btnBack = document.querySelector('.back-btn');
const btnConfirm = document.querySelector('.confirm-btn');
const usernameInput = document.getElementById('username-input');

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

// Bind back button (Step 2)
if (btnBack) {
  btnBack.addEventListener('click', (e) => {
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

// Bind confirm join button (Step 2)
if (btnConfirm) {
  btnConfirm.addEventListener('click', (e) => {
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

// Initialize audio context on first screen tap just in case
document.addEventListener('click', () => {
  initAudio();
}, { once: true });

// Prevent spacebar scrolling or standard key interventions during gameplay
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    // If pointer is locked (playing), prevent default scrolling behaviors
    if (document.pointerLockElement === game.canvas) {
      e.preventDefault();
    }
  }
});
