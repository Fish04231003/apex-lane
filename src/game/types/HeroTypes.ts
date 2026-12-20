import { Team, Vec3 } from './Team';

export type HeroId =
  | 'hawkeye'
  | 'ironwall'
  | 'starwhisper'
  | 'shadowblade'
  | 'dawnlight'
  | 'blaze'
  | 'titan'
  | 'volt'
  | 'frostfang'
  | 'pulse';

export type HeroRoleGroup = 'marksman' | 'tank' | 'mage' | 'assassin' | 'support';

/** 前 5 名為原版五大首發（預設 5v5 剛好涵蓋五位置），後 5 名為各位置第二位進階擴充英雄 */
export const HERO_ORDER: HeroId[] = [
  'hawkeye',
  'ironwall',
  'starwhisper',
  'shadowblade',
  'dawnlight',
  'blaze',
  'titan',
  'volt',
  'frostfang',
  'pulse',
];

export const HERO_ROLE_LABELS: Record<HeroRoleGroup, string> = {
  marksman: '射手 Marksman',
  tank: '坦克 Tank',
  mage: '法師 Mage',
  assassin: '刺客 Assassin',
  support: '輔助 Support',
};

export interface SkillMeta {
  key: string;
  name: string;
  description: string;
  details: string;
  cooldown: number;
}

export interface HeroStatRatings {
  offense: number;  // 1..5
  defense: number;  // 1..5
  control: number;  // 1..5
  mobility: number; // 1..5
}

export interface HeroConfig {
  id: HeroId;
  name: string;
  roleGroup: HeroRoleGroup;
  role: string;
  roleTag: string;
  summary: string;
  rangeLabel: string;
  stats: HeroStatRatings;
  accentColor: string;
  primaryHex: number;
  accentHex: number;
  maxHp: number;
  moveSpeed: number;
  usesCrosshair: boolean;
  hasEnergyShield: boolean;
  usesGroundPreview: boolean;
  maxAmmo?: number;
  reloadDuration?: number;
  maxShield?: number;
  skills: {
    primary: SkillMeta;
    secondary: SkillMeta;
    skillQ: SkillMeta;
    skillE: SkillMeta;
  };
}

export const HERO_CONFIGS: Record<HeroId, HeroConfig> = {
  // ===== 1. 射手雙雄：鷹眼 (遠距點射) & 赤焰 (近中距電漿霰彈) =====
  hawkeye: {
    id: 'hawkeye',
    name: '鷹眼',
    roleGroup: 'marksman',
    role: '射手 / Marksman',
    roleTag: '六發左輪＋死眼鎖定',
    summary: '高單發爆發的左輪神槍手，近距離可用右鍵快槍清空彈匣，大招站定 3 秒鎖定全場敵人必殺！',
    rangeLabel: '中遠程 26m~46m（大招 38m）',
    stats: { offense: 5, defense: 2, control: 1, mobility: 4 },
    accentColor: '#38bdf8',
    primaryHex: 0x0284c7,
    accentHex: 0x38bdf8,
    maxHp: 560,
    moveSpeed: 6.9,
    usesCrosshair: true,
    hasEnergyShield: false,
    usesGroundPreview: false,
    maxAmmo: 6,
    reloadDuration: 1.25,
    skills: {
      primary: {
        key: '左鍵',
        name: '六發左輪',
        description: '精準單發左輪射擊，單發高傷、6 發彈匣',
        details: '單發 52 傷｜6 發彈匣｜射程 26m 開始衰減、46m 歸零',
        cooldown: 0.42,
      },
      secondary: {
        key: '右鍵',
        name: '快槍清空彈匣',
        description: '瞬間高速連射清空剩餘全部子彈，近戰爆發極強',
        details: '每 0.095s 連射 1 發（每發 36 傷，最多 6 連發 216 傷）｜射完自動換彈',
        cooldown: 0,
      },
      skillQ: {
        key: 'Q',
        name: '戰術翻滾',
        description: '朝移動方向翻滾位移，並立刻裝滿 6 發彈藥',
        details: '瞬速位移 0.28s｜立即裝滿 6 發左輪並取消換彈',
        cooldown: 7.0,
      },
      skillE: {
        key: 'E',
        name: '死眼鎖定',
        description: '原地站定 3 秒（期間免疫所有控制！）鎖定視野內敵人，結束自動開出超致命必殺槍！',
        details: '固定站立 3.0s（免疫控制）｜鎖定 38m 內可視敵人｜每目標 338 傷（+30%）｜陣亡則中斷',
        cooldown: 26.0,
      },
    },
  },
  blaze: {
    id: 'blaze',
    name: '赤焰',
    roleGroup: 'marksman',
    role: '射手 / Marksman',
    roleTag: '霰彈＋燃燒彈＋火箭筒',
    summary: '爆破專家型近中距射手，靠電漿散彈、燃燒火海與手榴彈跳躍拉扯，開大直接扛出單發巨型火箭筒！',
    rangeLabel: '近中程 8m~21m（爆裂／火箭 34m）',
    stats: { offense: 5, defense: 3, control: 2, mobility: 4 },
    accentColor: '#f97316',
    primaryHex: 0xea580c,
    accentHex: 0xfb923c,
    maxHp: 620,
    moveSpeed: 7.1,
    usesCrosshair: true,
    hasEnergyShield: false,
    usesGroundPreview: false,
    maxAmmo: 6,
    reloadDuration: 1.35,
    skills: {
      primary: {
        key: '左鍵',
        name: '電漿散彈',
        description: '單發噴射 6 顆高熱電漿散彈，近距爆發極高、遠距快速衰減',
        details: '每發 6 顆 × 14 傷（滿中 84 傷）｜彈匣 6 發｜8m~21m 衰減',
        cooldown: 0.62,
      },
      secondary: {
        key: '右鍵',
        name: '燃燒彈',
        description: '向前投擲燃燒彈，落地留下持續 5 秒的烈焰火海灼燒敵人',
        details: '落地 4.6m 烈焰區域持續 5.0s｜每 0.5s 灼燒 28 傷｜封路逼走位神器',
        cooldown: 7.0,
      },
      skillQ: {
        key: 'Q',
        name: '手榴彈後跳',
        description: '往前下方丟出手榴彈炸傷前方敵人，並將自己向後上方炸飛躍移（不傷自己）',
        details: '前方 4.8m 爆炸 85 傷＋擊退｜赤焰自身向後上方高速飛越且完全無自傷',
        cooldown: 7.0,
      },
      skillE: {
        key: 'E',
        name: '重型火箭筒',
        description: '切換為手持重型火箭筒（期間無法用其他技能），按左鍵射出 1 發超強爆裂火箭後切回！',
        details: '6.2m 爆炸 220 傷＋強力擊飛｜若貼臉自炸會對自己造成 85 傷並擊飛',
        cooldown: 24.0,
      },
    },
  },

  // ===== 2. 坦克雙雄：鐵壁 (正面全向盾) & 泰坦 (重機槍＋吸拉＋圓頂罩) =====
  ironwall: {
    id: 'ironwall',
    name: '鐵壁',
    roleGroup: 'tank',
    role: '坦克 / Tank',
    roleTag: '近戰重鎚＋全向盾牆',
    summary: '團隊最堅實的正面推線盾牌，能舉盾硬扛所有正面遠近火力，再衝鋒裂地開團。',
    rangeLabel: '近戰 5m（衝鋒 12m / 裂地 7.6m）',
    stats: { offense: 3, defense: 5, control: 5, mobility: 2 },
    accentColor: '#60a5fa',
    primaryHex: 0x1d4ed8,
    accentHex: 0x93c5fd,
    maxHp: 1150,
    moveSpeed: 6.3,
    usesCrosshair: false,
    hasEnergyShield: true,
    usesGroundPreview: false,
    maxShield: 800,
    skills: {
      primary: {
        key: '左鍵',
        name: '重鎚揮砍',
        description: '前方 120° 大範圍扇形近戰橫掃，可同時擊中多目標',
        details: '46 傷｜距離 5.0m 扇形 120° 群體橫掃｜穩健純坦定位',
        cooldown: 0.68,
      },
      secondary: {
        key: '右鍵',
        name: '立體能量盾',
        description: '按住展開 800 耐久全向盾牆，格擋來自前方所有遠程與近戰攻擊！',
        details: '800 耐久｜格擋前方 155° 內所有子彈、法球、近戰與控場｜收盾 2s 後每秒回 165',
        cooldown: 0,
      },
      skillQ: {
        key: 'Q',
        name: '破陣衝鋒',
        description: '向前高速突進，撞擊敵人造成傷害並擊退',
        details: '60 傷＋強力擊退｜高速突進 0.62s｜開戰與衝散陣型核心',
        cooldown: 8.0,
      },
      skillE: {
        key: 'E',
        name: '裂地重擊',
        description: '躍起後重砸地面，造成大範圍傷害與 1.5 秒暈眩',
        details: '85 傷｜半徑 7.6m 群體震飛＋1.5 秒暈眩（敵人頭上旋轉金星）',
        cooldown: 28.0,
      },
    },
  },
  titan: {
    id: 'titan',
    name: '泰坦',
    roleGroup: 'tank',
    role: '坦克 / Tank',
    roleTag: '大地巨拳＋可破壞岩牆',
    summary: '改變戰場地形的巨岩重裝坦克，能投擲巨石控場、立起所有人皆可打爆的實體岩牆，並蓄力震飛全場！',
    rangeLabel: '近戰重拳 4.6m（巨石 26m / 岩牆 6.4m）',
    stats: { offense: 3, defense: 5, control: 5, mobility: 2 },
    accentColor: '#14b8a6',
    primaryHex: 0x0f766e,
    accentHex: 0x2dd4bf,
    maxHp: 1180,
    moveSpeed: 6.2,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: false,
    skills: {
      primary: {
        key: '左鍵',
        name: '重裝鐵拳',
        description: '近戰雙拳交替重擊前方敵人，紮實壓制近距離戰場',
        details: '58 傷｜距離 4.6m 扇形 100° 近戰拳擊｜冷卻 0.56s',
        cooldown: 0.56,
      },
      secondary: {
        key: '右鍵',
        name: '巨石投擲',
        description: '高舉巨岩向前砸出，直接命中造成暈眩並擊飛周圍附近敵人！',
        details: '直接命中 95 傷＋1.2s 暈眩｜落點 4.8m 震飛周圍敵人並造成 55 傷',
        cooldown: 6.5,
      },
      skillQ: {
        key: 'Q',
        name: '大地岩牆',
        description: '重踩地板在身前立起一道實體石頭牆壁，阻擋移動與子彈，所有人皆可打爆它！',
        details: '持續 6.5s｜獨立血量 700 HP（敵我與小兵皆可攻擊破壞）｜寬 6.4m 高 3.6m',
        cooldown: 11.0,
      },
      skillE: {
        key: 'E',
        name: '蓄力大地重擊',
        description: '蓄力 0.85 秒後雙拳猛敲地板，震飛半徑內所有敵人造成大範圍暈眩！',
        details: '蓄力 0.85s｜半徑 8.5m 震飛＋1.7s 暈眩＋65 傷',
        cooldown: 24.0,
      },
    },
  },

  // ===== 3. 法師雙雄：星語 (陣地預覽法陣) & 雷鳴 (高機動閃電鏈) =====
  starwhisper: {
    id: 'starwhisper',
    name: '星語',
    roleGroup: 'mage',
    role: '法師 / Mage',
    roleTag: '導引法球＋法陣控場',
    summary: '操作親民的範圍陣地法師，透過追蹤法球與三種地面法陣掌控狹窄通道與高台。',
    rangeLabel: '中遠程 22m~30m',
    stats: { offense: 5, defense: 2, control: 5, mobility: 2 },
    accentColor: '#c084fc',
    primaryHex: 0x7e22ce,
    accentHex: 0xd8b4fe,
    maxHp: 620,
    moveSpeed: 6.6,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: true,
    skills: {
      primary: {
        key: '左鍵',
        name: '奧術導引球',
        description: '發射輕度自動追蹤法球，朝大概方向即可穩定命中',
        details: '66 傷｜自動追蹤導引｜18m 開始衰減、30m 消散',
        cooldown: 0.5,
      },
      secondary: {
        key: '右鍵',
        name: '星界爆破',
        description: '按住預覽落點圈，放開延遲 0.5 秒引爆（可砸高台與隔牆）',
        details: '150 範圍爆發傷｜施放距離 22m｜爆炸半徑 3.6m',
        cooldown: 5.0,
      },
      skillQ: {
        key: 'Q',
        name: '寒霜力場',
        description: '放開後經短暫延遲 0.55 秒觸發，展開持續 4 秒的減速結界',
        details: '延遲 0.55s 觸發｜施放距離 24m｜半徑 5.0m｜減速 55%＋每 0.8s 22 傷',
        cooldown: 10.0,
      },
      skillE: {
        key: 'E',
        name: '星隕風暴',
        description: '放開後經短暫延遲 0.75 秒觸發，持續 3 秒降下多道星隕光柱',
        details: '延遲 0.75s 觸發｜施放距離 26m｜半徑 7.5m｜持續 3s 連降光柱每波 72 傷',
        cooldown: 30.0,
      },
    },
  },
  volt: {
    id: 'volt',
    name: '雷鳴',
    roleGroup: 'mage',
    role: '法師 / Mage',
    roleTag: '三段閃現＋無敵黑雷球',
    summary: '全場最靈活的雷電法師，靠瞬發閃電線、3 層充能閃現拉扯，大招化身無敵黑雷球衝陣引爆！',
    rangeLabel: '中遠程 18m~30m（三段瞬步）',
    stats: { offense: 5, defense: 3, control: 4, mobility: 5 },
    accentColor: '#eab308',
    primaryHex: 0xca8a04,
    accentHex: 0xfef08a,
    maxHp: 590,
    moveSpeed: 7.2,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: false,
    skills: {
      primary: {
        key: '左鍵',
        name: '高壓閃電線',
        description: '瞬間射出一條高壓折線閃電，瞄中即立刻扣血',
        details: '44 傷｜即時命中（Hitscan 閃電線）｜18m~30m 衰減',
        cooldown: 0.34,
      },
      secondary: {
        key: '右鍵',
        name: '連鎖閃電',
        description: '鎖定前方敵人劈下雷擊，並自動彈跳最多 2 名周圍敵人！',
        details: '95 → 72 → 58 傷（最多 3 目標）｜鎖定距離 23m｜彈跳半徑 10.5m',
        cooldown: 5.5,
      },
      skillQ: {
        key: 'Q',
        name: '三段雷光瞬步',
        description: '每 5 秒充能 1 層（最多疊 3 層），可連續三段 11m 閃現並造成落點感電！',
        details: '最多 3 層充能（每 5.0s 回復 1 層）｜瞬移 11m＋落點 4.2m 感電 60 傷',
        cooldown: 0.25,
      },
      skillE: {
        key: 'E',
        name: '暗黑閃電雷球',
        description: '化身為高速移動的黑色閃電球（期間完全無敵）；再按 E 或到期引爆大範圍雷暴並暈眩！',
        details: '最長 3.5s 無敵＋極速移動｜引爆半徑 7.5m 造成 145 傷＋1.2s 暈眩',
        cooldown: 22.0,
      },
    },
  },

  // ===== 4. 刺客雙雄：影刃 (隱身雙刃) & 霜牙 (飛鏢抓鉤收割) =====
  shadowblade: {
    id: 'shadowblade',
    name: '影刃',
    roleGroup: 'assassin',
    role: '刺客 / Assassin',
    roleTag: '幽影潛行＋雙刃切排',
    summary: '專精繞後與潛行秒殺的近戰刺客，破隱暴擊可瞬間蒸發敵方脆皮後排。',
    rangeLabel: '近戰 4.4m（突襲 10m）',
    stats: { offense: 5, defense: 2, control: 2, mobility: 5 },
    accentColor: '#fb7185',
    primaryHex: 0xbe123c,
    accentHex: 0xfb7185,
    maxHp: 580,
    moveSpeed: 7.6,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: false,
    skills: {
      primary: {
        key: '左鍵',
        name: '雙刃疾斬',
        description: '極快攻速的近戰雙刃交叉揮砍，貼身爆發極高',
        details: '68 傷（破隱 116 暴擊）｜距離 4.4m 扇形 95°｜極速連斬',
        cooldown: 0.3,
      },
      secondary: {
        key: '右鍵',
        name: '暗影突襲',
        description: '朝前方高速瞬步穿刺，命中造成爆發傷害與減速',
        details: '140 傷（破隱 238 暴擊）＋減速 45% (1.8s)｜高速穿刺位移',
        cooldown: 5.5,
      },
      skillQ: {
        key: 'Q',
        name: '幽影潛行',
        description: '3.5 秒潛行＋45% 移速加成，破隱一擊觸發 1.7 倍暴擊',
        details: '敵人與小地圖無法鎖定｜移速 +45%｜破隱首擊傷害 ×1.7',
        cooldown: 11.0,
      },
      skillE: {
        key: 'E',
        name: '影分身回溯',
        description: '在原地留下 8 秒分身影像並記錄血量；期間死亡立即回到分身位置並恢復當時血量！',
        details: '分身持續 8.0s｜記錄當下血量（保底 35%）｜8 秒內致命傷害觸發免死瞬移回溯',
        cooldown: 26.0,
      },
    },
  },
  frostfang: {
    id: 'frostfang',
    name: '霜牙',
    roleGroup: 'assassin',
    role: '刺客 / Assassin',
    roleTag: '冰短匕首＋標記冰凍背刺',
    summary: '冷血的寒冰背刺刺客，用飛刀標記敵人後瞬間冰凍並瞬移到身後，大招更可貼身種下 4 秒極寒侵蝕冰封！',
    rangeLabel: '近戰短刃 4.2m（極速飛刀 30m）',
    stats: { offense: 5, defense: 2, control: 4, mobility: 5 },
    accentColor: '#22d3ee',
    primaryHex: 0x0891b2,
    accentHex: 0x67e8f9,
    maxHp: 570,
    moveSpeed: 7.7,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: false,
    skills: {
      primary: {
        key: '左鍵',
        name: '反握冰短匕首',
        description: '雙手反握寒冰短匕首近戰極速快斬，貼身背刺手感銳利',
        details: '54 傷｜距離 4.2m 近戰快斬｜極快出刀 0.32s',
        cooldown: 0.32,
      },
      secondary: {
        key: '右鍵',
        name: '投擲冰短匕首',
        description: '向前極速投出寒冰短匕首，命中造成傷害並在敵人頭上掛上 5 秒冰霜標記！',
        details: '62 傷｜極速飛刀 54 m/s｜最遠 30m｜命中於目標頭頂顯示 3D ❄ 冰霜標記（持續 5.0s）',
        cooldown: 5.0,
      },
      skillQ: {
        key: 'Q',
        name: '冰封瞬影背刺',
        description: '立刻冰凍住被標記的敵人，並瞬間傳送到他的正身後！',
        details: '最遠 34m 觸發｜目標冰凍 1.3s｜霜牙瞬移至目標身後 1.6m 自動面向背刺',
        cooldown: 7.5,
      },
      skillE: {
        key: 'E',
        name: '極寒刺骨',
        description: '極近距離刺出一刀，目標每秒扣血並逐漸緩速，4 秒後觸發深度冰凍（冰凍後停止扣血）！',
        details: '距離 3.4m 刺擊 65 傷｜4.0s 內每秒扣 36 傷並逐步緩速至 35%｜滿 4s 冰凍 2.2s｜12s 冷卻',
        cooldown: 12.0,
      },
    },
  },

  // ===== 5. 輔助雙雄：晨光 (戰鬥奶媽) & 律動 (護盾加速增傷輔助) =====
  dawnlight: {
    id: 'dawnlight',
    name: '晨光',
    roleGroup: 'support',
    role: '輔助 / Pure Healer',
    roleTag: '純治療光束大奶媽',
    summary: '專精團隊續航的純治療奶媽（無攻擊能力），以牽引治療光束、單體大補與群體持續回血守護全隊！',
    rangeLabel: '治療光束 24m（大招 14m）',
    stats: { offense: 1, defense: 4, control: 1, mobility: 3 },
    accentColor: '#fbbf24',
    primaryHex: 0xd97706,
    accentHex: 0xfde047,
    maxHp: 680,
    moveSpeed: 6.7,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: true,
    skills: {
      primary: {
        key: '左鍵',
        name: '聖光牽引光束',
        description: '按住持續牽引準星最近的 1 名友軍單位，穩定不斷回復血量（無攻擊能力）',
        details: '每秒持續回血 +115 HP｜最遠牽引距離 24m｜自動鎖定準星最近友軍',
        cooldown: 0.14,
      },
      secondary: {
        key: '右鍵',
        name: '聖光湧注',
        description: '立刻為目前牽引（或準星最近）的 1 名友軍瞬間爆發回一大口血',
        details: '瞬間單體爆發 +240 HP｜最遠距離 24m｜危急救命核心技能',
        cooldown: 4.5,
      },
      skillQ: {
        key: 'Q',
        name: '純淨聖域',
        description: '在地面展開 5 秒純治療金色聖域，持續回復範圍內友軍（不傷害敵人）',
        details: '施放距離 22m｜半徑 5.4m｜每 0.7s 為友軍回血 +65 HP｜純友軍治療場',
        cooldown: 12.0,
      },
      skillE: {
        key: 'E',
        name: '黎明恩澤',
        description: '為自身半徑內所有隊友套上持續回血狀態，隊友散開跑動依然持續回血！',
        details: '半徑 14m 全體友軍獲得「持續回血」狀態 6.0s（每秒 +70 HP，總計 +420 HP）',
        cooldown: 28.0,
      },
    },
  },
  pulse: {
    id: 'pulse',
    name: '律動',
    roleGroup: 'support',
    role: '輔助 / Music Support',
    roleTag: '音樂波動＋跳動音符免控',
    summary: '全能音樂節奏輔助，以扇形音波幫隊友上加速回血 BUFF、升起立體音浪保排，大招更賦予全隊「免疫一切控制」！',
    rangeLabel: '扇形音波 10.5m（免控光環 13m）',
    stats: { offense: 1, defense: 4, control: 5, mobility: 4 },
    accentColor: '#4ade80',
    primaryHex: 0x16a34a,
    accentHex: 0x86efac,
    maxHp: 660,
    moveSpeed: 7.1,
    usesCrosshair: false,
    hasEnergyShield: false,
    usesGroundPreview: false,
    skills: {
      primary: {
        key: '左鍵',
        name: '音樂扇形波動',
        description: '釋放近距離多彩音樂波動（不傷害敵人），掃中隊友給予加速與持續少量回血 BUFF！',
        details: '10.5m 扇形音樂波動（不傷敵）｜友軍獲 3.5s 音樂 BUFF（加速 +28%、每秒 +32 HP）',
        cooldown: 0.55,
      },
      secondary: {
        key: '右鍵',
        name: '共振音樂護盾',
        description: '向外擴散多層律動音波，替周圍 14m 內所有隊友套上 +180 臨時護盾並加速 3 秒！',
        details: '半徑 14m 多層音樂波環｜全體友軍 +180 臨時護盾 (3.5s) ＋加速 3.0s',
        cooldown: 8.0,
      },
      skillQ: {
        key: 'Q',
        name: '升起立體音浪',
        description: '從地面逐漸升高向前推進的立體音浪，大幅擊退敵人並暈眩 0.8 秒保排！',
        details: '58 傷｜前方 9.5m 升起音浪強力擊退＋暈眩 0.8s',
        cooldown: 7.0,
      },
      skillE: {
        key: 'E',
        name: '狂響免控音場',
        description: '身邊環繞音波＋頭頂出現持續跳動的音符，半徑內隊友獲得音樂 BUFF 與「免疫控制」！',
        details: '持續 5.0s｜半徑 13m 立即解除並免疫擊飛、擊退、暈眩、冰凍＋持續加速回血',
        cooldown: 25.0,
      },
    },
  },
};

export type TargetKind = 'hero' | 'minion' | 'tower' | 'core' | 'dummy' | 'wall';

export interface CombatTarget {
  readonly id: string;
  readonly label: string;
  readonly team: Team;
  readonly targetKind: TargetKind;
  readonly position: Vec3;
  readonly radius: number;
  readonly height: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  stunTimer: number;
  slowTimer: number;
  slowFactor: number;
  takeDamage(amount: number, sourceId: string): number;
  heal(amount: number): number;
  applyKnockback(impulse: Vec3): void;
  applyStun(duration: number): void;
  applySlow(duration: number, factor: number): void;
}

export interface EnergyShieldVolume {
  readonly ownerId: string;
  readonly team: Team;
  readonly active: boolean;
  /** 盾面中心世界座標 */
  readonly center: Vec3;
  /** 盾面法線（單位向量，水平朝前） */
  readonly normal: Vec3;
  /** 盾面右方向（單位向量） */
  readonly right: Vec3;
  readonly halfWidth: number;
  readonly halfHeight: number;
  absorbDamage(amount: number): boolean;
}

export type FloatingTextKind = 'damage' | 'crit' | 'shield' | 'status' | 'heal';

export interface FloatingTextEvent {
  position: Vec3;
  text: string;
  kind: FloatingTextKind;
}

export interface KillFeedEvent {
  killerId: string;
  killerName: string;
  killerTeam: Team;
  victimId: string;
  victimName: string;
  victimTeam: Team;
  isFirstBlood: boolean;
  streakCount: number;
}
