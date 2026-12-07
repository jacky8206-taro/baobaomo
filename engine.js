/**
 * 《爆爆膜》V1 遊戲規則核心（engine.js）
 * 純邏輯模組：不碰 DOM、不碰 Canvas、不使用 Math.random()、不使用 Date.now()。
 * 採用固定時間步（FIXED_DT）與種子亂數（Mulberry32），為 V2 連線同步與回放預留。
 */
(function (global) {
  'use strict';

  var DATA = global.BBM_DATA || (typeof require === 'function' ? require('./data.js') : null);
  if (!DATA) {
    throw new Error('BBM_DATA must be loaded before engine.js');
  }

  var TILE = DATA.TILE;
  var CFG = DATA.GAME_CONFIG;

  /** 可重現種子亂數生成器（Mulberry32） */
  function createRng(seed) {
    var a = (seed >>> 0) || 123456789;
    return {
      next: function () {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      int: function (min, max) {
        return min + Math.floor(this.next() * (max - min + 1));
      },
      getState: function () {
        return a >>> 0;
      }
    };
  }

  function tileToCenter(col, row) {
    return {
      x: (col + 0.5) * CFG.TILE_SIZE,
      y: (row + 0.5) * CFG.TILE_SIZE
    };
  }

  function posToTile(x, y) {
    var col = Math.floor(x / CFG.TILE_SIZE);
    var row = Math.floor(y / CFG.TILE_SIZE);
    col = Math.max(0, Math.min(CFG.GRID_COLS - 1, col));
    row = Math.max(0, Math.min(CFG.GRID_ROWS - 1, row));
    return { col: col, row: row };
  }

  function inBounds(col, row) {
    return col >= 0 && col < CFG.GRID_COLS && row >= 0 && row < CFG.GRID_ROWS;
  }

  function rollWeightedItem(rng) {
    var total = 0;
    for (var i = 0; i < DATA.ITEMS.length; i++) {
      total += DATA.ITEMS[i].weight;
    }
    var r = rng.next() * total;
    var acc = 0;
    for (var j = 0; j < DATA.ITEMS.length; j++) {
      acc += DATA.ITEMS[j].weight;
      if (r <= acc) {
        return DATA.ITEMS[j];
      }
    }
    return DATA.ITEMS[0];
  }

  function isSpawnSafeTile(col, row, spawns) {
    for (var i = 0; i < spawns.length; i++) {
      var dist = Math.abs(col - spawns[i].col) + Math.abs(row - spawns[i].row);
      if (dist <= 2) {
        return true;
      }
    }
    return false;
  }

  function buildGrid(mapDef, rng) {
    var cols = CFG.GRID_COLS;
    var rows = CFG.GRID_ROWS;
    var grid = [];
    for (var r = 0; r < rows; r++) {
      var rowArr = [];
      for (var c = 0; c < cols; c++) {
        rowArr.push(TILE.FLOOR);
      }
      grid.push(rowArr);
    }

    // 若地圖提供手繪 15x13 佈局（如村莊 10 號、海盜船 14 號），直接依佈局建圖
    if (mapDef.layout && mapDef.layout.length === rows) {
      for (var lr = 0; lr < rows; lr++) {
        var line = mapDef.layout[lr] || '';
        for (var lc = 0; lc < cols; lc++) {
          var ch = line.charAt(lc);
          if (ch === '#') {
            grid[lr][lc] = TILE.SHELF;
          } else if (ch === 'U') {
            grid[lr][lc] = TILE.BUSH;
          } else if (ch === 'B' || ch === 'P') {
            var onSpawn = false;
            for (var sp = 0; sp < mapDef.spawns.length; sp++) {
              if (mapDef.spawns[sp].col === lc && mapDef.spawns[sp].row === lr) {
                onSpawn = true;
                break;
              }
            }
            if (!onSpawn) {
              grid[lr][lc] = (ch === 'P') ? TILE.PUSH_BOX : TILE.BOX;
            }
          }
        }
      }
      return { grid: grid, machines: [] };
    }

    // 1. 貨架（不可破壞）：偶數列偶數欄（0-based 為奇數 r、奇數 c）
    for (var r1 = 0; r1 < rows; r1++) {
      for (var c1 = 0; c1 < cols; c1++) {
        if (r1 % 2 === 1 && c1 % 2 === 1) {
          if (mapDef.shelfPattern === 'conveyor') {
            // 包裝線：中央橫向輸送帶（第 5、7 列保留部分缺口，形成高速交會道）
            if ((r1 === 5 || r1 === 7) && (c1 === 5 || c1 === 7 || c1 === 9)) {
              continue;
            }
          }
          grid[r1][c1] = TILE.SHELF;
        }
      }
    }

    // 2. 封口機佔位
    var machines = [];
    for (var m = 0; m < mapDef.machines.length; m++) {
      var md = mapDef.machines[m];
      grid[md.row][md.col] = TILE.MACHINE;
      machines.push({
        id: md.id,
        col: md.col,
        row: md.row,
        axis: md.axis, // 'row' or 'col'
        state: 'idle', // 'idle' | 'warn' | 'press'
        timer: CFG.MACHINE_FIRST_DELAY_SEC + (md.phaseOffsetSec || 0),
        warnDuration: CFG.MACHINE_WARN_SEC,
        pressDuration: CFG.MACHINE_PRESS_SEC
      });
    }

    // 3. 紙箱（可破壞）：避開出生點安全區、貨架與封口機
    for (var r2 = 0; r2 < rows; r2++) {
      for (var c2 = 0; c2 < cols; c2++) {
        if (grid[r2][c2] !== TILE.FLOOR) {
          continue;
        }
        if (isSpawnSafeTile(c2, r2, mapDef.spawns)) {
          continue;
        }
        if (rng.next() < mapDef.boxDensity) {
          grid[r2][c2] = TILE.BOX;
        }
      }
    }

    return { grid: grid, machines: machines };
  }

  function createPlayer(slotIndex, spec, spawn) {
    var ch = DATA.CHARACTER_BY_ID[spec.charId] || DATA.CHARACTERS[0];
    var st = ch.stats;
    var center = tileToCenter(spawn.col, spawn.row);
    return {
      id: spec.id !== undefined ? spec.id : slotIndex,
      slot: slotIndex,
      name: spec.name || ch.name,
      charId: ch.id,
      isHuman: !!spec.isHuman,
      difficulty: spec.difficulty || 'normal',

      // 位置與朝向
      x: center.x,
      y: center.y,
      dir: spawn.row === 0 ? 'down' : 'up',
      moving: false,
      animTime: 0,

      // 狀態
      status: 'alive', // 'alive' | 'wrapped' | 'out'
      invincibleTimer: st.startInvincibleSec || 0,
      wrapTimer: 0,
      struggleProgress: 0,
      struggleTarget: CFG.STRUGGLE_TARGET,
      strugglePower: st.strugglePower || CFG.DEFAULT_STRUGGLE_POWER,
      outAnimTimer: 0,
      eliminatedTick: -1,
      eliminatedBy: null,
      outReason: null,

      // 能力數值
      maxBombs: st.maxBombs || CFG.DEFAULT_MAX_BOMBS,
      activeBombs: 0,
      bombRange: st.bombRange || CFG.DEFAULT_BOMB_RANGE,
      speedLevel: st.speedLevel || 0,
      canKick: !!st.canKick,

      // 統計
      boxesBroken: 0,
      itemsPicked: 0,
      eliminations: 0,

      // 邊緣觸發紀錄（連按掙脫與按鍵去抖）
      prevBombInput: false,
      lastMoveAxis: 'x',
      pushState: null
    };
  }

  function getPlayerSpeed(player) {
    var base = CFG.BASE_SPEED + Math.min(player.speedLevel, CFG.MAX_SPEED_LEVEL) * CFG.SPEED_STEP;
    if (player.status === 'wrapped') {
      return base * CFG.WRAP_SPEED_RATIO;
    }
    return base;
  }

  function isTileBlockedForPlayer(state, col, row, player) {
    if (!inBounds(col, row)) {
      return true;
    }
    var t = state.grid[row][col];
    // TILE.FLOOR 與 TILE.BUSH 皆可通行（草叢可走進去躲藏）
    if (t === TILE.SHELF || t === TILE.BOX || t === TILE.PUSH_BOX || t === TILE.MACHINE) {
      return true;
    }
    for (var i = 0; i < state.bombs.length; i++) {
      var b = state.bombs[i];
      if (b.col === col && b.row === row) {
        if (b.passThroughIds.indexOf(player.id) === -1) {
          return true;
        }
      }
    }
    return false;
  }

  function findSolidBombAt(state, col, row, player) {
    for (var i = 0; i < state.bombs.length; i++) {
      var b = state.bombs[i];
      if (b.col === col && b.row === row && b.passThroughIds.indexOf(player.id) === -1) {
        return b;
      }
    }
    return null;
  }

  function collidesWithBlockingTile(state, x, y, player) {
    var r = CFG.PLAYER_RADIUS;
    var minCol = Math.floor((x - r) / CFG.TILE_SIZE);
    var maxCol = Math.floor((x + r - 0.001) / CFG.TILE_SIZE);
    var minRow = Math.floor((y - r) / CFG.TILE_SIZE);
    var maxRow = Math.floor((y + r - 0.001) / CFG.TILE_SIZE);

    for (var row = minRow; row <= maxRow; row++) {
      for (var col = minCol; col <= maxCol; col++) {
        if (isTileBlockedForPlayer(state, col, row, player)) {
          return { blocked: true, col: col, row: row };
        }
      }
    }
    return { blocked: false, col: -1, row: -1 };
  }

  function isTileOpenForSlidingBomb(state, col, row, bombId) {
    if (!inBounds(col, row)) {
      return false;
    }
    var t = state.grid[row][col];
    if (t !== TILE.FLOOR && t !== TILE.BUSH) {
      return false;
    }
    for (var i = 0; i < state.bombs.length; i++) {
      var other = state.bombs[i];
      if (other.id !== bombId && other.col === col && other.row === row) {
        return false;
      }
    }
    for (var p = 0; p < state.players.length; p++) {
      var pl = state.players[p];
      if (pl.status === 'out') {
        continue;
      }
      var pt = posToTile(pl.x, pl.y);
      if (pt.col === col && pt.row === row) {
        return false;
      }
    }
    return true;
  }

  function Game(options) {
    var opts = options || {};
    var mapDef = DATA.MAP_BY_ID[opts.mapId] || DATA.MAPS[0];
    this.seed = (opts.seed !== undefined ? opts.seed : 20260101) >>> 0;
    this.rng = createRng(this.seed);
    this.nextEntityId = 1;

    var built = buildGrid(mapDef, this.rng);
    var playerSpecs = opts.players || [
      { id: 0, charId: 'king', isHuman: true },
      { id: 1, charId: 'queen', isHuman: false, difficulty: 'normal' },
      { id: 2, charId: 'glasses', isHuman: false, difficulty: 'normal' },
      { id: 3, charId: 'hat', isHuman: false, difficulty: 'normal' }
    ];

    var players = [];
    for (var i = 0; i < playerSpecs.length; i++) {
      var spawn = mapDef.spawns[i % mapDef.spawns.length];
      players.push(createPlayer(i, playerSpecs[i], spawn));
    }

    this.state = {
      tick: 0,
      elapsedSec: 0,
      timeRemaining: CFG.MATCH_DURATION_SEC,
      suddenDeath: false,
      finished: false,
      result: null,      // 'win' | 'draw' | null
      winnerId: null,
      rankings: [],

      mapId: mapDef.id,
      mapName: mapDef.name,
      cols: CFG.GRID_COLS,
      rows: CFG.GRID_ROWS,
      tileSize: CFG.TILE_SIZE,
      grid: built.grid,
      machines: built.machines,

      players: players,
      bombs: [],
      blasts: [],
      items: [],
      brokenBoxes: [],
      pushAnims: []
    };
  }

  Game.prototype._allocId = function () {
    return this.nextEntityId++;
  };

  Game.prototype._normalizeInput = function (raw) {
    if (!raw) {
      return { dx: 0, dy: 0, bomb: false };
    }
    var dx = raw.dx > 0 ? 1 : (raw.dx < 0 ? -1 : 0);
    var dy = raw.dy > 0 ? 1 : (raw.dy < 0 ? -1 : 0);
    return {
      dx: dx,
      dy: dy,
      bomb: !!raw.bomb
    };
  };

  /**
   * 前進一個固定時間步（1/60 秒）
   * @param {Array|Object} inputs 四位玩家的輸入陣列（索引對應 player.id）
   * @returns {{ state: Object, events: Array }}
   */
  Game.prototype.step = function (inputs) {
    var events = [];
    var s = this.state;

    if (s.finished) {
      return { state: s, events: events };
    }

    var dt = CFG.FIXED_DT;
    s.tick += 1;
    s.elapsedSec = s.tick * dt;
    s.timeRemaining = Math.max(0, CFG.MATCH_DURATION_SEC - s.elapsedSec);

    // 90 秒後進入加速階段（僅在有封口機機關的地圖觸發）
    if (s.machines.length > 0 && !s.suddenDeath && s.elapsedSec >= CFG.SUDDEN_DEATH_SEC) {
      s.suddenDeath = true;
      events.push({ type: 'sudden_death', tick: s.tick });
      for (var mIdx = 0; mIdx < s.machines.length; mIdx++) {
        var mc = s.machines[mIdx];
        if (mc.state === 'idle' && mc.timer > CFG.MACHINE_FAST_INTERVAL_SEC - CFG.MACHINE_WARN_SEC) {
          mc.timer = Math.max(1.2, CFG.MACHINE_FAST_INTERVAL_SEC - CFG.MACHINE_WARN_SEC - CFG.MACHINE_PRESS_SEC);
        }
      }
    }

    // 1. 處理玩家計時器、輸入、移動、放膜捲與掙脫
    for (var i = 0; i < s.players.length; i++) {
      var player = s.players[i];
      var inp = this._normalizeInput(inputs ? inputs[player.id] : null);

      if (player.status === 'out') {
        if (player.outAnimTimer > 0) {
          player.outAnimTimer = Math.max(0, player.outAnimTimer - dt);
        }
        player.prevBombInput = inp.bomb;
        continue;
      }

      if (player.invincibleTimer > 0) {
        player.invincibleTimer = Math.max(0, player.invincibleTimer - dt);
      }

      var bombPressed = inp.bomb && !player.prevBombInput;

      // 移動
      this._movePlayer(player, inp, dt, events);

      // 放膜捲 / 掙脫
      if (player.status === 'alive') {
        if (bombPressed) {
          this._tryPlaceBomb(player, events);
        }
      } else if (player.status === 'wrapped') {
        if (bombPressed) {
          player.struggleProgress += player.strugglePower;
          if (player.struggleProgress >= player.struggleTarget) {
            player.status = 'alive';
            player.wrapTimer = 0;
            player.struggleProgress = 0;
            player.invincibleTimer = CFG.FREE_INVINCIBLE_SEC;
            events.push({ type: 'player_freed', playerId: player.id, x: player.x, y: player.y });
          }
        }
      }

      player.prevBombInput = inp.bomb;
    }

    // 2. 更新膜捲穿過狀態（離開剛放下的格子後變為實體障礙）
    this._updateBombPassThrough();

    // 3. 更新滑行中的膜捲與倒數引爆
    this._updateBombs(dt, events);

    // 4. 更新封膜殘留特效與紙箱破碎殘影
    this._updateBlastsAndBoxes(dt);

    // 5. 更新封口機機關
    this._updateMachines(dt, events);

    // 6. 撿取道具
    this._updateItemPickups(events);

    // 7. 判定封膜／封口機命中玩家、其他玩家補刀被纏住者、被纏住超時
    this._updateHazardAndWrapRules(dt, events);

    // 8. 判定勝負與時間到
    this._checkMatchEnd(events);

    return { state: s, events: events };
  };

  Game.prototype._movePlayer = function (player, inp, dt, events) {
    var s = this.state;
    var dx = inp.dx;
    var dy = inp.dy;

    if (dx === 0 && dy === 0) {
      player.moving = false;
      player.pushState = null;
      return;
    }

    // 若同時按斜向，優先選擇可通行的單一方向（對齊格子四方向移動）
    if (dx !== 0 && dy !== 0) {
      var speedTest = getPlayerSpeed(player) * dt;
      var canX = !collidesWithBlockingTile(s, player.x + dx * speedTest, player.y, player).blocked;
      var canY = !collidesWithBlockingTile(s, player.x, player.y + dy * speedTest, player).blocked;
      if (canX && !canY) {
        dy = 0;
      } else if (canY && !canX) {
        dx = 0;
      } else if (player.lastMoveAxis === 'x') {
        dx = 0;
      } else {
        dy = 0;
      }
    }

    if (dx !== 0) {
      player.dir = dx > 0 ? 'right' : 'left';
      player.lastMoveAxis = 'x';
    } else if (dy !== 0) {
      player.dir = dy > 0 ? 'down' : 'up';
      player.lastMoveAxis = 'y';
    }

    var speed = getPlayerSpeed(player);
    var stepDist = speed * dt;
    var moved = false;

    if (dx !== 0) {
      var targetX = player.x + dx * stepDist;
      var colCheckX = collidesWithBlockingTile(s, targetX, player.y, player);
      if (!colCheckX.blocked) {
        player.x = targetX;
        moved = true;
        player.pushState = null;
      } else {
        // 檢查是否可以推動木頭 X 紙箱
        if (player.status === 'alive' && inBounds(colCheckX.col, colCheckX.row) && s.grid[colCheckX.row][colCheckX.col] === TILE.PUSH_BOX) {
          this._tryPushBox(player, colCheckX.col, colCheckX.row, dx, 0, dt, events);
        } else {
          player.pushState = null;
        }
        // 檢查是否可以踢動膜捲
        if (player.status === 'alive' && player.canKick) {
          var kickedX = this._tryKickBomb(player, colCheckX.col, colCheckX.row, dx, 0, events);
          if (kickedX) {
            moved = true;
          }
        }
        // 轉角自動滑入通道：檢查目前列與上下鄰列，找最近可通行走道自然滑入
        if (!moved) {
          var curTileX = posToTile(player.x, player.y);
          var nextCol = curTileX.col + dx;
          var bestRow = -1;
          var bestDistY = Infinity;
          for (var dr = -1; dr <= 1; dr++) {
            var candRow = curTileX.row + dr;
            if (!inBounds(nextCol, candRow)) continue;
            if (isTileBlockedForPlayer(s, nextCol, candRow, player)) continue;
            if (dr !== 0 && isTileBlockedForPlayer(s, curTileX.col, candRow, player)) continue;
            var candCenterY = (candRow + 0.5) * CFG.TILE_SIZE;
            var distY = Math.abs(player.y - candCenterY);
            if (distY <= CFG.CORNER_ASSIST_PX && distY < bestDistY) {
              bestDistY = distY;
              bestRow = candRow;
            }
          }
          if (bestRow !== -1) {
            var targetCenterY = (bestRow + 0.5) * CFG.TILE_SIZE;
            var diffY = targetCenterY - player.y;
            if (Math.abs(diffY) > 0.25) {
              var slideY = Math.min(stepDist, Math.abs(diffY)) * (diffY > 0 ? 1 : -1);
              if (!collidesWithBlockingTile(s, player.x, player.y + slideY, player).blocked) {
                player.y += slideY;
                moved = true;
                player.pushState = null;
              }
            }
          } else {
            // 貼齊障礙邊緣
            if (dx > 0) {
              var snapRight = colCheckX.col * CFG.TILE_SIZE - CFG.PLAYER_RADIUS;
              if (snapRight > player.x) {
                player.x = snapRight;
              }
            } else {
              var snapLeft = (colCheckX.col + 1) * CFG.TILE_SIZE + CFG.PLAYER_RADIUS;
              if (snapLeft < player.x) {
                player.x = snapLeft;
              }
            }
          }
        }
      }
    } else if (dy !== 0) {
      var targetY = player.y + dy * stepDist;
      var colCheckY = collidesWithBlockingTile(s, player.x, targetY, player);
      if (!colCheckY.blocked) {
        player.y = targetY;
        moved = true;
        player.pushState = null;
      } else {
        if (player.status === 'alive' && inBounds(colCheckY.col, colCheckY.row) && s.grid[colCheckY.row][colCheckY.col] === TILE.PUSH_BOX) {
          this._tryPushBox(player, colCheckY.col, colCheckY.row, 0, dy, dt, events);
        } else {
          player.pushState = null;
        }
        if (player.status === 'alive' && player.canKick) {
          var kickedY = this._tryKickBomb(player, colCheckY.col, colCheckY.row, 0, dy, events);
          if (kickedY) {
            moved = true;
          }
        }
        if (!moved) {
          var curTileY = posToTile(player.x, player.y);
          var nextRow = curTileY.row + dy;
          var bestCol = -1;
          var bestDistX = Infinity;
          for (var dc = -1; dc <= 1; dc++) {
            var candCol = curTileY.col + dc;
            if (!inBounds(candCol, nextRow)) continue;
            if (isTileBlockedForPlayer(s, candCol, nextRow, player)) continue;
            if (dc !== 0 && isTileBlockedForPlayer(s, candCol, curTileY.row, player)) continue;
            var candCenterX = (candCol + 0.5) * CFG.TILE_SIZE;
            var distX = Math.abs(player.x - candCenterX);
            if (distX <= CFG.CORNER_ASSIST_PX && distX < bestDistX) {
              bestDistX = distX;
              bestCol = candCol;
            }
          }
          if (bestCol !== -1) {
            var targetCenterX = (bestCol + 0.5) * CFG.TILE_SIZE;
            var diffX = targetCenterX - player.x;
            if (Math.abs(diffX) > 0.25) {
              var slideX = Math.min(stepDist, Math.abs(diffX)) * (diffX > 0 ? 1 : -1);
              if (!collidesWithBlockingTile(s, player.x + slideX, player.y, player).blocked) {
                player.x += slideX;
                moved = true;
                player.pushState = null;
              }
            }
          } else {
            if (dy > 0) {
              var snapBottom = colCheckY.row * CFG.TILE_SIZE - CFG.PLAYER_RADIUS;
              if (snapBottom > player.y) {
                player.y = snapBottom;
              }
            } else {
              var snapTop = (colCheckY.row + 1) * CFG.TILE_SIZE + CFG.PLAYER_RADIUS;
              if (snapTop < player.y) {
                player.y = snapTop;
              }
            }
          }
        }
      }
    }

    // 限制在邊界內
    var minBound = CFG.PLAYER_RADIUS;
    var maxX = CFG.GRID_COLS * CFG.TILE_SIZE - CFG.PLAYER_RADIUS;
    var maxY = CFG.GRID_ROWS * CFG.TILE_SIZE - CFG.PLAYER_RADIUS;
    player.x = Math.max(minBound, Math.min(maxX, player.x));
    player.y = Math.max(minBound, Math.min(maxY, player.y));

    player.moving = moved;
    if (moved) {
      player.animTime += dt;
    }
  };

  Game.prototype._tryPushBox = function (player, col, row, dx, dy, dt, events) {
    var s = this.state;
    var destCol = col + dx;
    var destRow = row + dy;

    if (!inBounds(destCol, destRow)) {
      player.pushState = null;
      return false;
    }
    var destTile = s.grid[destRow][destCol];
    if (destTile !== TILE.FLOOR && destTile !== TILE.BUSH) {
      player.pushState = null;
      return false;
    }
    // 目標格不可有膜捲、道具或玩家
    for (var bi = 0; bi < s.bombs.length; bi++) {
      if (s.bombs[bi].col === destCol && s.bombs[bi].row === destRow) {
        player.pushState = null;
        return false;
      }
    }
    for (var pi = 0; pi < s.players.length; pi++) {
      var pl = s.players[pi];
      if (pl.status === 'out') continue;
      var pt = posToTile(pl.x, pl.y);
      if (pt.col === destCol && pt.row === destRow) {
        player.pushState = null;
        return false;
      }
    }

    if (
      player.pushState &&
      player.pushState.col === col &&
      player.pushState.row === row &&
      player.pushState.dx === dx &&
      player.pushState.dy === dy
    ) {
      player.pushState.timer += dt;
    } else {
      player.pushState = { col: col, row: row, dx: dx, dy: dy, timer: dt };
    }

    var holdSec = CFG.PUSH_HOLD_SEC || 0.14;
    if (player.pushState.timer >= holdSec) {
      s.grid[row][col] = TILE.FLOOR;
      s.grid[destRow][destCol] = TILE.PUSH_BOX;
      var slideSec = CFG.PUSH_SLIDE_SEC || 0.16;
      s.pushAnims.push({
        fromCol: col,
        fromRow: row,
        toCol: destCol,
        toRow: destRow,
        timer: slideSec,
        maxTimer: slideSec
      });
      player.pushState = null;
      events.push({
        type: 'box_pushed',
        playerId: player.id,
        fromCol: col,
        fromRow: row,
        toCol: destCol,
        toRow: destRow
      });
      return true;
    }
    return false;
  };

  Game.prototype._tryKickBomb = function (player, col, row, dx, dy, events) {
    var s = this.state;
    var bomb = findSolidBombAt(s, col, row, player);
    if (!bomb || bomb.slideDx !== 0 || bomb.slideDy !== 0) {
      return false;
    }
    var nextCol = bomb.col + dx;
    var nextRow = bomb.row + dy;
    if (!isTileOpenForSlidingBomb(s, nextCol, nextRow, bomb.id)) {
      return false;
    }
    bomb.slideDx = dx;
    bomb.slideDy = dy;
    bomb.passThroughIds = [];
    events.push({
      type: 'bomb_kicked',
      bombId: bomb.id,
      playerId: player.id,
      col: bomb.col,
      row: bomb.row,
      dx: dx,
      dy: dy
    });
    return true;
  };

  Game.prototype._tryPlaceBomb = function (player, events) {
    var s = this.state;
    if (player.activeBombs >= player.maxBombs) {
      return false;
    }
    var tile = posToTile(player.x, player.y);
    if (s.grid[tile.row][tile.col] !== TILE.FLOOR && s.grid[tile.row][tile.col] !== TILE.BUSH) {
      return false;
    }
    for (var i = 0; i < s.bombs.length; i++) {
      if (s.bombs[i].col === tile.col && s.bombs[i].row === tile.row) {
        return false;
      }
    }

    // 記錄當下重疊此格的所有玩家，讓放膜捲者（以及同格玩家）可以先走開
    var passThrough = [];
    for (var p = 0; p < s.players.length; p++) {
      var pl = s.players[p];
      if (pl.status === 'out') {
        continue;
      }
      var r = CFG.PLAYER_RADIUS;
      var tileLeft = tile.col * CFG.TILE_SIZE;
      var tileRight = tileLeft + CFG.TILE_SIZE;
      var tileTop = tile.row * CFG.TILE_SIZE;
      var tileBottom = tileTop + CFG.TILE_SIZE;
      if (pl.x + r > tileLeft && pl.x - r < tileRight && pl.y + r > tileTop && pl.y - r < tileBottom) {
        passThrough.push(pl.id);
      }
    }

    var center = tileToCenter(tile.col, tile.row);
    var bomb = {
      id: this._allocId(),
      ownerId: player.id,
      charId: player.charId,
      col: tile.col,
      row: tile.row,
      x: center.x,
      y: center.y,
      range: player.bombRange,
      fuseTimer: CFG.BOMB_FUSE_SEC,
      maxFuse: CFG.BOMB_FUSE_SEC,
      passThroughIds: passThrough,
      slideDx: 0,
      slideDy: 0,
      detonated: false
    };

    s.bombs.push(bomb);
    player.activeBombs += 1;
    events.push({
      type: 'bomb_placed',
      bombId: bomb.id,
      ownerId: player.id,
      col: bomb.col,
      row: bomb.row
    });
    return true;
  };

  Game.prototype._updateBombPassThrough = function () {
    var s = this.state;
    var r = CFG.PLAYER_RADIUS;
    for (var i = 0; i < s.bombs.length; i++) {
      var b = s.bombs[i];
      if (b.passThroughIds.length === 0) {
        continue;
      }
      var tileLeft = b.col * CFG.TILE_SIZE;
      var tileRight = tileLeft + CFG.TILE_SIZE;
      var tileTop = b.row * CFG.TILE_SIZE;
      var tileBottom = tileTop + CFG.TILE_SIZE;
      var remaining = [];
      for (var k = 0; k < b.passThroughIds.length; k++) {
        var pid = b.passThroughIds[k];
        var pl = s.players[pid];
        if (pl && pl.status !== 'out') {
          if (pl.x + r > tileLeft && pl.x - r < tileRight && pl.y + r > tileTop && pl.y - r < tileBottom) {
            remaining.push(pid);
          }
        }
      }
      b.passThroughIds = remaining;
    }
  };

  Game.prototype._updateBombs = function (dt, events) {
    var s = this.state;
    var toDetonate = [];

    for (var i = 0; i < s.bombs.length; i++) {
      var b = s.bombs[i];
      b.fuseTimer -= dt;

      // 處理踢滑移動
      if (b.slideDx !== 0 || b.slideDy !== 0) {
        var nextX = b.x + b.slideDx * CFG.KICK_SPEED * dt;
        var nextY = b.y + b.slideDy * CFG.KICK_SPEED * dt;
        var curCenter = tileToCenter(b.col, b.row);
        var nextCol = b.col + b.slideDx;
        var nextRow = b.row + b.slideDy;

        var crossedCenter =
          (b.slideDx > 0 && nextX >= curCenter.x) ||
          (b.slideDx < 0 && nextX <= curCenter.x) ||
          (b.slideDy > 0 && nextY >= curCenter.y) ||
          (b.slideDy < 0 && nextY <= curCenter.y);

        if (crossedCenter && !isTileOpenForSlidingBomb(s, nextCol, nextRow, b.id)) {
          b.x = curCenter.x;
          b.y = curCenter.y;
          b.slideDx = 0;
          b.slideDy = 0;
        } else {
          b.x = nextX;
          b.y = nextY;
          var newTile = posToTile(b.x, b.y);
          b.col = newTile.col;
          b.row = newTile.row;
        }

        // 若滑入正在爆開的封膜區域，立刻連鎖引爆
        for (var bl = 0; bl < s.blasts.length; bl++) {
          if (s.blasts[bl].col === b.col && s.blasts[bl].row === b.row) {
            b.fuseTimer = 0;
            break;
          }
        }
      }

      if (b.fuseTimer <= 0 && !b.detonated) {
        b.detonated = true;
        toDetonate.push(b);
      }
    }

    // 處理引爆與連鎖引爆
    while (toDetonate.length > 0) {
      var current = toDetonate.shift();
      this._detonateBomb(current, toDetonate, events);
    }

    // 移除已引爆的膜捲
    if (s.bombs.length > 0) {
      var aliveBombs = [];
      for (var j = 0; j < s.bombs.length; j++) {
        if (!s.bombs[j].detonated) {
          aliveBombs.push(s.bombs[j]);
        }
      }
      s.bombs = aliveBombs;
    }
  };

  Game.prototype._detonateBomb = function (bomb, chainQueue, events) {
    var s = this.state;
    var owner = s.players[bomb.ownerId];
    if (owner && owner.activeBombs > 0) {
      owner.activeBombs -= 1;
    }

    var waveId = this._allocId();
    var cells = [];

    // 中心格（若膜捲放進圓形草叢裡引爆，也要炸毀該草叢）
    if (s.grid[bomb.row][bomb.col] === TILE.BUSH) {
      s.grid[bomb.row][bomb.col] = TILE.FLOOR;
      s.brokenBoxes.push({
        col: bomb.col,
        row: bomb.row,
        isBush: true,
        timer: CFG.BOX_BREAK_ANIM_SEC,
        maxTimer: CFG.BOX_BREAK_ANIM_SEC
      });
      events.push({ type: 'bush_broken', col: bomb.col, row: bomb.row, ownerId: bomb.ownerId });
    }
    cells.push({
      col: bomb.col,
      row: bomb.row,
      kind: 'center',
      dir: 'center'
    });

    var dirs = [
      { dx: 0, dy: -1, dir: 'up', kind: 'v' },
      { dx: 0, dy: 1, dir: 'down', kind: 'v' },
      { dx: -1, dy: 0, dir: 'left', kind: 'h' },
      { dx: 1, dy: 0, dir: 'right', kind: 'h' }
    ];

    for (var d = 0; d < dirs.length; d++) {
      var dd = dirs[d];
      for (var step = 1; step <= bomb.range; step++) {
        var c = bomb.col + dd.dx * step;
        var r = bomb.row + dd.dy * step;
        if (!inBounds(c, r)) {
          break;
        }
        var tile = s.grid[r][c];
        // 貨架與封口機擋住封膜
        if (tile === TILE.SHELF || tile === TILE.MACHINE) {
          break;
        }
        var isEnd = (step === bomb.range);
        if (tile === TILE.BUSH) {
          // 圓形草叢：被炸毀但爆風繼續穿過！
          s.grid[r][c] = TILE.FLOOR;
          s.brokenBoxes.push({
            col: c,
            row: r,
            isBush: true,
            timer: CFG.BOX_BREAK_ANIM_SEC,
            maxTimer: CFG.BOX_BREAK_ANIM_SEC
          });
          events.push({ type: 'bush_broken', col: c, row: r, ownerId: bomb.ownerId });
        } else if (tile === TILE.BOX || tile === TILE.PUSH_BOX) {
          // 破壞紙箱／積木並在該格停止
          s.grid[r][c] = TILE.FLOOR;
          if (owner) {
            owner.boxesBroken += 1;
          }
          s.brokenBoxes.push({
            col: c,
            row: r,
            timer: CFG.BOX_BREAK_ANIM_SEC,
            maxTimer: CFG.BOX_BREAK_ANIM_SEC
          });
          events.push({ type: 'box_broken', col: c, row: r, ownerId: bomb.ownerId });

          // 35% 機率掉落道具（標記免疫本次 waveId，避免同一發爆風立刻把剛掉出來的道具消掉）
          if (this.rng.next() < CFG.ITEM_DROP_CHANCE) {
            var itemDef = rollWeightedItem(this.rng);
            var itemObj = {
              id: this._allocId(),
              itemId: itemDef.id,
              col: c,
              row: r,
              spawnedTick: s.tick,
              immuneWaveId: waveId
            };
            s.items.push(itemObj);
            events.push({ type: 'item_spawned', itemId: itemDef.id, col: c, row: r });
          }

          cells.push({
            col: c,
            row: r,
            kind: 'end',
            dir: dd.dir
          });
          break;
        }

        // 檢查是否命中其他膜捲 -> 連鎖引爆
        for (var bi = 0; bi < s.bombs.length; bi++) {
          var other = s.bombs[bi];
          if (!other.detonated && other.col === c && other.row === r) {
            other.detonated = true;
            other.fuseTimer = 0;
            chainQueue.push(other);
          }
        }

        cells.push({
          col: c,
          row: r,
          kind: isEnd ? 'end' : dd.kind,
          dir: dd.dir
        });
      }
    }

    // 寫入封膜特效並銷毀被舊道具打到的地板道具
    for (var ci = 0; ci < cells.length; ci++) {
      var cell = cells[ci];
      s.blasts.push({
        id: this._allocId(),
        waveId: waveId,
        ownerId: bomb.ownerId,
        col: cell.col,
        row: cell.row,
        kind: cell.kind,
        dir: cell.dir,
        timer: CFG.BLAST_DURATION_SEC,
        maxTimer: CFG.BLAST_DURATION_SEC
      });

      // 場上既有的道具被封膜打到會消失
      for (var ii = s.items.length - 1; ii >= 0; ii--) {
        var it = s.items[ii];
        if (it.col === cell.col && it.row === cell.row && it.immuneWaveId !== waveId) {
          events.push({ type: 'item_destroyed', itemId: it.itemId, col: it.col, row: it.row });
          s.items.splice(ii, 1);
        }
      }
    }

    events.push({
      type: 'bomb_exploded',
      bombId: bomb.id,
      ownerId: bomb.ownerId,
      col: bomb.col,
      row: bomb.row,
      range: bomb.range,
      cells: cells
    });
  };

  Game.prototype._updateBlastsAndBoxes = function (dt) {
    var s = this.state;
    var nextBlasts = [];
    for (var i = 0; i < s.blasts.length; i++) {
      s.blasts[i].timer -= dt;
      if (s.blasts[i].timer > 0) {
        nextBlasts.push(s.blasts[i]);
      }
    }
    s.blasts = nextBlasts;

    var nextBoxes = [];
    for (var j = 0; j < s.brokenBoxes.length; j++) {
      s.brokenBoxes[j].timer -= dt;
      if (s.brokenBoxes[j].timer > 0) {
        nextBoxes.push(s.brokenBoxes[j]);
      }
    }
    s.brokenBoxes = nextBoxes;

    if (s.pushAnims && s.pushAnims.length > 0) {
      var nextPush = [];
      for (var k = 0; k < s.pushAnims.length; k++) {
        s.pushAnims[k].timer -= dt;
        if (s.pushAnims[k].timer > 0) {
          nextPush.push(s.pushAnims[k]);
        }
      }
      s.pushAnims = nextPush;
    }
  };

  Game.prototype._updateMachines = function (dt, events) {
    var s = this.state;
    var cycleInterval = s.suddenDeath ? CFG.MACHINE_FAST_INTERVAL_SEC : CFG.MACHINE_INTERVAL_SEC;

    for (var i = 0; i < s.machines.length; i++) {
      var m = s.machines[i];
      m.timer -= dt;
      if (m.timer <= 0) {
        if (m.state === 'idle') {
          m.state = 'warn';
          m.timer = CFG.MACHINE_WARN_SEC;
          events.push({
            type: 'machine_warn',
            machineId: m.id,
            col: m.col,
            row: m.row,
            axis: m.axis
          });
        } else if (m.state === 'warn') {
          m.state = 'press';
          m.timer = CFG.MACHINE_PRESS_SEC;
          events.push({
            type: 'machine_press',
            machineId: m.id,
            col: m.col,
            row: m.row,
            axis: m.axis
          });
        } else {
          m.state = 'idle';
          m.timer = Math.max(1.5, cycleInterval - CFG.MACHINE_WARN_SEC - CFG.MACHINE_PRESS_SEC);
        }
      }
    }
  };

  Game.prototype._updateItemPickups = function (events) {
    var s = this.state;
    for (var p = 0; p < s.players.length; p++) {
      var pl = s.players[p];
      if (pl.status !== 'alive') {
        continue;
      }
      var pt = posToTile(pl.x, pl.y);
      for (var i = s.items.length - 1; i >= 0; i--) {
        var it = s.items[i];
        if (it.col === pt.col && it.row === pt.row) {
          this._applyItem(pl, it.itemId);
          pl.itemsPicked += 1;
          events.push({
            type: 'item_picked',
            playerId: pl.id,
            itemId: it.itemId,
            col: it.col,
            row: it.row
          });
          s.items.splice(i, 1);
        }
      }
    }
  };

  Game.prototype._applyItem = function (player, itemId) {
    if (itemId === 'roll_plus') {
      player.maxBombs = Math.min(CFG.CAP_MAX_BOMBS, player.maxBombs + 1);
    } else if (itemId === 'range_plus') {
      player.bombRange = Math.min(CFG.CAP_BOMB_RANGE, player.bombRange + 1);
    } else if (itemId === 'speed_plus') {
      player.speedLevel = Math.min(CFG.MAX_SPEED_LEVEL, player.speedLevel + 1);
    } else if (itemId === 'kick') {
      player.canKick = true;
    }
  };

  Game.prototype._wrapPlayer = function (player, sourceType, events) {
    if (player.status !== 'alive' || player.invincibleTimer > 0) {
      return;
    }
    player.status = 'wrapped';
    player.wrapTimer = CFG.WRAP_DURATION_SEC;
    player.struggleProgress = 0;
    events.push({
      type: 'player_wrapped',
      playerId: player.id,
      source: sourceType,
      x: player.x,
      y: player.y
    });
  };

  Game.prototype._eliminatePlayer = function (player, reason, killerId, events) {
    if (player.status === 'out') {
      return;
    }
    player.status = 'out';
    player.wrapTimer = 0;
    player.struggleProgress = 0;
    player.outAnimTimer = 0.85;
    player.eliminatedTick = this.state.tick;
    player.eliminatedBy = killerId;
    player.outReason = reason;

    if (killerId !== null && killerId !== undefined && this.state.players[killerId]) {
      this.state.players[killerId].eliminations += 1;
    }

    events.push({
      type: 'player_eliminated',
      playerId: player.id,
      reason: reason,
      killerId: killerId,
      x: player.x,
      y: player.y
    });
  };

  Game.prototype._updateHazardAndWrapRules = function (dt, events) {
    var s = this.state;

    // 1. 檢查存活玩家是否碰到封膜或正在壓下的封口機
    for (var p = 0; p < s.players.length; p++) {
      var pl = s.players[p];
      if (pl.status !== 'alive' || pl.invincibleTimer > 0) {
        continue;
      }
      var pt = posToTile(pl.x, pl.y);

      // 封膜判定
      var hitByBlast = false;
      for (var b = 0; b < s.blasts.length; b++) {
        if (s.blasts[b].col === pt.col && s.blasts[b].row === pt.row) {
          hitByBlast = true;
          break;
        }
      }
      if (hitByBlast) {
        this._wrapPlayer(pl, 'blast', events);
        continue;
      }

      // 封口機壓過整排判定
      var hitByMachine = false;
      for (var m = 0; m < s.machines.length; m++) {
        var mc = s.machines[m];
        if (mc.state !== 'press') {
          continue;
        }
        if ((mc.axis === 'row' && pt.row === mc.row) || (mc.axis === 'col' && pt.col === mc.col)) {
          hitByMachine = true;
          break;
        }
      }
      if (hitByMachine) {
        this._wrapPlayer(pl, 'machine', events);
      }
    }

    // 2. 檢查被纏住玩家的倒數與是否被其他玩家碰觸封死
    var touchDistSq = (CFG.PLAYER_RADIUS * 1.75) * (CFG.PLAYER_RADIUS * 1.75);
    for (var i = 0; i < s.players.length; i++) {
      var wrapped = s.players[i];
      if (wrapped.status !== 'wrapped') {
        continue;
      }

      // 其他存活（未被纏住）玩家走過來碰到即出局
      var sealedBy = null;
      for (var j = 0; j < s.players.length; j++) {
        if (i === j) {
          continue;
        }
        var other = s.players[j];
        if (other.status !== 'alive') {
          continue;
        }
        var ddx = wrapped.x - other.x;
        var ddy = wrapped.y - other.y;
        if (ddx * ddx + ddy * ddy <= touchDistSq) {
          sealedBy = other.id;
          break;
        }
      }

      if (sealedBy !== null) {
        this._eliminatePlayer(wrapped, 'sealed_by_player', sealedBy, events);
        continue;
      }

      // 5 秒未脫困自動出局
      wrapped.wrapTimer -= dt;
      if (wrapped.wrapTimer <= 0) {
        this._eliminatePlayer(wrapped, 'wrap_timeout', null, events);
      }
    }
  };

  Game.prototype._checkMatchEnd = function (events) {
    var s = this.state;
    var survivors = [];
    for (var i = 0; i < s.players.length; i++) {
      if (s.players[i].status !== 'out') {
        survivors.push(s.players[i]);
      }
    }

    var shouldEnd = false;
    if (s.players.length > 1 && survivors.length <= 1) {
      shouldEnd = true;
    } else if (s.timeRemaining <= 0) {
      shouldEnd = true;
    }

    if (!shouldEnd) {
      return;
    }

    s.finished = true;
    if (survivors.length === 1) {
      s.result = 'win';
      s.winnerId = survivors[0].id;
    } else {
      s.result = 'draw';
      s.winnerId = null;
    }

    // 計算名次：存活者並列第 1，出局者依存活時間由長到短排序
    var sorted = s.players.slice().sort(function (a, b) {
      var aAlive = a.status !== 'out' ? 1 : 0;
      var bAlive = b.status !== 'out' ? 1 : 0;
      if (aAlive !== bAlive) {
        return bAlive - aAlive;
      }
      if (a.eliminatedTick !== b.eliminatedTick) {
        return b.eliminatedTick - a.eliminatedTick;
      }
      return b.eliminations - a.eliminations;
    });

    s.rankings = sorted.map(function (pl, idx) {
      var rank = idx + 1;
      if (pl.status !== 'out' && s.result === 'draw') {
        rank = 1;
      }
      return {
        rank: rank,
        playerId: pl.id,
        charId: pl.charId,
        name: pl.name,
        isHuman: pl.isHuman,
        status: pl.status,
        eliminations: pl.eliminations,
        boxesBroken: pl.boxesBroken,
        itemsPicked: pl.itemsPicked
      };
    });

    events.push({
      type: 'match_ended',
      result: s.result,
      winnerId: s.winnerId,
      rankings: s.rankings
    });
  };

  /**
   * 工具函式：計算危險地圖（供 ai.js 與除錯使用）
   * danger[row][col] = 距離危險發生的最短剩餘秒數（0 表示現在就是危險，Infinity 表示安全）
   */
  function computeDangerMap(state, extraBomb) {
    var rows = state.rows;
    var cols = state.cols;
    var danger = [];
    for (var r = 0; r < rows; r++) {
      var arr = [];
      for (var c = 0; c < cols; c++) {
        arr.push(Infinity);
      }
      danger.push(arr);
    }

    // 1. 正在噴射的封膜
    for (var i = 0; i < state.blasts.length; i++) {
      var bl = state.blasts[i];
      danger[bl.row][bl.col] = 0;
    }

    // 2. 封口機警示或壓下整排
    for (var m = 0; m < state.machines.length; m++) {
      var mc = state.machines[m];
      if (mc.state === 'warn' || mc.state === 'press') {
        var t = mc.state === 'press' ? 0 : mc.timer;
        if (mc.axis === 'row') {
          for (var c1 = 0; c1 < cols; c1++) {
            if (t < danger[mc.row][c1]) {
              danger[mc.row][c1] = t;
            }
          }
        } else {
          for (var r1 = 0; r1 < rows; r1++) {
            if (t < danger[r1][mc.col]) {
              danger[r1][mc.col] = t;
            }
          }
        }
      }
    }

    // 3. 場上膜捲（含可選的假想膜捲，供 AI 模擬放完後是否能逃生）
    var allBombs = state.bombs.slice();
    if (extraBomb) {
      allBombs.push(extraBomb);
    }

    var dirs = [
      { dx: 0, dy: -1 },
      { dx: 0, dy: 1 },
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 }
    ];

    for (var bi = 0; bi < allBombs.length; bi++) {
      var b = allBombs[bi];
      var fuse = Math.max(0, b.fuseTimer);
      if (fuse < danger[b.row][b.col]) {
        danger[b.row][b.col] = fuse;
      }
      for (var d = 0; d < dirs.length; d++) {
        for (var step = 1; step <= b.range; step++) {
          var cc = b.col + dirs[d].dx * step;
          var rr = b.row + dirs[d].dy * step;
          if (!inBounds(cc, rr)) {
            break;
          }
          var tile = state.grid[rr][cc];
          if (tile === TILE.SHELF || tile === TILE.MACHINE) {
            break;
          }
          if (fuse < danger[rr][cc]) {
            danger[rr][cc] = fuse;
          }
          if (tile === TILE.BOX || tile === TILE.PUSH_BOX) {
            break;
          }
        }
      }
    }

    return danger;
  }

  var BBM_ENGINE = {
    Game: Game,
    createRng: createRng,
    tileToCenter: tileToCenter,
    posToTile: posToTile,
    inBounds: inBounds,
    getPlayerSpeed: getPlayerSpeed,
    isTileBlockedForPlayer: isTileBlockedForPlayer,
    computeDangerMap: computeDangerMap
  };

  global.BBM_ENGINE = BBM_ENGINE;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BBM_ENGINE;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
