const express = require('express');
const app = express();
const http = require('http');
const server = http.createServer(app);
const { Server } = require("socket.io");

const io = new Server(server, {
    maxHttpBufferSize: 1e8, // 100MB
    cors: { origin: "*" },
    pingTimeout: 60000,
    pingInterval: 25000
});

app.use(express.static('public'));

const rooms = {};

io.on('connection', (socket) => {
    // --- Create Room ---
    socket.on('create_room', ({ hostName, maxPlayers }) => {
        let roomCode;
        do {
            roomCode = Math.floor(10000 + Math.random() * 90000).toString();
        } while (rooms[roomCode]);

        // Max 10 players restriction for performance
        const limit = Math.min(Math.max(parseInt(maxPlayers) || 10, 2), 10);

        rooms[roomCode] = {
            code: roomCode,
            hostId: socket.id,
            hostName: hostName || 'Host',
            maxPlayers: limit,
            participants: [],
            buzzers: [],
            audioData: null,
            isPlaying: false,
            buzzerOpen: false,
            autoPause: true,
            firstTimestamp: 0
        };

        socket.join(roomCode);
        socket.emit('room_created', { 
            roomCode, 
            state: getPublicState(rooms[roomCode]) 
        });
    });

    // --- Check Room ---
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

    // --- Join Room ---
    socket.on('join_room', ({ code, name }) => {
        const room = rooms[code];
        if (!room) return socket.emit('error', '部屋が見つかりません');
        if (room.participants.length >= room.maxPlayers) return socket.emit('error', '満員です');

        if (!room.participants.find(p => p.id === socket.id)) {
            room.participants.push({ id: socket.id, name: name });
        }

        socket.join(code);

        // 分割送信：状態と重い音声データは分ける
        socket.emit('joined', { state: getPublicState(room) });
        if (room.audioData) {
            socket.emit('update_audio', room.audioData);
        }

        broadcastState(code);
    });

    // --- Buzz ---
    socket.on('buzz', ({ code }) => {
        const room = rooms[code];
        if (!room || !room.buzzerOpen) return;
        if (room.buzzers.find(b => b.id === socket.id)) return;

        const user = room.participants.find(p => p.id === socket.id);
        if (!user) return;

        const now = Date.now();
        if (room.buzzers.length === 0) {
            room.firstTimestamp = now;
            // Auto pause
            if (room.autoPause && room.isPlaying) {
                room.isPlaying = false;
                io.to(code).emit('cmd_audio', { type: 'pause' });
            }
        }

        room.buzzers.push({
            id: user.id,
            name: user.name,
            timestamp: now
        });

        broadcastState(code);
        io.to(code).emit('play_sfx', 'buzz');
    });

    // --- Audio Handling ---
    socket.on('share_audio', ({ code, audioData }) => {
        const room = rooms[code];
        if (room && room.hostId === socket.id) {
            room.audioData = audioData;
            socket.to(code).emit('update_audio', audioData);
            broadcastState(code); // hasAudio update
        }
    });

    socket.on('sync_audio', ({ code, type, time }) => {
        const room = rooms[code];
        if (room && room.hostId === socket.id) {
            room.isPlaying = (type === 'play');
            socket.to(code).emit('cmd_audio', { type, time });
            broadcastState(code);
        }
    });

    // --- Host Actions ---
    socket.on('host_action', ({ code, action, payload }) => {
        const room = rooms[code];
        if (!room || room.hostId !== socket.id) return;

        switch (action) {
            case 'toggle_buzzer':
                room.buzzerOpen = payload.open;
                break;
            case 'set_auto_pause':
                room.autoPause = payload.enabled;
                break;
            case 'reset_buzzers':
                room.buzzers = [];
                room.buzzerOpen = false; 
                room.firstTimestamp = 0;
                break;
            case 'play_host_sfx':
                io.to(code).emit('play_sfx', payload.type);
                if (payload.type === 'wrong' && room.buzzers.length > 0) {
                    room.buzzers.shift();
                }
                break;
            case 'judge':
                io.to(code).emit('judge_result', payload);
                break;
        }
        broadcastState(code);
    });

    // --- Disconnect ---
    socket.on('disconnect', () => {
        for (const code in rooms) {
            const room = rooms[code];
            if (room.hostId === socket.id) {
                io.to(code).emit('host_left');
                delete rooms[code];
            } else {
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

function getPublicState(room) {
    return {
        hostName: room.hostName,
        maxPlayers: room.maxPlayers,
        participants: room.participants,
        buzzers: room.buzzers,
        buzzerOpen: room.buzzerOpen,
        autoPause: room.autoPause,
        isPlaying: room.isPlaying,
        firstTimestamp: room.firstTimestamp,
        hasAudio: !!room.audioData
    };
}

function broadcastState(code) {
    if (rooms[code]) {
        io.to(code).emit('state_update', getPublicState(rooms[code]));
    }
}

server.listen(3000, () => {
    console.log('Server running on port 3000');
});