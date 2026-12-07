/**
 * 《爆爆膜》主流程控制器（app.js）
 * 串接單機與 PeerJS 線上連線房間：標題 → 四人對戰房選角 → 對戰同步 → 結算。
 */
(function () {
  'use strict';

  var DATA = window.BBM_DATA;
  var ENGINE = window.BBM_ENGINE;
  var AI = window.BBM_AI;
  var INPUT = window.BBM_INPUT;
  var AUDIO = window.BBM_AUDIO;
  var RENDER = window.BBM_RENDER;
  var NET = window.BBM_NET;

  var CFG = DATA.GAME_CONFIG;

  var screens = {
    title: document.getElementById('screen-title'),
    select: document.getElementById('screen-select'),
    battle: document.getElementById('screen-battle'),
    result: document.getElementById('screen-result')
  };

  var dom = {
    inputNickname: document.getElementById('input-nickname'),
    inputRoomCode: document.getElementById('input-room-code'),
    netStatus: document.getElementById('net-status'),
    btnStart: document.getElementById('btn-start'),
    btnHostRoom: document.getElementById('btn-host-room'),
    btnJoinRoom: document.getElementById('btn-join-room'),
    btnCopyCode: document.getElementById('btn-copy-code'),
    roomCodeBadge: document.getElementById('room-code-badge'),
    roomTitleText: document.getElementById('room-title-text'),
    btnBackTitle: document.getElementById('btn-back-title'),
    btnShuffleAi: document.getElementById('btn-shuffle-ai'),
    btnLaunchBattle: document.getElementById('btn-launch-battle'),
    btnQuitBattle: document.getElementById('btn-quit-battle'),
    btnToggleTouch: document.getElementById('btn-toggle-touch'),
    btnToggleMute: document.getElementById('btn-toggle-mute'),
    btnRematch: document.getElementById('btn-rematch'),
    btnBackSelect: document.getElementById('btn-back-select'),

    roomSlotGrid: document.getElementById('room-slot-grid'),
    lobbyCharInfo: document.getElementById('lobby-char-info'),
    charSpotlight: document.getElementById('char-spotlight'),
    charGrid: document.getElementById('char-grid'),
    difficultyPills: document.getElementById('difficulty-pills'),
    mapPills: document.getElementById('map-pills'),
    mapNameBar: document.getElementById('map-name-bar'),
    mapDesc: document.getElementById('map-desc'),
    minimapCanvas: document.getElementById('minimap-canvas'),
    lobbyModePill: document.getElementById('lobby-mode-pill'),
    roomChatLog: document.getElementById('room-chat-log'),
    roomChatForm: document.getElementById('room-chat-form'),
    roomChatInput: document.getElementById('room-chat-input'),
    btnLobbyMute: document.getElementById('btn-lobby-mute'),

    battleTopBadge: document.getElementById('battle-top-badge'),
    battleInfoBody: document.getElementById('battle-info-body'),
    hudPlayers: document.getElementById('hud-players'),
    hudTimer: document.getElementById('hud-timer'),
    playerStatsBar: document.getElementById('player-stats-bar'),
    canvas: document.getElementById('game-canvas'),

    touchControls: document.getElementById('touch-controls'),
    joyBase: document.getElementById('joy-base'),
    joyKnob: document.getElementById('joy-knob'),
    touchBtnBomb: document.getElementById('touch-btn-bomb'),
    touchBombLabel: document.getElementById('touch-bomb-label'),

    resultStamp: document.getElementById('result-stamp'),
    resultSub: document.getElementById('result-sub'),
    podiumSprite: document.getElementById('podium-sprite'),
    resMyExpBar: document.getElementById('res-my-exp-bar'),
    resMyLucci: document.getElementById('res-my-lucci'),
    resultRewardBox: document.getElementById('result-reward-box'),
    rankingList: document.getElementById('ranking-list')
  };

  // 全域模組實例
  var assets = new RENDER.AssetStore();
  assets.loadAll();

  var renderer = new RENDER.Renderer(dom.canvas, assets);
  var inputManager = new INPUT.InputManager();
  var audioManager = new AUDIO.AudioManager();

  inputManager.bindTouchControls({
    joyBase: dom.joyBase,
    joyKnob: dom.joyKnob,
    bombBtn: dom.touchBtnBomb
  });

  // 觸控裝置（手機／平板）自動開啟虛擬搖桿與放膜捲按鈕
  var isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  if (isTouchDevice && dom.touchControls) {
    dom.touchControls.classList.add('is-visible');
  }

  // 房間與對戰狀態
  var selectedCharId = DATA.CHARACTERS[0].id;
  var selectedAiIds = [DATA.CHARACTERS[1].id, DATA.CHARACTERS[2].id, DATA.CHARACTERS[3].id];
  var selectedDifficulty = 'normal';
  var selectedMapId = DATA.MAPS[0].id;
  var localSlot = 0;

  // 房客端收到的大廳同步快照
  var syncedLobby = null;
  // 房客端收到的權威對戰狀態
  var remoteBattleState = null;

  var currentGame = null;
  var aiControllers = [];
  var rafId = null;
  var lastFrameTime = 0;
  var accumulator = 0;
  var syncTickCounter = 0;
  var resultShown = false;

  function getNickname() {
    var val = dom.inputNickname ? dom.inputNickname.value.trim() : '';
    return val || '玩家';
  }

  function setNetStatus(msg, isError) {
    if (!dom.netStatus) return;
    dom.netStatus.textContent = msg || '';
    dom.netStatus.classList.toggle('is-error', !!isError);
  }

  function appendChatLine(sender, text, isSys) {
    if (!dom.roomChatLog) return;
    var div = document.createElement('div');
    div.className = 'ca-chat-line' + (isSys ? ' sys' : '');
    if (isSys) {
      div.textContent = '[系統] ' + text;
    } else {
      var b = document.createElement('strong');
      b.textContent = sender + '：';
      div.appendChild(b);
      div.appendChild(document.createTextNode(text));
    }
    dom.roomChatLog.appendChild(div);
    dom.roomChatLog.scrollTop = dom.roomChatLog.scrollHeight;
  }

  // 建立 PeerJS 連線管理器
  var net = new NET.NetManager({
    onStatus: function (msg, isError) {
      setNetStatus(msg, isError);
    },
    onChat: function (sender, text, isSys) {
      appendChatLine(sender, text, isSys);
    },
    onHostReady: function (info) {
      localSlot = 0;
      syncedLobby = null;
      renderSelectUI();
      broadcastLobbyState();
      showScreen('select');
      appendChatLine('', '線上房間已建立！房號：' + info.roomCode + '，分享給朋友即可加入對戰。', true);
      audioManager.playBgm('bgm_room');
    },
    onClientJoined: function (clientInfo) {
      broadcastLobbyState();
      updateSelectHighlights();
      appendChatLine('', clientInfo.nickname + ' 加入了房間（' + (clientInfo.slotId + 1) + 'P）！', true);
    },
    onClientPickChar: function () {
      broadcastLobbyState();
      updateSelectHighlights();
    },
    onClientLeft: function (leftSlot) {
      // 若正在對戰中，該槽位自動由 AI 接手，不中斷對局
      if (currentGame && !currentGame.state.finished) {
        aiControllers[leftSlot] = new AI.AIController(leftSlot, selectedDifficulty, currentGame.seed + leftSlot * 101);
        var pl = currentGame.state.players[leftSlot];
        if (pl) {
          pl.isHuman = false;
          pl.name = DATA.CHARACTER_BY_ID[pl.charId].name + ' (AI接手)';
        }
      } else {
        broadcastLobbyState();
        updateSelectHighlights();
      }
    },
    onJoinedRoom: function (info) {
      localSlot = info.slotId;
      renderSelectUI();
      showScreen('select');
      audioManager.playBgm('bgm_room');
    },
    onLobbySync: function (lobby) {
      syncedLobby = lobby;
      if (lobby && lobby.mapId) selectedMapId = lobby.mapId;
      if (lobby && lobby.difficulty) selectedDifficulty = lobby.difficulty;
      updateSelectHighlights();
    },
    onMatchStart: function (msg) {
      startClientBattle(msg);
    },
    onStateSync: function (state, events) {
      remoteBattleState = state;
      if (events && events.length > 0) {
        renderer.consumeEvents(events, state);
        handleEventsAudio(events);
      }
      if (state && state.finished && !resultShown) {
        resultShown = true;
        setTimeout(function () {
          if (remoteBattleState && remoteBattleState.finished) {
            stopLoop();
            showResult(remoteBattleState);
          }
        }, 900);
      }
    },
    onReturnLobby: function () {
      stopLoop();
      remoteBattleState = null;
      renderSelectUI();
      showScreen('select');
      audioManager.playBgm('bgm_room');
    },
    onHostDisconnected: function () {
      stopLoop();
      currentGame = null;
      remoteBattleState = null;
      syncedLobby = null;
      localSlot = 0;
      showScreen('title');
      audioManager.playBgm('bgm_title');
    }
  });

  function buildLobbySlotsForHost() {
    ensureUniqueAiSlots();
    var hostNick = getNickname();
    var slots = [
      {
        slot: 0,
        isHuman: true,
        isHost: true,
        nickname: hostNick,
        charId: selectedCharId
      }
    ];
    for (var s = 1; s <= 3; s++) {
      var cl = net.isHost() ? net.clients[s] : null;
      if (cl) {
        slots.push({
          slot: s,
          isHuman: true,
          isHost: false,
          nickname: cl.nickname,
          charId: cl.charId
        });
      } else {
        slots.push({
          slot: s,
          isHuman: false,
          isHost: false,
          nickname: '',
          charId: selectedAiIds[s - 1]
        });
      }
    }
    return slots;
  }

  function broadcastLobbyState() {
    if (!net.isHost()) return;
    net.broadcast({
      type: 'lobby_state',
      lobby: {
        roomCode: net.roomCode,
        mapId: selectedMapId,
        difficulty: selectedDifficulty,
        slots: buildLobbySlotsForHost()
      }
    });
  }

  function ensureUniqueAiSlots() {
    var used = {};
    used[selectedCharId] = true;
    for (var i = 0; i < 3; i++) {
      var cur = selectedAiIds[i];
      if (!cur || used[cur] || !DATA.CHARACTER_BY_ID[cur]) {
        for (var k = 0; k < DATA.CHARACTERS.length; k++) {
          var cid = DATA.CHARACTERS[k].id;
          if (!used[cid]) {
            selectedAiIds[i] = cid;
            used[cid] = true;
            break;
          }
        }
      } else {
        used[cur] = true;
      }
    }
  }

  function shuffleAiOpponents() {
    var seed = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    var rng = ENGINE.createRng(seed);
    var pool = DATA.CHARACTERS.filter(function (c) { return c.id !== selectedCharId; });
    for (var i = pool.length - 1; i > 0; i--) {
      var j = rng.int(0, i);
      var tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    selectedAiIds = [pool[0].id, pool[1].id, pool[2].id];
  }

  function cycleAiSlot(aiIndex) {
    var used = {};
    used[selectedCharId] = true;
    for (var i = 0; i < 3; i++) {
      if (i !== aiIndex) used[selectedAiIds[i]] = true;
    }
    var curIdx = DATA.CHARACTERS.findIndex(function (c) { return c.id === selectedAiIds[aiIndex]; });
    for (var step = 1; step <= DATA.CHARACTERS.length; step++) {
      var cand = DATA.CHARACTERS[(curIdx + step) % DATA.CHARACTERS.length];
      if (!used[cand.id]) {
        selectedAiIds[aiIndex] = cand.id;
        break;
      }
    }
  }

  function showScreen(name) {
    Object.keys(screens).forEach(function (k) {
      screens[k].classList.toggle('hidden', k !== name);
    });
  }

  function formatTime(sec) {
    var s = Math.max(0, Math.ceil(sec));
    var m = Math.floor(s / 60);
    var rem = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (rem < 10 ? '0' : '') + rem;
  }

  function createPortraitImg(charDef) {
    var img = document.createElement('img');
    var candidates = [];
    var downFallback = DATA.ASSETS.characterTemplates.down.replace('{id}', charDef.id);

    if (charDef.portrait) {
      var dirs = DATA.ASSETS.portraitDirs || ['assets/'];
      for (var i = 0; i < dirs.length; i++) {
        var p = dirs[i] + charDef.portrait;
        if (candidates.indexOf(p) === -1) {
          candidates.push(p);
        }
      }
    }
    if (candidates.indexOf(downFallback) === -1) {
      candidates.push(downFallback);
    }

    var idx = 0;
    img.alt = charDef.name;

    function applySrc(src) {
      var isSprite = src.indexOf('chr_') !== -1;
      img.classList.toggle('is-sprite', isSprite);
      img.src = src;
    }

    img.onerror = function () {
      idx++;
      if (idx < candidates.length) {
        applySrc(candidates[idx]);
      } else {
        img.style.display = 'none';
        var parent = img.parentNode;
        if (parent && !parent.querySelector('.char-avatar-fallback')) {
          var fb = document.createElement('span');
          fb.className = 'char-avatar-fallback';
          fb.textContent = charDef.name.charAt(0);
          parent.style.background = charDef.color;
          parent.appendChild(fb);
        }
      }
    };
    applySrc(candidates[0]);
    return img;
  }

  /* ========== 選角大廳畫面建立（經典四人對戰房） ========== */
  function renderSelectUI() {
    ensureUniqueAiSlots();

    // 1. 右側 10 位角色格
    dom.charGrid.innerHTML = '';
    DATA.CHARACTERS.forEach(function (ch) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'char-card' + (ch.id === selectedCharId ? ' selected' : '');

      var avatarBox = document.createElement('div');
      avatarBox.className = 'char-avatar-box';
      avatarBox.appendChild(createPortraitImg(ch));

      var nameEl = document.createElement('div');
      nameEl.className = 'char-name';
      nameEl.textContent = ch.name;

      card.appendChild(avatarBox);
      card.appendChild(nameEl);

      card.addEventListener('click', function () {
        selectedCharId = ch.id;
        audioManager.playSfx('sfx_click');
        if (net.isClient()) {
          net.sendPickChar(ch.id);
        } else {
          ensureUniqueAiSlots();
          broadcastLobbyState();
        }
        updateSelectHighlights();
      });
      dom.charGrid.appendChild(card);
    });

    // 2. 三個難度按鈕
    dom.difficultyPills.innerHTML = '';
    ['easy', 'normal', 'hard'].forEach(function (diffId) {
      var d = DATA.AI_DIFFICULTIES[diffId];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn' + (diffId === selectedDifficulty ? ' selected' : '');
      btn.dataset.diffId = diffId;
      btn.textContent = d.name;
      btn.title = d.desc;
      btn.addEventListener('click', function () {
        if (net.isClient()) return;
        selectedDifficulty = diffId;
        audioManager.playSfx('sfx_click');
        broadcastLobbyState();
        updateSelectHighlights();
      });
      dom.difficultyPills.appendChild(btn);
    });

    // 3. 兩張地圖按鈕（村莊 10 號 / 海盜船 14 號）
    dom.mapPills.innerHTML = '';
    DATA.MAPS.forEach(function (m) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn' + (m.id === selectedMapId ? ' selected' : '');
      btn.dataset.mapId = m.id;
      btn.textContent = m.name;
      btn.addEventListener('click', function () {
        if (net.isClient()) return;
        selectedMapId = m.id;
        audioManager.playSfx('sfx_click');
        broadcastLobbyState();
        updateSelectHighlights();
      });
      dom.mapPills.appendChild(btn);
    });

    updateSelectHighlights();
  }

  function renderRoomSlots() {
    if (!dom.roomSlotGrid) return;
    dom.roomSlotGrid.innerHTML = '';
    var diffName = DATA.AI_DIFFICULTIES[selectedDifficulty].name;
    var slots = (net.isClient() && syncedLobby && syncedLobby.slots)
      ? syncedLobby.slots
      : buildLobbySlotsForHost();

    var tagClasses = ['p1', 'p2', 'p3', 'p4'];
    slots.forEach(function (sl, idx) {
      var ch = DATA.CHARACTER_BY_ID[sl.charId] || DATA.CHARACTERS[0];
      var isMe = (idx === localSlot);
      var canCycleAi = (!net.isClient() && !sl.isHuman);

      var card = document.createElement('div');
      card.className = 'room-slot ' + (isMe ? 'is-human' : (canCycleAi ? 'is-ai' : ''));
      if (canCycleAi) {
        card.title = '點擊切換此電腦對手角色';
        card.addEventListener('click', function () {
          cycleAiSlot(idx - 1);
          broadcastLobbyState();
          updateSelectHighlights();
        });
      }

      var roleLabel = (idx + 1) + 'P ' + (sl.isHuman ? (sl.isHost ? '房主' : '玩家') : '電腦');
      var readyText = sl.isHuman ? (isMe ? '準 備 OK' : '準 備 OK') : ('AI・' + diffName);

      var header = document.createElement('div');
      header.className = 'slot-header';
      header.innerHTML = '<span class="slot-tag ' + tagClasses[idx] + '">' + roleLabel + '</span>';

      var stage = document.createElement('div');
      stage.className = 'slot-stage';
      var ped = document.createElement('div');
      ped.className = 'slot-pedestal';
      var img = createPortraitImg(ch);
      img.className = 'slot-sprite';
      stage.appendChild(ped);
      stage.appendChild(img);

      var nameEl = document.createElement('div');
      nameEl.className = 'slot-name';
      nameEl.textContent = sl.isHuman && sl.nickname ? (sl.nickname + '・' + ch.name) : ch.name;

      var readyStrip = document.createElement('div');
      readyStrip.className = 'slot-ready-strip' + (sl.isHuman ? ' is-ready' : '');
      readyStrip.textContent = readyText;

      card.appendChild(header);
      card.appendChild(stage);
      card.appendChild(nameEl);
      card.appendChild(readyStrip);
      dom.roomSlotGrid.appendChild(card);
    });
  }

  function renderSelectedCharInfo() {
    var ch = DATA.CHARACTER_BY_ID[selectedCharId] || DATA.CHARACTERS[0];
    var st = ch.stats;

    // 右上亮彩角色大看板
    if (dom.charSpotlight) {
      dom.charSpotlight.innerHTML = '';
      var spImg = createPortraitImg(ch);
      spImg.className = 'ca-spotlight-img';
      var meta = document.createElement('div');
      meta.className = 'ca-spotlight-meta';
      meta.innerHTML =
        '<div class="ca-spotlight-name">' + ch.name + '</div>' +
        '<div class="ca-spotlight-trait">' + ch.type + ' ｜ ' + ch.trait + '</div>';
      dom.charSpotlight.appendChild(spImg);
      dom.charSpotlight.appendChild(meta);
    }

    if (!dom.lobbyCharInfo) return;
    var bombPct = Math.min(100, (st.maxBombs / 3) * 100);
    var rangePct = Math.min(100, (st.bombRange / 4) * 100);
    var speedPct = Math.min(100, ((1 + st.speedLevel) / 3) * 100);
    var strugglePct = Math.min(100, (st.strugglePower / 2) * 100);

    dom.lobbyCharInfo.innerHTML =
      '<div class="stat-row"><span class="stat-label">膜捲</span><div class="stat-track"><div class="stat-fill" style="width:' + bombPct + '%"></div></div></div>' +
      '<div class="stat-row"><span class="stat-label">膜長</span><div class="stat-track"><div class="stat-fill orange" style="width:' + rangePct + '%"></div></div></div>' +
      '<div class="stat-row"><span class="stat-label">速度</span><div class="stat-track"><div class="stat-fill green" style="width:' + speedPct + '%"></div></div></div>' +
      '<div class="stat-row"><span class="stat-label">掙脫</span><div class="stat-track"><div class="stat-fill purple" style="width:' + strugglePct + '%"></div></div></div>';
  }

  function updateSelectHighlights() {
    // 頂部房間資訊與按鈕權限
    if (net.isOnline()) {
      dom.roomCodeBadge.textContent = '房號 ' + net.roomCode;
      var humanCount = 1;
      if (net.isHost()) {
        humanCount = 1 + Object.keys(net.clients).length;
      } else if (syncedLobby && syncedLobby.slots) {
        humanCount = syncedLobby.slots.filter(function (s) { return s.isHuman; }).length;
      }
      dom.roomTitleText.textContent = '爆爆膜連線對戰房（' + humanCount + '/4 真人）';
      if (dom.lobbyModePill) dom.lobbyModePill.textContent = '線上連線・房號 ' + net.roomCode;
      dom.btnCopyCode.classList.remove('hidden');
    } else {
      dom.roomCodeBadge.textContent = '001';
      dom.roomTitleText.textContent = '爆爆膜大亂鬥・對戰房間';
      if (dom.lobbyModePill) dom.lobbyModePill.textContent = '單機練習室';
      dom.btnCopyCode.classList.add('hidden');
    }

    var isClient = net.isClient();
    dom.btnShuffleAi.classList.toggle('hidden', isClient);
    dom.btnLaunchBattle.disabled = isClient;
    dom.btnLaunchBattle.textContent = isClient ? '等待房主開戰…' : '開 始';

    var cards = dom.charGrid.querySelectorAll('.char-card');
    DATA.CHARACTERS.forEach(function (ch, idx) {
      if (cards[idx]) {
        cards[idx].classList.toggle('selected', ch.id === selectedCharId);
      }
    });

    var diffBtns = dom.difficultyPills.querySelectorAll('.pill-btn');
    diffBtns.forEach(function (b) {
      b.classList.toggle('selected', b.dataset.diffId === selectedDifficulty);
      b.disabled = isClient;
    });

    var mapBtns = dom.mapPills.querySelectorAll('.pill-btn');
    mapBtns.forEach(function (b) {
      b.classList.toggle('selected', b.dataset.mapId === selectedMapId);
      b.disabled = isClient;
    });

    var map = DATA.MAP_BY_ID[selectedMapId] || DATA.MAPS[0];
    if (dom.mapNameBar) {
      dom.mapNameBar.textContent = map.name;
    }
    if (dom.mapDesc) {
      dom.mapDesc.textContent = map.subtitle;
    }
    if (dom.minimapCanvas && RENDER.renderMiniMap) {
      RENDER.renderMiniMap(dom.minimapCanvas, map);
    }

    renderRoomSlots();
    renderSelectedCharInfo();
  }

  /* ========== 對戰流程（單機 / 房主權威模擬 / 房客同步） ========== */
  function startMatch() {
    if (net.isClient()) return;
    stopLoop();
    inputManager.reset();
    renderer.resetEffects();
    resultShown = false;
    remoteBattleState = null;

    var seed = (Date.now() ^ (Math.floor(performance.now() * 1000))) >>> 0;
    var slots = buildLobbySlotsForHost();

    var playerSpecs = slots.map(function (sl, idx) {
      var ch = DATA.CHARACTER_BY_ID[sl.charId] || DATA.CHARACTERS[0];
      var displayName = sl.isHuman
        ? (sl.nickname ? (sl.nickname + ' (' + ch.name + ')') : (ch.name + ' (' + (idx + 1) + 'P)'))
        : (ch.name + ' (電腦)');
      return {
        id: idx,
        charId: ch.id,
        name: displayName,
        isHuman: sl.isHuman,
        difficulty: selectedDifficulty
      };
    });

    currentGame = new ENGINE.Game({
      mapId: selectedMapId,
      seed: seed,
      players: playerSpecs
    });

    aiControllers = playerSpecs.map(function (sp, idx) {
      return sp.isHuman ? null : new AI.AIController(idx, selectedDifficulty, seed + idx * 101);
    });

    if (net.isHost()) {
      net.broadcast({
        type: 'match_start',
        seed: seed,
        mapId: selectedMapId,
        difficulty: selectedDifficulty,
        players: playerSpecs,
        initialState: currentGame.state
      });
    }

    buildBattleHud(currentGame.state);
    updateBattleHud(currentGame.state);
    showScreen('battle');
    audioManager.playBgm(selectedMapId === 'pirate_14' ? 'bgm_pirate' : 'bgm_village');

    lastFrameTime = performance.now();
    accumulator = 0;
    syncTickCounter = 0;
    rafId = requestAnimationFrame(hostGameLoop);
  }

  function startClientBattle(msg) {
    stopLoop();
    inputManager.reset();
    renderer.resetEffects();
    resultShown = false;
    currentGame = null;
    remoteBattleState = msg.initialState || null;

    if (remoteBattleState) {
      buildBattleHud(remoteBattleState);
      updateBattleHud(remoteBattleState);
    }
    showScreen('battle');
    audioManager.playBgm((msg.mapId === 'pirate_14') ? 'bgm_pirate' : 'bgm_village');

    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(clientGameLoop);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function buildBattleHud(state) {
    dom.hudPlayers.innerHTML = '';
    state.players.forEach(function (pl) {
      var ch = DATA.CHARACTER_BY_ID[pl.charId] || DATA.CHARACTERS[0];
      var chip = document.createElement('div');
      chip.className = 'hud-player-chip' + (pl.id === localSlot ? ' is-human' : '');
      chip.id = 'hud-chip-' + pl.id;

      var av = document.createElement('div');
      av.className = 'hud-avatar';
      av.style.background = ch.color;
      av.appendChild(createPortraitImg(ch));

      var meta = document.createElement('div');
      meta.className = 'hud-meta';

      var nameEl = document.createElement('div');
      nameEl.className = 'hud-name';
      nameEl.textContent = pl.name;

      var statusEl = document.createElement('div');
      statusEl.className = 'hud-status';
      statusEl.id = 'hud-status-' + pl.id;
      statusEl.textContent = '存活';

      meta.appendChild(nameEl);
      meta.appendChild(statusEl);
      chip.appendChild(av);
      chip.appendChild(meta);
      dom.hudPlayers.appendChild(chip);
    });
  }

  function updateBattleHud(state) {
    if (!state) return;
    dom.hudTimer.textContent = formatTime(state.timeRemaining);
    dom.hudTimer.classList.toggle('sudden-death', !!state.suddenDeath);

    for (var i = 0; i < state.players.length; i++) {
      var pl = state.players[i];
      var chip = document.getElementById('hud-chip-' + pl.id);
      var statusEl = document.getElementById('hud-status-' + pl.id);
      if (!chip || !statusEl) continue;

      chip.classList.toggle('is-wrapped', pl.status === 'wrapped');
      chip.classList.toggle('is-out', pl.status === 'out');

      if (pl.status === 'alive') {
        statusEl.textContent = '存活';
      } else if (pl.status === 'wrapped') {
        statusEl.textContent = '被纏住 ' + pl.wrapTimer.toFixed(1) + 's';
      } else {
        statusEl.textContent = '已出局';
      }
    }

    var me = state.players[localSlot];
    if (me) {
      dom.playerStatsBar.innerHTML =
        '<div class="ca-dock-slot"><span>膜捲</span><span class="ca-dock-val">×' + me.maxBombs + '</span></div>' +
        '<div class="ca-dock-slot"><span>膜長</span><span class="ca-dock-val">' + me.bombRange + '格</span></div>' +
        '<div class="ca-dock-slot"><span>速度</span><span class="ca-dock-val">+' + me.speedLevel + '</span></div>' +
        '<div class="ca-dock-slot' + (me.canKick ? ' is-active' : '') + '"><span>踢捲</span><span class="ca-dock-val">' + (me.canKick ? 'ON' : 'OFF') + '</span></div>';

      if (dom.battleTopBadge) {
        dom.battleTopBadge.textContent = '💣 ' + state.mapName + ' ｜ 封死 ' + me.eliminations + ' ｜ 破箱 ' + me.boxesBroken;
      }
      if (dom.battleInfoBody) {
        var diffLabel = DATA.AI_DIFFICULTIES[selectedDifficulty] ? DATA.AI_DIFFICULTIES[selectedDifficulty].name : '普通';
        dom.battleInfoBody.innerHTML =
          '地圖：' + state.mapName + '<br>' +
          '難度：' + diffLabel + '<br>' +
          (net.isOnline() ? ('房號：' + net.roomCode + '<br>') : '模式：單機練習<br>') +
          '操作：方向鍵＋空白鍵';
      }

      var isWrapped = me.status === 'wrapped';
      dom.touchBtnBomb.classList.toggle('is-struggle', isWrapped);
      dom.touchBombLabel.textContent = isWrapped ? '掙脫!' : '放膜捲';
    }
  }

  function handleEventsAudio(events) {
    for (var i = 0; i < events.length; i++) {
      var type = events[i].type;
      if (type === 'bomb_placed') audioManager.playSfx('sfx_place');
      else if (type === 'bomb_kicked') audioManager.playSfx('sfx_kick');
      else if (type === 'box_pushed') audioManager.playSfx('sfx_push');
      else if (type === 'bomb_exploded') audioManager.playSfx('sfx_burst');
      else if (type === 'player_wrapped') audioManager.playSfx('sfx_wrap');
      else if (type === 'player_freed') audioManager.playSfx('sfx_free');
      else if (type === 'item_picked') audioManager.playSfx('sfx_item');
      else if (type === 'player_eliminated') audioManager.playSfx('sfx_out');
      else if (type === 'match_ended') audioManager.playSfx('sfx_win');
    }
  }

  function hostGameLoop(now) {
    if (!currentGame) return;

    var dt = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    accumulator += dt;

    var fixedDt = CFG.FIXED_DT;
    var pendingEvents = [];

    while (accumulator >= fixedDt) {
      if (!currentGame.state.finished) {
        var inputs = [];
        for (var slot = 0; slot < 4; slot++) {
          if (slot === 0) {
            inputs.push(inputManager.getInput());
          } else if (net.isHost() && net.hasClientAt(slot)) {
            inputs.push(net.getClientInput(slot));
          } else if (aiControllers[slot]) {
            inputs.push(aiControllers[slot].getInput(currentGame.state));
          } else {
            inputs.push({ dx: 0, dy: 0, bomb: false });
          }
        }

        var stepResult = currentGame.step(inputs);
        if (stepResult.events.length > 0) {
          renderer.consumeEvents(stepResult.events, stepResult.state);
          handleEventsAudio(stepResult.events);
          for (var e = 0; e < stepResult.events.length; e++) {
            pendingEvents.push(stepResult.events[e]);
          }
        }

        syncTickCounter += 1;
        // 房主以 30Hz（每 2 tick）或有重要事件／對局結束時廣播狀態給房客
        if (net.isHost() && (syncTickCounter % 2 === 0 || pendingEvents.length > 0 || currentGame.state.finished)) {
          net.broadcast({
            type: 'state_sync',
            state: currentGame.state,
            events: pendingEvents
          });
          pendingEvents = [];
        }
      }
      renderer.updateEffects(fixedDt);
      accumulator -= fixedDt;
    }

    renderer.render(currentGame.state, localSlot);
    updateBattleHud(currentGame.state);

    if (currentGame.state.finished && !resultShown) {
      resultShown = true;
      setTimeout(function () {
        if (currentGame && currentGame.state.finished) {
          stopLoop();
          showResult(currentGame.state);
        }
      }, 900);
    }

    rafId = requestAnimationFrame(hostGameLoop);
  }

  function clientGameLoop(now) {
    if (!net.isClient()) return;

    var dt = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    // 房客持續送出即時輸入給房主
    var localInput = inputManager.getInput();
    net.sendInput(localInput, now);

    renderer.updateEffects(dt);
    if (remoteBattleState) {
      if (!document.getElementById('hud-chip-0')) {
        buildBattleHud(remoteBattleState);
      }
      renderer.render(remoteBattleState, localSlot);
      updateBattleHud(remoteBattleState);
    }

    rafId = requestAnimationFrame(clientGameLoop);
  }

  function formatLed7(num) {
    var s = String(Math.max(0, Math.floor(num)));
    var zeros = '';
    for (var i = s.length; i < 7; i++) zeros += '0';
    return '<span>' + zeros + '</span>' + s;
  }

  function pad2(n) {
    return n < 10 ? ('0' + n) : String(n);
  }

  function showResult(state) {
    audioManager.stopBgm();
    var isLocalWin = (state.result === 'win' && state.winnerId === localSlot);
    var isDraw = (state.result === 'draw');

    if (dom.resultStamp) {
      dom.resultStamp.classList.remove('is-win', 'is-lose', 'is-draw');
      dom.resultStamp.classList.add(isLocalWin ? 'is-win' : (isDraw ? 'is-draw' : 'is-lose'));
      dom.resultStamp.textContent = isLocalWin ? '勝利!!' : (isDraw ? '平手!!' : '失敗!!');
    }

    if (dom.resultSub) {
      dom.resultSub.textContent = '地圖：' + state.mapName + ' ｜ 對戰耗時 ' + formatTime(state.elapsedSec);
    }

    var rankBaseExp = [120, 75, 45, 25];
    var rankBaseCoin = [120, 80, 45, 20];
    var myReward = { exp: 25, expPct: 18.0, coin: 20, rank: 4, ko: 0, boxes: 0 };

    dom.rankingList.innerHTML = '';
    state.rankings.forEach(function (r, idx) {
      var ch = DATA.CHARACTER_BY_ID[r.charId] || DATA.CHARACTERS[0];
      var expGain = (rankBaseExp[idx] || 25) + r.eliminations * 35 + r.boxesBroken * 2 + r.itemsPicked * 5;
      var expPct = Math.min(99.9, Math.round(((expGain % 240) / 240) * 1000) / 10);
      var coinGain = (rankBaseCoin[idx] || 20) + r.eliminations * 25 + r.boxesBroken * 2 + r.itemsPicked * 4;
      var isMe = (r.playerId === localSlot);
      if (isMe) {
        myReward = { exp: expGain, expPct: expPct, coin: coinGain, rank: r.rank, ko: r.eliminations, boxes: r.boxesBroken };
      }

      var isRowWin = (state.result === 'win' && r.playerId === state.winnerId);
      var wlClass = isDraw ? 'draw' : (isRowWin ? 'win' : 'lose');
      var wlText = isDraw ? '平手!!' : (isRowWin ? '勝利!!' : '失敗!!');

      var tagText = isRowWin ? '高手哦' : (r.boxesBroken >= 10 ? '破箱王' : (r.eliminations > 0 ? '猛將' : '加油'));
      var tagClass = isRowWin ? 'ca-title-tag' : 'ca-title-tag sub';

      var li = document.createElement('li');
      li.className = 'ca-res-row' + (r.rank === 1 ? ' rank-1' : '') + (isMe ? ' is-me' : '');

      var rankCol = document.createElement('div');
      rankCol.className = 'ca-res-rank-col';
      rankCol.innerHTML =
        '<span class="ca-rank-num">' + r.rank + '</span>' +
        '<span class="ca-wl-text ' + wlClass + '">' + wlText + '</span>';

      var idCol = document.createElement('div');
      idCol.className = 'ca-res-id-col';
      var miniAv = document.createElement('div');
      miniAv.className = 'ca-res-mini-av';
      miniAv.appendChild(createPortraitImg(ch));
      var nameSpan = document.createElement('span');
      nameSpan.className = 'ca-res-id-name';
      nameSpan.textContent = r.name;
      idCol.appendChild(miniAv);
      idCol.appendChild(nameSpan);

      var koCol = document.createElement('span');
      koCol.className = 'ca-digital-2';
      koCol.textContent = pad2(r.eliminations);

      var boxCol = document.createElement('span');
      boxCol.className = 'ca-digital-2';
      boxCol.textContent = pad2(r.boxesBroken);

      var expCol = document.createElement('div');
      expCol.className = 'ca-exp-meter';
      expCol.innerHTML =
        '<div class="ca-exp-fill" style="width:' + expPct.toFixed(1) + '%"></div>' +
        '<em>' + expPct.toFixed(1) + '%</em>';

      var coinCol = document.createElement('div');
      coinCol.className = 'ca-led-num';
      coinCol.innerHTML = formatLed7(coinGain);

      var tagCol = document.createElement('span');
      tagCol.innerHTML = '<span class="' + tagClass + '">' + tagText + '</span>';

      li.appendChild(rankCol);
      li.appendChild(idCol);
      li.appendChild(koCol);
      li.appendChild(boxCol);
      li.appendChild(expCol);
      li.appendChild(coinCol);
      li.appendChild(tagCol);
      dom.rankingList.appendChild(li);
    });

    // 下方個人角色圖與詳細摘要
    var mePl = state.players[localSlot];
    if (mePl && dom.podiumSprite) {
      var pose = isLocalWin || isDraw ? 'down' : 'out';
      dom.podiumSprite.src = DATA.ASSETS.characterTemplates[pose].replace('{id}', mePl.charId);
    }
    if (dom.resMyExpBar) {
      dom.resMyExpBar.innerHTML =
        '<div class="ca-exp-fill" style="width:' + myReward.expPct.toFixed(1) + '%"></div>' +
        '<em>' + myReward.expPct.toFixed(1) + '%</em>';
    }
    if (dom.resMyLucci) {
      dom.resMyLucci.innerHTML = formatLed7(myReward.coin);
    }
    if (dom.resultRewardBox) {
      dom.resultRewardBox.innerHTML =
        '<div>名次獎勵：第 ' + myReward.rank + ' 名（+' + myReward.exp + ' EXP）</div>' +
        '<div>戰績加成：擊破 ' + myReward.ko + ' 人・破箱 ' + myReward.boxes + ' 個</div>';
    }

    var isClient = net.isClient();
    dom.btnRematch.classList.toggle('hidden', isClient);
    dom.btnBackSelect.textContent = isClient ? '離開房間' : '回對戰房';

    // 保留 #screen-battle 戰場畫面在底層，直接疊上半透明結算浮層！
    screens.title.classList.add('hidden');
    screens.select.classList.add('hidden');
    screens.battle.classList.remove('hidden');
    screens.result.classList.remove('hidden');
  }

  /* ========== 按鈕事件綁定 ========== */
  dom.btnStart.addEventListener('click', function () {
    audioManager.playSfx('sfx_click');
    net.leaveRoom();
    localSlot = 0;
    syncedLobby = null;
    setNetStatus('', false);
    if (dom.roomChatLog) dom.roomChatLog.innerHTML = '';
    renderSelectUI();
    showScreen('select');
    appendChatLine('', '歡迎來到爆爆膜對戰房！點右側選角，點電腦格位可切換對手。', true);
    audioManager.playBgm('bgm_room');
  });

  if (dom.roomChatForm) {
    dom.roomChatForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = dom.roomChatInput ? dom.roomChatInput.value.trim() : '';
      if (!text) return;
      dom.roomChatInput.value = '';
      var nick = getNickname();
      if (net.isClient()) {
        net.sendChat(nick, text);
      } else {
        appendChatLine(nick, text, false);
        if (net.isHost()) net.sendChat(nick, text);
      }
    });
  }

  if (dom.btnLobbyMute) {
    dom.btnLobbyMute.addEventListener('click', function () {
      var muted = audioManager.toggleMute();
      dom.btnLobbyMute.textContent = muted ? '🔇 音效：關' : '🔊 音效：開';
      dom.btnToggleMute.textContent = muted ? '靜音' : '音效';
    });
  }

  if (dom.btnHostRoom) {
    dom.btnHostRoom.addEventListener('click', function () {
      net.hostRoom(getNickname(), selectedCharId);
    });
  }

  if (dom.btnJoinRoom) {
    dom.btnJoinRoom.addEventListener('click', function () {
      var code = dom.inputRoomCode ? dom.inputRoomCode.value : '';
      net.joinRoom(code, getNickname(), selectedCharId);
    });
  }

  if (dom.btnCopyCode) {
    dom.btnCopyCode.addEventListener('click', function () {
      if (!net.roomCode) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(net.roomCode).then(function () {
          dom.btnCopyCode.textContent = '已複製!';
          setTimeout(function () { dom.btnCopyCode.textContent = '複製房號'; }, 1200);
        }).catch(function () {});
      }
    });
  }

  dom.btnBackTitle.addEventListener('click', function () {
    net.leaveRoom();
    syncedLobby = null;
    localSlot = 0;
    setNetStatus('', false);
    showScreen('title');
    audioManager.playBgm('bgm_title');
  });

  if (dom.btnShuffleAi) {
    dom.btnShuffleAi.addEventListener('click', function () {
      if (net.isClient()) return;
      shuffleAiOpponents();
      broadcastLobbyState();
      updateSelectHighlights();
    });
  }

  dom.btnLaunchBattle.addEventListener('click', function () {
    startMatch();
  });

  dom.btnQuitBattle.addEventListener('click', function () {
    stopLoop();
    audioManager.stopBgm();
    currentGame = null;
    remoteBattleState = null;
    if (net.isClient()) {
      net.leaveRoom();
      syncedLobby = null;
      localSlot = 0;
      showScreen('title');
    } else {
      if (net.isHost()) {
        net.broadcast({ type: 'return_lobby' });
      }
      renderSelectUI();
      showScreen('select');
      audioManager.playBgm('bgm_room');
    }
  });

  dom.btnRematch.addEventListener('click', function () {
    startMatch();
  });

  dom.btnBackSelect.addEventListener('click', function () {
    if (net.isClient()) {
      net.leaveRoom();
      syncedLobby = null;
      localSlot = 0;
      showScreen('title');
      audioManager.playBgm('bgm_title');
    } else {
      if (net.isHost()) {
        net.broadcast({ type: 'return_lobby' });
      }
      renderSelectUI();
      showScreen('select');
      audioManager.playBgm('bgm_room');
    }
  });

  dom.btnToggleTouch.addEventListener('click', function () {
    dom.touchControls.classList.toggle('is-visible');
  });

  dom.btnToggleMute.addEventListener('click', function () {
    var muted = audioManager.toggleMute();
    dom.btnToggleMute.textContent = muted ? '靜音' : '音效';
  });

  var orientationOverlay = document.getElementById('orientation-overlay');
  var btnDismissOrientation = document.getElementById('btn-dismiss-orientation');
  if (btnDismissOrientation && orientationOverlay) {
    btnDismissOrientation.addEventListener('click', function () {
      orientationOverlay.classList.add('is-dismissed');
    });
  }

  // 初始顯示標題畫面並預約大廳背景音樂（首次互動自動解鎖播放）
  showScreen('title');
  audioManager.playBgm('bgm_title');
})();
