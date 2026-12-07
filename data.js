/**
 * 《爆爆膜》V1 遊戲資料表（data.js）
 * 所有可調平衡數值、角色、道具、地圖、AI 難度與素材清單皆集中於此。
 * 掛載於全域 window.BBM_DATA（同時支援 Node/CommonJS 匯出供測試使用）。
 */
(function (global) {
  'use strict';

  const TILE = {
    FLOOR: 0,
    SHELF: 1,    // 不可破壞（房屋、松樹、繫纜柱、船桅）
    BOX: 2,      // 可破壞方塊（樂高積木、金黃木塊）
    MACHINE: 3,  // 預留機關
    BUSH: 4,     // 可躲藏且可炸毀的圓形草叢
    PUSH_BOX: 5  // 可推動且可炸毀的木頭 X 紙箱
  };

  /** 核心規則與平衡數值 */
  const GAME_CONFIG = {
    // 時間步與對戰時間
    FIXED_DT: 1 / 60,            // 固定時間步（秒）
    MATCH_DURATION_SEC: 180,     // 對戰時間上限（3 分鐘）
    SUDDEN_DEATH_SEC: 90,        // 90 秒後封口機加速

    // 地圖尺寸
    GRID_COLS: 15,
    GRID_ROWS: 13,
    TILE_SIZE: 48,               // 邏輯格子大小（px）

    // 移動與碰撞
    BASE_SPEED: 148,             // 基礎移動速度（px/秒）
    SPEED_STEP: 24,              // 每級「推車鞋」增加的速度（px/秒）
    MAX_SPEED_LEVEL: 5,          // 推車鞋上限
    PLAYER_RADIUS: 15,           // 玩家碰撞半徑（px，略縮以提升過彎順暢度）
    CORNER_ASSIST_PX: 26,        // 轉角自動滑入通道容許範圍（px）

    // 膜捲（炸彈）
    DEFAULT_MAX_BOMBS: 1,
    CAP_MAX_BOMBS: 6,
    DEFAULT_BOMB_RANGE: 2,
    CAP_BOMB_RANGE: 8,
    BOMB_FUSE_SEC: 2.5,          // 倒數 2.5 秒爆開
    BLAST_DURATION_SEC: 0.5,     // 封膜殘留時間 0.5 秒
    KICK_SPEED: 380,             // 被踢出去的膜捲滑行速度（px/秒）

    // 被封膜纏住
    WRAP_DURATION_SEC: 5.0,      // 5 秒未脫困自動出局
    WRAP_SPEED_RATIO: 0.3,       // 被纏住時移動速度為原本 30%
    STRUGGLE_TARGET: 10,         // 掙脫所需進度
    DEFAULT_STRUGGLE_POWER: 1.0, // 預設每次連按增加的掙脫進度
    FREE_INVINCIBLE_SEC: 1.5,    // 掙脫或剪刀脫困後的無敵時間（秒）

    // 封口機機關
    MACHINE_INTERVAL_SEC: 12.0,      // 正常間隔 12 秒
    MACHINE_FAST_INTERVAL_SEC: 6.0,  // 90 秒後縮短為 6 秒
    MACHINE_WARN_SEC: 1.5,           // 亮紅警示 1.5 秒
    MACHINE_PRESS_SEC: 0.65,         // 壓過整排持續 0.65 秒
    MACHINE_FIRST_DELAY_SEC: 7.0,    // 開局第一次啟動前的延遲（秒）

    // 紙箱與道具掉落
    ITEM_DROP_CHANCE: 0.35,      // 紙箱破壞 35% 掉道具
    BOX_BREAK_ANIM_SEC: 0.35,    // 紙箱破碎殘影時間（秒）
    PUSH_HOLD_SEC: 0.14,         // 推動木箱所需持續頂推時間（秒）
    PUSH_SLIDE_SEC: 0.16         // 木箱滑動一格動畫時間（秒）
  };

  /** 四種經典道具資料表（權重可調） */
  const ITEMS = [
    {
      id: 'roll_plus',
      index: 1,
      name: '膜捲 +1',
      shortName: '+捲',
      desc: '可同時放置的膜捲數 +1（上限 6）',
      cap: GAME_CONFIG.CAP_MAX_BOMBS,
      weight: 32,
      color: '#3b82f6',
      accent: '#dbeafe',
      assetKey: 'item_1'
    },
    {
      id: 'range_plus',
      index: 2,
      name: '熱封強化',
      shortName: '+長',
      desc: '封口膜噴射長度 +1 格（上限 8）',
      cap: GAME_CONFIG.CAP_BOMB_RANGE,
      weight: 32,
      color: '#f97316',
      accent: '#ffedd5',
      assetKey: 'item_2'
    },
    {
      id: 'speed_plus',
      index: 3,
      name: '推車鞋',
      shortName: '+速',
      desc: '移動速度提升（上限 5 次）',
      cap: GAME_CONFIG.MAX_SPEED_LEVEL,
      weight: 24,
      color: '#10b981',
      accent: '#d1fae5',
      assetKey: 'item_3'
    },
    {
      id: 'kick',
      index: 5,
      name: '膜捲踢',
      shortName: '踢捲',
      desc: '走向膜捲可將其踢滑出去直到碰壁（永久）',
      cap: 1,
      weight: 12,
      color: '#eab308',
      accent: '#fef9c3',
      assetKey: 'item_5'
    }
  ];

  const ITEM_BY_ID = {};
  ITEMS.forEach(function (item) {
    ITEM_BY_ID[item.id] = item;
  });

  /** 十位角色資料表（名稱、立繪、起始數值、特色皆在此調整） */
  const CHARACTERS = [
    {
      id: 'bucuchi',
      name: '不愁吃穿哥',
      type: '富足型',
      trait: '初始可放 2 顆膜捲、出生無敵 1 秒',
      portrait: 'chr_bucuchi_down.png',
      color: '#9f1239',
      secondaryColor: '#facc15',
      hairColor: '#1f2937',
      emblem: 'coin',
      stats: {
        maxBombs: 2,
        bombRange: 2,
        speedLevel: 0,
        canKick: false,
        strugglePower: 1.0,
        startInvincibleSec: 1.0
      }
    },
    {
      id: 'shuxi',
      name: '很熟哥',
      type: '人脈型',
      trait: '掙脫速度 1.5 倍、出生無敵 1 秒',
      portrait: 'chr_shuxi_down.png',
      color: '#ea580c',
      secondaryColor: '#1e3a8a',
      hairColor: '#1f2937',
      emblem: 'handshake',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 0,
        canKick: false,
        strugglePower: 1.5,
        startInvincibleSec: 1.0,
        startScissors: 0
      }
    },
    {
      id: 'lvyou',
      name: '旅遊哥',
      type: '機動型',
      trait: '移動速度 +1',
      portrait: 'chr_lvyou_down.png',
      color: '#38bdf8',
      secondaryColor: '#fb923c',
      hairColor: '#1f2937',
      emblem: 'compass',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 1,
        canKick: false,
        strugglePower: 1.0,
        startInvincibleSec: 0,
        startScissors: 0
      }
    },
    {
      id: 'toogu',
      name: '投顧哥',
      type: '策略型',
      trait: '初始膜長 3',
      portrait: 'chr_toogu_down.png',
      color: '#881337',
      secondaryColor: '#eab308',
      hairColor: '#1f2937',
      emblem: 'chart',
      stats: {
        maxBombs: 1,
        bombRange: 3,
        speedLevel: 0,
        canKick: false,
        strugglePower: 1.0,
        startInvincibleSec: 0,
        startScissors: 0
      }
    },
    {
      id: 'jianshen',
      name: '健身哥',
      type: '力量型',
      trait: '掙脫速度 2 倍',
      portrait: 'chr_jianshen_down.png',
      color: '#f97316',
      secondaryColor: '#1f2937',
      hairColor: '#1f2937',
      emblem: 'dumbbell',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 0,
        canKick: false,
        strugglePower: 2.0,
        startInvincibleSec: 0,
        startScissors: 0
      }
    },
    {
      id: 'paohui',
      name: '炮灰哥',
      type: '誘敵型',
      trait: '出生無敵 2 秒',
      portrait: 'chr_paohui_down.png',
      color: '#7c3aed',
      secondaryColor: '#facc15',
      hairColor: '#1f2937',
      emblem: 'target',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 0,
        canKick: false,
        strugglePower: 1.0,
        startInvincibleSec: 2.0,
        startScissors: 0
      }
    },
    {
      id: 'chuli',
      name: '處理一下哥',
      type: '支援型',
      trait: '可同時放 2 顆膜捲',
      portrait: 'chr_chuli_down.png',
      color: '#14b8a6',
      secondaryColor: '#fef3c7',
      hairColor: '#1f2937',
      emblem: 'checklist',
      stats: {
        maxBombs: 2,
        bombRange: 2,
        speedLevel: 0,
        canKick: false,
        strugglePower: 1.0,
        startInvincibleSec: 0,
        startScissors: 0
      }
    },
    {
      id: 'xingxiao',
      name: '行銷哥',
      type: '創意型',
      trait: '自帶膜捲踢',
      portrait: 'chr_xingxiao_down.png',
      color: '#dc2626',
      secondaryColor: '#ffffff',
      hairColor: '#1f2937',
      emblem: 'megaphone',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 0,
        canKick: true,
        strugglePower: 1.0,
        startInvincibleSec: 0,
        startScissors: 0
      }
    },
    {
      id: 'shanhou',
      name: '善後哥',
      type: '支援型',
      trait: '移動速度 +1、掙脫速度 1.5 倍',
      portrait: 'chr_shanhou_down.png',
      color: '#4d7c0f',
      secondaryColor: '#a8895a',
      hairColor: '#1f2937',
      emblem: 'wrench',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 1,
        canKick: false,
        strugglePower: 1.5,
        startInvincibleSec: 0
      }
    },
    {
      id: 'wunao',
      name: '無腦哥',
      type: '副理型',
      trait: '掙脫速度 2 倍',
      portrait: 'chr_wunao_down.png',
      color: '#1e293b',
      secondaryColor: '#ffffff',
      hairColor: '#1f2937',
      emblem: 'swirl',
      stats: {
        maxBombs: 1,
        bombRange: 2,
        speedLevel: 0,
        canKick: false,
        strugglePower: 2.0,
        startInvincibleSec: 0,
        startScissors: 0
      }
    }
  ];

  const CHARACTER_BY_ID = {};
  CHARACTERS.forEach(function (ch) {
    CHARACTER_BY_ID[ch.id] = ch;
  });

  /** V1 兩張經典地圖資料（15 欄 × 13 列，已取消封口機機關） */
  // layout 圖例（給 engine.js）：'.' 地板 / 'R' 道路 / '#' 不可破壞 / 'B' 可破壞
  // visualMap 圖例（給 render.js 仿真繪製）：
  //   村莊 10 號：'.' 草地 / 'R' 柏油路 / 'Z' 斑馬線 / 't' 松樹 / 'u' 灌木樹 / '1' 紅屋 / '2' 黃屋 / '3' 藍屋 / 'r' 紅樂高磚 / 'o' 橘樂高磚 / 'x' X木箱
  //   海盜船 14 號：'.' 甲板 / 'p' 繫纜繩柱 / 'm' 中央主桅 / 's' 繩梯側翼 / 'y' 金黃木塊 / 'k' 琥珀木塊 / 'c' X木箱
  const MAPS = [
    {
      id: 'village_10',
      name: '村莊 10 號',
      shortName: '村 10',
      subtitle: '紅黃藍三色屋舍＋松樹大道＋樂高積木與 X 木箱',
      style: 'village',
      boxDensity: 0.6,
      layout: [
        '.BBBB#RRPUB#B.#',
        '.#P#P#PRRUBB...',
        '..BBBUZPP##P#P#',
        'P#P#P#PRRUBBBBB',
        'BBBBBURRP##P#P#',
        'B#B#B#PPRUBBBBB',
        '#U#U#URRPU#U#U#',
        'BBBBB.PRRUB#B#B',
        '#P#P##RPPUBBBBB',
        'BBBBBUPRR#P#P#P',
        '#.#P##ZZPUBBBB.',
        '..BBBUPRR#P#P#.',
        '#.#.##RRPUBBB..'
      ],
      visualMap: [
        '.orortRRxu2r2.2',
        '.1x1xtxRRuro...',
        '..orouZxxt2x2x2',
        'x1x1xtxRRuororo',
        'rororuRRxt2x2x2',
        'o1o1otxxRuroror',
        'tututuRRxututut',
        'roror.xRRur1r1r',
        '3x3x3tRxxuororo',
        'ororouxRRtx1x1x',
        '3.3x3tZZxuroro.',
        '..roruxRRtx1x1.',
        '3.3.3tRRxuoro..'
      ],
      theme: {
        floorA: '#76c42d',
        floorB: '#6db927',
        floorLine: 'rgba(46, 125, 50, 0.25)',
        roadA: '#8e969e',
        roadB: '#858d95',
        shelfMain: '#e85d2a',
        shelfTop: '#ff8a5b',
        shelfEdge: '#9a3412',
        shelfAlt: '#2563eb',
        shelfAltTop: '#60a5fa',
        boxMain: '#f59e0b',
        boxTop: '#fbbf24',
        boxTape: '#fef3c7',
        borderBg: '#166534'
      },
      spawns: [
        { col: 0, row: 0 },
        { col: 13, row: 1 },
        { col: 1, row: 11 },
        { col: 14, row: 12 }
      ],
      machines: []
    },
    {
      id: 'pirate_14',
      name: '海盜船 14 號',
      shortName: '海盜 14',
      subtitle: '中央海盜船桅＋四角繫纜柱＋八角 X 木箱陣',
      style: 'pirate',
      boxDensity: 0.55,
      layout: [
        'BBBB...B...BBBB',
        'B#BBBBBBBBBBB#B',
        'BB.BBBBBBBBB.BB',
        'B.BBBBBBBBBBB.B',
        'B.BBBBBBBBBBB.B',
        'B.BBBBB#BBBBB.B',
        'B.BBBB###BBBB.B',
        'BB.BBBBBBBBB.BB',
        'BBB.BBBBBBB.BBB',
        'BBBB.BBBBB.BBBB',
        'B..BB.BBB.BB..B',
        'B#.BBB...BBB.#B',
        'BBBBBBBBBBBBBBB'
      ],
      visualMap: [
        'ykyk...y...kyky',
        'kpkyccckcccykpk',
        'yk.cykycykyc.ky',
        'k.ckykykykykc.k',
        'y.cykykykykyc.y',
        'k.ckykyMykykc.k'.toLowerCase(),
        'y.cykysmsykyc.y',
        'ky.ckykykykc.yk',
        'yky.ckykykc.yky',
        'kyky.ckyck.ykyk',
        'y..ky.ccc.yk..y',
        'kp.yky...yky.pk',
        'ykykykykykykyky'
      ],
      theme: {
        floorA: '#d49438',
        floorB: '#c8882e',
        floorLine: 'rgba(110, 62, 12, 0.32)',
        roadA: '#d99b42',
        roadB: '#cc8d35',
        shelfMain: '#475569',
        shelfTop: '#64748b',
        shelfEdge: '#1e293b',
        shelfAlt: '#92400e',
        shelfAltTop: '#b45309',
        boxMain: '#e8a324',
        boxTop: '#f7c336',
        boxTape: '#dfc07b',
        borderBg: '#0c4a6e'
      },
      spawns: [
        { col: 5, row: 0 },
        { col: 9, row: 0 },
        { col: 2, row: 10 },
        { col: 12, row: 10 }
      ],
      machines: []
    }
  ];

  const MAP_BY_ID = {};
  MAPS.forEach(function (m) {
    MAP_BY_ID[m.id] = m;
  });

  /** 電腦對手三個難度數值（ai.js 讀取；已調降為休閒友善強度） */
  const AI_DIFFICULTIES = {
    easy: {
      id: 'easy',
      name: '簡單',
      desc: '動作悠閒、反應慢半拍，適合新手輕鬆取勝',
      decisionIntervalSec: 0.48,  // 決策間隔
      dangerReactDelaySec: 0.45,  // 遇險反應延遲（給玩家圍堵空間）
      visionRange: 4,             // 偵測道具與對手的距離（格）
      randomness: 46,             // 分數隨機擾動
      bombChance: 0.35,           // 符合放膜捲條件時的執行機率
      struggleIntervalSec: 0.65,  // 被纏住時連按間隔（較易被補刀）
      huntWrappedBonus: 25,       // 追擊被纏住對手的加分
      itemBonus: 28,              // 撿道具加分
      kickAwareness: 0.05         // 嘗試踢膜捲的積極度
    },
    normal: {
      id: 'normal',
      name: '普通',
      desc: '休閒對戰節奏，會炸箱與撿道具，偶爾會失誤',
      decisionIntervalSec: 0.30,
      dangerReactDelaySec: 0.28,
      visionRange: 6,
      randomness: 28,
      bombChance: 0.58,
      struggleIntervalSec: 0.45,
      huntWrappedBonus: 55,
      itemBonus: 48,
      kickAwareness: 0.25
    },
    hard: {
      id: 'hard',
      name: '困難',
      desc: '較積極進攻與閃避，仍有破綻可抓',
      decisionIntervalSec: 0.18,
      dangerReactDelaySec: 0.14,
      visionRange: 9,
      randomness: 14,
      bombChance: 0.78,
      struggleIntervalSec: 0.30,
      huntWrappedBonus: 95,
      itemBonus: 72,
      kickAwareness: 0.50
    }
  };

  /**
   * 統一素材清單（ASSETS）
   * 圖片與音效皆透過此表載入；檔案不存在時自動退回佔位繪圖／靜音，不會報錯。
   * 角色立繪會優先嘗試 assets/ch_*.webp，再退回 ../封王決鬥-網站檔案-特效版/ch_*.webp。
   */
  const ASSETS = {
    // 場地／道具／UI 圖檔與自訂音效 mp3 尚未放入前設為 false，避免 404；
    // 4 首背景音樂（.m4a）已放入 assets/，設為 true 直接啟用。
    loadOptionalImages: false,
    loadBgm: true,
    loadAudio: false,
    portraitDirs: [
      'assets/'
    ],
    images: {
      // 地圖與機關
      tile_floor_a: 'assets/tile_floor_a.png',
      tile_floor_b: 'assets/tile_floor_b.png',
      tile_shelf: 'assets/tile_shelf.png',
      tile_box: 'assets/tile_box.png',
      tile_box_break: 'assets/tile_box_break.png',
      bomb_roll: 'assets/bomb_roll.png',
      fx_wrap_center: 'assets/fx_wrap_center.png',
      fx_wrap_h: 'assets/fx_wrap_h.png',
      fx_wrap_v: 'assets/fx_wrap_v.png',
      fx_wrap_end: 'assets/fx_wrap_end.png',
      machine: 'assets/machine.png',
      machine_warn: 'assets/machine_warn.png',
      machine_press: 'assets/machine_press.png',

      // 道具（對應 §2.6）
      item_1: 'assets/item_1.png',
      item_2: 'assets/item_2.png',
      item_3: 'assets/item_3.png',
      item_4: 'assets/item_4.png',
      item_5: 'assets/item_5.png',

      // UI
      ui_logo: 'assets/ui_logo.png',
      ui_button: 'assets/ui_button.png',
      ui_panel: 'assets/ui_panel.png'
    },
    // 角色姿勢與狀態圖路徑範本（256x256 透明 PNG；缺檔時自動退回佔位繪圖）
    characterTemplates: {
      down: 'assets/chr_{id}_down.png',
      up: 'assets/chr_{id}_up.png',
      side: 'assets/chr_{id}_side.png',
      wrap: 'assets/chr_{id}_wrap.png',
      out: 'assets/chr_{id}_out.png'
    },
    audio: {
      sfx_place: 'assets/sfx_place.mp3',
      sfx_burst: 'assets/sfx_burst.mp3',
      sfx_wrap: 'assets/sfx_wrap.mp3',
      sfx_free: 'assets/sfx_free.mp3',
      sfx_item: 'assets/sfx_item.mp3',
      sfx_kick: 'assets/sfx_kick.mp3',
      sfx_click: 'assets/sfx_click.mp3',
      sfx_out: 'assets/sfx_out.mp3',
      sfx_win: 'assets/sfx_win.mp3',
      bgm_title: 'assets/bgm_title.m4a?v=4',
      bgm_room: 'assets/bgm_room.m4a?v=3',
      bgm_menu: 'assets/bgm_room.m4a?v=3',
      bgm_village: 'assets/bgm_village.m4a?v=2',
      bgm_pirate: 'assets/bgm_pirate.m4a?v=4',
      bgm_battle: 'assets/bgm_village.m4a?v=2'
    }
  };

  const BBM_DATA = {
    TILE: TILE,
    GAME_CONFIG: GAME_CONFIG,
    ITEMS: ITEMS,
    ITEM_BY_ID: ITEM_BY_ID,
    CHARACTERS: CHARACTERS,
    CHARACTER_BY_ID: CHARACTER_BY_ID,
    MAPS: MAPS,
    MAP_BY_ID: MAP_BY_ID,
    AI_DIFFICULTIES: AI_DIFFICULTIES,
    ASSETS: ASSETS
  };

  global.BBM_DATA = BBM_DATA;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BBM_DATA;
  }
})(typeof window !== 'undefined' ? window : globalThis);
