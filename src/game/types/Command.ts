/**
 * 統一角色行動指令介面（Unified Unit Command Pipeline）
 * 玩家鍵鼠輸入、未來 AI 狀態機、以及多人連線網路封包皆共用此資料結構。
 */
export interface UnitCommand {
  /** 前進／後退軸向輸入 [-1, 1]（相對於 aimYaw） */
  moveForward: number;
  /** 右移／左移軸向輸入 [-1, 1]（相對於 aimYaw） */
  moveRight: number;
  /** 是否請求跳躍 */
  jump: boolean;
  /** 水平視角偏航角（弧度，0 朝向 -Z，正值向左轉） */
  aimYaw: number;
  /** 垂直視角俯仰角（弧度，正值仰視、負值俯視） */
  aimPitch: number;
  /** 主攻擊／普攻（滑鼠左鍵） */
  primary: boolean;
  /** 副動作／舉盾／狙擊／地面技能（滑鼠右鍵） */
  secondary: boolean;
  /** 1 技能（Q） */
  skillQ: boolean;
  /** 終極大招（E） */
  skillE: boolean;
  /** 手動換彈（R，射手專用） */
  reload: boolean;
}

export function createEmptyCommand(): UnitCommand {
  return {
    moveForward: 0,
    moveRight: 0,
    jump: false,
    aimYaw: 0,
    aimPitch: -0.18,
    primary: false,
    secondary: false,
    skillQ: false,
    skillE: false,
    reload: false,
  };
}
