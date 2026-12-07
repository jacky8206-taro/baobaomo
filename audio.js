/**
 * 《爆爆膜》音樂與音效模組（audio.js）
 * 內建 Web Audio API 原創復古街機風合成器：
 * - 3 首原創循環 BGM：大廳歡樂曲（bgm_menu）、村莊 10 號活潑曲（bgm_village）、海盜船 14 號航海曲（bgm_pirate）
 * - 9 種清脆街機音效：放膜捲、爆開、纏住氣泡、掙脫、撿道具、踢膜捲、封死出局、勝利號角、選單點擊
 * - 保留外部 MP3 覆蓋能力：若 data.js 的 ASSETS.loadAudio 設為 true 且 assets/*.mp3 存在，優先播放 MP3。
 */
(function (global) {
  'use strict';

  var DATA = global.BBM_DATA;

  // MIDI 音高轉頻率（Hz）
  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // 音符常數（0 = 休止符）
  var _ = 0;
  var C3 = 48, D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57, Bb3 = 58, B3 = 59;
  var C4 = 60, Cs4 = 61, D4 = 62, Eb4 = 63, E4 = 64, F4 = 65, Fs4 = 66, G4 = 67, Gs4 = 68, A4 = 69, Bb4 = 70, B4 = 71;
  var C5 = 72, Cs5 = 73, D5 = 74, Eb5 = 75, E5 = 76, F5 = 77, Fs5 = 78, G5 = 79, A5 = 81, Bb5 = 82, B5 = 83, C6 = 84;

  /**
   * 三首原創輕快街機循環配樂（每步為 1/8 拍或 1/16 拍）
   */
  var BGM_TRACKS = {
    // 1. 大廳／選角房：132 BPM，明亮跳躍 C 大調歡樂進行曲
    bgm_menu: {
      bpm: 132,
      stepsPerBeat: 2, // 八分音符
      leadWave: 'square',
      bassWave: 'triangle',
      lead: [
        E5, _, G5, _, C6, _, G5, _,   A5, _, G5, E5, D5, _, _, _,
        F5, _, A5, _, G5, _, E5, _,   D5, E5, F5, D5, G5, _, _, _,
        E5, _, G5, _, C6, _, B5, _,   A5, _, G5, F5, E5, _, C5, _,
        D5, _, F5, _, E5, _, D5, _,   C5, _, E5, G5, C5, _, _, _
      ],
      bass: [
        C3, _, G3, _, C3, _, G3, _,   F3, _, C4, _, G3, _, D3, _,
        F3, _, C4, _, C3, _, G3, _,   G3, _, D3, _, G3, _, B3, _,
        C3, _, G3, _, C3, _, E3, _,   F3, _, A3, _, C3, _, G3, _,
        D3, _, A3, _, G3, _, B3, _,   C3, _, G3, _, C3, _, _, _
      ],
      drums: [
        'k', 'h', 's', 'h', 'k', 'h', 's', 'h',
        'k', 'h', 's', 'h', 'k', 'h', 's', 'h'
      ]
    },

    // 2. 村莊 10 號：148 BPM，G 大調超輕快鄉村彈跳節奏
    bgm_village: {
      bpm: 148,
      stepsPerBeat: 2,
      leadWave: 'square',
      bassWave: 'triangle',
      lead: [
        G5, _, B5, _, A5, G5, E5, _,   D5, _, G5, _, B5, _, A5, _,
        G5, _, E5, G5, A5, _, G5, _,   Fs4, A4, D5, _, A5, _, _, _,
        B5, _, A5, G5, E5, _, G5, _,   C6, _, B5, A5, G5, _, E5, _,
        D5, E5, G5, B5, A5, _, Fs4, _, G5, _, D5, G5, G5, _, _, _
      ],
      bass: [
        G3, _, D3, _, G3, _, D3, _,   G3, _, D3, _, D3, _, A3, _,
        E3, _, B3, _, C3, _, G3, _,   D3, _, A3, _, D3, _, Fs4, _,
        G3, _, B3, _, C3, _, G3, _,   C3, _, E3, _, G3, _, D3, _,
        D3, _, A3, _, D3, _, A3, _,   G3, _, D3, _, G3, _, _, _
      ],
      drums: [
        'k', 'h', 's', 'h', 'k', 'k', 's', 'h',
        'k', 'h', 's', 'h', 'k', 'h', 's', 's'
      ]
    },

    // 3. 海盜船 14 號：144 BPM，D 小調熱血航海冒險節奏
    bgm_pirate: {
      bpm: 144,
      stepsPerBeat: 2,
      leadWave: 'sawtooth',
      bassWave: 'triangle',
      lead: [
        D5, _, F5, _, A5, _, G5, F5,   E5, _, C5, _, E5, _, _, _,
        F5, _, A5, _, Bb5, _, A5, G5,  A5, _, E5, _, A5, _, _, _,
        D5, F5, A5, _, G5, _, F5, E5,  F5, _, D5, _, C5, _, _, _,
        Bb4, _, D5, _, C5, _, E5, _,   D5, _, A4, D5, D5, _, _, _
      ],
      bass: [
        D3, _, A3, _, D3, _, A3, _,   C3, _, G3, _, C3, _, G3, _,
        F3, _, C4, _, Bb3, _, F3, _,  A3, _, E3, _, A3, _, Cs4, _,
        D3, _, A3, _, G3, _, D3, _,   F3, _, C4, _, C3, _, G3, _,
        Bb3, _, F3, _, A3, _, E3, _,  D3, _, A3, _, D3, _, _, _
      ],
      drums: [
        'k', 'h', 's', 'h', 'k', 'h', 's', 'k',
        'k', 'h', 's', 'h', 'k', 's', 's', 'h'
      ]
    }
  };
  // 相容舊 key
  BGM_TRACKS.bgm_battle = BGM_TRACKS.bgm_village;

  function AudioManager() {
    this.muted = false;
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;

    this.currentBgmKey = null;
    this.bgmTimer = null;
    this.bgmStep = 0;

    // 外部 MP3 支援（可選）
    this.sfxCache = {};
    this.bgmCache = {};
    this.currentBgmAudio = null;
    this.unavailable = {};

    this._bindUnlock();
  }

  AudioManager.prototype._bindUnlock = function () {
    if (typeof window === 'undefined') return;
    var self = this;
    var unlock = function () {
      self._ensureContext();
      if (self.ctx && self.ctx.state === 'suspended') {
        self.ctx.resume().catch(function () {});
      }
      if (!self.muted && self.currentBgmKey) {
        if (self.currentBgmAudio && self.currentBgmAudio.paused) {
          var p = self.currentBgmAudio.play();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } else if (!self.bgmTimer && !self.currentBgmAudio) {
          var key = self.currentBgmKey;
          self.currentBgmKey = null;
          self.playBgm(key);
        }
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  };

  AudioManager.prototype._ensureContext = function () {
    if (this.ctx) return this.ctx;
    var AudioCtx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.24;
      this.bgmGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.62;
      this.sfxGain.connect(this.masterGain);

      // 預先產生 0.5 秒白噪音緩衝（供爆炸與鼓聲使用）
      var bufSize = Math.floor(this.ctx.sampleRate * 0.5);
      this.noiseBuffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      var data = this.noiseBuffer.getChannelData(0);
      for (var i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } catch (e) {
      this.ctx = null;
    }
    return this.ctx;
  };

  AudioManager.prototype._getExternalAudio = function (key, isBgm) {
    if (!DATA || !DATA.ASSETS || !DATA.ASSETS.audio) {
      return null;
    }
    var enabled = isBgm ? (DATA.ASSETS.loadBgm === true || DATA.ASSETS.loadAudio === true) : (DATA.ASSETS.loadAudio === true);
    if (!enabled) {
      return null;
    }
    var src = DATA.ASSETS.audio[key];
    if (!src || this.unavailable[key] || typeof Audio === 'undefined') {
      return null;
    }
    var cache = isBgm ? this.bgmCache : this.sfxCache;
    if (!cache[key]) {
      var audio = new Audio();
      audio.preload = 'none';
      audio.loop = !!isBgm;
      audio.volume = isBgm ? 0.42 : 0.75;
      var self = this;
      audio.addEventListener('error', function () {
        self.unavailable[key] = true;
      });
      audio.src = src;
      cache[key] = audio;
    }
    return cache[key];
  };

  /** 播放單一合成音符 */
  AudioManager.prototype._playTone = function (freq, startTime, duration, wave, peakGain, dest, endFreq) {
    var ctx = this.ctx;
    if (!ctx || !freq || freq <= 0) return;

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = wave || 'square';
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq && endFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  };

  /** 播放過濾雜訊（鼓聲／爆炸氣浪） */
  AudioManager.prototype._playNoise = function (startTime, duration, peakGain, dest, filterType, filterFreq) {
    var ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;

    var src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    var filter = ctx.createBiquadFilter();
    filter.type = filterType || 'lowpass';
    filter.frequency.setValueAtTime(filterFreq || 1200, startTime);

    var gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + duration + 0.015);
  };

  /* ========== 音效播放 ========== */
  AudioManager.prototype.playSfx = function (key) {
    if (this.muted) return;

    // 若啟用外部 MP3 且載入成功則優先使用
    var ext = this._getExternalAudio(key, false);
    if (ext) {
      try {
        var inst = ext.cloneNode();
        inst.volume = ext.volume;
        var p = inst.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
        return;
      } catch (e) {}
    }

    var ctx = this._ensureContext();
    if (!ctx || ctx.state === 'suspended') return;
    var t = ctx.currentTime;
    var dest = this.sfxGain;

    if (key === 'sfx_place') {
      // 彈嫩放膜捲「啵咚」
      this._playTone(290, t, 0.09, 'sine', 0.45, dest, 165);
      this._playTone(520, t + 0.02, 0.06, 'triangle', 0.25, dest, 340);
    } else if (key === 'sfx_burst') {
      // 卡通封口膜爆開「砰唰！」
      this._playNoise(t, 0.28, 0.55, dest, 'bandpass', 780);
      this._playTone(190, t, 0.22, 'sawtooth', 0.42, dest, 48);
      this._playTone(420, t + 0.02, 0.14, 'triangle', 0.22, dest, 120);
    } else if (key === 'sfx_wrap') {
      // 被封膜包住「啵嚕啵嚕」氣泡聲
      this._playTone(340, t, 0.11, 'sine', 0.42, dest, 620);
      this._playTone(460, t + 0.09, 0.13, 'sine', 0.36, dest, 280);
    } else if (key === 'sfx_free') {
      // 掙脫成功清脆上升音
      this._playTone(523, t, 0.08, 'triangle', 0.35, dest);
      this._playTone(659, t + 0.07, 0.08, 'triangle', 0.35, dest);
      this._playTone(1046, t + 0.14, 0.16, 'square', 0.26, dest);
    } else if (key === 'sfx_item') {
      // 撿道具明亮 3 音琶音
      this._playTone(659, t, 0.07, 'square', 0.24, dest);
      this._playTone(784, t + 0.06, 0.07, 'square', 0.24, dest);
      this._playTone(1174, t + 0.12, 0.16, 'square', 0.28, dest);
    } else if (key === 'sfx_kick') {
      // 踢出膜捲「咻！」
      this._playTone(220, t, 0.11, 'triangle', 0.42, dest, 540);
      this._playNoise(t, 0.08, 0.22, dest, 'highpass', 1400);
    } else if (key === 'sfx_push') {
      // 推動木頭紙箱「喀擦滑動」
      this._playNoise(t, 0.14, 0.26, dest, 'bandpass', 480);
      this._playTone(145, t, 0.12, 'triangle', 0.30, dest, 110);
    } else if (key === 'sfx_out') {
      // 氣泡破掉封死出局「啵！嗚～」
      this._playTone(720, t, 0.06, 'sine', 0.42, dest, 1100);
      this._playNoise(t + 0.03, 0.12, 0.35, dest, 'highpass', 1800);
      this._playTone(520, t + 0.08, 0.32, 'sawtooth', 0.28, dest, 130);
    } else if (key === 'sfx_win') {
      // 勝利歡呼號角
      var notes = [523, 659, 784, 1046];
      for (var i = 0; i < notes.length; i++) {
        this._playTone(notes[i], t + i * 0.11, i === 3 ? 0.42 : 0.11, 'square', 0.24, dest);
      }
      this._playTone(261, t + 0.33, 0.42, 'triangle', 0.32, dest);
    } else if (key === 'sfx_click') {
      // 選單輕快「嗶」
      this._playTone(760, t, 0.045, 'triangle', 0.26, dest, 980);
    }
  };

  /* ========== BGM 循環播放 ========== */
  AudioManager.prototype.playBgm = function (key) {
    if (this.currentBgmKey === key && (this.bgmTimer || (this.currentBgmAudio && !this.currentBgmAudio.paused))) {
      return;
    }
    this.stopBgm();
    this.currentBgmKey = key;
    if (this.muted) return;

    // 若啟用外部 MP3 且存在則優先播放
    var ext = this._getExternalAudio(key, true);
    if (ext) {
      this.currentBgmAudio = ext;
      try {
        ext.currentTime = 0;
        var p = ext.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
        return;
      } catch (e) {}
    }

    var track = BGM_TRACKS[key] || BGM_TRACKS.bgm_menu;
    var ctx = this._ensureContext();
    if (!ctx) return;

    var stepMs = (60 / track.bpm / track.stepsPerBeat) * 1000;
    var self = this;
    this.bgmStep = 0;

    function tickStep() {
      if (self.muted || !self.ctx || self.ctx.state === 'suspended') return;
      var t = self.ctx.currentTime + 0.01;
      var dur = (stepMs / 1000) * 0.85;
      var idx = self.bgmStep;

      var leadNote = track.lead[idx % track.lead.length];
      if (leadNote) {
        self._playTone(midiToFreq(leadNote), t, dur, track.leadWave, 0.22, self.bgmGain);
      }

      var bassNote = track.bass[idx % track.bass.length];
      if (bassNote) {
        self._playTone(midiToFreq(bassNote), t, dur * 0.95, track.bassWave, 0.32, self.bgmGain);
      }

      var drum = track.drums[idx % track.drums.length];
      if (drum === 'k') {
        self._playTone(135, t, 0.08, 'sine', 0.38, self.bgmGain, 45);
      } else if (drum === 's') {
        self._playNoise(t, 0.075, 0.18, self.bgmGain, 'bandpass', 1900);
      } else if (drum === 'h') {
        self._playNoise(t, 0.03, 0.07, self.bgmGain, 'highpass', 5500);
      }

      self.bgmStep = (self.bgmStep + 1) % track.lead.length;
    }

    tickStep();
    this.bgmTimer = setInterval(tickStep, stepMs);
  };

  AudioManager.prototype.stopBgm = function () {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (this.currentBgmAudio) {
      try {
        this.currentBgmAudio.pause();
        this.currentBgmAudio.currentTime = 0;
      } catch (e) {}
    }
    this.currentBgmAudio = null;
    this.currentBgmKey = null;
  };

  AudioManager.prototype.setMuted = function (muted) {
    this.muted = !!muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime);
    }
    if (this.muted) {
      if (this.currentBgmAudio) {
        try { this.currentBgmAudio.pause(); } catch (e) {}
      }
    } else if (this.currentBgmKey) {
      var key = this.currentBgmKey;
      this.currentBgmKey = null;
      this.playBgm(key);
    }
  };

  AudioManager.prototype.toggleMute = function () {
    this.setMuted(!this.muted);
    return this.muted;
  };

  global.BBM_AUDIO = {
    AudioManager: AudioManager
  };
})(typeof window !== 'undefined' ? window : globalThis);
