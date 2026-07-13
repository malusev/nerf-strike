/**
 * Audio.js - Dynamic Web Audio API Sound Synthesizer
 * Generates all sound effects procedurally without loading external audio files.
 */

class AudioSynthesizer {
  constructor() {
    this.ctx = null;
    this.masterVolume = null;
  }

  // Initialize the audio context after user interaction
  init() {
    if (this.ctx) return;
    
    // Create AudioContext with fallback
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    this.ctx = new AudioContextClass();
    
    // Create a master gain node for overall volume control
    this.masterVolume = this.ctx.createGain();
    this.masterVolume.gain.setValueAtTime(0.4, this.ctx.currentTime); // Standard comfortable volume
    this.masterVolume.connect(this.ctx.destination);
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // Create a quick noise buffer (for puff/air sounds in nerf guns)
  createNoiseBuffer() {
    if (!this.ctx) return null;
    const bufferSize = this.ctx.sampleRate * 0.15; // 0.15 seconds of noise
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * Play Nerf Gun Shot: "Pfft-thwip!"
   * Sweeping sine/triangle + noise burst
   */
  playShoot() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // 1. Synthesize the mechanical "Spring/Poof" (Low Sweep)
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(450, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.08);

    oscGain.gain.setValueAtTime(0.3, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(oscGain);
    oscGain.connect(this.masterVolume);

    // 2. Synthesize the air pop (High frequency noise burst)
    const noiseBuffer = this.createNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const noiseFilter = this.ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.setValueAtTime(2000, now);
      noiseFilter.frequency.exponentialRampToValueAtTime(800, now + 0.1);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.4, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(this.masterVolume);

      noise.start(now);
      noise.stop(now + 0.12);
    }

    osc.start(now);
    osc.stop(now + 0.12);
  }

  /**
   * Play Dart Wall Impact: "Thump!"
   * Low-frequency dull pop
   */
  playHitWall() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gainNode = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.1);

    gainNode.gain.setValueAtTime(0.4, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gainNode);
    gainNode.connect(this.masterVolume);

    osc.start(now);
    osc.stop(now + 0.15);
  }

  /**
   * Play Dart Player Hit: Satisfying wet "Thwack!"
   * Rapid high sweep, mid body, noise crunch
   */
  playHitPlayer() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // 1. Meat of the hit: High frequency plastic suction cup pop
    const osc1 = this.ctx.createOscillator();
    const gain1 = this.ctx.createGain();
    
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(800, now);
    osc1.frequency.exponentialRampToValueAtTime(220, now + 0.07);

    gain1.gain.setValueAtTime(0.35, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc1.connect(gain1);
    gain1.connect(this.masterVolume);

    // 2. Flesh impact slap: Noise bandpass
    const noiseBuffer = this.createNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1000, now);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.2, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.masterVolume);

      noise.start(now);
      noise.stop(now + 0.06);
    }

    osc1.start(now);
    osc1.stop(now + 0.1);
  }

  /**
   * Play Player Elimination: Sad descending sweep
   */
  playElimination() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gainNode = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(350, now);
    osc.frequency.linearRampToValueAtTime(50, now + 0.45);

    gainNode.gain.setValueAtTime(0.25, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    osc.connect(gainNode);
    gainNode.connect(this.masterVolume);

    osc.start(now);
    osc.stop(now + 0.5);
  }

  /**
   * Play Spawn / Join Match: Joyful ascending double chime
   */
  playSpawn() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const playNote = (freq, start, duration) => {
      const osc = this.ctx.createOscillator();
      const gainNode = this.ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      
      gainNode.gain.setValueAtTime(0.001, start);
      gainNode.gain.linearRampToValueAtTime(0.15, start + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gainNode);
      gainNode.connect(this.masterVolume);
      
      osc.start(start);
      osc.stop(start + duration);
    };

    playNote(523.25, now, 0.15); // C5
    playNote(659.25, now + 0.08, 0.2); // E5
  }

  /**
   * Play Victory Chime
   */
  playWin() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const playNote = (freq, start, duration) => {
      const osc = this.ctx.createOscillator();
      const gainNode = this.ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      
      gainNode.gain.setValueAtTime(0.001, start);
      gainNode.gain.linearRampToValueAtTime(0.2, start + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gainNode);
      gainNode.connect(this.masterVolume);
      
      osc.start(start);
      osc.stop(start + duration);
    };

    // Upbeat major triad arpeggio C4 -> E4 -> G4 -> C5
    playNote(261.63, now, 0.2); // C4
    playNote(329.63, now + 0.15, 0.2); // E4
    playNote(392.00, now + 0.3, 0.2); // G4
    playNote(523.25, now + 0.45, 0.5); // C5
  }

  /**
   * Play Defeat Chime
   */
  playLoss() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const playNote = (freq, start, duration) => {
      const osc = this.ctx.createOscillator();
      const gainNode = this.ctx.createGain();
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      
      gainNode.gain.setValueAtTime(0.001, start);
      gainNode.gain.linearRampToValueAtTime(0.2, start + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc.connect(gainNode);
      gainNode.connect(this.masterVolume);
      
      osc.start(start);
      osc.stop(start + duration);
    };

    // Melancholy minor arpeggio A3 -> C4 -> E4 -> D#4
    playNote(220.00, now, 0.35); // A3
    playNote(261.63, now + 0.25, 0.35); // C4
    playNote(329.63, now + 0.5, 0.35); // E4
    playNote(311.13, now + 0.75, 0.7); // D#4 (out of tune sad pitch)
  }

  /**
   * Play Melee Swing Swish: Low-pass noise sweep simulating a melee stick swish.
   */
  playSwish() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const noiseBuffer = this.createNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, now);
      filter.frequency.exponentialRampToValueAtTime(100, now + 0.15);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.35, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.masterVolume);

      noise.start(now);
      noise.stop(now + 0.15);
    }
  }

  /**
   * Play Melee Hit Slap: Punchy mechanical sound for successful melee hits.
   */
  playSlap() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gainNode = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(250, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.08);

    gainNode.gain.setValueAtTime(0.4, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gainNode);
    gainNode.connect(this.masterVolume);

    osc.start(now);
    osc.stop(now + 0.08);
  }

  /**
   * Play Balloon Splash: Gurgling noise and pitch sweep simulating a water balloon splash.
   */
  playSplash() {
    this.init();
    this.resume();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    
    // Low frequency bubble/gurgle oscillator
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.3);
    
    oscGain.gain.setValueAtTime(0.3, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(oscGain);
    oscGain.connect(this.masterVolume);

    // High splash noise
    const noiseBuffer = this.createNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1500, now);
      filter.frequency.exponentialRampToValueAtTime(300, now + 0.25);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.4, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.masterVolume);

      noise.start(now);
      noise.stop(now + 0.3);
    }
    osc.start(now);
    osc.stop(now + 0.35);
  }
}

// Export a single global audio instance
export const audio = new AudioSynthesizer();
