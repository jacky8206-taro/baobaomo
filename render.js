/**
 * 《爆爆膜》V1 畫面繪製與特效模組（render.js）
 * 只讀 engine 狀態並接收事件清單播放特效。
 * 所有圖片皆透過 data.js 的 ASSETS 清單載入；檔案缺少時自動退回 Q 版粗描邊佔位繪圖，絕不報錯。
 */
(function (global) {
  'use strict';

  var DATA = global.BBM_DATA;
  var TILE = DATA.TILE;
  var CFG = DATA.GAME_CONFIG;

  function AssetStore() {
    this.images = {};
    this.portraits = {};
    this.charSprites = {};
  }

  AssetStore.prototype.loadAll = function () {
    var self = this;

    // 1. 載入 ASSETS.images（僅在已啟用可選圖檔時載入，避免缺圖產生瀏覽器 404 訊息）
    if (DATA.ASSETS.loadOptionalImages) {
      var imgMap = DATA.ASSETS.images;
      Object.keys(imgMap).forEach(function (key) {
        self._loadImage(imgMap[key], function (img) {
          self.images[key] = img;
        });
      });
    }

    // 2. 載入十位角色的五張姿勢與狀態圖（down / up / side / wrap / out）
    var poses = ['down', 'up', 'side', 'wrap', 'out'];
    DATA.CHARACTERS.forEach(function (ch) {
      poses.forEach(function (pose) {
        var tpl = DATA.ASSETS.characterTemplates[pose];
        if (!tpl) return;
        var path = tpl.replace('{id}', ch.id);
        self._loadImage(path, function (img) {
          self.charSprites[ch.id + '_' + pose] = img;
          // 尚未製作 ch_{id}.webp 前，以 down 站姿作為頭像暫代
          if (pose === 'down' && !self.portraits[ch.id]) {
            self.portraits[ch.id] = img;
          }
        });
      });

      // 若 portrait 欄位已指向專屬立繪（非 chr_{id}_down.png），則嘗試載入並覆蓋
      if (ch.portrait && ch.portrait !== ('chr_' + ch.id + '_down.png')) {
        self._loadWithFallbacks(
          DATA.ASSETS.portraitDirs.map(function (dir) { return dir + ch.portrait; }),
          function (img) {
            self.portraits[ch.id] = img;
          }
        );
      }
    });
  };

  AssetStore.prototype._loadImage = function (src, onLoaded) {
    if (typeof Image === 'undefined') return;
    var img = new Image();
    img.onload = function () {
      if (img.naturalWidth > 0) {
        onLoaded(img);
      }
    };
    img.onerror = function () {
      // 檔案不存在時靜默退回佔位繪圖
    };
    img.src = src;
  };

  AssetStore.prototype._loadWithFallbacks = function (paths, onLoaded) {
    if (typeof Image === 'undefined' || !paths || paths.length === 0) return;
    var idx = 0;
    function tryNext() {
      if (idx >= paths.length) return;
      var img = new Image();
      img.onload = function () {
        if (img.naturalWidth > 0) {
          onLoaded(img);
        } else {
          idx++;
          tryNext();
        }
      };
      img.onerror = function () {
        idx++;
        tryNext();
      };
      img.src = paths[idx];
    }
    tryNext();
  };

  function Renderer(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.assets = assets || new AssetStore();
    this.width = CFG.GRID_COLS * CFG.TILE_SIZE;
    this.height = CFG.GRID_ROWS * CFG.TILE_SIZE;
    this.canvas.width = this.width;
    this.canvas.height = this.height;

    this.particles = [];
    this.floatingTexts = [];
    this.shakeTimer = 0;
    this.shakeMagnitude = 0;
    this.visualTime = 0;
  }

  Renderer.prototype.resetEffects = function () {
    this.particles = [];
    this.floatingTexts = [];
    this.shakeTimer = 0;
    this.shakeMagnitude = 0;
    this.visualTime = 0;
  };

  Renderer.prototype.consumeEvents = function (events, state) {
    if (!events || events.length === 0) return;
    var ts = CFG.TILE_SIZE;

    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (ev.type === 'bomb_exploded') {
        this.shakeTimer = 0.16;
        this.shakeMagnitude = Math.min(7, 3 + ev.range * 0.6);
        this._spawnBurstParticles((ev.col + 0.5) * ts, (ev.row + 0.5) * ts, '#38bdf8', 14);
      } else if (ev.type === 'box_broken') {
        this._spawnBurstParticles((ev.col + 0.5) * ts, (ev.row + 0.5) * ts, '#f59e0b', 10);
      } else if (ev.type === 'bush_broken') {
        this._spawnBurstParticles((ev.col + 0.5) * ts, (ev.row + 0.5) * ts, '#22c55e', 12);
      } else if (ev.type === 'item_picked') {
        var itemDef = DATA.ITEM_BY_ID[ev.itemId];
        var label = itemDef ? itemDef.name + '!' : '道具!';
        this._spawnFloatingText((ev.col + 0.5) * ts, ev.row * ts + 8, label, itemDef ? itemDef.color : '#10b981');
      } else if (ev.type === 'player_wrapped') {
        this._spawnBurstParticles(ev.x, ev.y, '#e0f2fe', 12);
        this._spawnFloatingText(ev.x, ev.y - 24, '被纏住了!', '#ef4444');
      } else if (ev.type === 'player_freed') {
        this._spawnBurstParticles(ev.x, ev.y, '#22c55e', 14);
        this._spawnFloatingText(ev.x, ev.y - 26, '掙脫成功!', '#16a34a');
      } else if (ev.type === 'player_eliminated') {
        this._spawnBurstParticles(ev.x, ev.y, '#f43f5e', 20);
        this.shakeTimer = 0.22;
        this.shakeMagnitude = 6;
        var pl = state && state.players[ev.playerId];
        var outLabel = (pl ? pl.name : '玩家') + ' 出局!';
        this._spawnFloatingText(ev.x, ev.y - 28, outLabel, '#dc2626');
      } else if (ev.type === 'sudden_death') {
        this._spawnFloatingText(this.width * 0.5, this.height * 0.42, '封口機加速！最後決勝！', '#f97316', 1.8);
      }
    }
  };

  Renderer.prototype._spawnBurstParticles = function (x, y, color, count) {
    for (var i = 0; i < count; i++) {
      var angle = (Math.PI * 2 * i) / count + (i % 3) * 0.2;
      var speed = 65 + (i % 5) * 28;
      this.particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 3.5 + (i % 4) * 1.5,
        color: i % 3 === 0 ? '#ffffff' : color,
        life: 0.35 + (i % 3) * 0.08,
        maxLife: 0.45
      });
    }
  };

  Renderer.prototype._spawnFloatingText = function (x, y, text, color, duration) {
    this.floatingTexts.push({
      x: x,
      y: y,
      text: text,
      color: color || '#ffffff',
      life: duration || 1.0,
      maxLife: duration || 1.0
    });
  };

  Renderer.prototype.updateEffects = function (dt) {
    this.visualTime += dt;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }
    for (var i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
    for (var j = this.floatingTexts.length - 1; j >= 0; j--) {
      var ft = this.floatingTexts[j];
      ft.y -= 28 * dt;
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(j, 1);
      }
    }
  };

  Renderer.prototype.render = function (state, localPlayerId) {
    this.localPlayerId = (localPlayerId !== undefined && localPlayerId !== null) ? localPlayerId : 0;
    var ctx = this.ctx;
    var mapDef = DATA.MAP_BY_ID[state.mapId] || DATA.MAPS[0];
    var theme = mapDef.theme;

    ctx.save();
    ctx.clearRect(0, 0, this.width, this.height);

    // 輕微震動特效
    if (this.shakeTimer > 0) {
      var mag = this.shakeMagnitude * (this.shakeTimer / 0.22);
      var sx = Math.sin(this.visualTime * 90) * mag;
      var sy = Math.cos(this.visualTime * 110) * mag;
      ctx.translate(sx, sy);
    }

    // 1. 地板
    this._drawFloor(ctx, state, mapDef);

    // 2. 道具
    this._drawItems(ctx, state);

    // 3. 不可破壞建築／船桅、可破壞木箱／木桶、破碎殘影
    this._drawTilesAndObjects(ctx, state, mapDef);

    // 5. 膜捲（炸彈）
    this._drawBombs(ctx, state);

    // 6. 封膜噴射特效
    this._drawBlasts(ctx, state);

    // 6. 角色小人（依 Y 排序呈現前後景深）
    this._drawPlayers(ctx, state);

    // 7. 圓形草叢覆蓋層（畫在角色與膜捲上層，讓角色可以真正躲進草叢！）
    this._drawBushOverlay(ctx, state, mapDef);

    // 8. 粒子與浮動提示字
    this._drawParticles(ctx);
    this._drawFloatingTexts(ctx);

    ctx.restore();
  };

  Renderer.prototype._drawFloor = function (ctx, state, mapDef) {
    var ts = state.tileSize;
    var theme = mapDef.theme;
    var style = mapDef.style || 'village';
    var vmap = mapDef.visualMap || null;
    var layout = mapDef.layout || null;
    var imgA = this.assets.images.tile_floor_a;
    var imgB = this.assets.images.tile_floor_b;

    for (var r = 0; r < state.rows; r++) {
      var vline = vmap ? (vmap[r] || '') : '';
      var lline = layout ? (layout[r] || '') : '';
      for (var c = 0; c < state.cols; c++) {
        var x = c * ts;
        var y = r * ts;
        var isEven = (r + c) % 2 === 0;
        var img = isEven ? imgA : imgB;
        if (img) {
          ctx.drawImage(img, x, y, ts, ts);
          continue;
        }

        var vch = vline.charAt(c);
        var lch = lline.charAt(c);
        var isRoad = (vch === 'R' || vch === 'Z' || lch === 'R' || (style === 'village' && c >= 6 && c <= 8));

        if (style === 'village' && isRoad) {
          // 村 10 中央柏油馬路與斑馬線
          ctx.fillStyle = isEven ? theme.roadA : theme.roadB;
          ctx.fillRect(x, y, ts, ts);
          // 兩側微暗路緣
          if (c === 6) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
            ctx.fillRect(x, y, 3, ts);
          } else if (c === 8) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
            ctx.fillRect(x + ts - 3, y, 3, ts);
          }
          // 中央白色虛線
          if (c === 7 && vch !== 'Z') {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.fillRect(x + ts * 0.45, y + 10, ts * 0.1, ts - 20);
          }
          // 白色斑馬線
          if (vch === 'Z') {
            ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
            for (var s = 0; s < 3; s++) {
              ctx.fillRect(x + 5 + s * 14, y + 6, 9, ts - 12);
            }
          }
        } else if (style === 'pirate') {
          // 海盜船 14 號木質甲板（暖金橫向木條＋深棕木縫）
          ctx.fillStyle = isEven ? theme.floorA : theme.floorB;
          ctx.fillRect(x, y, ts, ts);
          ctx.strokeStyle = theme.floorLine;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x, y + ts * 0.25);
          ctx.lineTo(x + ts, y + ts * 0.25);
          ctx.moveTo(x, y + ts * 0.5);
          ctx.lineTo(x + ts, y + ts * 0.5);
          ctx.moveTo(x, y + ts * 0.75);
          ctx.lineTo(x + ts, y + ts * 0.75);
          ctx.stroke();
          // 甲板接縫與木釘
          ctx.fillStyle = 'rgba(92, 45, 12, 0.28)';
          ctx.fillRect(x + 4, y + 4, 2.5, 2.5);
          ctx.fillRect(x + ts - 7, y + ts * 0.5 + 4, 2.5, 2.5);
        } else {
          // 村莊 10 號樂高草皮（亮綠底＋2×2 浮雕圓點）
          ctx.fillStyle = isEven ? theme.floorA : theme.floorB;
          ctx.fillRect(x, y, ts, ts);
          ctx.strokeStyle = theme.floorLine;
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
          var dotOff = [ts * 0.27, ts * 0.73];
          for (var dy = 0; dy < 2; dy++) {
            for (var dx = 0; dx < 2; dx++) {
              ctx.beginPath();
              ctx.arc(x + dotOff[dx], y + dotOff[dy] + 1, 5.2, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(42, 108, 18, 0.35)';
              ctx.fill();
              ctx.beginPath();
              ctx.arc(x + dotOff[dx], y + dotOff[dy], 4.8, 0, Math.PI * 2);
              ctx.fillStyle = '#92de47';
              ctx.fill();
            }
          }
        }
      }
    }
  };

  Renderer.prototype._drawMachineLanes = function (ctx, state) {
    var ts = state.tileSize;
    var pulse = 0.5 + 0.5 * Math.sin(this.visualTime * 18);

    for (var i = 0; i < state.machines.length; i++) {
      var m = state.machines[i];
      if (m.state === 'idle') continue;

      var x = m.axis === 'row' ? 0 : m.col * ts;
      var y = m.axis === 'row' ? m.row * ts : 0;
      var w = m.axis === 'row' ? this.width : ts;
      var h = m.axis === 'row' ? ts : this.height;

      if (m.state === 'warn') {
        ctx.save();
        ctx.fillStyle = 'rgba(239, 68, 68, ' + (0.18 + pulse * 0.28).toFixed(2) + ')';
        ctx.fillRect(x, y, w, h);

        // 閃爍紅框與斜紋警示
        ctx.strokeStyle = 'rgba(220, 38, 38, ' + (0.55 + pulse * 0.45).toFixed(2) + ')';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
        ctx.restore();
      } else if (m.state === 'press') {
        ctx.save();
        // 高亮半透明封口膜整排壓過特效
        var grad = m.axis === 'row'
          ? ctx.createLinearGradient(0, y, 0, y + h)
          : ctx.createLinearGradient(x, 0, x + w, 0);
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
        grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.92)');
        grad.addColorStop(1, 'rgba(236, 72, 153, 0.82)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
        ctx.restore();
      }
    }
  };

  Renderer.prototype._drawTilesAndObjects = function (ctx, state, mapDef) {
    var ts = state.tileSize;
    var theme = mapDef.theme;
    var style = mapDef.style || 'village';
    var vmap = mapDef.visualMap || null;
    var shelfImg = this.assets.images.tile_shelf;
    var boxImg = this.assets.images.tile_box;
    var boxBreakImg = this.assets.images.tile_box_break;

    // 紙箱／木桶破碎殘影
    for (var bi = 0; bi < state.brokenBoxes.length; bi++) {
      var bb = state.brokenBoxes[bi];
      var alpha = Math.max(0, bb.timer / bb.maxTimer);
      var bx = bb.col * ts;
      var by = bb.row * ts;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (boxBreakImg && !bb.isBush) {
        ctx.drawImage(boxBreakImg, bx, by, ts, ts);
      } else {
        ctx.fillStyle = bb.isBush ? '#22c55e' : theme.boxTop;
        ctx.strokeStyle = bb.isBush ? '#14532d' : '#451a03';
        ctx.lineWidth = 2;
        var pad = (1 - alpha) * 10;
        ctx.fillRect(bx + 6 - pad * 0.4, by + 6 - pad * 0.4, ts - 12 + pad * 0.8, ts - 12 + pad * 0.8);
        ctx.strokeRect(bx + 6 - pad * 0.4, by + 6 - pad * 0.4, ts - 12 + pad * 0.8, ts - 12 + pad * 0.8);
      }
      ctx.restore();
    }

    // 記錄正在滑動中的推動紙箱目標格，避免與靜態格重疊繪製
    var slidingDest = {};
    var pushAnims = state.pushAnims || [];
    for (var pi = 0; pi < pushAnims.length; pi++) {
      var pa = pushAnims[pi];
      slidingDest[pa.toRow + ',' + pa.toCol] = true;
    }

    for (var r = 0; r < state.rows; r++) {
      var vline = vmap ? (vmap[r] || '') : '';
      for (var c = 0; c < state.cols; c++) {
        var t = state.grid[r][c];
        if (t === TILE.FLOOR || t === TILE.BUSH) continue;
        var x = c * ts;
        var y = r * ts;
        var vch = vline.charAt(c);

        if (t === TILE.SHELF) {
          if (shelfImg) {
            ctx.drawImage(shelfImg, x, y, ts, ts);
          } else {
            this._drawPlaceholderShelf(ctx, x, y, ts, theme, style, c, r, vch);
          }
        } else if (t === TILE.BOX) {
          if (boxImg) {
            ctx.drawImage(boxImg, x, y, ts, ts);
          } else {
            this._drawPlaceholderBox(ctx, x, y, ts, theme, style, c, r, vch);
          }
        } else if (t === TILE.PUSH_BOX) {
          if (slidingDest[r + ',' + c]) continue;
          this._drawPlaceholderBox(ctx, x, y, ts, theme, style, c, r, 'x');
        }
      }
    }

    // 繪製正在平滑推動滑行中的木頭 X 紙箱
    for (var paIdx = 0; paIdx < pushAnims.length; paIdx++) {
      var anim = pushAnims[paIdx];
      var progress = 1 - Math.max(0, anim.timer / anim.maxTimer);
      var ax = (anim.fromCol + (anim.toCol - anim.fromCol) * progress) * ts;
      var ay = (anim.fromRow + (anim.toRow - anim.fromRow) * progress) * ts;
      this._drawPlaceholderBox(ctx, ax, ay, ts, theme, style, anim.toCol, anim.toRow, 'x');
    }

    // 海盜船 14 號中央巨大主桅與飄揚骷髏旗（跨格立體繪製）
    if (style === 'pirate') {
      this._drawPirateMastOverlay(ctx, ts);
    }
  };

  /** 圓形草叢覆蓋層：玩家與膜捲可躲進草叢內；本地玩家躲在裡面時微透出讓自己看得到 */
  Renderer.prototype._drawBushOverlay = function (ctx, state, mapDef) {
    var ts = state.tileSize;
    var localPl = state.players[this.localPlayerId];
    var localCol = -1, localRow = -1;
    if (localPl && localPl.status !== 'out') {
      localCol = Math.floor(localPl.x / ts);
      localRow = Math.floor(localPl.y / ts);
    }

    for (var r = 0; r < state.rows; r++) {
      for (var c = 0; c < state.cols; c++) {
        if (state.grid[r][c] !== TILE.BUSH) continue;
        var x = c * ts;
        var y = r * ts;
        var isLocalInside = (c === localCol && r === localRow);
        ctx.save();
        if (isLocalInside) {
          ctx.globalAlpha = 0.55;
        }
        this._drawPlaceholderShelf(ctx, x, y, ts, mapDef.theme, 'village', c, r, 'u');
        ctx.restore();
      }
    }
  };

  Renderer.prototype._drawPlaceholderShelf = function (ctx, x, y, ts, theme, style, col, row, vch) {
    ctx.save();

    if (style === 'village') {
      // 1. 村莊松樹（t）
      if (vch === 't') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
        ctx.beginPath();
        ctx.ellipse(x + ts * 0.5, y + ts * 0.88, ts * 0.36, ts * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        // 樹幹
        ctx.fillStyle = '#78350f';
        ctx.fillRect(x + ts * 0.41, y + ts * 0.72, ts * 0.18, ts * 0.18);
        // 三層深綠錐形松樹冠
        var tiers = [
          { cy: y + ts * 0.66, rx: ts * 0.42, ry: ts * 0.22, col: '#146c2e' },
          { cy: y + ts * 0.44, rx: ts * 0.35, ry: ts * 0.22, col: '#198739' },
          { cy: y + ts * 0.22, rx: ts * 0.25, ry: ts * 0.20, col: '#22a845' }
        ];
        for (var ti = 0; ti < tiers.length; ti++) {
          var tr = tiers[ti];
          ctx.beginPath();
          ctx.moveTo(x + ts * 0.5, tr.cy - tr.ry);
          ctx.quadraticCurveTo(x + ts * 0.5 + tr.rx, tr.cy + tr.ry * 0.4, x + ts * 0.5 + tr.rx * 0.88, tr.cy + tr.ry * 0.85);
          ctx.quadraticCurveTo(x + ts * 0.5, tr.cy + tr.ry * 1.15, x + ts * 0.5 - tr.rx * 0.88, tr.cy + tr.ry * 0.85);
          ctx.quadraticCurveTo(x + ts * 0.5 - tr.rx, tr.cy + tr.ry * 0.4, x + ts * 0.5, tr.cy - tr.ry);
          ctx.closePath();
          ctx.fillStyle = tr.col;
          ctx.fill();
          ctx.strokeStyle = '#0a3a18';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        // 高光點
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.arc(x + ts * 0.44, y + ts * 0.20, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      // 2. 村莊圓形灌木／果樹（u）
      if (vch === 'u') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
        ctx.beginPath();
        ctx.ellipse(x + ts * 0.5, y + ts * 0.88, ts * 0.38, ts * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#15803d';
        ctx.strokeStyle = '#0a3a18';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x + ts * 0.5, y + ts * 0.52, ts * 0.36, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.arc(x + ts * 0.42, y + ts * 0.40, ts * 0.20, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + ts * 0.62, y + ts * 0.48, ts * 0.16, 0, Math.PI * 2);
        ctx.fill();

        // 可愛黃橘小果實
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(x + ts * 0.34, y + ts * 0.54, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + ts * 0.62, y + ts * 0.36, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + ts * 0.54, y + ts * 0.66, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        return;
      }

      // 3. 紅／黃／藍村莊斜頂小屋（1 = 紅屋, 2 = 黃屋, 3 = 藍屋）
      var roofDark = '#c2410c', roofMain = '#ef5a29', roofLight = '#ff986b';
      if (vch === '2') {
        roofDark = '#b45309'; roofMain = '#eab308'; roofLight = '#fef08a';
      } else if (vch === '3') {
        roofDark = '#1d4ed8'; roofMain = '#2563eb'; roofLight = '#93c5fd';
      }

      // 地面陰影
      ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
      ctx.fillRect(x + 4, y + ts - 8, ts - 6, 8);

      // 白色屋牆主體
      ctx.fillStyle = '#f5f2e8';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.8;
      ctx.fillRect(x + 5, y + ts * 0.44, ts - 10, ts * 0.48);
      ctx.strokeRect(x + 5, y + ts * 0.44, ts - 10, ts * 0.48);

      // 三角山牆（正面小閣樓）
      ctx.beginPath();
      ctx.moveTo(x + 5, y + ts * 0.48);
      ctx.lineTo(x + ts * 0.5, y + ts * 0.22);
      ctx.lineTo(x + ts - 5, y + ts * 0.48);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // 斜坡立體彩色屋頂
      ctx.beginPath();
      ctx.moveTo(x + 1, y + ts * 0.46);
      ctx.lineTo(x + ts * 0.5, y + 2);
      ctx.lineTo(x + ts - 1, y + ts * 0.46);
      ctx.lineTo(x + ts - 5, y + ts * 0.52);
      ctx.lineTo(x + ts * 0.5, y + 11);
      ctx.lineTo(x + 5, y + ts * 0.52);
      ctx.closePath();
      ctx.fillStyle = roofMain;
      ctx.fill();
      ctx.strokeStyle = roofDark;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // 屋頂受光亮帶與小煙囪
      ctx.fillStyle = roofLight;
      ctx.fillRect(x + ts * 0.45, y + 4, ts * 0.1, ts * 0.14);
      ctx.fillStyle = roofDark;
      ctx.fillRect(x + ts * 0.68, y + 5, 7, 10);

      // 四格小窗戶
      var wx = x + ts * 0.34, wy = y + ts * 0.58, ww = ts * 0.32, wh = ts * 0.24;
      ctx.fillStyle = '#334155';
      ctx.fillRect(wx, wy, ww, wh);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.5, wy); ctx.lineTo(wx + ww * 0.5, wy + wh);
      ctx.moveTo(wx, wy + wh * 0.5); ctx.lineTo(wx + ww, wy + wh * 0.5);
      ctx.stroke();

      ctx.restore();
      return;
    }

    // 海盜船 14 號不可破壞物件
    if (vch === 'p') {
      // 四角船頭繫纜繩柱（黑灰圓頂＋白麻繩繞柱）
      ctx.fillStyle = 'rgba(40, 18, 4, 0.36)';
      ctx.beginPath();
      ctx.ellipse(x + ts * 0.52, y + ts * 0.86, ts * 0.34, ts * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();

      // 繞在柱子下的多圈白麻繩
      for (var rope = 0; rope < 4; rope++) {
        var ry = y + ts * (0.76 - rope * 0.10);
        ctx.fillStyle = rope % 2 === 0 ? '#e2e8f0' : '#cbd5e1';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.5;
        this._roundRect(ctx, x + 9, ry - 4, ts - 18, 9, 4);
        ctx.fill();
        ctx.stroke();
      }
      // 頂部深灰鐵柱圓蓋
      ctx.beginPath();
      ctx.arc(x + ts * 0.5, y + ts * 0.30, ts * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + ts * 0.44, y + ts * 0.24, ts * 0.11, 0, Math.PI * 2);
      ctx.fillStyle = '#64748b';
      ctx.fill();
    } else if (vch === 'm' || vch === 's') {
      // 中央主桅與側翼底座（由 _drawPirateMastOverlay 繪製完整立體船桅）
      ctx.fillStyle = 'rgba(69, 26, 3, 0.25)';
      ctx.fillRect(x + 2, y + 6, ts - 4, ts - 8);
    }
    ctx.restore();
  };

  /** 海盜船 14 號中央跨格立體船桅＋捲起白帆＋飄揚海盜黑旗 */
  Renderer.prototype._drawPirateMastOverlay = function (ctx, ts) {
    var cx = 7.5 * ts;
    var baseY = 6.85 * ts;
    var wave = Math.sin(this.visualTime * 5) * 3;

    ctx.save();
    // 木頭底座平台
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2.4;
    this._roundRect(ctx, cx - ts * 0.85, baseY - 16, ts * 1.7, 22, 6);
    ctx.fill();
    ctx.stroke();

    // 左右斜向木繩梯
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - ts * 0.42, baseY - ts * 1.1); ctx.lineTo(cx - ts * 1.15, baseY + 4);
    ctx.moveTo(cx - ts * 0.22, baseY - ts * 1.1); ctx.lineTo(cx - ts * 0.82, baseY + 4);
    ctx.moveTo(cx + ts * 0.42, baseY - ts * 1.1); ctx.lineTo(cx + ts * 1.15, baseY + 4);
    ctx.moveTo(cx + ts * 0.22, baseY - ts * 1.1); ctx.lineTo(cx + ts * 0.82, baseY + 4);
    ctx.stroke();

    // 繩梯橫階
    ctx.lineWidth = 2;
    for (var st = 0; st < 4; st++) {
      var t = 0.22 + st * 0.22;
      var ly = (baseY - ts * 1.1) + t * (ts * 1.1 + 4);
      var lx1 = (cx - ts * 0.42) - t * (ts * 0.73);
      var lx2 = (cx - ts * 0.22) - t * (ts * 0.60);
      ctx.beginPath(); ctx.moveTo(lx1, ly); ctx.lineTo(lx2, ly); ctx.stroke();
      var rx1 = (cx + ts * 0.42) + t * (ts * 0.73);
      var rx2 = (cx + ts * 0.22) + t * (ts * 0.60);
      ctx.beginPath(); ctx.moveTo(rx1, ly); ctx.lineTo(rx2, ly); ctx.stroke();
    }

    // 中央粗木主桅桿
    ctx.fillStyle = '#9a4d12';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2.4;
    this._roundRect(ctx, cx - 12, baseY - ts * 2.15, 24, ts * 2.15, 8);
    ctx.fill();
    ctx.stroke();

    // 主桅高光條
    ctx.fillStyle = '#d97706';
    ctx.fillRect(cx - 5, baseY - ts * 2.0, 6, ts * 1.9);

    // 橫桁木桿與捲起的白帆布
    var yardY = baseY - ts * 1.25;
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2.2;
    this._roundRect(ctx, cx - ts * 1.35, yardY - 6, ts * 2.7, 12, 6);
    ctx.fill();
    ctx.stroke();

    // 三段鼓鼓的捲起白帆
    var sailXs = [cx - ts * 0.82, cx, cx + ts * 0.82];
    for (var si = 0; si < sailXs.length; si++) {
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(sailXs[si], yardY + 11, ts * 0.42, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 桅頂旗桿與飄揚黑色海盜旗
    var flagTop = baseY - ts * 2.65;
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, baseY - ts * 2.1);
    ctx.lineTo(cx, flagTop);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, flagTop, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.stroke();

    // 黑旗本體
    ctx.beginPath();
    ctx.moveTo(cx + 2, flagTop + 4);
    ctx.quadraticCurveTo(cx + 22, flagTop + 2 + wave, cx + 42, flagTop + 6 - wave * 0.6);
    ctx.lineTo(cx + 42, flagTop + 30 - wave * 0.6);
    ctx.quadraticCurveTo(cx + 22, flagTop + 26 + wave, cx + 2, flagTop + 30);
    ctx.closePath();
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 旗上白色小骷髏標記
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx + 22, flagTop + 16 + wave * 0.3, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.fillRect(cx + 19, flagTop + 14 + wave * 0.3, 2, 2);
    ctx.fillRect(cx + 23, flagTop + 14 + wave * 0.3, 2, 2);

    ctx.restore();
  };

  Renderer.prototype._drawPlaceholderBox = function (ctx, x, y, ts, theme, style, col, row, vch) {
    ctx.save();
    var faceH = 11; // 2.5D 立體前牆厚度

    if (style === 'village' && (vch === 'r' || vch === 'o')) {
      // 村 10：紅／橘 2.5D 樂高積木塊（頂面 2×2 凸點）
      var isRed = (vch === 'r');
      var topCol = isRed ? '#f04b24' : '#f59e0b';
      var sideCol = isRed ? '#b32d0e' : '#b45309';
      var studTop = isRed ? '#ff7c57' : '#fcd34d';
      var studRim = isRed ? '#c73612' : '#d97706';

      // 前方立體厚牆
      ctx.fillStyle = sideCol;
      this._roundRect(ctx, x + 1, y + ts - faceH - 1, ts - 2, faceH + 1, 4);
      ctx.fill();

      // 頂面
      ctx.fillStyle = topCol;
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 1.4;
      this._roundRect(ctx, x + 1, y + 1, ts - 2, ts - faceH, 5);
      ctx.fill();
      ctx.stroke();

      // 2×2 樂高凸點
      var sxOff = [ts * 0.29, ts * 0.71];
      var syOff = [ts * 0.24, ts * 0.56];
      for (var sy = 0; sy < 2; sy++) {
        for (var sx = 0; sx < 2; sx++) {
          ctx.beginPath();
          ctx.arc(x + sxOff[sx], y + syOff[sy] + 1.5, 6.2, 0, Math.PI * 2);
          ctx.fillStyle = studRim;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x + sxOff[sx], y + syOff[sy], 5.6, 0, Math.PI * 2);
          ctx.fillStyle = studTop;
          ctx.fill();
        }
      }
      ctx.restore();
      return;
    }

    if (vch === 'x' || vch === 'c') {
      // 村 10／海盜 14 通用：2.5D 淡黃木頭 X 交叉木箱
      var isPirateCrate = (vch === 'c');
      var cTop = isPirateCrate ? '#e3c47d' : '#f2b830';
      var cSide = isPirateCrate ? '#9c7735' : '#9c6211';
      var cInner = isPirateCrate ? '#cca95e' : '#d6971c';

      // 立體前牆
      ctx.fillStyle = cSide;
      ctx.fillRect(x + 2, y + ts - faceH - 1, ts - 4, faceH);
      ctx.strokeStyle = '#5c3409';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 2, y + ts - faceH - 1, ts - 4, faceH);

      // 頂面外框
      ctx.fillStyle = cTop;
      ctx.fillRect(x + 2, y + 2, ts - 4, ts - faceH - 2);
      ctx.strokeRect(x + 2, y + 2, ts - 4, ts - faceH - 2);

      // 內凹木板＋X 交叉木條
      var ix = x + 7, iy = y + 6, iw = ts - 14, ih = ts - faceH - 10;
      ctx.fillStyle = cInner;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.strokeStyle = '#784812';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ix + 1, iy + 1); ctx.lineTo(ix + iw - 1, iy + ih - 1);
      ctx.moveTo(ix + iw - 1, iy + 1); ctx.lineTo(ix + 1, iy + ih - 1);
      ctx.stroke();
      ctx.strokeStyle = '#5c3409';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(ix, iy, iw, ih);
      ctx.restore();
      return;
    }

    // 海盜船 14 號：金黃／琥珀 2.5D 光滑立體木方塊（y / k）
    var isLightGold = (vch === 'y' || ((col + row) % 2 === 0 && vch !== 'k'));
    var bTop = isLightGold ? '#f7c538' : '#e69d22';
    var bSide = isLightGold ? '#b57112' : '#96560c';
    var bHi = isLightGold ? '#fef08a' : '#fcd34d';

    ctx.fillStyle = bSide;
    ctx.fillRect(x + 1, y + ts - faceH - 1, ts - 2, faceH + 1);

    ctx.fillStyle = bTop;
    ctx.fillRect(x + 1, y + 1, ts - 2, ts - faceH - 1);

    // 頂部反光邊與深色邊線
    ctx.fillStyle = bHi;
    ctx.fillRect(x + 3, y + 2, ts - 6, 4);
    ctx.strokeStyle = '#6b3b07';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x + 1, y + 1, ts - 2, ts - 2);
    ctx.beginPath();
    ctx.moveTo(x + 1, y + ts - faceH);
    ctx.lineTo(x + ts - 1, y + ts - faceH);
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype._drawPlaceholderMachine = function (ctx, x, y, ts, mc) {
    ctx.save();
    var bodyColor = mc.state === 'press' ? '#ec4899' : (mc.state === 'warn' ? '#ef4444' : '#334155');
    var lightColor = mc.state === 'press' ? '#38bdf8' : (mc.state === 'warn' ? '#fde047' : '#22c55e');

    // 機台外殼
    ctx.fillStyle = bodyColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    this._roundRect(ctx, x + 3, y + 3, ts - 6, ts - 6, 9);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    this._roundRect(ctx, x + 3, y + 3, ts - 6, ts - 6, 9);
    ctx.stroke();

    // 噴口方向箭頭
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mc.axis === 'row' ? '↔' : '↕', x + ts * 0.5, y + ts * 0.62);

    // 狀態警示燈
    ctx.beginPath();
    ctx.arc(x + ts * 0.5, y + ts * 0.28, 6, 0, Math.PI * 2);
    ctx.fillStyle = lightColor;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype._drawItems = function (ctx, state) {
    var ts = state.tileSize;
    var bob = Math.sin(this.visualTime * 5) * 3;

    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      var def = DATA.ITEM_BY_ID[it.itemId];
      if (!def) continue;
      var cx = (it.col + 0.5) * ts;
      var cy = (it.row + 0.5) * ts + bob;
      var img = this.assets.images[def.assetKey];

      ctx.save();
      // 柔和地面光圈
      ctx.beginPath();
      ctx.ellipse(cx, (it.row + 0.82) * ts, 14, 5, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
      ctx.fill();

      if (img) {
        ctx.drawImage(img, cx - 18, cy - 18, 36, 36);
      } else {
        // Q 版粗白外框道具圓章
        ctx.beginPath();
        ctx.arc(cx, cy, 16, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, 13.5, 0, Math.PI * 2);
        ctx.fillStyle = def.color;
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(def.shortName, cx, cy + 0.5);
      }
      ctx.restore();
    }
  };

  Renderer.prototype._drawBombs = function (ctx, state) {
    var bombImg = this.assets.images.bomb_roll;

    for (var i = 0; i < state.bombs.length; i++) {
      var b = state.bombs[i];
      var urgency = 1 - Math.max(0, b.fuseTimer / b.maxFuse);
      var pulseFreq = 8 + urgency * 18;
      var scale = 1 + Math.sin(this.visualTime * pulseFreq) * (0.06 + urgency * 0.08);
      var ch = DATA.CHARACTER_BY_ID[b.charId];

      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(scale, scale);

      // 地面陰影
      ctx.beginPath();
      ctx.ellipse(0, 15, 15, 6, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
      ctx.fill();

      if (bombImg) {
        ctx.drawImage(bombImg, -20, -20, 40, 40);
      } else {
        // 封口膜捲佔位：白色粗描邊 + 亮面塑膠膜捲筒 + 紙芯 + 火花
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 18.5, 0, Math.PI * 2);
        ctx.fill();

        // 膜捲本體（漸層反光）
        var grad = ctx.createRadialGradient(-5, -6, 2, 0, 0, 17);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.55, '#bae6fd');
        grad.addColorStop(1, '#38bdf8');
        ctx.fillStyle = grad;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 紙管中心孔（帶角色代表色環）
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = ch ? ch.color : '#b45309';
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // 危險紅閃光（快爆時）
        if (urgency > 0.65 && Math.sin(this.visualTime * 34) > 0) {
          ctx.beginPath();
          ctx.arc(0, 0, 16, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.42)';
          ctx.fill();
        }

        // 頂部倒數火花
        ctx.beginPath();
        ctx.arc(10, -13, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = urgency > 0.6 ? '#ef4444' : '#facc15';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  Renderer.prototype._drawBlasts = function (ctx, state) {
    var ts = state.tileSize;
    var imgCenter = this.assets.images.fx_wrap_center;
    var imgH = this.assets.images.fx_wrap_h;
    var imgV = this.assets.images.fx_wrap_v;
    var imgEnd = this.assets.images.fx_wrap_end;

    for (var i = 0; i < state.blasts.length; i++) {
      var bl = state.blasts[i];
      var ratio = Math.max(0, bl.timer / bl.maxTimer);
      var x = bl.col * ts;
      var y = bl.row * ts;

      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.45);

      var chosenImg = null;
      if (bl.kind === 'center') chosenImg = imgCenter;
      else if (bl.kind === 'h') chosenImg = imgH;
      else if (bl.kind === 'v') chosenImg = imgV;
      else chosenImg = imgEnd;

      if (chosenImg) {
        ctx.drawImage(chosenImg, x, y, ts, ts);
      } else {
        // 卡通高光透明封口膜噴射效果
        var pad = (1 - ratio) * 6;
        var thick = ts - 8 - pad;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;

        if (bl.kind === 'center') {
          ctx.beginPath();
          ctx.arc(x + ts * 0.5, y + ts * 0.5, ts * 0.48, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.arc(x + ts * 0.5, y + ts * 0.5, ts * 0.25, 0, Math.PI * 2);
          ctx.fill();
        } else if (bl.kind === 'h' || bl.dir === 'left' || bl.dir === 'right') {
          this._roundRect(ctx, x + 1, y + (ts - thick) * 0.5, ts - 2, thick, 10);
          ctx.fill();
          ctx.stroke();
          // 塑膠反光條
          ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.fillRect(x + 4, y + ts * 0.36, ts - 8, 6);
        } else {
          this._roundRect(ctx, x + (ts - thick) * 0.5, y + 1, thick, ts - 2, 10);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.fillRect(x + ts * 0.36, y + 4, 6, ts - 8);
        }
      }
      ctx.restore();
    }
  };

  Renderer.prototype._drawPlayers = function (ctx, state) {
    var sorted = state.players.slice().sort(function (a, b) {
      return a.y - b.y;
    });

    for (var i = 0; i < sorted.length; i++) {
      var pl = sorted[i];
      if (pl.status === 'out' && pl.outAnimTimer <= 0) {
        continue;
      }
      this._drawSinglePlayer(ctx, pl);
    }
  };

  Renderer.prototype._drawSinglePlayer = function (ctx, pl) {
    var ch = DATA.CHARACTER_BY_ID[pl.charId] || DATA.CHARACTERS[0];
    var portrait = this.assets.portraits[pl.charId];
    var bob = pl.moving ? Math.abs(Math.sin(pl.animTime * 14)) * 4 : Math.sin(this.visualTime * 4 + pl.id) * 1.2;

    // 角色圖規格：256x256，腳底位於 y=236（比例 236/256），放大至經典爆爆王比例（約 74px）更清晰好辨認
    var FOOT_RATIO = 236 / 256;
    var FOOT_Y = 20;
    var NORMAL_SIZE = 74;
    var STATE_SIZE = 78;
    var SLOT_RING_COLORS = ['#facc15', '#38bdf8', '#f472b6', '#a3e635'];
    var ringColor = SLOT_RING_COLORS[pl.slot % SLOT_RING_COLORS.length] || ch.color;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.translate(pl.x, pl.y);

    // 出局「被封起來」縮小淡出動畫
    if (pl.status === 'out') {
      var outRatio = Math.max(0, pl.outAnimTimer / 0.85);
      ctx.globalAlpha = outRatio;
      ctx.scale(0.55 + outRatio * 0.45, 0.55 + outRatio * 0.45);

      var outImg = this.assets.charSprites[pl.charId + '_out'];
      if (outImg) {
        var outTop = FOOT_Y - STATE_SIZE * FOOT_RATIO;
        ctx.drawImage(outImg, -STATE_SIZE * 0.5, outTop, STATE_SIZE, STATE_SIZE);
      } else {
        ctx.fillStyle = 'rgba(186, 230, 253, 0.88)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.5;
        this._roundRect(ctx, -20, -24, 40, 42, 10);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-16, -16);
        ctx.lineTo(16, 12);
        ctx.moveTo(16, -16);
        ctx.lineTo(-16, 12);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    // 腳下陰影與 1P~4P 玩家外圈顏色
    ctx.beginPath();
    ctx.ellipse(0, FOOT_Y, 19, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(0, FOOT_Y, 19, 8, 0, 0, Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = pl.isHuman ? 3.2 : 2.4;
    ctx.stroke();

    // 無敵閃爍光環
    if (pl.invincibleTimer > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, -14, 33, 0, Math.PI * 2);
      ctx.strokeStyle = Math.sin(this.visualTime * 28) > 0 ? '#facc15' : '#ffffff';
      ctx.lineWidth = 3.4;
      ctx.stroke();
      ctx.restore();
    }

    // 被封膜纏住狀態：顯示氣泡圖（chr_{id}_wrap.png）+ 晃動 + 掙脫進度條與倒數
    if (pl.status === 'wrapped') {
      var wrapImg = this.assets.charSprites[pl.charId + '_wrap'];
      var wobble = 1 + Math.sin(this.visualTime * 16) * 0.05;

      if (wrapImg) {
        ctx.save();
        ctx.translate(0, FOOT_Y);
        ctx.scale(wobble, 2 - wobble);
        ctx.drawImage(wrapImg, -STATE_SIZE * 0.5, -STATE_SIZE * FOOT_RATIO, STATE_SIZE, STATE_SIZE);
        ctx.restore();
      } else {
        // 缺圖時退回原本佔位繪圖 + 氣泡
        this._drawPlaceholderBody(ctx, pl, ch, portrait, bob);
        ctx.save();
        ctx.scale(wobble, 2 - wobble);
        ctx.beginPath();
        ctx.arc(0, -6, 23, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(186, 230, 253, 0.56)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }

      // 掙脫進度條與倒數秒數（若位於最上方第 0 列，改顯示於腳下避免被畫布上緣裁切）
      var barW = 48;
      var barH = 8;
      var barX = -barW * 0.5;
      var nearTop = pl.y < 78;
      var barY = nearTop ? (FOOT_Y + 6) : -60;
      var textY = nearTop ? (barY + barH + 13) : (barY - 6);
      var prog = Math.min(1, pl.struggleProgress / pl.struggleTarget);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      this._roundRect(ctx, barX - 2, barY - 2, barW + 4, barH + 4, 5);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      if (prog > 0) {
        this._roundRect(ctx, barX, barY, barW * prog, barH, 3);
        ctx.fill();
      }

      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      var secText = pl.wrapTimer.toFixed(1) + 's';
      ctx.strokeText(secText, 0, textY);
      ctx.fillStyle = pl.wrapTimer < 1.8 ? '#fca5a5' : '#fef08a';
      ctx.fillText(secText, 0, textY);

      ctx.restore();
      return;
    }

    // 正常存活狀態：依移動方向選擇姿勢圖（往下或靜止 → down；往上 → up；往右 → side；往左 → side 鏡像）
    var poseKey = 'down';
    var flipX = false;
    if (pl.moving) {
      if (pl.dir === 'up') {
        poseKey = 'up';
      } else if (pl.dir === 'right') {
        poseKey = 'side';
      } else if (pl.dir === 'left') {
        poseKey = 'side';
        flipX = true;
      } else {
        poseKey = 'down';
      }
    }

    var spriteImg = this.assets.charSprites[pl.charId + '_' + poseKey] || this.assets.charSprites[pl.charId + '_down'];

    if (spriteImg) {
      ctx.save();
      ctx.translate(0, -bob);
      if (flipX) {
        ctx.scale(-1, 1);
      }
      var drawTop = FOOT_Y - NORMAL_SIZE * FOOT_RATIO;
      ctx.drawImage(spriteImg, -NORMAL_SIZE * 0.5, drawTop, NORMAL_SIZE, NORMAL_SIZE);
      ctx.restore();
    } else {
      this._drawPlaceholderBody(ctx, pl, ch, portrait, bob);
    }

    // 玩家本人頭頂標記（依 localPlayerId 顯示在自己角色頭上）
    if (pl.id === this.localPlayerId) {
      var arrowY = (pl.y < 76 ? -48 : -62) + Math.sin(this.visualTime * 8) * 2.5;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, arrowY + 7);
      ctx.lineTo(-6, arrowY);
      ctx.lineTo(6, arrowY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  };

  Renderer.prototype._drawPlaceholderBody = function (ctx, pl, ch, portrait, bob) {
    ctx.save();
    ctx.translate(0, -bob);

    ctx.fillStyle = '#ffffff';
    this._roundRect(ctx, -14, -4, 28, 20, 9);
    ctx.fill();

    ctx.fillStyle = ch.color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    this._roundRect(ctx, -11.5, -2, 23, 16, 7);
    ctx.fill();
    ctx.stroke();

    var headY = -12;
    var headR = 14.5;
    ctx.beginPath();
    ctx.arc(0, headY, headR + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, headY, headR, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = ch.secondaryColor;
    ctx.fillRect(-headR, headY - headR, headR * 2, headR * 2);
    if (portrait) {
      ctx.drawImage(portrait, -headR, headY - headR, headR * 2, headR * 2);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 13px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch.name.charAt(0), 0, headY + 1);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, headY, headR, 0, Math.PI * 2);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype._drawParticles = function (ctx) {
    for (var i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  };

  Renderer.prototype._drawFloatingTexts = function (ctx) {
    for (var i = 0; i < this.floatingTexts.length; i++) {
      var ft = this.floatingTexts[i];
      ctx.save();
      ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.font = '900 16px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  };

  Renderer.prototype._roundRect = function (ctx, x, y, w, h, r) {
    var rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  };

  /**
   * 繪製大廳選角介面用的即時小地圖預覽（15×13）
   */
  function renderMiniMap(canvas, mapDef) {
    if (!canvas || !mapDef) return;
    var ctx = canvas.getContext('2d');
    var cols = CFG.GRID_COLS;
    var rows = CFG.GRID_ROWS;
    var cw = canvas.width;
    var ch = canvas.height;
    var tw = cw / cols;
    var th = ch / rows;
    var theme = mapDef.theme;
    var layout = mapDef.layout || [];
    var vmap = mapDef.visualMap || [];

    ctx.clearRect(0, 0, cw, ch);
    for (var r = 0; r < rows; r++) {
      var line = layout[r] || '';
      var vline = vmap[r] || '';
      for (var c = 0; c < cols; c++) {
        var chTile = line.charAt(c);
        var vch = vline.charAt(c);
        var x = c * tw;
        var y = r * th;
        if (chTile === 'R' || vch === 'R' || vch === 'Z' || (mapDef.style === 'village' && c >= 6 && c <= 8)) {
          ctx.fillStyle = theme.roadA;
        } else {
          ctx.fillStyle = (r + c) % 2 === 0 ? theme.floorA : theme.floorB;
        }
        ctx.fillRect(x, y, tw + 0.5, th + 0.5);

        if (chTile === '#' || chTile === 'U') {
          if (chTile === 'U' || vch === 't' || vch === 'u') ctx.fillStyle = '#15803d';
          else if (vch === '1') ctx.fillStyle = '#ef5a29';
          else if (vch === '2') ctx.fillStyle = '#eab308';
          else if (vch === '3') ctx.fillStyle = '#2563eb';
          else if (vch === 'p') ctx.fillStyle = '#e2e8f0';
          else if (vch === 'm' || vch === 's') ctx.fillStyle = '#78350f';
          else ctx.fillStyle = theme.shelfMain;
          ctx.fillRect(x + 1, y + 1, tw - 2, th - 2);
        } else if (chTile === 'B' || chTile === 'P') {
          if (chTile === 'P' || vch === 'c' || vch === 'x') ctx.fillStyle = '#e3c47d';
          else if (vch === 'r') ctx.fillStyle = '#f04b24';
          else if (vch === 'o') ctx.fillStyle = '#f59e0b';
          else ctx.fillStyle = theme.boxTop;
          ctx.fillRect(x + 1, y + 1, tw - 2, th - 2);
        }
      }
    }

    // 標示四個角落出生點
    if (mapDef.spawns) {
      var spawnColors = ['#facc15', '#38bdf8', '#f472b6', '#a3e635'];
      for (var s = 0; s < mapDef.spawns.length; s++) {
        var sp = mapDef.spawns[s];
        ctx.beginPath();
        ctx.arc((sp.col + 0.5) * tw, (sp.row + 0.5) * th, Math.min(tw, th) * 0.36, 0, Math.PI * 2);
        ctx.fillStyle = spawnColors[s % spawnColors.length];
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }

  global.BBM_RENDER = {
    AssetStore: AssetStore,
    Renderer: Renderer,
    renderMiniMap: renderMiniMap
  };
})(typeof window !== 'undefined' ? window : globalThis);
