const express = require('express');
const app = express();
const http = require('http');
const server = http.createServer(app);
const { Server } = require("socket.io");

// 20人同時接続・高速応答のために設定を最適化
const io = new Server(server, {
    cors: { origin: "*" },
    pingInterval: 2000, // 接続確認頻度を上げて切断を即座に検知
    pingTimeout: 5000
});

app.use(express.static('public'));

const rooms = {};

// 状態データの軽量化（ネットワーク負荷軽減）
function getPublicState(room) {
    return {
        hostName: room.hostName,
        maxPlayers: room.maxPlayers,
        participants: room.participants, // [{id, name}, ...]
        buzzers: room.buzzers,           // [{id, name, timestamp}, ...]
        buzzerOpen: room.buzzerOpen,
        firstTimestamp: room.firstTimestamp
    };
}

function broadcastState(code) {
    if (rooms[code]) {
        // 全員に軽量な状態オブジェクトのみを送信
        io.to(code).emit('state_update', getPublicState(rooms[code]));
    }
}

io.on('connection', (socket) => {
    // --- ホスト: ルーム作成 ---
    socket.on('create_room', ({ hostName, maxPlayers }) => {
        let roomCode;
        do {
            roomCode = Math.floor(10000 + Math.random() * 90000).toString();
        } while (rooms[roomCode]);

        // 最大人数を20人に拡張
        const limit = Math.min(Math.max(parseInt(maxPlayers) || 10, 2), 20);

        rooms[roomCode] = {
            code: roomCode,
            hostId: socket.id,
            hostName: hostName || '司会者',
            maxPlayers: limit,
            participants: [],
            buzzers: [],
            buzzerOpen: false,
            firstTimestamp: 0
        };

        socket.join(roomCode);
        socket.emit('room_created', { 
            roomCode, 
            state: getPublicState(rooms[roomCode]) 
        });
    });

    // --- 回答者: ルーム検索 ---
    socket.on('check_room', (code) => {
        const room = rooms[code];
        if (room) {
            socket.emit('room_found', {
                found: true,
                code: room.code,
                hostName: room.hostName,
                currentCount: room.participants.length,
                maxPlayers: room.maxPlayers
            });
        } else {
            socket.emit('room_found', { found: false });
        }
    });

    // --- 回答者: 入室 ---
    socket.on('join_room', ({ code, name }) => {
        const room = rooms[code];
        if (!room) return socket.emit('error', '部屋が存在しません');
        if (room.participants.length >= room.maxPlayers) return socket.emit('error', '満員です');

        // 二重入室防止
        if (!room.participants.find(p => p.id === socket.id)) {
            room.participants.push({ id: socket.id, name: name });
        }

        socket.join(code);
        socket.emit('joined', { state: getPublicState(room) });
        broadcastState(code);
    });

    // --- 回答者: 早押し (Buzz) ---
    socket.on('buzz', ({ code }) => {
        const room = rooms[code];
        if (!room || !room.buzzerOpen) return;

        // 既に回答済みなら無視
        if (room.buzzers.find(b => b.id === socket.id)) return;

        const user = room.participants.find(p => p.id === socket.id);
        if (!user) return;

        const now = Date.now();
        if (room.buzzers.length === 0) {
            room.firstTimestamp = now;
        }

        room.buzzers.push({
            id: user.id,
            name: user.name,
            timestamp: now
        });

        // 状態更新と効果音再生指示
        broadcastState(code);
        io.to(code).emit('play_sfx', 'buzz');
    });

    // --- ホスト: 操作 ---
    socket.on('host_action', ({ code, action, payload }) => {
        const room = rooms[code];
        if (!room || room.hostId !== socket.id) return;

        switch (action) {
            case 'toggle_buzzer':
                room.buzzerOpen = payload.open;
                break;
            case 'reset_buzzers':
                room.buzzers = [];
                room.buzzerOpen = false;
                room.firstTimestamp = 0;
                break;
            case 'play_sfx':
                // ホストが指示したSEを全員にならす
                io.to(code).emit('play_sfx', payload.type);

                // 不正解なら回答権削除
                if (payload.type === 'wrong' && room.buzzers.length > 0) {
                    room.buzzers.shift();
                }
                // 判定結果を表示
                io.to(code).emit('judge_result', {
                    targetId: payload.targetId,
                    type: payload.type // 'correct' or 'wrong'
                });
                break;
        }
        broadcastState(code);
    });

    // --- 切断 ---
    socket.on('disconnect', () => {
        for (const code in rooms) {
            const room = rooms[code];
            if (room.hostId === socket.id) {
                // ホスト切断 -> 全員解散
                io.to(code).emit('host_left');
                delete rooms[code];
            } else {
                // 参加者切断
                const idx = room.participants.findIndex(p => p.id === socket.id);
                if (idx !== -1) {
                    room.participants.splice(idx, 1);
                    room.buzzers = room.buzzers.filter(b => b.id !== socket.id);
                    broadcastState(code);
                }
            }
        }
    });
});

server.listen(3000, () => {
    console.log('Server running on port 3000');
});