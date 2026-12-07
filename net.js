/**
 * 《爆爆膜》連線對戰模組（net.js）
 * 基於 PeerJS（WebRTC DataChannel）實作 2～4 人輸入房號連線對戰：
 * - 房主（Host）為權威模擬端：以 60Hz 執行 engine.js，未滿 4 人的空位自動由 AI 補齊。
 * - 房客（Client）即時傳送操作輸入 { dx, dy, bomb }，並接收房主 30Hz 狀態與事件同步。
 * - 斷線保護：房客中途斷線由 AI 接手不卡死；房主斷線通知房客安全返回。
 */
(function (global) {
  'use strict';

  var ROOM_PREFIX = 'bbm-v2-room-';
  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function generateRoomCode() {
    var code = '';
    for (var i = 0; i < 4; i++) {
      code += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }
    return code;
  }

  function NetManager(callbacks) {
    this.cb = callbacks || {};
    this.role = 'offline'; // 'offline' | 'host' | 'client'
    this.peer = null;
    this.roomCode = '';
    this.localSlot = 0;

    // Host 端維護：slotId (1..3) -> { conn, peerId, nickname, charId, lastInput }
    this.clients = {};
    // Client 端維護：連往 Host 的 DataConnection
    this.hostConn = null;
    this.lastSentInputKey = '';
    this.lastSentInputTime = 0;
  }

  NetManager.prototype.isOnline = function () {
    return this.role === 'host' || this.role === 'client';
  };

  NetManager.prototype.isHost = function () {
    return this.role === 'host';
  };

  NetManager.prototype.isClient = function () {
    return this.role === 'client';
  };

  NetManager.prototype._emitStatus = function (msg, isError) {
    if (this.cb.onStatus) {
      this.cb.onStatus(msg, !!isError);
    }
  };

  /**
   * 房主建立連線房間
   */
  NetManager.prototype.hostRoom = function (nickname, charId) {
    this.leaveRoom();
    if (typeof global.Peer !== 'function') {
      this._emitStatus('找不到 PeerJS 元件，請確認 peerjs.min.js 已載入。', true);
      return;
    }

    var self = this;
    var code = generateRoomCode();
    this.role = 'host';
    this.roomCode = code;
    this.localSlot = 0;
    this.clients = {};

    this._emitStatus('正在建立連線房間…', false);

    try {
      this.peer = new global.Peer(ROOM_PREFIX + code, { debug: 0 });
    } catch (err) {
      this.leaveRoom();
      this._emitStatus('建立連線失敗：' + err.message, true);
      return;
    }

    this.peer.on('open', function () {
      self._emitStatus('房間已建立！房號：' + code, false);
      if (self.cb.onHostReady) {
        self.cb.onHostReady({ roomCode: code, slotId: 0, nickname: nickname, charId: charId });
      }
    });

    this.peer.on('connection', function (conn) {
      self._handleIncomingClient(conn);
    });

    this.peer.on('error', function (err) {
      var msg = (err && err.type === 'unavailable-id')
        ? '房號碰撞，請再按一次建立房間。'
        : ('連線錯誤：' + (err && err.message ? err.message : String(err)));
      self._emitStatus(msg, true);
      if (self.cb.onError) {
        self.cb.onError(msg);
      }
    });
  };

  NetManager.prototype._findFreeSlot = function () {
    for (var s = 1; s <= 3; s++) {
      if (!this.clients[s]) {
        return s;
      }
    }
    return -1;
  };

  NetManager.prototype._handleIncomingClient = function (conn) {
    var self = this;
    var assignedSlot = -1;

    conn.on('data', function (msg) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'join') {
        if (assignedSlot === -1) {
          assignedSlot = self._findFreeSlot();
          if (assignedSlot === -1) {
            try { conn.send({ type: 'room_full' }); } catch (e) {}
            setTimeout(function () { try { conn.close(); } catch (e) {} }, 150);
            return;
          }
          self.clients[assignedSlot] = {
            slotId: assignedSlot,
            conn: conn,
            peerId: conn.peer,
            nickname: (msg.nickname || ('玩家 ' + (assignedSlot + 1))).slice(0, 10),
            charId: msg.charId || 'lvyou',
            lastInput: { dx: 0, dy: 0, bomb: false }
          };
          try {
            conn.send({
              type: 'joined',
              slotId: assignedSlot,
              roomCode: self.roomCode
            });
          } catch (e) {}
          if (self.cb.onClientJoined) {
            self.cb.onClientJoined(self.clients[assignedSlot]);
          }
        }
      } else if (msg.type === 'pick_char' && assignedSlot !== -1 && self.clients[assignedSlot]) {
        self.clients[assignedSlot].charId = msg.charId;
        if (self.cb.onClientPickChar) {
          self.cb.onClientPickChar(assignedSlot, msg.charId);
        }
      } else if (msg.type === 'chat' && assignedSlot !== -1 && self.clients[assignedSlot]) {
        var chatPayload = {
          type: 'chat',
          sender: self.clients[assignedSlot].nickname,
          text: String(msg.text || '').slice(0, 40)
        };
        self.broadcast(chatPayload);
        if (self.cb.onChat) self.cb.onChat(chatPayload.sender, chatPayload.text, false);
      } else if (msg.type === 'input' && assignedSlot !== -1 && self.clients[assignedSlot]) {
        self.clients[assignedSlot].lastInput = {
          dx: msg.dx || 0,
          dy: msg.dy || 0,
          bomb: !!msg.bomb
        };
      }
    });

    var onLeave = function () {
      if (assignedSlot !== -1 && self.clients[assignedSlot]) {
        var leftSlot = assignedSlot;
        delete self.clients[leftSlot];
        assignedSlot = -1;
        if (self.cb.onClientLeft) {
          self.cb.onClientLeft(leftSlot);
        }
      }
    };

    conn.on('close', onLeave);
    conn.on('error', onLeave);
  };

  /**
   * 房客透過 4 碼房號加入房間
   */
  NetManager.prototype.joinRoom = function (rawCode, nickname, charId) {
    this.leaveRoom();
    var code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) {
      this._emitStatus('請輸入 4 碼英文／數字房號。', true);
      return;
    }
    if (typeof global.Peer !== 'function') {
      this._emitStatus('找不到 PeerJS 元件，請確認 peerjs.min.js 已載入。', true);
      return;
    }

    var self = this;
    this.role = 'client';
    this.roomCode = code;
    this.localSlot = -1;
    this._emitStatus('正在連線至房間 ' + code + '…', false);

    try {
      this.peer = new global.Peer({ debug: 0 });
    } catch (err) {
      this.leaveRoom();
      this._emitStatus('建立連線失敗：' + err.message, true);
      return;
    }

    var connectTimeout = setTimeout(function () {
      if (self.role === 'client' && self.localSlot === -1) {
        self.leaveRoom();
        self._emitStatus('找不到房間 ' + code + ' 或連線逾時，請確認房號是否正確。', true);
      }
    }, 9000);

    this.peer.on('open', function () {
      var conn = self.peer.connect(ROOM_PREFIX + code, { reliable: true });
      self.hostConn = conn;

      conn.on('open', function () {
        try {
          conn.send({
            type: 'join',
            nickname: (nickname || '玩家').slice(0, 10),
            charId: charId
          });
        } catch (e) {}
      });

      conn.on('data', function (msg) {
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'room_full') {
          clearTimeout(connectTimeout);
          self.leaveRoom();
          self._emitStatus('房間人數已滿（上限 4 人）。', true);
          return;
        }
        if (msg.type === 'joined') {
          clearTimeout(connectTimeout);
          self.localSlot = msg.slotId;
          self._emitStatus('已加入房間 ' + msg.roomCode + '（你是 ' + (msg.slotId + 1) + 'P）', false);
          if (self.cb.onJoinedRoom) {
            self.cb.onJoinedRoom(msg);
          }
          return;
        }
        if (msg.type === 'lobby_state' && self.cb.onLobbySync) {
          self.cb.onLobbySync(msg.lobby);
        } else if (msg.type === 'match_start' && self.cb.onMatchStart) {
          self.cb.onMatchStart(msg);
        } else if (msg.type === 'state_sync' && self.cb.onStateSync) {
          self.cb.onStateSync(msg.state, msg.events || []);
        } else if (msg.type === 'chat' && self.cb.onChat) {
          self.cb.onChat(msg.sender, msg.text, false);
        } else if (msg.type === 'return_lobby' && self.cb.onReturnLobby) {
          self.cb.onReturnLobby();
        }
      });

      conn.on('close', function () {
        clearTimeout(connectTimeout);
        if (self.role === 'client') {
          self.leaveRoom();
          self._emitStatus('房主已關閉房間或連線中斷。', true);
          if (self.cb.onHostDisconnected) {
            self.cb.onHostDisconnected();
          }
        }
      });

      conn.on('error', function () {
        clearTimeout(connectTimeout);
        if (self.role === 'client') {
          self.leaveRoom();
          self._emitStatus('無法連線至房間 ' + code + '。', true);
          if (self.cb.onHostDisconnected) {
            self.cb.onHostDisconnected();
          }
        }
      });
    });

    this.peer.on('error', function (err) {
      clearTimeout(connectTimeout);
      var msg = (err && err.type === 'peer-unavailable')
        ? ('找不到房間 ' + code + '，請確認房主已建立房間。')
        : ('連線錯誤：' + (err && err.message ? err.message : String(err)));
      self.leaveRoom();
      self._emitStatus(msg, true);
    });
  };

  /** Host 廣播訊息給所有連線中的房客 */
  NetManager.prototype.broadcast = function (payload) {
    if (this.role !== 'host') return;
    var keys = Object.keys(this.clients);
    for (var i = 0; i < keys.length; i++) {
      var cl = this.clients[keys[i]];
      if (cl && cl.conn && cl.conn.open) {
        try { cl.conn.send(payload); } catch (e) {}
      }
    }
  };

  /** Host 取得某個連線槽位的最新輸入 */
  NetManager.prototype.getClientInput = function (slotId) {
    var cl = this.clients[slotId];
    return cl ? cl.lastInput : null;
  };

  NetManager.prototype.hasClientAt = function (slotId) {
    return !!this.clients[slotId];
  };

  /** 送出房間聊天訊息 */
  NetManager.prototype.sendChat = function (sender, text) {
    var clean = String(text || '').trim().slice(0, 40);
    if (!clean) return;
    if (this.role === 'host') {
      this.broadcast({ type: 'chat', sender: sender, text: clean });
    } else if (this.role === 'client' && this.hostConn && this.hostConn.open) {
      try { this.hostConn.send({ type: 'chat', text: clean }); } catch (e) {}
    }
  };

  /** Client 送出角色選擇 */
  NetManager.prototype.sendPickChar = function (charId) {
    if (this.role === 'client' && this.hostConn && this.hostConn.open) {
      try { this.hostConn.send({ type: 'pick_char', charId: charId }); } catch (e) {}
    }
  };

  /** Client 送出即時操作（有變化即送，並以 ~20Hz 心跳防掉包） */
  NetManager.prototype.sendInput = function (input, nowMs) {
    if (this.role !== 'client' || !this.hostConn || !this.hostConn.open) return;
    var key = input.dx + ',' + input.dy + ',' + (input.bomb ? 1 : 0);
    if (key !== this.lastSentInputKey || (nowMs - this.lastSentInputTime) >= 50) {
      this.lastSentInputKey = key;
      this.lastSentInputTime = nowMs;
      try {
        this.hostConn.send({
          type: 'input',
          dx: input.dx,
          dy: input.dy,
          bomb: !!input.bomb
        });
      } catch (e) {}
    }
  };

  NetManager.prototype.leaveRoom = function () {
    var keys = Object.keys(this.clients);
    for (var i = 0; i < keys.length; i++) {
      try { this.clients[keys[i]].conn.close(); } catch (e) {}
    }
    this.clients = {};
    if (this.hostConn) {
      try { this.hostConn.close(); } catch (e) {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch (e) {}
      this.peer = null;
    }
    this.role = 'offline';
    this.roomCode = '';
    this.localSlot = 0;
    this.lastSentInputKey = '';
  };

  global.BBM_NET = {
    NetManager: NetManager,
    generateRoomCode: generateRoomCode
  };
})(typeof window !== 'undefined' ? window : globalThis);
