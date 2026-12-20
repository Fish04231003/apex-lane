import { NetVfxEvent } from '../engine/VfxManager';
import { MinionTier, MinionType } from '../entities/Minion';
import { PayloadStatus } from '../entities/PayloadCart';
import { AimRay } from '../game/CombatSystem';
import { LaneId } from '../game/map/ArenaData';
import { UnitCommand } from '../game/types/Command';
import { HeroId, KillFeedEvent } from '../game/types/HeroTypes';
import { GameMode } from '../game/types/MatchConfig';
import { Team, Vec3 } from '../game/types/Team';

export interface OnlineRoomSlot {
  slotIndex: number;
  team: Team;
  kind: 'player' | 'ai' | 'empty';
  heroId: HeroId;
  playerId: string | null;
  playerName: string | null;
}

export interface OnlineVoteState {
  initiatorId: string;
  initiatorName: string;
  yesIds: string[];
  noIds: string[];
  totalHumans: number;
  neededYes: number;
  expiresAt: number;
}

export interface OnlineRoomState {
  code: string;
  name: string;
  isPublic: boolean;
  hostId: string;
  hostName?: string;
  phase: 'lobby' | 'playing';
  mode: GameMode;
  tdmKillGoal: number;
  tdmTimeLimitSec: number;
  elimRoundGoal: number;
  slots: OnlineRoomSlot[];
  vote: OnlineVoteState | null;
}

export interface PublicRoomInfo {
  code: string;
  name: string;
  hostName: string;
  mode: GameMode;
  phase: 'lobby' | 'playing';
  humanCount: number;
  maxPlayers: number;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderTeam: Team | null;
  channel: 'all' | 'team' | 'system';
  text: string;
  timestamp: number;
}

export interface NetHeroSnap {
  id: string;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  tempShieldHp: number;
  damageBuffTimer: number;
  alive: boolean;
  respawnTimer: number;
  kills: number;
  deaths: number;
  assists: number;
  damageDealt: number;
  damageTaken: number;
  healingDone: number;
  level: number;
  xp: number;
  ammo: number;
  reloadTimer: number;
  shieldHp: number;
  shieldActive: boolean;
  shieldBrokenTimer: number;
  stealthTimer: number;
  stunTimer: number;
  freezeTimer: number;
  ccImmuneTimer: number;
  lockedByHawkeyeTimer: number;
  deadeyeTimer: number;
  deadeyeLockCount: number;
  deadeyeLockedIds?: string[];
  shadowCloneTimer: number;
  shadowClonePos: Vec3 | null;
  healBeamTargetId: string | null;
  blazeRocketMode: boolean;
  voltOrbTimer: number;
  titanSlamChargeTimer: number;
  frostMarkTimer: number;
  musicBuffTimer: number;
  pulseFieldTimer: number;
  qCharges: number;
  slowTimer: number;
  overdriveTimer: number;
  blazeUltTimer: number;
  titanDomeTimer: number;
  titanDomePos: Vec3;
  frostfangUltTimer: number;
  hitFlashTimer: number;
  recoilAnim: number;
  swingAnim: number;
  swingSide: number;
  cdPrimary: number;
  cdSecondary: number;
  cdQ: number;
  cdE: number;
  lastKilledById: string | null;
  deathElapsed: number;
  pingMs: number | null;
  damageSource?: Vec3 | null;
}

export interface NetProjectileSnap {
  id: string;
  pos: Vec3;
  color: number;
  radius: number;
}

export interface NetWallSnap {
  id: string;
  team: Team;
  pos: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
}

export interface NetPayloadSnap {
  round: 1 | 2;
  attackerTeam: Team;
  progress: number;
  status: PayloadStatus;
  attackersNear: number;
  defendersNear: number;
  checkpointReached: boolean;
  timeRemaining: number;
  overtimeRemaining: number;
  round1Progress: number;
  round1Time: number;
  bannerText: string;
  bannerTimer: number;
}

export interface NetFeedbackEvent {
  recipientId: string;
  kind: 'hit' | 'crit' | 'shield' | 'heal';
  text: string;
  pos: Vec3;
  amount?: number;
}

export interface NetTowerSnap {
  id: string;
  hp: number;
  alive: boolean;
  shieldActive: boolean;
}

export interface NetCoreSnap {
  team: Team;
  hp: number;
  alive: boolean;
}

export interface NetMinionSnap {
  id: string;
  team: Team;
  lane: LaneId;
  mType: MinionType;
  tier: MinionTier;
  pos: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
}

export interface NetWorldSnapshot {
  matchTime: number;
  waveTimer: number;
  waveCount: number;
  minionTier: MinionTier;
  winner: Team | null;
  elimBlueWins?: number;
  elimRedWins?: number;
  elimRound?: number;
  elimRoundTime?: number;
  elimBannerText?: string;
  elimBannerTimer?: number;
  availableHealthPacks: string[];
  heroes: NetHeroSnap[];
  towers: NetTowerSnap[];
  cores: NetCoreSnap[];
  minions: NetMinionSnap[];
  projectiles: NetProjectileSnap[];
  walls?: NetWallSnap[];
  payload?: NetPayloadSnap | null;
  vfxEvents: NetVfxEvent[];
  feedbackEvents: NetFeedbackEvent[];
  killEvents: KillFeedEvent[];
}

export interface MultiplayerCallbacks {
  onRoomJoined: (room: OnlineRoomState, selfId: string) => void;
  onRoomState: (room: OnlineRoomState) => void;
  onMatchStarted: (room: OnlineRoomState) => void;
  onReturnedToLobby: (room: OnlineRoomState) => void;
  onRemoteCmd: (playerId: string, cmd: UnitCommand, aimRay: AimRay, pingMs: number | null) => void;
  onWorldSnapshot: (snapshot: NetWorldSnapshot) => void;
  onPlayerLeft: (playerId: string, playerName: string) => void;
  onVoteResolved: (passed: boolean, message: string) => void;
  onRoomClosed: (reason: string) => void;
  onError: (message: string) => void;
  onRoomList?: (rooms: PublicRoomInfo[]) => void;
  onChatMessage?: (message: ChatMessage) => void;
}

/**
 * 瀏覽器端 WebSocket 多人連線客戶端
 * 自動透過同源 `/ws` 代理連線（localhost、區網 Wi-Fi、Cloudflare Tunnel / ngrok 單一網址皆自動通行！）
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private selfId: string | null = null;
  private currentRoom: OnlineRoomState | null = null;
  private pingMs: number | null = null;
  private pingIntervalId: number | null = null;
  private readonly callbacks: MultiplayerCallbacks;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public getSelfId(): string | null {
    return this.selfId;
  }

  public getRoom(): OnlineRoomState | null {
    return this.currentRoom;
  }

  public getPingMs(): number | null {
    return this.pingMs;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public isHost(): boolean {
    return this.currentRoom !== null && this.selfId !== null && this.currentRoom.hostId === this.selfId;
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;
      let settled = false;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error('連線逾時：請確認已啟動多人伺服器（npm run server）'));
        }
      }, 4000);

      ws.addEventListener('open', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.startPingLoop();
          resolve();
        }
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error('無法連線至多人伺服器：請先啟動 npm run server'));
        }
      });

      ws.addEventListener('close', () => {
        if (this.ws === ws) {
          this.ws = null;
          this.stopPingLoop();
          this.pingMs = null;
        }
        if (this.currentRoom) {
          this.currentRoom = null;
          this.callbacks.onRoomClosed('與多人伺服器的連線已中斷。');
        }
      });

      ws.addEventListener('message', (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        this.handleMessage(msg);
      });
    });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', t: performance.now() });
      }
    };
    sendPing();
    this.pingIntervalId = window.setInterval(sendPing, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingIntervalId !== null) {
      window.clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type || '');
    if (type === 'pong') {
      const sentAt = Number(msg.t);
      if (Number.isFinite(sentAt)) {
        this.pingMs = Math.max(1, Math.round(performance.now() - sentAt));
      }
      return;
    }
    if (type === 'welcome') {
      this.selfId = String(msg.clientId || '');
    } else if (type === 'room_joined') {
      this.selfId = String(msg.selfId || this.selfId || '');
      this.currentRoom = msg.room as OnlineRoomState;
      this.callbacks.onRoomJoined(this.currentRoom, this.selfId);
    } else if (type === 'room_state') {
      this.currentRoom = msg.room as OnlineRoomState;
      this.callbacks.onRoomState(this.currentRoom);
    } else if (type === 'match_started') {
      this.currentRoom = msg.room as OnlineRoomState;
      this.callbacks.onMatchStarted(this.currentRoom);
    } else if (type === 'returned_to_lobby') {
      this.currentRoom = msg.room as OnlineRoomState;
      this.callbacks.onReturnedToLobby(this.currentRoom);
    } else if (type === 'remote_cmd') {
      this.callbacks.onRemoteCmd(
        String(msg.playerId),
        msg.cmd as UnitCommand,
        msg.aimRay as AimRay,
        typeof msg.pingMs === 'number' ? msg.pingMs : null
      );
    } else if (type === 'world_snapshot') {
      this.callbacks.onWorldSnapshot(msg.snapshot as NetWorldSnapshot);
    } else if (type === 'player_left') {
      this.callbacks.onPlayerLeft(String(msg.playerId), String(msg.playerName || '隊友'));
    } else if (type === 'vote_resolved') {
      this.callbacks.onVoteResolved(Boolean(msg.passed), String(msg.message || ''));
    } else if (type === 'room_closed') {
      this.currentRoom = null;
      this.callbacks.onRoomClosed(String(msg.reason || '房間已關閉'));
    } else if (type === 'room_list') {
      const rooms = Array.isArray(msg.rooms) ? (msg.rooms as PublicRoomInfo[]) : [];
      this.callbacks.onRoomList?.(rooms);
    } else if (type === 'chat_message') {
      if (msg.message) {
        this.callbacks.onChatMessage?.(msg.message as ChatMessage);
      }
    } else if (type === 'error') {
      this.callbacks.onError(String(msg.message || '連線發生錯誤'));
    }
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public async createRoom(
    playerName: string,
    mode: GameMode,
    roomName?: string,
    isPublic = true
  ): Promise<void> {
    await this.ensureConnected();
    this.send({ type: 'create_room', playerName, mode, roomName, isPublic });
  }

  public async requestRoomList(): Promise<void> {
    await this.ensureConnected();
    this.send({ type: 'list_rooms' });
  }

  public sendChat(text: string, channel: 'all' | 'team'): void {
    const cleaned = text.trim();
    if (!cleaned) return;
    this.send({ type: 'chat_send', text: cleaned.slice(0, 120), channel });
  }

  public async joinRoom(roomCode: string, playerName: string): Promise<void> {
    await this.ensureConnected();
    this.send({ type: 'join_room', roomCode, playerName });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
    this.currentRoom = null;
  }

  public sendLobbyAction(action: string, extra: Record<string, unknown> = {}): void {
    this.send({ type: 'lobby_action', action, ...extra });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public returnToLobby(): void {
    this.send({ type: 'return_to_lobby' });
  }

  public sendClientCmd(cmd: UnitCommand, aimRay: AimRay): void {
    this.send({ type: 'client_cmd', cmd, aimRay, pingMs: this.pingMs });
  }

  public sendWorldSnapshot(snapshot: NetWorldSnapshot): void {
    this.send({ type: 'world_snapshot', snapshot });
  }

  public startVote(): void {
    this.send({ type: 'vote_start' });
  }

  public castVote(agree: boolean): void {
    this.send({ type: 'vote_cast', agree });
  }
}
