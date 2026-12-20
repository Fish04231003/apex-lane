import './style.css';
import * as THREE from 'three';
import { ArenaRenderer } from './engine/ArenaRenderer';
import { AudioManager } from './engine/AudioManager';
import { FirstPersonCamera } from './engine/FirstPersonCamera';
import { HeroShowcaseStage } from './engine/HeroShowcaseStage';
import { InputController } from './engine/InputController';
import { MusicManager } from './engine/MusicManager';
import { Renderer } from './engine/Renderer';
import { SceneManager } from './engine/SceneManager';
import { VfxManager } from './engine/VfxManager';
import { AimRay, HeroStepInput } from './game/CombatSystem';
import { GameLoop } from './game/GameLoop';
import { GameState } from './game/GameState';
import { ArenaDefinition, createArenaDefinition } from './game/map/ArenaData';
import { createEliminationArenaDefinition } from './game/map/ArenaDataElimination';
import { createPayloadArenaDefinition } from './game/map/ArenaDataPayload';
import { createTDMArenaDefinition } from './game/map/ArenaDataTDM';
import { formatKeyCodeLabel, GameSettings, SettingsManager } from './game/Settings';
import { createEmptyCommand, UnitCommand } from './game/types/Command';
import { CombatTarget, KillFeedEvent } from './game/types/HeroTypes';
import { GameMode, MatchConfig } from './game/types/MatchConfig';
import { MultiplayerClient, NetFeedbackEvent, OnlineRoomState } from './net/MultiplayerClient';
import { ChatUI } from './ui/ChatUI';
import { HeroGalleryUI } from './ui/HeroGalleryUI';
import { HudUI } from './ui/HudUI';
import { LobbyUI } from './ui/LobbyUI';
import { MainMenuUI } from './ui/MainMenuUI';
import { MatchResultUI, ScoreboardData } from './ui/MatchResultUI';
import { MinimapUI } from './ui/MinimapUI';
import { RoomBrowserUI } from './ui/RoomBrowserUI';
import { SettingsModalUI } from './ui/SettingsModalUI';

type AppScreen = 'menu' | 'lobby' | 'gallery' | 'playing';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('找不到遊戲畫布或 UI 掛載節點');
  }

  // 1. 初始化引擎層（世界場景 + 獨立第一人稱武器層 + Web Audio 程式合成音效 + 統一設定中心）
  const settingsManager = new SettingsManager();
  let activeSettings: GameSettings = settingsManager.get();

  const renderer = new Renderer(canvas);
  const sceneManager = new SceneManager(renderer.webgl);
  const fpsCamera = new FirstPersonCamera(window.innerWidth / window.innerHeight);
  fpsCamera.viewmodel.setEnvironmentTexture(sceneManager.getEnvironmentTexture());

  // 顯卡 WebGL Context Restored 自動重建所有場景貼圖、PMREM 天空反射與陰影，杜絕白閃後世界變全黑！
  const refreshSceneAfterContextRestore = (root: THREE.Object3D): void => {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        const m = mat as unknown as Record<string, unknown>;
        for (const key of ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap']) {
          const tex = m[key];
          if (tex instanceof THREE.Texture) {
            tex.needsUpdate = true;
          }
        }
        mat.needsUpdate = true;
      }
    });
  };
  renderer.onContextRestored(() => {
    sceneManager.handleContextRestored(renderer.webgl);
    fpsCamera.viewmodel.setEnvironmentTexture(sceneManager.getEnvironmentTexture());
    refreshSceneAfterContextRestore(sceneManager.scene);
    refreshSceneAfterContextRestore(fpsCamera.viewmodel.scene);
    if (appScreen === 'playing') {
      hud.showSystemNotice('已自動從顯卡重置中恢復 3D 場景光影與材質！');
    }
  });
  const audio = new AudioManager();
  audio.setMasterVolume(activeSettings.masterVolume);
  const music = new MusicManager(audio);
  music.setVolume(activeSettings.musicVolume);

  // 瀏覽器首次互動即解鎖 Web Audio（讓主介面待機配樂與所有音效無縫啟動）
  const unlockAllAudio = () => {
    audio.unlock();
    music.unlock();
  };
  window.addEventListener('pointerdown', unlockAllAudio, { once: true });
  window.addEventListener('keydown', unlockAllAudio, { once: true });
  const input = new InputController(canvas);
  input.setMouseSensitivityMult(activeSettings.mouseSensitivity);
  input.setKeyBindings(activeSettings.keybinds);
  const vfx = new VfxManager();
  sceneManager.scene.add(vfx.group);

  // 2. 應用程式狀態機（主介面 / 英雄圖鑑 / 自訂或多人大廳 / 實戰對局）
  let appScreen: AppScreen = 'menu';
  let menuClock = 0;
  let previewArena: ArenaDefinition = createArenaDefinition();
  let previewRenderer: ArenaRenderer | null = new ArenaRenderer(previewArena);
  sceneManager.scene.add(previewRenderer.group);

  const showcaseStage = new HeroShowcaseStage();
  showcaseStage.group.visible = false;
  sceneManager.scene.add(showcaseStage.group);

  let state: GameState | null = null;
  let arenaRenderer: ArenaRenderer | null = null;

  // 多人連線狀態（遠端好友最新輸入、快照傳送節流計時器與客端個人打擊回饋）
  const remoteInputs = new Map<string, { cmd: UnitCommand; aimRay: AimRay }>();
  let snapshotSendAccum = 0;
  let cmdSendAccum = 0;
  let lastSentGuestCmdSig = '';
  let hostPendingKillEvents: KillFeedEvent[] = [];
  let hostPendingFeedback: NetFeedbackEvent[] = [];
  let guestHitMarkerTimer = 0;
  let guestCritMarkerTimer = 0;
  let guestKillMarkerTimer = 0;
  let prevGuestRecoil = 0;
  let prevGuestSwing = 0;

  // 死亡衝擊＋擊殺者／隊友觀戰狀態 ＋ 左上角小地圖開關（按 M 切換）＋ 個人音效追蹤
  let wasLocalPlayerAlive = true;
  let spectateManualMode = false;
  let spectateIndex = 0;
  let prevSpectateSwitchInput = false;
  let minimapOpen = true;
  let prevLocalHp = 9999;
  let prevLocalGrounded = true;
  let prevLocalVelY = 0;
  let prevLocalReloading = false;
  let footstepAccum = 0;

  const setMenuBackdropMode = (mode: GameMode): void => {
    showcaseStage.group.visible = false;
    sceneManager.applyModeAtmosphere(mode);
    fpsCamera.viewmodel.setEnvironmentTexture(sceneManager.getEnvironmentTexture());
    if (previewRenderer) {
      sceneManager.scene.remove(previewRenderer.group);
      previewRenderer.dispose();
      previewRenderer = null;
    }
    previewArena =
      mode === 'payload_escort'
        ? createPayloadArenaDefinition()
        : mode === 'elimination'
          ? createEliminationArenaDefinition()
          : mode === 'team_deathmatch'
            ? createTDMArenaDefinition()
            : createArenaDefinition();
    previewRenderer = new ArenaRenderer(previewArena);
    sceneManager.scene.add(previewRenderer.group);
  };

  const enterGalleryStage = (): void => {
    roomBrowser.close();
    chatUI.setMode('hidden');
    if (previewRenderer) {
      previewRenderer.group.visible = false;
    }
    showcaseStage.group.visible = true;
    appScreen = 'gallery';
    audio.unlock();
    heroGallery.show('all');
  };

  const teardownMatch = (): void => {
    if (arenaRenderer) {
      sceneManager.scene.remove(arenaRenderer.group);
      arenaRenderer.dispose();
      arenaRenderer = null;
    }
    if (state) {
      sceneManager.scene.remove(state.lane.group);
      sceneManager.scene.remove(state.combat.projectileGroup);
      sceneManager.scene.remove(state.combat.wallGroup);
      sceneManager.scene.remove(state.guestProjectileGroup);
      sceneManager.scene.remove(state.guestWallGroup);
      sceneManager.scene.remove(state.shadowCloneGroup);
      sceneManager.scene.remove(state.healBeamGroup);
      if (state.payloadCart) {
        sceneManager.scene.remove(state.payloadCart.mesh);
      }
      for (const h of state.allHeroes) {
        sceneManager.scene.remove(h.mesh);
      }
      state.dispose();
      state = null;
    }
    remoteInputs.clear();
    hostPendingKillEvents = [];
    hostPendingFeedback = [];
    guestHitMarkerTimer = 0;
    guestCritMarkerTimer = 0;
    guestKillMarkerTimer = 0;
    wasLocalPlayerAlive = true;
    spectateManualMode = false;
    vfx.setRecording(false);
    vfx.setGroundPreview(false);
    hud.clearWorldBars();
  };

  const getScoreboardData = (s: GameState): ScoreboardData => ({
    mode: s.arena.mode,
    playerTeam: s.player.team,
    tdmKillGoal: s.config.tdmKillGoal,
    elimRoundGoal: s.config.elimRoundGoal,
    elimBlueWins: s.elimBlueWins,
    elimRedWins: s.elimRedWins,
    payloadRound: s.payloadRound,
    payloadRound1Progress:
      s.payloadRound === 1 ? (s.payloadCart?.progress ?? 0) : s.payloadRound1Progress,
    payloadRound2Progress: s.payloadRound === 2 ? (s.payloadCart?.progress ?? 0) : 0,
    matchTime: s.matchTime,
    waveCount: s.lane.waveCount,
    blueKills: s.getTeamKills('blue'),
    redKills: s.getTeamKills('red'),
    blueTowers: s.lane.getRemainingTowerCount('blue'),
    redTowers: s.lane.getRemainingTowerCount('red'),
    blueCoreHp: s.lane.cores.blue?.hp ?? 0,
    blueCoreMaxHp: s.lane.cores.blue?.maxHp ?? 1,
    redCoreHp: s.lane.cores.red?.hp ?? 0,
    redCoreMaxHp: s.lane.cores.red?.maxHp ?? 1,
    playerMinionKills: s.playerMinionKills,
    playerTowerKills: s.playerTowerKills,
    playerKills: s.player.kills,
    playerDeaths: s.player.deaths,
    playerAssists: s.player.assists,
    playerDamageDealt: s.player.damageDealt,
    playerDamageTaken: s.player.damageTaken,
    playerHealingDone: s.player.healingDone,
    scoreboardKeyLabel: formatKeyCodeLabel(activeSettings.keybinds.scoreboard),
    heroes: s.allHeroes,
    playerId: s.player.id,
  });

  const exitToMainMenu = (notice?: string, isError = false): void => {
    const lastMode = state?.arena.mode ?? 'push_3lane';
    if (mp.getRoom()) {
      mp.leaveRoom();
    }
    roomBrowser.close();
    chatUI.closeInput(false);
    chatUI.clearMessages();
    chatUI.setMode('hidden');
    input.releaseControl();
    appScreen = 'menu';
    teardownMatch();
    hud.setVisible(false);
    minimap.setVisible(false);
    matchUI.hideAll();
    lobby.hide();
    setMenuBackdropMode(lastMode);
    mainMenu.show(notice, isError);
  };

  const returnOnlineToLobby = (room: OnlineRoomState): void => {
    chatUI.closeInput(false);
    input.releaseControl();
    teardownMatch();
    hud.setVisible(false);
    minimap.setVisible(false);
    matchUI.hideAll();
    setMenuBackdropMode(room.mode);
    appScreen = 'lobby';
    lobby.showOnline(room, mp.getSelfId() ?? 'player-1');
    chatUI.setMode('lobby');
  };

  const startMatch = (config: MatchConfig): void => {
    showcaseStage.group.visible = false;
    if (previewRenderer) {
      sceneManager.scene.remove(previewRenderer.group);
      previewRenderer.dispose();
      previewRenderer = null;
    }
    teardownMatch();

    sceneManager.applyModeAtmosphere(config.mode);
    fpsCamera.viewmodel.setEnvironmentTexture(sceneManager.getEnvironmentTexture());

    const nextState = new GameState(config);
    const nextArenaRenderer = new ArenaRenderer(nextState.arena);

    sceneManager.scene.add(nextArenaRenderer.group);
    sceneManager.scene.add(nextState.lane.group);
    for (const hero of nextState.allHeroes) {
      sceneManager.scene.add(hero.mesh);
    }
    sceneManager.scene.add(nextState.combat.projectileGroup);
    sceneManager.scene.add(nextState.combat.wallGroup);
    sceneManager.scene.add(nextState.guestProjectileGroup);
    sceneManager.scene.add(nextState.guestWallGroup);
    sceneManager.scene.add(nextState.shadowCloneGroup);
    sceneManager.scene.add(nextState.healBeamGroup);
    if (nextState.payloadCart) {
      sceneManager.scene.add(nextState.payloadCart.mesh);
    }

    // 房主端開啟 VFX 網路錄影，讓連線好友能即時看到所有雷射、散彈、閃電、法陣與爆炸！
    vfx.setRecording(Boolean(config.isOnline && config.isHost));

    state = nextState;
    arenaRenderer = nextArenaRenderer;
    wasLocalPlayerAlive = true;
    spectateManualMode = false;
    spectateIndex = 0;
    prevSpectateSwitchInput = false;
    prevLocalHp = nextState.player.hp;
    prevLocalGrounded = true;
    prevLocalVelY = 0;
    prevLocalReloading = false;
    footstepAccum = 0;
    snapshotSendAccum = 0;
    cmdSendAccum = 0;

    minimapOpen = true;
    minimap.setArena(nextState.arena);
    minimap.setVisible(true);
    hud.setOnlineMode(Boolean(config.isOnline));
    hud.setVisible(true);
    hud.setPauseVisible(false);
    matchUI.hideAll();
    mainMenu.hide();
    roomBrowser.close();
    lobby.hide();
    chatUI.closeInput(false);
    if (!config.isOnline) {
      chatUI.clearMessages();
      chatUI.pushSystemNotice('對戰聊天室已就緒：按 Enter 可發話、Tab 切換全頻／隊頻。');
    }
    chatUI.setMode('match');

    appScreen = 'playing';
    input.setInitialAim(nextState.getInitialPlayerYaw(), -0.04);
    audio.unlock();
    if (config.isOnline) {
      // 多人開局由 WebSocket 廣播觸發，直接先顯示「點擊鎖定滑鼠・進入戰鬥」，讓玩家點一下獲得瀏覽器原生 Pointer Lock！
      hud.setPauseVisible(true);
      input.requestPointerLock(false);
    } else {
      input.requestPointerLock(true);
    }
  };

  const buildOnlineMatchConfig = (room: OnlineRoomState, selfId: string): MatchConfig => {
    const mySlot = room.slots.find((s) => s.playerId === selfId);
    return {
      mode: room.mode,
      playerTeam: mySlot?.team ?? 'blue',
      playerHero: mySlot?.heroId ?? 'hawkeye',
      slots: room.slots.map((s) => ({ ...s })),
      tdmKillGoal: room.tdmKillGoal,
      tdmTimeLimitSec: room.tdmTimeLimitSec,
      elimRoundGoal: room.elimRoundGoal ?? 3,
      localPlayerId: selfId,
      isOnline: true,
      isHost: room.hostId === selfId,
    };
  };

  // 3. 初始化階段 5B 多人 WebSocket 客戶端
  const mp = new MultiplayerClient({
    onRoomJoined: (room, selfId) => {
      roomBrowser.close();
      mainMenu.hide();
      setMenuBackdropMode(room.mode);
      appScreen = 'lobby';
      chatUI.clearMessages();
      lobby.showOnline(room, selfId);
      chatUI.setMode('lobby');
    },
    onRoomList: (rooms) => {
      roomBrowser.setRooms(rooms);
    },
    onChatMessage: (message) => {
      chatUI.pushMessage(message);
    },
    onRoomState: (room) => {
      if (appScreen === 'lobby') {
        lobby.updateOnlineRoom(room);
      } else if (appScreen === 'playing') {
        hud.updateVoteBanner(room.vote, mp.getSelfId());
      }
    },
    onMatchStarted: (room) => {
      const selfId = mp.getSelfId() ?? 'player-1';
      startMatch(buildOnlineMatchConfig(room, selfId));
    },
    onReturnedToLobby: (room) => {
      returnOnlineToLobby(room);
    },
    onRemoteCmd: (playerId, cmd, aimRay, pingMs) => {
      remoteInputs.set(playerId, { cmd, aimRay });
      if (state) {
        const hero = state.humanHeroes.get(playerId);
        if (hero && pingMs !== null) {
          hero.pingMs = pingMs;
        }
      }
    },
    onWorldSnapshot: (snapshot) => {
      if (!state || !arenaRenderer || state.config.isHost) return;
      // 修正：在 applyNetworkSnapshot 寫入 state.winner 之前先記錄 hadWinner，確保敗方／客端 100% 彈出結算面板！
      const hadWinner = state.winner !== null;
      const room = mp.getRoom();
      const hostHeroSnap = room ? snapshot.heroes.find((h) => h.id === room.hostId) : undefined;
      const estimatedLagMs = (mp.getPingMs() ?? 100) + (hostHeroSnap?.pingMs ?? 60);
      state.applyNetworkSnapshot(snapshot, arenaRenderer, vfx, estimatedLagMs);

      // 連線客端同步聽見周圍戰場所有敵我的環境戰鬥音效（槍聲、揮砍、雷電與爆炸！）
      for (const ve of snapshot.vfxEvents ?? []) {
        if (ve.k === 'beam') {
          audio.playSpatial(ve.a, 46, () => audio.playLaserShot(false));
        } else if (ve.k === 'cleave') {
          audio.playSpatial(ve.o, 38, () => audio.playMeleeSwing(false));
        } else if (ve.k === 'chain') {
          audio.playSpatial(ve.a, 46, () => audio.playLightningZap());
        } else if (ve.k === 'wave' && ve.r >= 5.5) {
          audio.playSpatial(ve.o, 62, () => audio.playShotgunBlast());
        }
      }

      // 客端即時收到屬於自己的攻擊命中／暴擊／盾擋回饋（準星命中叉＋音效＋浮動數字＋微震！）
      for (const fb of snapshot.feedbackEvents ?? []) {
        if (fb.recipientId !== state.player.id) continue;
        if (fb.kind === 'shield') {
          audio.playShieldBlock();
          hud.spawnFloatingTexts([{ position: fb.pos, text: fb.text, kind: 'shield' }]);
        } else if (fb.kind === 'crit') {
          guestHitMarkerTimer = 0.28;
          guestCritMarkerTimer = 0.28;
          state.player.addCameraShake(0.085, 0.55);
          if (fb.amount && fb.amount > 0) {
            hud.recordPlayerDamage(fb.amount, true);
          }
          audio.playHitConfirm(true);
          hud.spawnFloatingTexts([{ position: fb.pos, text: fb.text, kind: 'crit' }]);
        } else if (fb.kind === 'hit') {
          guestHitMarkerTimer = 0.22;
          state.player.addCameraShake(0.045, 0.3);
          if (fb.amount && fb.amount > 0) {
            hud.recordPlayerDamage(fb.amount, false);
          }
          audio.playHitConfirm(false);
          hud.spawnFloatingTexts([{ position: fb.pos, text: fb.text, kind: 'damage' }]);
        } else if (fb.kind === 'heal') {
          audio.playHealChime();
          hud.spawnFloatingTexts([{ position: fb.pos, text: fb.text, kind: 'heal' }]);
        }
      }

      if (snapshot.killEvents.length > 0) {
        hud.pushKillEvents(snapshot.killEvents, state.player.id);
        for (const ev of snapshot.killEvents) {
          if (ev.killerId === state.player.id) {
            guestKillMarkerTimer = 0.45;
            state.player.cameraShakeTimer = Math.max(state.player.cameraShakeTimer, 0.14);
            audio.playKillConfirm(ev.streakCount);
          }
        }
      }
      if (snapshot.winner && !hadWinner) {
        state.winner = snapshot.winner;
        input.releaseControl();
        hud.setPauseVisible(false);
        matchUI.showResult(snapshot.winner, getScoreboardData(state));
      }
    },
    onPlayerLeft: (playerId, playerName) => {
      if (state && state.config.isHost) {
        state.convertHumanToAI(playerId);
        remoteInputs.delete(playerId);
        hud.showSystemNotice(`${playerName} 已離線，由 AI 自動接管其英雄繼續作戰。`);
      }
    },
    onVoteResolved: (passed, message) => {
      hud.updateVoteBanner(null, mp.getSelfId());
      if (passed) {
        const room = mp.getRoom();
        if (room) {
          returnOnlineToLobby(room);
        } else {
          exitToMainMenu(message, false);
        }
      } else {
        hud.showSystemNotice(message);
      }
    },
    onRoomClosed: (reason) => {
      exitToMainMenu(reason, true);
    },
    onError: (message) => {
      if (roomBrowser.isOpen()) {
        roomBrowser.setStatus(message, true);
      } else if (appScreen === 'menu') {
        mainMenu.setStatus(message, true);
      } else {
        hud.showSystemNotice(message);
      }
    },
  });

  // 局內 Enter 開啟聊天、多人投票快捷鍵（Y/N）＋ 左上小地圖開關快捷鍵（預設 M）
  window.addEventListener('keydown', (e) => {
    if (appScreen !== 'playing' || settingsModal.getIsOpen()) return;
    if (chatUI.isTyping()) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat && state && state.winner === null && input.isLocked()) {
      e.preventDefault();
      chatUI.openInput();
      return;
    }

    if (e.code === activeSettings.keybinds.toggleMinimap && !e.repeat) {
      minimapOpen = !minimapOpen;
      minimap.setVisible(minimapOpen);
      return;
    }
    const room = mp.getRoom();
    if (!room?.vote) return;
    if (e.code === 'KeyY') {
      mp.castVote(true);
    } else if (e.code === 'KeyN') {
      mp.castVote(false);
    }
  });

  // 4. 初始化 HUD、設定中心、公開房間瀏覽器、統一聊天視窗、小地圖、結算與主介面
  const settingsModal = new SettingsModalUI(uiRoot, settingsManager);

  const chatUI = new ChatUI(uiRoot, {
    onSendMessage: (text, channel) => {
      if (mp.getRoom()) {
        mp.sendChat(text, channel);
      } else {
        chatUI.pushMessage({
          id: `local-${Date.now()}-${Math.random()}`,
          senderId: state?.player.id ?? 'local',
          senderName: state?.player.playerName || state?.player.config.name || '你',
          senderTeam: state?.player.team ?? 'blue',
          channel,
          text,
          timestamp: Date.now(),
        });
      }
    },
    onTypingChange: (typing, requestRelock) => {
      if (typing) {
        input.releaseControl();
        hud.setPauseVisible(false);
      } else if (requestRelock && appScreen === 'playing' && state && state.winner === null) {
        input.requestPointerLock(true);
      }
    },
  });

  canvas.addEventListener('mousedown', () => {
    if (appScreen === 'playing' && chatUI.isTyping()) {
      chatUI.closeInput(true);
    }
  });

  const roomBrowser = new RoomBrowserUI(uiRoot, {
    onRequestRefresh: () => {
      mp.requestRoomList().catch((err: Error) => {
        roomBrowser.setStatus(err.message, true);
      });
    },
    onJoinRoom: (roomCode, playerName) => {
      mainMenu.setPlayerName(playerName);
      mp.joinRoom(roomCode, playerName).catch((err: Error) => {
        roomBrowser.setStatus(err.message, true);
      });
    },
    onCreatePublicRoom: (playerName, mode, roomName) => {
      mainMenu.setPlayerName(playerName);
      mp.createRoom(playerName, mode, roomName || undefined, true).catch((err: Error) => {
        roomBrowser.setStatus(err.message, true);
      });
    },
    onNicknameChange: (playerName) => {
      mainMenu.setPlayerName(playerName);
    },
  });

  const hud = new HudUI(uiRoot, {
    onResume: () => {
      if (appScreen === 'playing' && state && !state.winner) {
        settingsModal.close();
        audio.unlock();
        input.requestPointerLock(true);
      }
    },
    onExitToMenu: () => {
      settingsModal.close();
      exitToMainMenu();
    },
    onStartExitVote: () => {
      mp.startVote();
    },
    onCastVote: (agree) => {
      mp.castVote(agree);
    },
    onOpenSettings: () => {
      settingsModal.open();
    },
    initialSettings: activeSettings,
    onSensitivityChange: (mult) => {
      settingsManager.update({ mouseSensitivity: mult });
    },
  });

  settingsManager.subscribe((next) => {
    activeSettings = next;
    input.setMouseSensitivityMult(next.mouseSensitivity);
    input.setKeyBindings(next.keybinds);
    audio.setMasterVolume(next.masterVolume);
    music.setVolume(next.musicVolume);
    hud.applySettings(next);
  });

  const minimap = new MinimapUI(uiRoot, previewArena);
  minimap.setVisible(false);

  const matchUI = new MatchResultUI(uiRoot, {
    onPlayAgain: () => {
      if (!state || !arenaRenderer) return;
      if (state.config.isOnline) {
        if (state.config.isHost) {
          mp.returnToLobby();
        } else {
          hud.showSystemNotice('等待房主返回房間大廳開新局...');
        }
        return;
      }
      state.resetMatch();
      for (const pack of state.arena.healthPacks) {
        arenaRenderer.setHealthPackAvailable(pack.id, true);
      }
      spectateIndex = 0;
      input.setInitialAim(state.getInitialPlayerYaw(), -0.04);
      audio.unlock();
      input.requestPointerLock();
    },
    onExitToMenu: () => exitToMainMenu(),
  });

  const mainMenu = new MainMenuUI(uiRoot, {
    onOpenLobby: (presetMode: GameMode) => {
      appScreen = 'lobby';
      setMenuBackdropMode(presetMode);
      lobby.show(presetMode);
    },
    onOpenGallery: () => {
      enterGalleryStage();
    },
    onOpenSettings: () => {
      settingsModal.open();
    },
    onOpenRoomBrowser: (playerName: string) => {
      roomBrowser.openModal(playerName);
    },
    onCreateOnlineRoom: (playerName: string) => {
      mp.createRoom(playerName, 'team_deathmatch').catch((err: Error) => {
        mainMenu.setStatus(err.message, true);
      });
    },
    onJoinOnlineRoom: (roomCode: string, playerName: string) => {
      mp.joinRoom(roomCode, playerName).catch((err: Error) => {
        mainMenu.setStatus(err.message, true);
      });
    },
  });

  const heroGallery = new HeroGalleryUI(uiRoot, {
    onSelectHero: (heroId) => {
      showcaseStage.setHero(heroId);
    },
    onPlaySkillDemo: (slot) => {
      audio.unlock();
      return showcaseStage.playSkillDemo(slot, vfx, audio);
    },
    onDragRotate: (dx) => {
      showcaseStage.dragRotate(dx);
    },
    onBack: () => {
      showcaseStage.group.visible = false;
      if (previewRenderer) previewRenderer.group.visible = true;
      appScreen = 'menu';
      mainMenu.show();
    },
    onPickToLobby: (heroId) => {
      showcaseStage.group.visible = false;
      if (previewRenderer) previewRenderer.group.visible = true;
      appScreen = 'lobby';
      lobby.show(undefined, heroId);
    },
  });

  const lobby = new LobbyUI(
    uiRoot,
    () => {
      appScreen = 'menu';
      mainMenu.show();
    },
    (cfg: MatchConfig) => {
      startMatch(cfg);
    },
    {
      onSendAction: (action, extra) => mp.sendLobbyAction(action, extra),
      onStartOnlineMatch: () => mp.startMatch(),
      onLeaveOnlineRoom: () => {
        mp.leaveRoom();
        chatUI.clearMessages();
        chatUI.setMode('hidden');
        appScreen = 'menu';
        mainMenu.show('已離開多人房間。', false);
      },
    }
  );

  input.onLockChange((locked) => {
    if (appScreen !== 'playing' || !state || state.winner !== null || chatUI.isTyping()) {
      hud.setPauseVisible(false);
    } else {
      hud.setPauseVisible(!locked);
    }
  });

  window.addEventListener('resize', () => {
    renderer.resize(window.innerWidth, window.innerHeight);
    fpsCamera.setAspect(window.innerWidth / window.innerHeight);
  });

  // 5. 固定步長主迴圈
  let latestCmd = input.sampleCommand();

  const loop = new GameLoop(
    (fixedDt) => {
      menuClock += fixedDt;
      latestCmd = input.sampleCommand();

      if (appScreen !== 'playing' || !state || !arenaRenderer) {
        music.setTrack('menu');
        vfx.setGroundPreview(false);
        return;
      }

      // 動態背景音樂切換（對戰熱血 / 加時賽點或殘血高潮 / 勝負結算號角！）
      if (state.winner !== null) {
        music.setTrack(state.winner === state.player.team ? 'victory' : 'defeat');
      } else {
        const isOvertime = state.payloadOvertimeRemaining > 0;
        const isElimMatchPoint =
          state.arena.mode === 'elimination' &&
          (state.elimBlueWins >= Math.max(1, state.config.elimRoundGoal - 1) ||
            state.elimRedWins >= Math.max(1, state.config.elimRoundGoal - 1));
        const isTdmFinal30s =
          state.arena.mode === 'team_deathmatch' &&
          state.config.tdmTimeLimitSec - state.matchTime <= 30;
        const isLowHp =
          state.player.alive && state.player.hp / Math.max(1, state.player.maxHp) < 0.3;
        music.setTrack(isOvertime || isElimMatchPoint || isTdmFinal30s || isLowHp ? 'intense' : 'combat');
      }

      state.elapsedTime += fixedDt;
      audio.setListenerPosition(state.player.position);
      state.player.tickDamageIndicators(fixedDt);
      guestHitMarkerTimer = Math.max(0, guestHitMarkerTimer - fixedDt);
      guestCritMarkerTimer = Math.max(0, guestCritMarkerTimer - fixedDt);
      guestKillMarkerTimer = Math.max(0, guestKillMarkerTimer - fixedDt);

      // 個人聽覺回饋：受擊悶響、換彈機械咔嚓、跳躍落地與步伐腳步聲！
      if (state.player.alive) {
        if (state.player.hp < prevLocalHp) {
          audio.playDamageTaken((prevLocalHp - state.player.hp) / Math.max(1, state.player.maxHp));
        }
        const isReloading = state.player.reloadTimer > 0;
        if (!prevLocalReloading && isReloading) {
          audio.playReloadClick(false);
        } else if (prevLocalReloading && !isReloading && state.player.ammo > 0) {
          audio.playReloadClick(true);
        }
        prevLocalReloading = isReloading;

        if (!prevLocalGrounded && state.player.grounded && prevLocalVelY < -2.4) {
          audio.playLandThud(-prevLocalVelY);
          footstepAccum = 0;
        }
        const horizSpeed = Math.hypot(state.player.velocity.x, state.player.velocity.z);
        if (state.player.grounded && horizSpeed > 1.2) {
          footstepAccum += fixedDt * horizSpeed;
          if (footstepAccum >= 2.65) {
            footstepAccum = 0;
            audio.playFootstep(state.player.onHighGround);
          }
        } else {
          footstepAccum = Math.min(footstepAccum, 1.8);
        }
        prevLocalGrounded = state.player.grounded;
        prevLocalVelY = state.player.velocity.y;
      } else {
        prevLocalReloading = false;
        prevLocalGrounded = true;
        prevLocalVelY = 0;
        footstepAccum = 0;
      }
      prevLocalHp = state.player.hp;

      const isOnline = Boolean(state.config.isOnline);
      const isHostOrSolo = !isOnline || Boolean(state.config.isHost);

      if (isOnline) {
        state.player.pingMs = mp.getPingMs();
      }

      // 偵測本地玩家剛剛死亡／復活（不論單機、房主或客端！）：復活時立刻清空殘餘鏡頭震動
      if (wasLocalPlayerAlive && !state.player.alive) {
        wasLocalPlayerAlive = false;
        spectateManualMode = false;
        state.player.cameraShakeTimer = 0;
        state.player.cameraShakeIntensity = 1.0;
        audio.playPlayerDeath();
      } else if (!wasLocalPlayerAlive && state.player.alive) {
        wasLocalPlayerAlive = true;
        spectateManualMode = false;
        state.player.cameraShakeTimer = 0;
        state.player.cameraShakeIntensity = 1.0;
      }

      // 多人模式不停表（即使按下 ESC 看投票，戰場仍即時運作）；單機模式按 ESC 則暫停
      const simRunning = state.winner === null && (isOnline || input.isLocked());
      if (!simRunning) {
        vfx.setGroundPreview(false);
        return;
      }

      const activeLocalCmd =
        input.isLocked() && !chatUI.isTyping()
          ? latestCmd
          : {
              ...createEmptyCommand(),
              aimYaw: latestCmd.aimYaw,
              aimPitch: latestCmd.aimPitch,
            };

      // 死亡滿 1.6 秒後：左鍵或空白鍵可自由切換觀戰己方隊友
      if (!state.player.alive && state.player.deathElapsed >= 1.6 && input.isLocked()) {
        const wantSwitch = latestCmd.primary || latestCmd.jump;
        if (wantSwitch && !prevSpectateSwitchInput) {
          spectateManualMode = true;
          spectateIndex += 1;
        }
        prevSpectateSwitchInput = wantSwitch;
      } else {
        prevSpectateSwitchInput = false;
      }

      // === 分支 A：多人客端（Guest）— 本地 60FPS 移動預測＋震動倒數＋按鍵變化 0ms 立即送出 ===
      if (!isHostOrSolo) {
        state.player.tickLocalVisualTimers(fixedDt);
        if (state.player.alive) {
          state.player.predictGuestMovement(activeLocalCmd, state.collisionWorld, fixedDt);
          state.recordGuestLocalPos(performance.now());
        } else {
          state.player.facingYaw = activeLocalCmd.aimYaw;
          state.player.deathElapsed += fixedDt;
        }
        // 客端開火／揮砍本地即時音效回饋
        if (state.player.recoilAnim > 0.72 && prevGuestRecoil <= 0.72) {
          if (state.player.heroId === 'blaze') audio.playShotgunBlast();
          else if (state.player.heroId === 'volt') audio.playLightningZap();
          else if (state.player.heroId === 'pulse') audio.playSonicPulse();
          else if (state.player.heroId === 'hawkeye' || state.player.heroId === 'titan') audio.playLaserShot(false);
          else audio.playMagicCast();
        }
        if (state.player.swingAnim > 0.72 && prevGuestSwing <= 0.72) {
          audio.playMeleeSwing(state.player.heroId === 'ironwall');
        }
        prevGuestRecoil = state.player.recoilAnim;
        prevGuestSwing = state.player.swingAnim;

        const cmdSig = `${activeLocalCmd.moveForward.toFixed(1)},${activeLocalCmd.moveRight.toFixed(1)},${activeLocalCmd.jump ? 1 : 0},${activeLocalCmd.primary ? 1 : 0},${activeLocalCmd.secondary ? 1 : 0},${activeLocalCmd.skillQ ? 1 : 0},${activeLocalCmd.skillE ? 1 : 0},${activeLocalCmd.reload ? 1 : 0}`;
        const inputChanged = cmdSig !== lastSentGuestCmdSig;
        cmdSendAccum += fixedDt;
        if (inputChanged || cmdSendAccum >= 1 / 30) {
          cmdSendAccum = 0;
          lastSentGuestCmdSig = cmdSig;
          mp.sendClientCmd(activeLocalCmd, fpsCamera.getAimRay());
        }
        return;
      }

      // === 分支 B：單機 或 多人房主（Host Authoritative） ===
      state.matchTime += fixedDt;

      // 5a. 更新全場英雄死亡經過時間與重生倒數（殲滅模式採單命制，回合內不復活！）
      const isSingleLifeMode = state.arena.mode === 'elimination';
      for (const h of state.allHeroes) {
        if (!h.alive) {
          h.deathElapsed += fixedDt;
          if (!isSingleLifeMode) {
            h.respawnTimer -= fixedDt;
            if (h.respawnTimer <= 0) {
              const fountain = state.arena.fountains.find((f) => f.team === h.team)!;
              h.respawnAt(fountain.position);
              if (h.id === state.player.id) {
                input.setInitialAim(state.getInitialPlayerYaw(), -0.04);
                const teamLabel = h.team === 'blue' ? '藍方' : '紅方';
                hud.spawnFloatingTexts([
                  {
                    position: { x: fountain.position.x, y: 2.3, z: fountain.position.z },
                    text: `已在${teamLabel}重生區滿血復活！`,
                    kind: 'heal',
                  },
                ]);
              }
            }
          }
        }
      }

      // 5b. 組裝所有真人玩家（本機＋遠端好友）＋ AI 英雄的統一指令列表
      const heroInputs: HeroStepInput[] = [];

      for (const [pid, hero] of state.humanHeroes) {
        const isLocal = pid === state.player.id;
        let cmdToUse: UnitCommand;
        let rayToUse: AimRay;

        if (isLocal) {
          cmdToUse = activeLocalCmd;
          rayToUse = fpsCamera.getAimRay();
        } else {
          const remote = remoteInputs.get(pid);
          cmdToUse = remote ? remote.cmd : createEmptyCommand();
          rayToUse = remote
            ? remote.aimRay
            : {
                origin: { x: hero.position.x, y: hero.position.y + 1.68, z: hero.position.z },
                direction: { x: -Math.sin(hero.facingYaw), y: 0, z: -Math.cos(hero.facingYaw) },
              };
        }

        if (hero.alive) {
          hero.updateMovementAndTimers(cmdToUse, state.collisionWorld, fixedDt);
        }
        heroInputs.push({
          hero,
          cmd: cmdToUse,
          aimRay: rayToUse,
          isLocalPlayer: isLocal,
        });
      }

      const payloadCtx = state.payloadCart
        ? {
            cartPos: state.payloadCart.position,
            aheadPos: state.payloadCart.getTrackPointAt(
              Math.min(1, state.payloadCart.progress + 0.05)
            ),
            attackerTeam: state.payloadAttackerTeam,
          }
        : undefined;

      for (const ai of state.aiControllers) {
        const decision = ai.computeDecision(
          fixedDt,
          state.arena,
          state.collisionWorld,
          state.lane,
          state.allHeroes,
          state.healthPackTimers,
          payloadCtx
        );
        if (ai.hero.alive) {
          ai.hero.updateMovementAndTimers(decision.command, state.collisionWorld, fixedDt);
        }
        heroInputs.push({
          hero: ai.hero,
          cmd: decision.command,
          aimRay: decision.aimRay,
          isLocalPlayer: false,
        });
      }

      // 5c. 統一結算戰鬥、投射物、能量盾、醫療包、兵線與防禦塔
      const activeArenaRenderer = arenaRenderer;
      const summary = state.combat.update(
        fixedDt,
        state.elapsedTime,
        heroInputs,
        state.player.id,
        state.player.team,
        state.lane,
        state.arena,
        state.collisionWorld,
        vfx,
        audio,
        state.healthPackTimers,
        (packId, available) => {
          activeArenaRenderer.setHealthPackAvailable(packId, available);
        }
      );

      state.playerMinionKills += summary.playerMinionKills;
      state.playerTowerKills += summary.playerTowerKills;
      state.towerTargetingPlayer = summary.towerTargetingPlayer;

      const elimStatus = state.updateEliminationRound(fixedDt, (packId) => {
        activeArenaRenderer.setHealthPackAvailable(packId, true);
      });
      if (elimStatus.roundStarted) {
        input.setInitialAim(state.getInitialPlayerYaw(), -0.04);
        wasLocalPlayerAlive = true;
        spectateManualMode = false;
      }

      const payloadStatus = state.updatePayloadMatch(fixedDt, (packId) => {
        activeArenaRenderer.setHealthPackAvailable(packId, true);
      });
      if (payloadStatus.roundSwapped) {
        input.setInitialAim(state.getInitialPlayerYaw(), -0.04);
        wasLocalPlayerAlive = true;
        spectateManualMode = false;
      }

      const winner =
        summary.winner ??
        state.checkTDMWinCondition() ??
        elimStatus.winner ??
        payloadStatus.winner;
      if (winner) {
        state.winner = winner;
        input.releaseControl();
        hud.setPauseVisible(false);
        matchUI.showResult(winner, getScoreboardData(state));
      }

      const newFeedback = state.combat.consumeNetFeedback();
      if (isOnline && newFeedback.length > 0) {
        hostPendingFeedback.push(...newFeedback);
      }

      // 5d. 多人房主 20Hz 廣播權威世界快照（含所有彈道 VFX、飛行投射物、命中回饋與擊殺播報！）
      if (isOnline) {
        snapshotSendAccum += fixedDt;
        if (snapshotSendAccum >= 1 / 20 || winner) {
          snapshotSendAccum = 0;
          const vfxBatch = vfx.consumeRecordedEvents();
          const snap = state.buildNetworkSnapshot(
            hostPendingKillEvents,
            vfxBatch,
            hostPendingFeedback
          );
          hostPendingKillEvents = [];
          hostPendingFeedback = [];
          mp.sendWorldSnapshot(snap);
        }
      }
    },
    (frameDt, fps) => {
      // 英雄圖鑑 3D 展示台
      if (appScreen === 'gallery') {
        showcaseStage.update(frameDt, fpsCamera.camera);
        vfx.update(frameDt);
        renderer.render(sceneManager.scene, fpsCamera.camera);
        return;
      }

      // 主介面／自訂大廳：即時空拍 3D 競技場背景
      if (appScreen !== 'playing' || !state || !arenaRenderer) {
        previewRenderer?.update(menuClock);
        fpsCamera.updateMenuOrbit(menuClock, previewArena);
        renderer.render(sceneManager.scene, fpsCamera.camera);
        return;
      }

      // 多人客端平滑位置插值
      if (state.config.isOnline && !state.config.isHost) {
        state.interpolateGuestVisuals(frameDt);
      }

      // 更新所有英雄 3D 外觀與影刃 8 秒全息分身（傳入玩家陣營：敵方隱身刺客 100% 完全隱形！）
      for (const h of state.allHeroes) {
        h.syncVisual(frameDt, state.player.team);
      }
      state.syncShadowCloneVisuals(state.elapsedTime);
      state.payloadCart?.syncVisual(state.elapsedTime, state.payloadAttackerTeam);
      arenaRenderer.update(state.elapsedTime);
      vfx.update(frameDt);

      // 存活時第一人稱鏡頭＋武器層；陣亡期間自動切換為防穿牆「觀戰隊友」第三人稱鏡頭！
      if (state.player.alive) {
        const sniperZoom = state.player.isAimingAds ? 1 : 0;
        const sprintBoost =
          state.player.stealthTimer > 0 ||
          state.player.speedBuffTimer > 0 ||
          state.player.shadowDashTimer > 0 ||
          state.player.voltOrbTimer > 0 ||
          state.player.frostfangGrappleTimer > 0 ||
          state.player.frostfangUltTimer > 0 ||
          state.player.blazeUltTimer > 0 ||
          state.player.ultActiveAuraTimer > 0;

        // 每幀直接讀取即時滑鼠角度（徹底消除 60Hz 邏輯採樣帶來的轉向延遲與高刷微卡頓！）
        const liveAim = input.getLiveAim();
        fpsCamera.update(
          state.player.position,
          liveAim.yaw,
          liveAim.pitch,
          frameDt,
          sniperZoom,
          sprintBoost,
          state.player.getViewmodelState(),
          state.player.cameraShakeTimer,
          state.player.cameraShakeIntensity,
          activeSettings.screenShakeEnabled
        );
        state.syncHealBeamVisuals(state.elapsedTime, state.player.id, fpsCamera.camera);

        renderer.render(
          sceneManager.scene,
          fpsCamera.camera,
          fpsCamera.viewmodel.scene,
          fpsCamera.viewmodel.camera
        );

        matchUI.setDeathState({
          alive: true,
          deathElapsed: 0,
          remainingSec: 0,
          playerTeam: state.player.team,
          killerName: null,
          spectateMode: 'overview',
          spectateName: null,
          canSwitch: false,
        });
      } else {
        // 尋找擊殺你的英雄名稱與實體
        const killerHero = state.player.lastKilledById
          ? state.allHeroes.find((h) => h.id === state!.player.lastKilledById) ?? null
          : null;
        const killerLabel = killerHero
          ? killerHero.label
          : state.player.lastKilledById?.startsWith('tower')
            ? '敵方防禦塔'
            : state.player.lastKilledById?.startsWith('minion')
              ? '敵方小兵'
              : null;

        const aliveTeammates = state.allHeroes.filter(
          (h) => h.alive && h.team === state!.player.team && h.id !== state!.player.id
        );

        const isSingleLife = state.arena.mode === 'elimination';

        // 死亡前 1.6 秒：先拉遠鏡頭呈現「你已陣亡」衝擊畫面，讓玩家明確感知自己死亡！
        if (state.player.deathElapsed < 1.6) {
          fpsCamera.updateDeathPullback(
            state.player.position,
            state.player.facingYaw,
            state.player.deathElapsed,
            state.collisionWorld,
            frameDt
          );
          renderer.render(sceneManager.scene, fpsCamera.camera);
          matchUI.setDeathState({
            alive: false,
            deathElapsed: state.player.deathElapsed,
            remainingSec: state.player.respawnTimer,
            playerTeam: state.player.team,
            killerName: killerLabel,
            spectateMode: 'death_pause',
            spectateName: null,
            canSwitch: false,
            isSingleLife,
          });
        } else if (!isSingleLife && !spectateManualMode && killerHero && killerHero.alive) {
          // 1.6 秒後：自動切換鎖定「殺死你的那個對手（Killer Cam）」視角！
          fpsCamera.updateSpectate(
            killerHero.position,
            killerHero.facingYaw,
            state.collisionWorld,
            frameDt
          );
          renderer.render(sceneManager.scene, fpsCamera.camera);
          matchUI.setDeathState({
            alive: false,
            deathElapsed: state.player.deathElapsed,
            remainingSec: state.player.respawnTimer,
            playerTeam: state.player.team,
            killerName: killerLabel,
            spectateMode: 'killer',
            spectateName: killerHero.label,
            canSwitch: aliveTeammates.length > 0,
            isSingleLife,
          });
        } else if (aliveTeammates.length > 0) {
          const spectateTarget = aliveTeammates[spectateIndex % aliveTeammates.length];
          fpsCamera.updateSpectate(
            spectateTarget.position,
            spectateTarget.facingYaw,
            state.collisionWorld,
            frameDt
          );
          renderer.render(sceneManager.scene, fpsCamera.camera);
          matchUI.setDeathState({
            alive: false,
            deathElapsed: state.player.deathElapsed,
            remainingSec: state.player.respawnTimer,
            playerTeam: state.player.team,
            killerName: killerLabel,
            spectateMode: 'teammate',
            spectateName: spectateTarget.label,
            canSwitch: aliveTeammates.length > 1,
            isSingleLife,
          });
        } else {
          fpsCamera.updateMenuOrbit(menuClock, state.arena);
          renderer.render(sceneManager.scene, fpsCamera.camera);
          matchUI.setDeathState({
            alive: false,
            deathElapsed: state.player.deathElapsed,
            remainingSec: state.player.respawnTimer,
            playerTeam: state.player.team,
            killerName: killerLabel,
            spectateMode: 'overview',
            spectateName: null,
            canSwitch: false,
            isSingleLife,
          });
        }
      }

      const newTexts = state.combat.consumeFloatingTexts();
      if (newTexts.length > 0) {
        hud.spawnFloatingTexts(newTexts);
      }
      const localHits = state.combat.consumeLocalDamageHits();
      for (const hit of localHits) {
        hud.recordPlayerDamage(hit.amount, hit.isCrit);
      }
      const killEvents = state.combat.consumeKillEvents();
      if (killEvents.length > 0) {
        hud.pushKillEvents(killEvents, state.player.id);
        if (state.config.isOnline && state.config.isHost) {
          hostPendingKillEvents.push(...killEvents);
        }
      }

      // 即時刷新多人投票倒數
      const room = mp.getRoom();
      if (room?.vote) {
        hud.updateVoteBanner(room.vote, mp.getSelfId());
      }

      const playerTeam = state.player.team;
      const worldTargets: CombatTarget[] = [
        ...state.allHeroes.filter(
          (h) => h.id !== state!.player.id && !(h.team !== playerTeam && h.stealthTimer > 0)
        ),
        ...state.lane.minions,
        ...state.lane.towers,
        ...state.lane.getAllCoreTargets(),
        ...state.combat.walls,
        ...state.guestWalls,
      ];

      hud.update(
        frameDt,
        state.player.getHudSnapshot(),
        worldTargets,
        {
          mode: state.arena.mode,
          matchTime: state.matchTime,
          waveTimer: state.lane.waveTimer,
          minionTier: state.lane.minionTier,
          blueKills: state.getTeamKills('blue'),
          redKills: state.getTeamKills('red'),
          tdmKillGoal: state.config.tdmKillGoal,
          tdmTimeLimitSec: state.config.tdmTimeLimitSec,
          elimBlueWins: state.elimBlueWins,
          elimRedWins: state.elimRedWins,
          elimRound: state.elimRound,
          elimRoundGoal: state.config.elimRoundGoal,
          elimRoundTime: state.elimRoundTime,
          elimRoundTimeLimit: state.elimRoundTimeLimit,
          blueAlive: state.getTeamAliveCount('blue'),
          blueTotal: state.getTeamTotalCount('blue'),
          redAlive: state.getTeamAliveCount('red'),
          redTotal: state.getTeamTotalCount('red'),
          elimBannerText: state.elimBannerText,
          elimBannerTimer: state.elimBannerTimer,
          payloadRound: state.payloadRound,
          payloadAttackerTeam: state.payloadAttackerTeam,
          payloadProgress: state.payloadCart?.progress ?? 0,
          payloadStatus: state.payloadCart?.status ?? 'idle',
          payloadAttackersNear: state.payloadCart?.attackersNear ?? 0,
          payloadCheckpointRatio: state.payloadCart?.checkpointRatio ?? 0.48,
          payloadCheckpointReached: state.payloadCart?.checkpointReached ?? false,
          payloadTimeRemaining: state.payloadTimeRemaining,
          payloadOvertimeRemaining: state.payloadOvertimeRemaining,
          payloadRound1Progress: state.payloadRound1Progress,
          payloadBannerText: state.payloadBannerText,
          payloadBannerTimer: state.payloadBannerTimer,
          blueTowers: state.lane.getRemainingTowerCount('blue'),
          redTowers: state.lane.getRemainingTowerCount('red'),
          blueCoreHp: state.lane.cores.blue?.hp ?? 0,
          blueCoreMaxHp: state.lane.cores.blue?.maxHp ?? 1,
          redCoreHp: state.lane.cores.red?.hp ?? 0,
          redCoreMaxHp: state.lane.cores.red?.maxHp ?? 1,
          playerMinionKills: state.playerMinionKills,
          playerTowerKills: state.playerTowerKills,
          towerTargetingPlayer: state.towerTargetingPlayer,
        },
        fpsCamera.camera,
        state.collisionWorld,
        {
          position: state.player.position,
          alive: state.player.alive,
          grounded: state.player.grounded,
          onHighGround: state.player.onHighGround,
          fps,
          pingMs: state.config.isOnline ? mp.getPingMs() : null,
          locked: input.isLocked(),
          fallbackMode: input.isFallbackMode(),
          hitMarkerActive: state.combat.hitMarkerTimer > 0 || guestHitMarkerTimer > 0,
          critMarkerActive: state.combat.critMarkerTimer > 0 || guestCritMarkerTimer > 0,
          killMarkerActive: state.combat.killMarkerTimer > 0 || guestKillMarkerTimer > 0,
        }
      );

      if (minimapOpen) {
        minimap.update(
          state.player.position,
          state.player.facingYaw,
          state.player.team,
          state.lane.towers,
          state.lane.minions,
          state.allHeroes,
          state.player.id,
          state.collisionWorld,
          state.getAvailableHealthPackIds(),
          state.payloadCart?.position ?? null
        );
      }

      matchUI.updateScoreboard(
        input.isLocked() && input.isTabHeld(),
        getScoreboardData(state)
      );
    }
  );

  loop.start();
}

bootstrap();
