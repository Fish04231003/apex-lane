import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8787);
const MAX_ROOMS = 40;
const MAX_CONN_PER_IP = 12;
const MAX_MSG_BYTES = 128 * 1024;
const MAX_MSGS_PER_SEC = 90;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const HERO_ORDER = [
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

/** @type {Map<string, any>} */
const rooms = new Map();
const ipConnCounts = new Map();
let nextClientId = 1;
let nextChatMsgId = 1;

function serveStaticFile(res, filePath, isHashedAsset) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(reqUrl.pathname);

  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        uptimeSec: Math.round(process.uptime()),
      })
    );
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  if (!fs.existsSync(INDEX_HTML_PATH)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('[APEX LANE] WebSocket server is running. Run "npm run build" to serve the web client on this port.');
    return;
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolvedPath = path.resolve(DIST_DIR, relativePath);

  if (
    resolvedPath.startsWith(DIST_DIR) &&
    fs.existsSync(resolvedPath) &&
    fs.statSync(resolvedPath).isFile()
  ) {
    serveStaticFile(res, resolvedPath, pathname.startsWith('/assets/'));
    return;
  }

  // SPA fallback: return index.html for unknown non-file routes
  if (!path.extname(pathname)) {
    serveStaticFile(res, INDEX_HTML_PATH, false);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MSG_BYTES });

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`[APEX LANE] Port ${PORT} is already running in background. Ready to play!`);
    process.exit(0);
  }
  console.error('[APEX LANE] Server error:', err);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[APEX LANE] Server listening on http://0.0.0.0:${PORT} (WebSocket on /ws)`);
});

function sanitizeText(raw, maxLen) {
  return String(raw || '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function broadcastChatSystem(room, text) {
  const payload = {
    type: 'chat_message',
    message: {
      id: `sys-${nextChatMsgId++}`,
      senderId: 'system',
      senderName: '系統',
      senderTeam: null,
      channel: 'system',
      text,
      timestamp: Date.now(),
    },
  };
  broadcastToRoom(room, payload);
}

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 30; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function createInitialSlots(hostId, hostName) {
  const slots = [];
  for (let i = 0; i < 5; i++) {
    slots.push({
      slotIndex: i,
      team: 'blue',
      kind: i === 0 ? 'player' : 'ai',
      heroId: HERO_ORDER[i],
      playerId: i === 0 ? hostId : null,
      playerName: i === 0 ? hostName : null,
    });
  }
  for (let i = 0; i < 5; i++) {
    slots.push({
      slotIndex: i,
      team: 'red',
      kind: 'ai',
      heroId: HERO_ORDER[5 + i],
      playerId: null,
      playerName: null,
    });
  }
  return slots;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoom(room) {
  const hostClient = room.clients.get(room.hostId);
  return {
    code: room.code,
    name: room.name || `${hostClient?.name || '房主'} 的房間`,
    isPublic: room.isPublic !== false,
    hostId: room.hostId,
    hostName: hostClient?.name || '房主',
    phase: room.phase,
    mode: room.mode,
    tdmKillGoal: room.tdmKillGoal,
    tdmTimeLimitSec: room.tdmTimeLimitSec,
    elimRoundGoal: room.elimRoundGoal ?? 3,
    slots: room.slots,
    vote: room.vote
      ? {
          initiatorId: room.vote.initiatorId,
          initiatorName: room.vote.initiatorName,
          yesIds: [...room.vote.yesIds],
          noIds: [...room.vote.noIds],
          totalHumans: room.clients.size,
          neededYes: Math.max(1, Math.ceil(room.clients.size * 0.6)),
          expiresAt: room.vote.expiresAt,
        }
      : null,
  };
}

function getPublicRoomSummaries() {
  const list = [];
  for (const room of rooms.values()) {
    if (!room.isPublic) continue;
    const hostClient = room.clients.get(room.hostId);
    list.push({
      code: room.code,
      name: room.name || `${hostClient?.name || '房主'} 的房間`,
      hostName: hostClient?.name || '房主',
      mode: room.mode,
      phase: room.phase,
      humanCount: room.clients.size,
      maxPlayers: 10,
      createdAt: room.createdAt || 0,
    });
  }
  list.sort((a, b) => {
    if (a.phase !== b.phase) return a.phase === 'lobby' ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
  return list;
}

function broadcastRoomState(room) {
  const msg = { type: 'room_state', room: serializeRoom(room) };
  for (const client of room.clients.values()) {
    sendJson(client.ws, msg);
  }
}

function broadcastToRoom(room, payload, excludeId = null) {
  for (const [cid, client] of room.clients) {
    if (cid === excludeId) continue;
    sendJson(client.ws, payload);
  }
}

function clearRoomVote(room) {
  if (room.vote?.timer) {
    clearTimeout(room.vote.timer);
  }
  room.vote = null;
}

function evaluateVote(room) {
  if (!room.vote) return;
  const total = room.clients.size;
  const needed = Math.max(1, Math.ceil(total * 0.6));
  const yesCount = room.vote.yesIds.size;
  const noCount = room.vote.noIds.size;

  if (yesCount >= needed) {
    clearRoomVote(room);
    room.phase = 'lobby';
    broadcastToRoom(room, {
      type: 'vote_resolved',
      passed: true,
      message: '投票通過！已結束本場對局並返回多人房間大廳。',
    });
    broadcastRoomState(room);
  } else if (total - noCount < needed) {
    clearRoomVote(room);
    broadcastToRoom(room, {
      type: 'vote_resolved',
      passed: false,
      message: '結束對局投票未通過，繼續戰鬥！',
    });
    broadcastRoomState(room);
  } else {
    broadcastRoomState(room);
  }
}

function removeClientFromRoom(client) {
  const code = client.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  client.roomCode = null;
  if (!room) return;

  room.clients.delete(client.id);

  // 若房主離開：關閉房間並通知其餘成員
  if (room.hostId === client.id) {
    clearRoomVote(room);
    broadcastToRoom(room, {
      type: 'room_closed',
      reason: '房主已關閉房間。',
    });
    for (const c of room.clients.values()) {
      c.roomCode = null;
    }
    rooms.delete(code);
    return;
  }

  // 若一般成員離開：釋放其槽位交由 AI 接管，並通知房主
  const slot = room.slots.find((s) => s.playerId === client.id);
  if (slot) {
    slot.kind = 'ai';
    slot.playerId = null;
    slot.playerName = null;
  }
  if (room.vote) {
    room.vote.yesIds.delete(client.id);
    room.vote.noIds.delete(client.id);
    evaluateVote(room);
  }
  const hostClient = room.clients.get(room.hostId);
  if (hostClient) {
    sendJson(hostClient.ws, {
      type: 'player_left',
      playerId: client.id,
      playerName: client.name,
    });
  }
  broadcastChatSystem(room, `${client.name} 離開了房間`);
  broadcastRoomState(room);
}

wss.on('connection', (ws, req) => {
  const clientIp =
    String(req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
  const prevIpCount = ipConnCounts.get(clientIp) || 0;
  if (prevIpCount >= MAX_CONN_PER_IP) {
    sendJson(ws, { type: 'error', message: '連線數量過多，請稍後再試。' });
    ws.close(1008, 'Too many connections');
    return;
  }
  ipConnCounts.set(clientIp, prevIpCount + 1);

  const client = {
    id: `p-${nextClientId++}`,
    name: `玩家${nextClientId - 1}`,
    ws,
    ip: clientIp,
    roomCode: null,
    msgWindowStart: Date.now(),
    msgWindowCount: 0,
    lastChatAt: 0,
  };

  sendJson(ws, { type: 'welcome', clientId: client.id });

  ws.on('message', (raw) => {
    const now = Date.now();
    if (now - client.msgWindowStart >= 1000) {
      client.msgWindowStart = now;
      client.msgWindowCount = 0;
    }
    client.msgWindowCount += 1;
    if (client.msgWindowCount > MAX_MSGS_PER_SEC) {
      return;
    }

    let msg;
    try {
      const str = String(raw);
      if (str.length > MAX_MSG_BYTES) return;
      msg = JSON.parse(str);
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong', t: msg.t });
      return;
    }

    if (msg.type === 'list_rooms') {
      sendJson(ws, { type: 'room_list', rooms: getPublicRoomSummaries() });
      return;
    }

    if (msg.type === 'create_room') {
      removeClientFromRoom(client);
      if (rooms.size >= MAX_ROOMS) {
        sendJson(ws, { type: 'error', message: '目前伺服器房間已滿，請稍後再試或加入現有房間。' });
        return;
      }
      client.name = sanitizeText(msg.playerName, 14) || '房主';
      const customRoomName = sanitizeText(msg.roomName, 20);
      const code = makeRoomCode();
      const room = {
        code,
        name: customRoomName || `${client.name} 的對戰房`,
        isPublic: msg.isPublic !== false,
        createdAt: Date.now(),
        hostId: client.id,
        phase: 'lobby',
        mode:
          msg.mode === 'team_deathmatch' ||
          msg.mode === 'elimination' ||
          msg.mode === 'payload_escort'
            ? msg.mode
            : 'push_3lane',
        tdmKillGoal: 25,
        tdmTimeLimitSec: 300,
        elimRoundGoal: 3,
        slots: createInitialSlots(client.id, client.name),
        clients: new Map([[client.id, client]]),
        vote: null,
      };
      rooms.set(code, room);
      client.roomCode = code;
      sendJson(ws, { type: 'room_joined', room: serializeRoom(room), selfId: client.id });
      broadcastChatSystem(
        room,
        `已建立${room.isPublic ? '公開' : '私密'}房間「${room.name}」（房號 ${code}）`
      );
      return;
    }

    if (msg.type === 'join_room') {
      removeClientFromRoom(client);
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'error', message: `找不到房號「${code}」，請確認房號是否正確！` });
        return;
      }
      if (room.phase !== 'lobby') {
        sendJson(ws, { type: 'error', message: '該房間對局已開始，請等該局結束後再加入。' });
        return;
      }

      client.name = sanitizeText(msg.playerName, 14) || `隊友${room.clients.size + 1}`;

      // 優先分配到人數較少的那一隊，且可覆蓋 AI 或空位
      const blueHumans = room.slots.filter((s) => s.team === 'blue' && s.kind === 'player').length;
      const redHumans = room.slots.filter((s) => s.team === 'red' && s.kind === 'player').length;
      const prefTeam = redHumans < blueHumans ? 'red' : 'blue';
      const targetSlot =
        room.slots.find((s) => s.team === prefTeam && s.kind !== 'player') ||
        room.slots.find((s) => s.kind !== 'player');

      if (!targetSlot) {
        sendJson(ws, { type: 'error', message: '房間已滿（10 / 10 人）！' });
        return;
      }

      targetSlot.kind = 'player';
      targetSlot.playerId = client.id;
      targetSlot.playerName = client.name;
      room.clients.set(client.id, client);
      client.roomCode = code;

      sendJson(ws, { type: 'room_joined', room: serializeRoom(room), selfId: client.id });
      broadcastRoomState(room);
      broadcastChatSystem(room, `${client.name} 加入了房間`);
      return;
    }

    if (msg.type === 'leave_room') {
      removeClientFromRoom(client);
      return;
    }

    const room = client.roomCode ? rooms.get(client.roomCode) : null;
    if (!room) return;

    // 大廳操作
    if (msg.type === 'lobby_action' && room.phase === 'lobby') {
      const isHost = room.hostId === client.id;
      const action = msg.action;

      if (action === 'pick_hero' && HERO_ORDER.includes(msg.heroId)) {
        const mySlot = room.slots.find((s) => s.playerId === client.id);
        if (mySlot) mySlot.heroId = msg.heroId;
      } else if (action === 'switch_team' && (msg.team === 'blue' || msg.team === 'red')) {
        const mySlot = room.slots.find((s) => s.playerId === client.id);
        if (mySlot && mySlot.team !== msg.team) {
          const swapTarget = room.slots.find((s) => s.team === msg.team && s.kind !== 'player');
          if (swapTarget) {
            const myHero = mySlot.heroId;
            mySlot.kind = 'ai';
            mySlot.playerId = null;
            mySlot.playerName = null;
            swapTarget.kind = 'player';
            swapTarget.playerId = client.id;
            swapTarget.playerName = client.name;
            swapTarget.heroId = myHero;
          }
        }
      } else if (isHost) {
        if (
          action === 'set_mode' &&
          (msg.mode === 'push_3lane' ||
            msg.mode === 'team_deathmatch' ||
            msg.mode === 'elimination' ||
            msg.mode === 'payload_escort')
        ) {
          room.mode = msg.mode;
        } else if (action === 'set_elim_goal' && [1, 3, 5].includes(Number(msg.goal))) {
          room.elimRoundGoal = Number(msg.goal);
        } else if (action === 'set_goal' && [15, 25, 40].includes(Number(msg.goal))) {
          room.tdmKillGoal = Number(msg.goal);
        } else if (action === 'set_time' && [180, 300, 480].includes(Number(msg.time))) {
          room.tdmTimeLimitSec = Number(msg.time);
        } else if (action === 'set_preset' && [1, 3, 5].includes(Number(msg.perTeam))) {
          const perTeam = Number(msg.perTeam);
          for (const team of ['blue', 'red']) {
            const teamSlots = room.slots.filter((s) => s.team === team);
            let activeCount = teamSlots.filter((s) => s.kind === 'player').length;
            for (const s of teamSlots) {
              if (s.kind === 'player') continue;
              if (activeCount < perTeam) {
                s.kind = 'ai';
                activeCount += 1;
              } else {
                s.kind = 'empty';
              }
            }
          }
        } else if (action === 'toggle_slot') {
          const slot = room.slots.find(
            (s) => s.team === msg.team && s.slotIndex === Number(msg.slotIndex)
          );
          if (slot && slot.kind !== 'player') {
            slot.kind = slot.kind === 'ai' ? 'empty' : 'ai';
          }
        } else if (action === 'set_slot_hero' && HERO_ORDER.includes(msg.heroId)) {
          const slot = room.slots.find(
            (s) => s.team === msg.team && s.slotIndex === Number(msg.slotIndex)
          );
          if (slot && slot.kind === 'ai') {
            slot.heroId = msg.heroId;
          }
        } else if (action === 'set_public') {
          room.isPublic = Boolean(msg.isPublic);
          broadcastChatSystem(
            room,
            room.isPublic ? '房主已將房間設為「公開」（房間大廳可見）' : '房主已將房間設為「私密」（僅憑房號加入）'
          );
        } else if (action === 'set_room_name') {
          const nextName = sanitizeText(msg.name, 20);
          if (nextName) {
            room.name = nextName;
          }
        } else if (action === 'cycle_slot_hero') {
          const slot = room.slots.find(
            (s) => s.team === msg.team && s.slotIndex === Number(msg.slotIndex)
          );
          if (slot && slot.kind === 'ai') {
            const cur = HERO_ORDER.indexOf(slot.heroId);
            slot.heroId = HERO_ORDER[(cur + 1) % HERO_ORDER.length];
          }
        }
      }
      broadcastRoomState(room);
      return;
    }

    // 大廳與對戰內即時聊天（全頻 / 隊頻）
    if (msg.type === 'chat_send') {
      if (now - client.lastChatAt < 400) {
        return;
      }
      const text = sanitizeText(msg.text, 120);
      if (!text) return;
      client.lastChatAt = now;

      const senderSlot = room.slots.find((s) => s.playerId === client.id);
      const senderTeam = senderSlot?.team === 'red' ? 'red' : 'blue';
      const channel = msg.channel === 'team' ? 'team' : 'all';

      const payload = {
        type: 'chat_message',
        message: {
          id: `c-${nextChatMsgId++}`,
          senderId: client.id,
          senderName: client.name,
          senderTeam,
          channel,
          text,
          timestamp: Date.now(),
        },
      };

      if (channel === 'team') {
        const teamPlayerIds = new Set(
          room.slots
            .filter((s) => s.team === senderTeam && s.kind === 'player' && s.playerId)
            .map((s) => s.playerId)
        );
        for (const [cid, c] of room.clients) {
          if (teamPlayerIds.has(cid)) {
            sendJson(c.ws, payload);
          }
        }
      } else {
        broadcastToRoom(room, payload);
      }
      return;
    }

    // 房主啟動對局
    if (msg.type === 'start_match' && room.hostId === client.id && room.phase === 'lobby') {
      clearRoomVote(room);
      room.phase = 'playing';
      broadcastToRoom(room, {
        type: 'match_started',
        room: serializeRoom(room),
      });
      return;
    }

    // 房主宣布回大廳（例如結算後）
    if (msg.type === 'return_to_lobby' && room.hostId === client.id) {
      clearRoomVote(room);
      room.phase = 'lobby';
      broadcastToRoom(room, { type: 'returned_to_lobby', room: serializeRoom(room) });
      return;
    }

    // 成員將操作指令與自身即時 Ping 轉送給房主（30Hz）
    if (msg.type === 'client_cmd' && room.phase === 'playing') {
      const hostClient = room.clients.get(room.hostId);
      if (hostClient && client.id !== room.hostId) {
        sendJson(hostClient.ws, {
          type: 'remote_cmd',
          playerId: client.id,
          cmd: msg.cmd,
          aimRay: msg.aimRay,
          pingMs: typeof msg.pingMs === 'number' ? msg.pingMs : null,
        });
      }
      return;
    }

    // 房主將權威世界快照廣播給所有連線隊友／對手（20Hz）
    if (msg.type === 'world_snapshot' && room.hostId === client.id && room.phase === 'playing') {
      broadcastToRoom(
        room,
        {
          type: 'world_snapshot',
          snapshot: msg.snapshot,
        },
        room.hostId
      );
      return;
    }

    // 多人對局「發起結束／投降投票」
    if (msg.type === 'vote_start' && room.phase === 'playing') {
      if (room.vote) return;
      const expiresAt = Date.now() + 20000;
      const timer = setTimeout(() => {
        if (!room.vote) return;
        clearRoomVote(room);
        broadcastToRoom(room, {
          type: 'vote_resolved',
          passed: false,
          message: '結束對局投票逾時未通過，繼續對局。',
        });
        broadcastRoomState(room);
      }, 20000);

      room.vote = {
        initiatorId: client.id,
        initiatorName: client.name,
        yesIds: new Set([client.id]),
        noIds: new Set(),
        expiresAt,
        timer,
      };
      evaluateVote(room);
      return;
    }

    if (msg.type === 'vote_cast' && room.phase === 'playing' && room.vote) {
      if (msg.agree) {
        room.vote.noIds.delete(client.id);
        room.vote.yesIds.add(client.id);
      } else {
        room.vote.yesIds.delete(client.id);
        room.vote.noIds.add(client.id);
      }
      evaluateVote(room);
    }
  });

  ws.on('close', () => {
    const cur = ipConnCounts.get(client.ip) || 1;
    if (cur <= 1) ipConnCounts.delete(client.ip);
    else ipConnCounts.set(client.ip, cur - 1);
    removeClientFromRoom(client);
  });
});

// listening message handled by wss.on('listening') above
