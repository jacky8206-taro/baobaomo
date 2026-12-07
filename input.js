/**
 * 《爆爆膜》V1 操作輸入模組（input.js）
 * 統一整合電腦鍵盤（方向鍵 / WASD / 空白鍵 / 1 / E）與手機虛擬搖桿／按鈕，
 * 輸出固定格式：{ dx: -1|0|1, dy: -1|0|1, bomb: bool, item: bool }。
 */
(function (global) {
  'use strict';

  function InputManager() {
    this.keys = {};
    this.dirStack = [];
    this.touchDir = { dx: 0, dy: 0 };
    this.touchBombHeld = false;
    this.touchBombTapQueue = 0;
    this.joyPointerId = null;
    this.joyCenter = { x: 0, y: 0 };
    this.joyRadius = 46;

    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundKeyUp = this._onKeyUp.bind(this);
    this._boundBlur = this._onBlur.bind(this);

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._boundKeyDown, { passive: false });
      window.addEventListener('keyup', this._boundKeyUp);
      window.addEventListener('blur', this._boundBlur);
    }
  }

  InputManager.prototype._codeToDir = function (code) {
    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        return 'up';
      case 'ArrowDown':
      case 'KeyS':
        return 'down';
      case 'ArrowLeft':
      case 'KeyA':
        return 'left';
      case 'ArrowRight':
      case 'KeyD':
        return 'right';
      default:
        return null;
    }
  };

  InputManager.prototype._onKeyDown = function (e) {
    var code = e.code;
    if (
      code === 'ArrowUp' || code === 'ArrowDown' ||
      code === 'ArrowLeft' || code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    this.keys[code] = true;
    var dir = this._codeToDir(code);
    if (dir && this.dirStack.indexOf(dir) === -1) {
      this.dirStack.push(dir);
    }
  };

  InputManager.prototype._onKeyUp = function (e) {
    var code = e.code;
    this.keys[code] = false;
    var dir = this._codeToDir(code);
    if (dir) {
      var idx = this.dirStack.indexOf(dir);
      if (idx !== -1) {
        this.dirStack.splice(idx, 1);
      }
    }
  };

  InputManager.prototype._onBlur = function () {
    this.reset();
  };

  InputManager.prototype.reset = function () {
    this.keys = {};
    this.dirStack = [];
    this.touchDir = { dx: 0, dy: 0 };
    this.touchBombHeld = false;
    this.touchBombTapQueue = 0;
    this.joyPointerId = null;
  };

  /**
   * 綁定手機虛擬搖桿與右側大按鈕
   */
  InputManager.prototype.bindTouchControls = function (elements) {
    if (!elements) {
      return;
    }
    var self = this;
    var joyBase = elements.joyBase;
    var joyKnob = elements.joyKnob;
    var bombBtn = elements.bombBtn;

    function updateKnob(dxPx, dyPx) {
      if (!joyKnob) {
        return;
      }
      joyKnob.style.transform = 'translate(' + dxPx.toFixed(1) + 'px, ' + dyPx.toFixed(1) + 'px)';
    }

    function computeJoyDir(clientX, clientY) {
      var vx = clientX - self.joyCenter.x;
      var vy = clientY - self.joyCenter.y;
      var dist = Math.sqrt(vx * vx + vy * vy);
      var maxR = self.joyRadius;
      var clampedX = dist > maxR ? (vx / dist) * maxR : vx;
      var clampedY = dist > maxR ? (vy / dist) * maxR : vy;
      updateKnob(clampedX, clampedY);

      var deadzone = 12;
      if (dist < deadzone) {
        self.touchDir = { dx: 0, dy: 0 };
        if (joyBase) joyBase.removeAttribute('data-dir');
        return;
      }
      // 四方向對齊（取主軸）
      if (Math.abs(vx) >= Math.abs(vy)) {
        self.touchDir = { dx: vx > 0 ? 1 : -1, dy: 0 };
        if (joyBase) joyBase.setAttribute('data-dir', vx > 0 ? 'right' : 'left');
      } else {
        self.touchDir = { dx: 0, dy: vy > 0 ? 1 : -1 };
        if (joyBase) joyBase.setAttribute('data-dir', vy > 0 ? 'down' : 'up');
      }
    }

    if (joyBase) {
      joyBase.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (self.joyPointerId !== null) {
          return;
        }
        self.joyPointerId = e.pointerId;
        if (joyBase.setPointerCapture) {
          try { joyBase.setPointerCapture(e.pointerId); } catch (err) {}
        }
        var rect = joyBase.getBoundingClientRect();
        self.joyCenter = {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.5
        };
        self.joyRadius = Math.max(32, rect.width * 0.34);
        computeJoyDir(e.clientX, e.clientY);
      });

      joyBase.addEventListener('pointermove', function (e) {
        if (e.pointerId !== self.joyPointerId) {
          return;
        }
        e.preventDefault();
        computeJoyDir(e.clientX, e.clientY);
      });

      var endJoy = function (e) {
        if (e.pointerId !== self.joyPointerId) {
          return;
        }
        self.joyPointerId = null;
        self.touchDir = { dx: 0, dy: 0 };
        if (joyBase) joyBase.removeAttribute('data-dir');
        updateKnob(0, 0);
      };
      joyBase.addEventListener('pointerup', endJoy);
      joyBase.addEventListener('pointercancel', endJoy);
    }

    if (bombBtn) {
      bombBtn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        self.touchBombHeld = true;
        self.touchBombTapQueue += 1;
        bombBtn.classList.add('is-pressed');
      });
      var endBomb = function () {
        self.touchBombHeld = false;
        bombBtn.classList.remove('is-pressed');
      };
      bombBtn.addEventListener('pointerup', endBomb);
      bombBtn.addEventListener('pointercancel', endBomb);
      bombBtn.addEventListener('pointerleave', endBomb);
    }
  };

  /**
   * 取得目前統一動作格式（每個固定時間步呼叫一次）
   */
  InputManager.prototype.getInput = function () {
    var dx = 0;
    var dy = 0;

    // 鍵盤方向（以最後按下的方向優先，符合直覺）
    if (this.dirStack.length > 0) {
      var activeDir = this.dirStack[this.dirStack.length - 1];
      if (activeDir === 'left') dx = -1;
      else if (activeDir === 'right') dx = 1;
      else if (activeDir === 'up') dy = -1;
      else if (activeDir === 'down') dy = 1;
    }

    // 虛擬搖桿覆寫（若正在推動）
    if (this.touchDir.dx !== 0 || this.touchDir.dy !== 0) {
      dx = this.touchDir.dx;
      dy = this.touchDir.dy;
    }

    var bomb = !!this.keys['Space'] || this.touchBombHeld || this.touchBombTapQueue > 0;
    if (this.touchBombTapQueue > 0) {
      this.touchBombTapQueue -= 1;
    }

    return {
      dx: dx,
      dy: dy,
      bomb: bomb
    };
  };

  global.BBM_INPUT = {
    InputManager: InputManager
  };
})(typeof window !== 'undefined' ? window : globalThis);
