/**
 * 《爆爆膜》V1 電腦對手（ai.js）
 * 評分制決策：逃生優先 → 掙脫 → 確認有安全退路才放膜捲 → 補刀被纏住對手 → 撿道具 → 炸箱推進。
 * 輸出格式與 input.js 完全一致：{ dx: -1|0|1, dy: -1|0|1, bomb: bool, item: bool }。
 */
(function (global) {
  'use strict';

  var DATA = global.BBM_DATA || (typeof require === 'function' ? require('./data.js') : null);
  var ENGINE = global.BBM_ENGINE || (typeof require === 'function' ? require('./engine.js') : null);
  if (!DATA || !ENGINE) {
    throw new Error('data.js and engine.js must be loaded before ai.js');
  }

  var TILE = DATA.TILE;
  var CFG = DATA.GAME_CONFIG;

  var DIRS = [
    { dx: 0, dy: -1, name: 'up' },
    { dx: 0, dy: 1, name: 'down' },
    { dx: -1, dy: 0, name: 'left' },
    { dx: 1, dy: 0, name: 'right' }
  ];

  function tileKey(c, r) {
    return r * CFG.GRID_COLS + c;
  }

  function isWalkableForAI(state, col, row, player, allowBombAt) {
    if (!ENGINE.inBounds(col, row)) {
      return false;
    }
    var t = state.grid[row][col];
    if (t === TILE.SHELF || t === TILE.BOX || t === TILE.PUSH_BOX || t === TILE.MACHINE) {
      return false;
    }
    if (allowBombAt && allowBombAt.col === col && allowBombAt.row === row) {
      return true;
    }
    for (var i = 0; i < state.bombs.length; i++) {
      var b = state.bombs[i];
      if (b.col === col && b.row === row && b.passThroughIds.indexOf(player.id) === -1) {
        return false;
      }
    }
    return true;
  }

  /**
   * BFS 尋找從起點出發可達的所有格子，回傳 { dist, firstDir }
   * firstDir[key] = 踏出的第一步 { dx, dy }
   */
  function bfsExplore(state, startCol, startRow, player, dangerMap, maxSteps, extraBlockedBomb) {
    var cols = state.cols;
    var rows = state.rows;
    var total = cols * rows;
    var dist = new Int16Array(total);
    for (var i = 0; i < total; i++) {
      dist[i] = -1;
    }
    var firstDir = new Array(total);
    var queueC = [];
    var queueR = [];

    var startKey = tileKey(startCol, startRow);
    dist[startKey] = 0;
    firstDir[startKey] = { dx: 0, dy: 0 };
    queueC.push(startCol);
    queueR.push(startRow);

    var speed = Math.max(60, ENGINE.getPlayerSpeed(player));
    var secPerTile = CFG.TILE_SIZE / speed;
    var head = 0;

    while (head < queueC.length) {
      var c = queueC[head];
      var r = queueR[head];
      head++;
      var curKey = tileKey(c, r);
      var d = dist[curKey];
      if (d >= maxSteps) {
        continue;
      }

      for (var di = 0; di < DIRS.length; di++) {
        var nc = c + DIRS[di].dx;
        var nr = r + DIRS[di].dy;
        if (!ENGINE.inBounds(nc, nr)) {
          continue;
        }
        var nKey = tileKey(nc, nr);
        if (dist[nKey] !== -1) {
          continue;
        }
        if (extraBlockedBomb && nc === extraBlockedBomb.col && nr === extraBlockedBomb.row) {
          continue;
        }
        if (!isWalkableForAI(state, nc, nr, player, null)) {
          continue;
        }
        // 不可走進已經在爆開或抵達時剛好會爆的格子
        var arrivalTime = (d + 1) * secPerTile;
        if (dangerMap[nr][nc] <= 0.05 || (dangerMap[nr][nc] < Infinity && dangerMap[nr][nc] <= arrivalTime + 0.18)) {
          continue;
        }

        dist[nKey] = d + 1;
        firstDir[nKey] = d === 0 ? { dx: DIRS[di].dx, dy: DIRS[di].dy } : firstDir[curKey];
        queueC.push(nc);
        queueR.push(nr);
      }
    }

    return { dist: dist, firstDir: firstDir };
  }

  /**
   * 檢查若在 (col, row) 放下膜捲後，是否至少有一條安全逃生路線
   * 回傳 { safe: bool, escapeDir: {dx, dy}|null }
   */
  function checkSafeEscapeAfterBomb(state, player, col, row) {
    var fakeBomb = {
      col: col,
      row: row,
      range: player.bombRange,
      fuseTimer: CFG.BOMB_FUSE_SEC
    };
    var dangerAfter = ENGINE.computeDangerMap(state, fakeBomb);
    var speed = Math.max(60, ENGINE.getPlayerSpeed(player));
    var maxEscapeSteps = Math.max(3, Math.floor((CFG.BOMB_FUSE_SEC - 0.55) / (CFG.TILE_SIZE / speed)));

    // 放完膜捲後可以從 (col, row) 走開，但不能再走回 (col, row)
    var bfs = bfsExplore(state, col, row, player, dangerAfter, maxEscapeSteps, { col: col, row: row });

    var bestDist = Infinity;
    var bestDir = null;
    for (var r = 0; r < state.rows; r++) {
      for (var c = 0; c < state.cols; c++) {
        if (c === col && r === row) {
          continue;
        }
        var k = tileKey(c, r);
        var d = bfs.dist[k];
        if (d > 0 && d < bestDist && dangerAfter[r][c] === Infinity) {
          bestDist = d;
          bestDir = bfs.firstDir[k];
        }
      }
    }

    return { safe: bestDir !== null, escapeDir: bestDir };
  }

  function hasAdjacentBox(state, col, row) {
    for (var i = 0; i < DIRS.length; i++) {
      var nc = col + DIRS[i].dx;
      var nr = row + DIRS[i].dy;
      if (ENGINE.inBounds(nc, nr) && (state.grid[nr][nc] === TILE.BOX || state.grid[nr][nc] === TILE.PUSH_BOX)) {
        return true;
      }
    }
    return false;
  }

  function canHitEnemyWithBomb(state, player, col, row) {
    for (var p = 0; p < state.players.length; p++) {
      var other = state.players[p];
      if (other.id === player.id || other.status === 'out') {
        continue;
      }
      var ot = ENGINE.posToTile(other.x, other.y);
      if (ot.col === col && ot.row === row) {
        return true;
      }
      if (ot.col === col && Math.abs(ot.row - row) <= player.bombRange) {
        // 檢查中間是否沒有貨架/封口機/紙箱阻擋
        var stepR = ot.row > row ? 1 : -1;
        var blockedR = false;
        for (var r = row + stepR; r !== ot.row; r += stepR) {
          if (state.grid[r][col] !== TILE.FLOOR && state.grid[r][col] !== TILE.BUSH) {
            blockedR = true;
            break;
          }
        }
        if (!blockedR) {
          return true;
        }
      }
      if (ot.row === row && Math.abs(ot.col - col) <= player.bombRange) {
        var stepC = ot.col > col ? 1 : -1;
        var blockedC = false;
        for (var c = col + stepC; c !== ot.col; c += stepC) {
          if (state.grid[row][c] !== TILE.FLOOR && state.grid[row][c] !== TILE.BUSH) {
            blockedC = true;
            break;
          }
        }
        if (!blockedC) {
          return true;
        }
      }
    }
    return false;
  }

  function AIController(playerId, difficultyId, seed) {
    this.playerId = playerId;
    this.difficulty = DATA.AI_DIFFICULTIES[difficultyId] || DATA.AI_DIFFICULTIES.normal;
    this.rng = ENGINE.createRng((seed || 1000) + playerId * 7919);
    this.decisionTimer = 0;
    this.dangerReactTimer = 0;
    this.wasInDanger = false;
    this.struggleTimer = 0;
    this.strugglePulse = false;
    this.currentDir = { dx: 0, dy: 0 };
    this.targetTile = null;
  }

  AIController.prototype.getInput = function (state) {
    var player = state.players[this.playerId];
    if (!player || player.status === 'out' || state.finished) {
      return { dx: 0, dy: 0, bomb: false, item: false };
    }

    var dt = CFG.FIXED_DT;

    // 1. 被纏住時：連按「放膜捲」掙脫
    if (player.status === 'wrapped') {
      this.struggleTimer -= dt;
      var pressBomb = false;
      if (this.struggleTimer <= 0) {
        this.strugglePulse = !this.strugglePulse;
        pressBomb = this.strugglePulse;
        this.struggleTimer = this.difficulty.struggleIntervalSec * 0.5;
      }
      // 被纏住時稍微遠離靠近的敵人
      var evade = this._evadeNearestEnemy(state, player);
      return {
        dx: evade.dx,
        dy: evade.dy,
        bomb: pressBomb
      };
    }

    var myTile = ENGINE.posToTile(player.x, player.y);
    var danger = ENGINE.computeDangerMap(state, null);
    var inDanger = danger[myTile.row][myTile.col] < Infinity;

    // 剛踏入危險區時給予擬人反應延遲，避免電腦瞬間零延遲神閃避
    if (inDanger && !this.wasInDanger) {
      this.dangerReactTimer = this.difficulty.dangerReactDelaySec || 0.25;
    } else if (!inDanger) {
      this.dangerReactTimer = 0;
    }
    this.wasInDanger = inDanger;

    if (this.dangerReactTimer > 0) {
      this.dangerReactTimer = Math.max(0, this.dangerReactTimer - dt);
    }

    this.decisionTimer -= dt;
    var wantBomb = false;

    // 危險反應延遲結束後或常規決策計時器到期才重新決策
    var shouldReactDanger = inDanger && this.dangerReactTimer <= 0;
    if (shouldReactDanger || this.decisionTimer <= 0) {
      this.decisionTimer = this.difficulty.decisionIntervalSec * (0.85 + this.rng.next() * 0.3);
      var decision = this._decide(state, player, myTile, danger, shouldReactDanger);
      this.currentDir = { dx: decision.dx, dy: decision.dy };
      this.targetTile = decision.targetTile || null;
      wantBomb = decision.bomb;
    }

    // 依目前方向與格子中心對齊輸出移動指令，避免卡在轉角
    var move = this._steerAlongDir(player, myTile, this.currentDir);
    return {
      dx: move.dx,
      dy: move.dy,
      bomb: wantBomb,
      item: false
    };
  };

  AIController.prototype._evadeNearestEnemy = function (state, player) {
    var nearest = null;
    var bestD2 = Infinity;
    for (var i = 0; i < state.players.length; i++) {
      var o = state.players[i];
      if (o.id === player.id || o.status !== 'alive') {
        continue;
      }
      var ddx = o.x - player.x;
      var ddy = o.y - player.y;
      var d2 = ddx * ddx + ddy * ddy;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = o;
      }
    }
    if (!nearest) {
      return { dx: 0, dy: 0 };
    }
    var diffX = player.x - nearest.x;
    var diffY = player.y - nearest.y;
    if (Math.abs(diffX) >= Math.abs(diffY)) {
      return { dx: diffX >= 0 ? 1 : -1, dy: 0 };
    }
    return { dx: 0, dy: diffY >= 0 ? 1 : -1 };
  };

  AIController.prototype._steerAlongDir = function (player, myTile, dir) {
    if (!dir || (dir.dx === 0 && dir.dy === 0)) {
      return { dx: 0, dy: 0 };
    }
    var center = ENGINE.tileToCenter(myTile.col, myTile.row);
    var alignTol = 6;
    if (dir.dx !== 0 && Math.abs(player.y - center.y) > alignTol) {
      return { dx: 0, dy: player.y < center.y ? 1 : -1 };
    }
    if (dir.dy !== 0 && Math.abs(player.x - center.x) > alignTol) {
      return { dx: player.x < center.x ? 1 : -1, dy: 0 };
    }
    return { dx: dir.dx, dy: dir.dy };
  };

  AIController.prototype._decide = function (state, player, myTile, danger, inDanger) {
    var diff = this.difficulty;
    var bfs = bfsExplore(state, myTile.col, myTile.row, player, danger, diff.visionRange, null);

    // 1. 逃生優先：目前所在格會被波及 -> 找最近的安全格
    if (inDanger) {
      var bestEscapeDist = Infinity;
      var bestEscapeDir = null;
      var fallbackDir = null;
      var bestDangerTime = danger[myTile.row][myTile.col];

      for (var r = 0; r < state.rows; r++) {
        for (var c = 0; c < state.cols; c++) {
          var k = tileKey(c, r);
          var d = bfs.dist[k];
          if (d <= 0) {
            continue;
          }
          if (danger[r][c] === Infinity) {
            if (d < bestEscapeDist) {
              bestEscapeDist = d;
              bestEscapeDir = bfs.firstDir[k];
            }
          } else if (danger[r][c] > bestDangerTime) {
            bestDangerTime = danger[r][c];
            fallbackDir = bfs.firstDir[k];
          }
        }
      }

      if (bestEscapeDir) {
        return { dx: bestEscapeDir.dx, dy: bestEscapeDir.dy, bomb: false };
      }
      if (fallbackDir) {
        return { dx: fallbackDir.dx, dy: fallbackDir.dy, bomb: false };
      }
      return { dx: 0, dy: 0, bomb: false };
    }

    // 2. 放膜捲判斷：先確認放完有安全退路，且旁邊有紙箱或對手在膜長範圍內
    var alreadyHasBombHere = false;
    for (var bi = 0; bi < state.bombs.length; bi++) {
      if (state.bombs[bi].col === myTile.col && state.bombs[bi].row === myTile.row) {
        alreadyHasBombHere = true;
        break;
      }
    }

    if (!alreadyHasBombHere && player.activeBombs < player.maxBombs) {
      var nearBox = hasAdjacentBox(state, myTile.col, myTile.row);
      var hitEnemy = canHitEnemyWithBomb(state, player, myTile.col, myTile.row);
      if (nearBox || hitEnemy) {
        var escapeCheck = checkSafeEscapeAfterBomb(state, player, myTile.col, myTile.row);
        if (escapeCheck.safe && this.rng.next() < diff.bombChance) {
          return {
            dx: escapeCheck.escapeDir.dx,
            dy: escapeCheck.escapeDir.dy,
            bomb: true
          };
        }
      }
    }

    // 3. 評分各目標（補刀被纏住對手 / 撿道具 / 靠近紙箱 / 靠近對手）
    var dirScores = {
      '0,0': 2 + this.rng.next() * diff.randomness * 0.4,
      '0,-1': -999,
      '0,1': -999,
      '-1,0': -999,
      '1,0': -999
    };

    // 初始化可走方向基礎分
    for (var di = 0; di < DIRS.length; di++) {
      var nc = myTile.col + DIRS[di].dx;
      var nr = myTile.row + DIRS[di].dy;
      var dKey = DIRS[di].dx + ',' + DIRS[di].dy;
      if (isWalkableForAI(state, nc, nr, player, null)) {
        if (danger[nr][nc] === Infinity) {
          dirScores[dKey] = 10 + this.rng.next() * diff.randomness;
        } else if (danger[nr][nc] > 1.4) {
          dirScores[dKey] = -25;
        }
      } else if (player.canKick && this.rng.next() < diff.kickAwareness) {
        // 有膜捲踢時，若旁邊有敵方或快爆的膜捲可以踢走
        for (var bk = 0; bk < state.bombs.length; bk++) {
          var bm = state.bombs[bk];
          if (bm.col === nc && bm.row === nr && bm.passThroughIds.indexOf(player.id) === -1) {
            dirScores[dKey] = 35 + this.rng.next() * diff.randomness;
            break;
          }
        }
      }
    }

    // 3a. 追擊被纏住的對手（最高優先進攻目標）
    for (var p = 0; p < state.players.length; p++) {
      var target = state.players[p];
      if (target.id === player.id || target.status === 'out') {
        continue;
      }
      var tt = ENGINE.posToTile(target.x, target.y);
      var tk = tileKey(tt.col, tt.row);
      var td = bfs.dist[tk];
      if (td > 0 && danger[tt.row][tt.col] === Infinity) {
        var fd = bfs.firstDir[tk];
        var dk = fd.dx + ',' + fd.dy;
        if (dirScores[dk] > -900) {
          if (target.status === 'wrapped') {
            dirScores[dk] += diff.huntWrappedBonus / (td + 0.5);
          } else {
            dirScores[dk] += 36 / (td + 1);
          }
        }
      }
    }

    // 3b. 撿取安全路徑上的道具
    for (var itIdx = 0; itIdx < state.items.length; itIdx++) {
      var it = state.items[itIdx];
      var ik = tileKey(it.col, it.row);
      var idist = bfs.dist[ik];
      if (idist > 0 && danger[it.row][it.col] === Infinity) {
        var ifd = bfs.firstDir[ik];
        var idk = ifd.dx + ',' + ifd.dy;
        if (dirScores[idk] > -900) {
          dirScores[idk] += diff.itemBonus / (idist + 0.5);
        }
      }
    }

    // 3c. 前往有紙箱相鄰的安全格以便炸箱開路
    var bestBoxDist = Infinity;
    var bestBoxDir = null;
    for (var br = 0; br < state.rows; br++) {
      for (var bc = 0; bc < state.cols; bc++) {
        var bkey = tileKey(bc, br);
        var bd = bfs.dist[bkey];
        if (bd > 0 && bd < bestBoxDist && danger[br][bc] === Infinity && hasAdjacentBox(state, bc, br)) {
          bestBoxDist = bd;
          bestBoxDir = bfs.firstDir[bkey];
        }
      }
    }
    if (bestBoxDir) {
      var bdk = bestBoxDir.dx + ',' + bestBoxDir.dy;
      if (dirScores[bdk] > -900) {
        dirScores[bdk] += 48 / (bestBoxDist + 0.8);
      }
    }

    // 挑選最高分方向
    var bestKey = '0,0';
    var bestScore = -Infinity;
    var keys = Object.keys(dirScores);
    for (var ki = 0; ki < keys.length; ki++) {
      if (dirScores[keys[ki]] > bestScore) {
        bestScore = dirScores[keys[ki]];
        bestKey = keys[ki];
      }
    }

    var parts = bestKey.split(',');
    return {
      dx: parseInt(parts[0], 10),
      dy: parseInt(parts[1], 10),
      bomb: false
    };
  };

  var BBM_AI = {
    AIController: AIController,
    checkSafeEscapeAfterBomb: checkSafeEscapeAfterBomb
  };

  global.BBM_AI = BBM_AI;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BBM_AI;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
