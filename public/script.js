import { createApp, ref, reactive, computed, watch, onMounted } from 'vue';

const socket = io();

// --- Audio Engine ---
const AudioEngine = {
    started: false,
    async init() {
        if (!this.started) {
            await Tone.start();
            this.started = true;
        }
    },
    playBuzz() {
        const poly = new Tone.PolySynth(Tone.Synth).toDestination();
        poly.volume.value = -6;
        poly.triggerAttackRelease(["C5", "E5", "A5", "C6"], "16n");
    },
    playCorrect() {
        const synth = new Tone.Synth().toDestination();
        synth.volume.value = -6;
        const now = Tone.now();
        synth.triggerAttackRelease("G5", "0.1", now);
        synth.triggerAttackRelease("C6", "0.4", now + 0.15);
    },
    playWrong() {
        const synth = new Tone.MembraneSynth().toDestination();
        synth.volume.value = -5;
        synth.triggerAttackRelease("A1", "0.4");
    }
};

// --- Host Component ---
const HostApp = {
    template: `
    <div class="h-full flex flex-col bg-slate-50 w-full relative overflow-hidden">
        <!-- Setup Modal -->
        <div v-if="step === 'setup'" class="absolute inset-0 z-50 bg-slate-900/95 flex items-center justify-center p-6">
            <div class="bg-white w-full max-w-md rounded-3xl p-8 shadow-2xl animate-pop">
                <h2 class="text-2xl font-black text-center mb-6 text-slate-800">ルーム作成</h2>
                <div class="space-y-6">
                    <div>
                        <label class="text-xs font-bold text-slate-500 uppercase">ホスト名</label>
                        <input class="w-full bg-slate-50 border p-4 rounded-xl font-bold mt-1 focus:ring-2 focus:ring-indigo-500 outline-none" placeholder="司会者" v-model="hostName"/>
                    </div>
                    <div>
                        <div class="flex justify-between mb-2 font-bold text-slate-500 text-xs"><span>最大参加人数 (推奨10人)</span><span class="text-indigo-600">{{ maxPlayers }}人</span></div>
                        <input class="host-slider w-full" type="range" min="2" max="10" v-model.number="maxPlayers"/>
                    </div>
                    <div class="flex gap-3">
                        <button @click="$emit('back')" class="flex-1 py-4 text-slate-500 font-bold hover:bg-slate-100 rounded-xl transition">戻る</button>
                        <button @click="createRoom" :disabled="!hostName || isProcessing" class="flex-[2] bg-indigo-600 text-white font-bold py-4 rounded-xl shadow-lg hover:bg-indigo-700 disabled:opacity-50 transition">
                            {{ isProcessing ? '処理中...' : '作成して開始' }}
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Dashboard -->
        <div v-else class="flex flex-col h-full">
            <div class="bg-white border-b px-6 py-4 flex justify-between items-center shadow-sm z-30 shrink-0">
                <div class="flex items-center gap-4">
                    <button @click="exitRoom" class="p-2 hover:bg-slate-100 rounded-lg text-slate-500"><span class="material-symbols-outlined">arrow_back</span></button>
                    <div><div class="font-bold text-slate-800">{{ hostName }}</div><div class="text-[10px] font-bold text-slate-400 tracking-wider">HOST</div></div>
                </div>
                <div class="text-right">
                    <div class="text-[10px] font-bold text-slate-400">ROOM ID</div>
                    <div class="text-3xl font-black text-indigo-600 font-mono tracking-widest select-all">{{ roomCode }}</div>
                </div>
            </div>

            <div class="flex-1 flex overflow-hidden">
                <div class="flex-1 flex flex-col bg-slate-50/50 overflow-y-auto relative">
                    <div class="p-6 pb-20">
                        <!-- File Upload -->
                        <label class="block w-full cursor-pointer group mb-6">
                            <input @change="handleFileUpload" type="file" accept="audio/*" class="hidden" :disabled="isProcessing"/>
                            <div class="w-full border-2 border-dashed border-slate-300 rounded-2xl p-8 flex flex-col items-center justify-center bg-white group-hover:border-indigo-400 group-hover:bg-indigo-50 transition relative overflow-hidden">
                                <div v-if="isProcessing && loadingType === 'upload'" class="absolute inset-0 bg-white/80 flex items-center justify-center z-10 font-bold text-indigo-600 animate-pulse">アップロード中...</div>
                                <span class="material-symbols-outlined text-4xl text-slate-400 mb-2 group-hover:text-indigo-500">audio_file</span>
                                <span class="text-sm font-bold text-slate-500" v-if="!audioFileName">音声ファイルを選択 (mp3, wav)</span>
                                <span class="text-sm font-bold text-indigo-600 bg-white px-3 py-1 rounded-full shadow-sm" v-else>{{ audioFileName }}</span>
                            </div>
                        </label>

                        <!-- Player UI -->
                        <div class="bg-slate-900 rounded-2xl p-6 text-white shadow-xl relative mb-6">
                            <div class="flex justify-between mb-4 items-center">
                                <div class="flex items-center gap-2 overflow-hidden">
                                    <span class="material-symbols-outlined text-indigo-400">music_note</span>
                                    <span class="text-sm font-bold truncate max-w-[200px] opacity-80">{{ audioFileName || 'ファイル未選択' }}</span>
                                </div>
                                <div class="font-mono text-sm text-indigo-300 font-bold">
                                    <span>{{ formatTime(currentTime) }}</span> <span class="text-slate-500">/</span> <span>{{ formatTime(duration) }}</span>
                                </div>
                            </div>
                            <div class="relative w-full h-6 flex items-center mb-6 group">
                                <div class="absolute w-full h-1.5 bg-slate-700 rounded-full overflow-hidden">
                                    <div :style="{width: (currentTime/duration*100)+'%'}" class="h-full bg-indigo-500"></div>
                                </div>
                                <input :disabled="!audioSrc || isProcessing" type="range" min="0" :max="duration" step="0.1" :value="currentTime" @input="onSeek" class="host-slider absolute w-full opacity-0 cursor-pointer h-full"/>
                            </div>
                            <div class="flex justify-center gap-8 items-center">
                                <button @click="seekRel(-5)" :disabled="!audioSrc || isProcessing" class="text-slate-400 hover:text-white disabled:opacity-30"><span class="material-symbols-outlined text-3xl">replay_5</span></button>
                                <button @click="togglePlay" :disabled="!audioSrc || isProcessing" class="w-16 h-16 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-lg hover:scale-105 transition disabled:opacity-50 disabled:scale-100">
                                    <span class="material-symbols-outlined text-4xl ml-1">{{ isPlaying ? 'pause' : 'play_arrow' }}</span>
                                </button>
                                <button @click="seekRel(5)" :disabled="!audioSrc || isProcessing" class="text-slate-400 hover:text-white disabled:opacity-30"><span class="material-symbols-outlined text-3xl">forward_5</span></button>
                            </div>
                        </div>

                        <!-- Game Button -->
                        <div class="mb-4 flex items-center justify-between bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                            <span class="text-sm font-bold text-slate-600 flex items-center gap-2"><span class="material-symbols-outlined text-indigo-500">pause_circle</span>早押し時 自動停止</span>
                            <button @click="toggleAutoPause" :disabled="isProcessing" :class="autoPause ? 'bg-indigo-600' : 'bg-slate-300'" class="w-12 h-6 rounded-full relative transition-colors duration-200 focus:outline-none">
                                <div :class="autoPause ? 'translate-x-6' : 'translate-x-1'" class="w-4 h-4 bg-white rounded-full absolute top-1 transition-transform duration-200 shadow-sm"></div>
                            </button>
                        </div>

                        <!-- Main Toggle -->
                        <button @click="toggleBuzzer" 
                            :class="buzzerOpen ? 'bg-red-500 hover:bg-red-600 shadow-red-500/30' : 'bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/30'" 
                            :disabled="isProcessing" 
                            class="w-full py-5 rounded-2xl font-black text-xl text-white shadow-lg mb-6 flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed transform active:scale-[0.98]">
                            <span v-if="isProcessing" class="material-symbols-outlined animate-spin">sync</span>
                            <span v-else class="material-symbols-outlined text-3xl">{{ buzzerOpen ? 'lock' : 'lock_open' }}</span>
                            {{ buzzerOpen ? '回答を締め切る' : '回答受付スタート' }}
                        </button>

                        <div class="grid grid-cols-3 gap-4">
                            <button @click="markCorrect" :disabled="isProcessing" class="h-24 bg-white border-2 border-blue-100 rounded-2xl text-blue-600 font-bold flex flex-col items-center justify-center shadow-sm hover:bg-blue-50 active:scale-95 transition disabled:opacity-50"><span class="material-symbols-outlined text-4xl mb-1">check_circle</span>正解</button>
                            <button @click="markWrong" :disabled="isProcessing" class="h-24 bg-white border-2 border-red-100 rounded-2xl text-red-600 font-bold flex flex-col items-center justify-center shadow-sm hover:bg-red-50 active:scale-95 transition disabled:opacity-50"><span class="material-symbols-outlined text-4xl mb-1">cancel</span>不正解</button>
                            <button @click="resetBuzzers" :disabled="isProcessing" class="h-24 bg-slate-100 border-2 border-slate-200 rounded-2xl text-slate-500 font-bold flex flex-col items-center justify-center shadow-sm hover:bg-slate-200 active:scale-95 transition disabled:opacity-50"><span class="material-symbols-outlined text-4xl mb-1">restart_alt</span>リセット</button>
                        </div>
                    </div>
                </div>

                <div class="w-80 bg-white border-l flex flex-col shrink-0 z-20 shadow-xl">
                    <div class="flex-1 flex flex-col overflow-hidden bg-slate-50/50">
                        <div class="p-4 border-b border-slate-100 font-bold text-slate-500 text-xs tracking-wider flex justify-between bg-white shadow-sm z-10">
                            <span>回答順</span><span class="bg-indigo-600 text-white px-2 py-0.5 rounded-full shadow-sm">{{ buzzers.length }}</span>
                        </div>
                        <div class="flex-1 overflow-y-auto p-3 space-y-2 relative">
                            <div v-if="buzzers.length === 0" class="absolute inset-0 flex flex-col items-center justify-center text-slate-300 pointer-events-none">
                                <span class="material-symbols-outlined text-5xl opacity-20">touch_app</span>
                                <span class="text-xs font-bold mt-2 opacity-50">待機中...</span>
                            </div>
                            <transition-group name="list">
                                <div v-for="(b, idx) in buzzers" :key="b.id" :class="idx===0 ? 'border-indigo-500 ring-2 ring-indigo-50 scale-[1.02] shadow-md z-10' : 'border-slate-200 opacity-90'" class="bg-white rounded-xl border p-3 flex justify-between items-center transition-all duration-300">
                                    <div class="flex items-center gap-3 overflow-hidden">
                                        <span :class="idx===0 ? 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow' : 'bg-slate-200 text-slate-500'" class="w-8 h-8 rounded-lg flex items-center justify-center font-black text-sm shrink-0">{{ idx+1 }}</span>
                                        <div class="flex flex-col min-w-0">
                                            <span class="font-bold text-sm truncate text-slate-800">{{ b.name }}</span>
                                            <span v-if="idx===0" class="text-[10px] text-indigo-600 font-bold bg-indigo-50 px-1 rounded w-fit border border-indigo-100">回答権</span>
                                        </div>
                                    </div>
                                    <span :class="idx===0 ? 'text-indigo-600' : 'text-slate-400'" class="font-mono text-xs font-bold ml-2 whitespace-nowrap">{{ formatDiff(b.timestamp, firstTimestamp) }}</span>
                                </div>
                            </transition-group>
                        </div>
                    </div>
                    <div class="h-48 border-t border-slate-200 flex flex-col bg-white">
                        <div class="p-3 border-b border-slate-100 font-bold text-slate-500 text-xs bg-slate-50 flex justify-between">
                            <span>参加者</span><span class="bg-white border border-slate-200 px-2 rounded">{{ participants.length }}/{{ maxPlayers }}</span>
                        </div>
                        <div class="flex-1 overflow-y-auto p-2 space-y-1">
                            <div v-for="p in participants" :key="p.id" class="flex items-center gap-2 p-2 rounded-lg hover:bg-slate-50 transition">
                                <span class="w-2 h-2 rounded-full bg-emerald-500"></span><span class="text-sm font-bold">{{ p.name }}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <audio ref="audioEl" style="display:none"></audio>
        </div>
    </div>
    `,
    setup(props, { emit }) {
        const step = ref('setup');
        const hostName = ref('司会者');
        const maxPlayers = ref(10);
        const roomCode = ref('');
        const audioFileName = ref('');
        const audioSrc = ref(null);
        const audioEl = ref(null);
        const isPlaying = ref(false);
        const currentTime = ref(0);
        const duration = ref(1);

        // State
        const buzzers = ref([]);
        const participants = ref([]);
        const buzzerOpen = ref(false);
        const autoPause = ref(true);
        const firstTimestamp = ref(0);

        // Processing Lock
        const isProcessing = ref(false);
        const loadingType = ref('');

        let timer = null;

        const createRoom = async () => {
            isProcessing.value = true;
            await AudioEngine.init();
            socket.emit('create_room', { hostName: hostName.value, maxPlayers: maxPlayers.value });
        };

        onMounted(() => {
            socket.on('room_created', (data) => {
                roomCode.value = data.roomCode;
                step.value = 'dashboard';
                syncState(data.state);
                isProcessing.value = false;
            });
            socket.on('state_update', (state) => syncState(state));
            socket.on('play_sfx', (type) => { 
                if(type === 'buzz') AudioEngine.playBuzz();
                if(type === 'correct') AudioEngine.playCorrect();
                if(type === 'wrong') AudioEngine.playWrong();
            });
            socket.on('cmd_audio', ({type}) => {
                if(type === 'pause' && audioEl.value) {
                    audioEl.value.pause();
                    isPlaying.value = false;
                    clearInterval(timer);
                }
            });
            socket.on('host_left', () => { alert('ホストが切断しました'); window.location.reload(); });
        });

        const syncState = (state) => {
            buzzers.value = state.buzzers;
            participants.value = state.participants;
            buzzerOpen.value = state.buzzerOpen;
            autoPause.value = state.autoPause;
            firstTimestamp.value = state.firstTimestamp;
        };

        const exitRoom = () => { if(confirm('部屋を閉じますか？')) window.location.reload(); };

        const handleFileUpload = (e) => {
            const file = e.target.files[0];
            if(file){
                isProcessing.value = true;
                loadingType.value = 'upload';
                audioFileName.value = file.name;
                const reader = new FileReader();
                reader.onload = (evt) => {
                    const dataUrl = evt.target.result;
                    audioSrc.value = dataUrl;
                    audioEl.value.src = dataUrl;
                    socket.emit('share_audio', { code: roomCode.value, audioData: dataUrl });
                    resetBuzzers();
                    currentTime.value = 0;
                    isPlaying.value = false;
                    isProcessing.value = false;
                };
                reader.readAsDataURL(file);
            }
        };

        const togglePlay = () => {
            if(!audioEl.value || isProcessing.value) return;
            if(isPlaying.value) {
                audioEl.value.pause();
                isPlaying.value = false;
                clearInterval(timer);
                socket.emit('sync_audio', { code: roomCode.value, type: 'pause', time: audioEl.value.currentTime });
            } else {
                audioEl.value.play();
                isPlaying.value = true;
                timer = setInterval(() => { if(audioEl.value) currentTime.value = audioEl.value.currentTime; }, 100);
                socket.emit('sync_audio', { code: roomCode.value, type: 'play', time: audioEl.value.currentTime });
            }
        };

        const onSeek = (e) => {
            const val = parseFloat(e.target.value);
            audioEl.value.currentTime = val;
            currentTime.value = val;
            socket.emit('sync_audio', { code: roomCode.value, type: isPlaying.value ? 'play' : 'pause', time: val });
        };

        const seekRel = (d) => {
            if(audioEl.value) {
                let t = audioEl.value.currentTime + d;
                if(t < 0) t = 0; if(t > duration.value) t = duration.value;
                audioEl.value.currentTime = t; currentTime.value = t;
                socket.emit('sync_audio', { code: roomCode.value, type: isPlaying.value ? 'play' : 'pause', time: t });
            }
        };

        watch(audioEl, (el) => {
            if(el) {
                el.onloadedmetadata = () => duration.value = el.duration || 1;
                el.onended = () => { 
                    isPlaying.value = false; 
                    clearInterval(timer); 
                    socket.emit('sync_audio', { code: roomCode.value, type: 'pause', time: 0 }); 
                };
            }
        });

        // 処理ロック付き操作
        const safeAction = (fn) => {
            if(isProcessing.value) return;
            isProcessing.value = true;
            fn();
            setTimeout(() => isProcessing.value = false, 300); // 0.3秒ロック
        };

        const toggleBuzzer = () => safeAction(() => socket.emit('host_action', { code: roomCode.value, action: 'toggle_buzzer', payload: { open: !buzzerOpen.value } }));
        const toggleAutoPause = () => safeAction(() => socket.emit('host_action', { code: roomCode.value, action: 'set_auto_pause', payload: { enabled: !autoPause.value } }));
        const resetBuzzers = () => safeAction(() => socket.emit('host_action', { code: roomCode.value, action: 'reset_buzzers' }));
        const markCorrect = () => safeAction(() => {
            socket.emit('host_action', { code: roomCode.value, action: 'play_host_sfx', payload: { type: 'correct' } });
            if(buzzers.value.length > 0) socket.emit('host_action', { code: roomCode.value, action: 'judge', payload: { targetId: buzzers.value[0].id, isCorrect: true } });
        });
        const markWrong = () => safeAction(() => {
            socket.emit('host_action', { code: roomCode.value, action: 'play_host_sfx', payload: { type: 'wrong' } });
            if(buzzers.value.length > 0) socket.emit('host_action', { code: roomCode.value, action: 'judge', payload: { targetId: buzzers.value[0].id, isCorrect: false } });
        });

        const formatTime = (s) => `${Math.floor(s/60)}:${Math.floor(s%60).toString().padStart(2,'0')}`;
        const formatDiff = (t, t0) => (!t0 || t === t0) ? "1位！" : `+${((t - t0)/1000).toFixed(2)}s`;

        return { step, hostName, maxPlayers, roomCode, audioFileName, audioSrc, isPlaying, currentTime, duration, buzzers, participants, buzzerOpen, autoPause, firstTimestamp, createRoom, exitRoom, handleFileUpload, togglePlay, onSeek, seekRel, toggleBuzzer, toggleAutoPause, resetBuzzers, markCorrect, markWrong, formatTime, formatDiff, audioEl, isProcessing, loadingType };
    }
};

// --- Client Component ---
const ClientApp = {
    template: `
    <div class="h-full flex flex-col bg-slate-100 relative overflow-hidden">
        <div v-if="judgeResult" class="absolute inset-0 z-[100] flex items-center justify-center pointer-events-none">
            <div :class="judgeResult==='correct'?'text-blue-500 border-blue-500':'text-red-500 border-red-500'" class="bg-white border-8 w-64 h-64 rounded-full flex items-center justify-center shadow-2xl judge-anim">
                <span class="material-symbols-outlined text-9xl font-black">{{ judgeResult==='correct'?'circle':'close' }}</span>
            </div>
        </div>

        <div v-if="step === 'closed'" class="absolute inset-0 z-[200] bg-slate-900/95 flex items-center justify-center p-6 backdrop-blur-sm">
            <div class="bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl text-center">
                <span class="material-symbols-outlined text-6xl text-slate-400 mb-4">link_off</span>
                <h3 class="text-xl font-black text-slate-800 mb-2">接続が終了しました</h3>
                <p class="text-slate-500 mb-6 text-sm">ホストが部屋を閉じました。</p>
                <button @click="leaveRoom" class="w-full bg-slate-800 text-white font-bold py-3 rounded-xl shadow-lg hover:bg-slate-700 transition">ホームへ戻る</button>
            </div>
        </div>

        <div v-if="step === 'login'" class="absolute inset-0 z-50 bg-slate-900 p-6 flex flex-col justify-center items-center text-white">
            <div class="absolute top-4 left-4"><button @click="$emit('back')" class="flex items-center gap-1 font-bold text-slate-400 hover:text-white"><span class="material-symbols-outlined">arrow_back</span>戻る</button></div>
            <div class="mb-8 text-center animate-pop">
                <div class="inline-block p-4 rounded-full bg-white/10 mb-4 border border-white/10">
                    <span class="material-symbols-outlined text-5xl text-yellow-300">bolt</span>
                </div>
                <h2 class="text-3xl font-black tracking-tight">SPEED QUIZ</h2>
            </div>
            <div class="w-full max-w-[280px] space-y-4">
                <input class="w-full bg-slate-800 border border-slate-700 p-4 rounded-xl text-center font-bold text-lg focus:outline-none focus:border-indigo-500 transition" maxlength="8" placeholder="名前" v-model="inputName"/>
                <input class="w-full bg-slate-800 border border-slate-700 p-4 rounded-xl text-center font-bold text-3xl font-mono tracking-widest focus:outline-none focus:border-indigo-500 transition" maxlength="5" placeholder="00000" type="tel" v-model="inputCode" @input="errorMessage=''"/>
                <div v-if="errorMessage" class="text-red-300 bg-red-900/30 border border-red-500/30 p-3 rounded-lg text-xs font-bold flex items-center gap-2">
                    <span class="material-symbols-outlined text-sm">error</span>{{ errorMessage }}
                </div>
                <button @click="checkRoom" :disabled="inputCode.length<5 || !inputName" class="w-full bg-yellow-400 text-yellow-900 font-black py-4 rounded-xl shadow-lg mt-2 text-lg hover:bg-yellow-300 active:scale-95 transition disabled:opacity-50">
                    <span v-if="isChecking" class="animate-pulse">確認中...</span>
                    <span v-else>部屋を探す</span>
                </button>
            </div>
        </div>

        <div v-if="step === 'confirm'" class="absolute inset-0 z-50 bg-slate-900/95 flex items-center justify-center p-6 backdrop-blur-sm">
            <div class="bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl animate-pop text-slate-800">
                <h3 class="text-xl font-black text-center mb-6">入室確認</h3>
                <div class="bg-slate-100 rounded-xl p-5 mb-6 space-y-3 border border-slate-200">
                    <div class="flex justify-between border-b border-slate-200 pb-2"><span class="text-xs font-bold text-slate-500 uppercase">ホスト</span><span class="font-bold text-lg">{{ roomInfo.hostName }}</span></div>
                    <div class="flex justify-between items-center"><span class="text-xs font-bold text-slate-500 uppercase">参加状況</span><div class="flex items-center gap-2"><div class="h-2 w-20 bg-slate-200 rounded-full overflow-hidden"><div :style="{width: (roomInfo.currentCount/roomInfo.maxPlayers*100)+'%'}" class="h-full bg-indigo-500"></div></div><span class="font-bold text-indigo-600 font-mono">{{ roomInfo.currentCount }}/{{ roomInfo.maxPlayers }}</span></div></div>
                </div>
                <div v-if="roomInfo.currentCount >= roomInfo.maxPlayers" class="text-center bg-red-50 text-red-500 font-bold p-3 rounded-xl border border-red-100 mb-4">満員のため入室できません</div>
                <div class="grid grid-cols-2 gap-3">
                    <button @click="step='login';errorMessage=''" class="py-4 rounded-xl font-bold bg-slate-200 text-slate-600 hover:bg-slate-300 transition">戻る</button>
                    <button @click="joinGame" v-if="roomInfo.currentCount < roomInfo.maxPlayers" :disabled="isConnecting" class="py-4 rounded-xl font-bold bg-indigo-600 text-white shadow-lg hover:bg-indigo-700 transition flex items-center justify-center">
                        <span v-if="isConnecting" class="animate-pulse flex items-center gap-1"><span class="material-symbols-outlined text-sm animate-spin">sync</span>入室中...</span>
                        <span v-else>入室する</span>
                    </button>
                </div>
            </div>
        </div>

        <div v-if="step === 'game'" class="flex flex-col h-full">
            <div class="bg-white px-4 py-3 shadow-sm z-20 border-b flex justify-between items-center shrink-0">
                <div class="flex items-center gap-2">
                    <span class="w-9 h-9 bg-gradient-to-br from-indigo-500 to-blue-600 text-white rounded-full flex items-center justify-center font-bold text-sm shadow">{{ inputName.charAt(0) }}</span>
                    <span class="font-bold text-sm truncate max-w-[100px]">{{ inputName }}</span>
                </div>
                <div class="flex items-center gap-2">
                    <div v-if="isPlaying" class="bg-indigo-50 text-indigo-600 border border-indigo-100 px-2 py-1 rounded text-[10px] font-bold animate-pulse flex items-center gap-1"><span class="material-symbols-outlined text-xs">equalizer</span>再生中</div>
                    <button @click="leaveRoom" class="text-[10px] font-bold text-red-500 border border-red-200 px-3 py-1 rounded-full hover:bg-red-50 transition">退室</button>
                </div>
            </div>

            <div class="flex-1 flex flex-col items-center justify-between p-4 w-full relative overflow-hidden">
                <div class="w-full flex-1 flex flex-col items-center justify-center mb-4">
                    <!-- State Display -->
                    <div v-if="isPenalized" class="opacity-60 animate-pulse text-center">
                        <span class="material-symbols-outlined text-8xl text-gray-400">sentiment_dissatisfied</span>
                        <p class="font-bold text-gray-500 mt-2">不正解！回答権なし</p>
                    </div>
                    <div v-else-if="myRank > 0" class="animate-pop z-20 text-center">
                        <div class="text-8xl mb-2 drop-shadow-xl filter">{{ getRankEmoji(myRank) }}</div>
                        <div class="text-5xl font-black text-indigo-900 tracking-tighter">{{ myRank }}位</div>
                        <div class="text-sm font-bold text-indigo-500 bg-white px-6 py-2 rounded-full mt-4 inline-block shadow-md border border-indigo-100">{{ formatDiff(myTimestamp, firstTimestamp) }}</div>
                    </div>
                    <div v-else-if="currentBuzzers.length > 0" class="w-full max-w-[280px] mx-auto bg-white p-6 rounded-3xl shadow-xl border-l-4 border-indigo-500 animate-pop text-center relative overflow-hidden">
                        <div class="absolute top-0 right-0 p-2 opacity-10"><span class="material-symbols-outlined text-6xl">campaign</span></div>
                        <span class="text-xs font-bold text-gray-400 block mb-1">回答者</span>
                        <span class="text-3xl font-black block truncate text-slate-800">{{ currentBuzzers[0].name }}</span>
                    </div>
                    <div v-else-if="!hostState.buzzerOpen" class="opacity-50 text-center">
                        <span class="material-symbols-outlined text-8xl text-slate-300">lock</span>
                        <p class="font-bold text-slate-500 mt-4 text-sm tracking-widest">回答受付停止中</p>
                    </div>
                    <div v-else class="text-4xl text-red-600 font-black animate-pulse tracking-widest drop-shadow-sm">PUSH!</div>

                    <button @mousedown="buzz" @touchstart.prevent="buzz" :disabled="!canBuzz || isProcessing" :class="canBuzz ? 'active:scale-95 cursor-pointer' : 'locked cursor-not-allowed opacity-80'" class="buzzer-btn mt-8 relative z-10 group">
                        <span class="material-symbols-outlined text-7xl mb-1 group-hover:scale-110 transition-transform">{{ buzzerIcon }}</span>
                        <span class="text-2xl font-black tracking-widest">{{ buzzerText }}</span>
                        <div v-if="canBuzz && !isProcessing" class="absolute inset-0 rounded-full border-[6px] border-red-500/30 animate-ping pointer-events-none"></div>
                        <div v-if="isProcessing" class="absolute inset-0 flex items-center justify-center bg-black/20 rounded-full z-20"><span class="material-symbols-outlined animate-spin text-4xl">sync</span></div>
                    </button>
                </div>

                <!-- List -->
                <div class="w-full bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden shrink-0 h-[160px] flex flex-col">
                    <div class="bg-slate-50 px-4 py-2 border-b border-slate-100 flex justify-between items-center shrink-0">
                        <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider">回答順</span>
                        <span class="bg-indigo-600 text-white text-[10px] px-2 py-0.5 rounded-full font-bold" v-if="currentBuzzers.length > 0">{{ currentBuzzers.length }}</span>
                    </div>
                    <div class="flex-1 overflow-y-auto p-0 custom-scroll">
                        <div v-if="currentBuzzers.length > 0">
                            <div v-for="(b, idx) in currentBuzzers" :key="b.id" :class="idx===0?'bg-yellow-50/50':''" class="px-4 py-3 flex justify-between items-center border-b border-slate-100 last:border-0 text-sm">
                                <div class="flex items-center gap-3">
                                    <span :class="idx===0?'text-yellow-600 text-lg':'text-slate-400'" class="font-black w-6 text-center">{{ idx+1 }}</span>
                                    <span class="font-bold truncate max-w-[120px] text-slate-700">{{ b.name }}</span>
                                </div>
                                <span class="font-mono text-[10px] font-medium text-slate-400">{{ formatDiff(b.timestamp, firstTimestamp) }}</span>
                            </div>
                        </div>
                        <div v-else class="h-full flex flex-col items-center justify-center text-slate-300">
                            <span class="text-[10px] font-bold uppercase tracking-widest opacity-50">待機中...</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <audio ref="clientAudio" style="display:none"></audio>
    </div>
    `,
    props: ['bridge'],
    setup(props) {
        const step = ref('login');
        const inputName = ref('');
        const inputCode = ref('');
        const errorMessage = ref('');
        const isConnecting = ref(false); 
        const isChecking = ref(false);
        const roomInfo = reactive({});

        const hostState = reactive({ buzzers: [], isPlaying: false, firstTimestamp: 0, buzzerOpen: false, audioSrc: null });
        const clientAudio = ref(null);
        const needsInteraction = ref(false);
        const judgeResult = ref(null);
        const isPenalized = ref(false);
        const isProcessing = ref(false); // ボタン連打防止

        const currentBuzzers = computed(() => hostState.buzzers || []);
        const myRank = computed(() => {
            const idx = currentBuzzers.value.findIndex(b => b.id === socket.id);
            return idx === -1 ? 0 : idx + 1;
        });
        const myTimestamp = computed(() => {
            const me = currentBuzzers.value.find(b => b.id === socket.id);
            return me ? me.timestamp : 0;
        });
        const canBuzz = computed(() => hostState.buzzerOpen && myRank.value === 0 && !isPenalized.value);
        const buzzerIcon = computed(() => !hostState.buzzerOpen ? 'lock' : (myRank.value > 0 ? 'check' : 'touch_app'));
        const buzzerText = computed(() => !hostState.buzzerOpen ? '待機中' : (myRank.value > 0 ? '回答済' : 'PUSH!'));
        const isPlaying = computed(() => hostState.isPlaying);
        const firstTimestamp = computed(() => hostState.firstTimestamp);

        const checkRoom = () => {
            errorMessage.value = '';
            isChecking.value = true;
            socket.emit('check_room', inputCode.value);
            setTimeout(() => {
                if(step.value === 'login' && !roomInfo.found && !errorMessage.value) {
                    errorMessage.value = '応答がありません (IDを確認してください)';
                    isChecking.value = false;
                }
            }, 2000);
        };

        const joinGame = async () => {
            isConnecting.value = true;
            await AudioEngine.init();

            // Audio Auto-play Unlock Hack
            if(clientAudio.value) {
                clientAudio.value.play().then(() => {
                    clientAudio.value.pause();
                }).catch(e => console.log('Autoplay prevent:', e));
            }

            socket.emit('join_room', { code: inputCode.value, name: inputName.value });
        };

        const leaveRoom = () => {
            if(confirm('退室しますか？')) window.location.reload();
        };

        const buzz = () => {
            if(canBuzz.value && !isProcessing.value) {
                isProcessing.value = true;
                socket.emit('buzz', { code: inputCode.value });
                setTimeout(() => isProcessing.value = false, 500);
            }
        };

        const enableAudio = () => {
            if(clientAudio.value) {
                clientAudio.value.play().then(() => { 
                    clientAudio.value.pause(); 
                    needsInteraction.value = false; 
                }).catch(e => console.error(e));
            }
        };

        onMounted(() => {
            socket.on('room_found', (info) => {
                isChecking.value = false;
                if(info.found) {
                    Object.assign(roomInfo, info);
                    step.value = 'confirm';
                } else {
                    errorMessage.value = '部屋が見つかりません';
                }
            });

            socket.on('joined', (data) => {
                isConnecting.value = false;
                Object.assign(hostState, data.state);
                step.value = 'game';
                if(data.audioData && clientAudio.value) {
                    clientAudio.value.src = data.audioData;
                    clientAudio.value.load();
                }
            });

            socket.on('state_update', (s) => {
                Object.assign(hostState, s);
                if(s.buzzers.length === 0) {
                    isPenalized.value = false;
                    judgeResult.value = null;
                }
            });

            socket.on('update_audio', (data) => {
                if(clientAudio.value) {
                    clientAudio.value.src = data;
                    clientAudio.value.load();
                }
            });

            socket.on('cmd_audio', ({type, time}) => {
                if(!clientAudio.value) return;
                if(time !== undefined && Math.abs(clientAudio.value.currentTime - time) > 0.3) {
                    clientAudio.value.currentTime = time;
                }
                if(type === 'play') {
                    clientAudio.value.play().then(() => needsInteraction.value = false)
                    .catch(() => needsInteraction.value = true);
                } else {
                    clientAudio.value.pause();
                }
            });

            socket.on('play_sfx', (type) => {
                if(type === 'buzz') AudioEngine.playBuzz();
                if(type === 'correct') AudioEngine.playCorrect();
                if(type === 'wrong') AudioEngine.playWrong();
            });

            socket.on('judge_result', ({targetId, isCorrect}) => {
                if(targetId === socket.id) {
                    judgeResult.value = isCorrect ? 'correct' : 'wrong';
                    if(!isCorrect) isPenalized.value = true;
                    setTimeout(() => judgeResult.value = null, 2000);
                }
            });

            socket.on('error', (err) => {
                isConnecting.value = false;
                isChecking.value = false;
                errorMessage.value = err.message || err;
                if(step.value === 'confirm') step.value = 'login';
            });

            socket.on('host_left', () => {
               step.value = 'closed';
            });
        });

        const getRankEmoji = (r) => ['🥇','🥈','🥉'][r-1] || '🏅';
        const formatDiff = (t, t0) => (!t0 || t === t0) ? "1位！" : `+${((t - t0)/1000).toFixed(2)}s`;

        return { step, inputName, inputCode, errorMessage, isConnecting, isChecking, roomInfo, hostState, currentBuzzers, myRank, myTimestamp, firstTimestamp, canBuzz, buzzerIcon, buzzerText, isPenalized, judgeResult, needsInteraction, clientAudio, isPlaying, checkRoom, joinGame, leaveRoom, buzz, enableAudio, getRankEmoji, formatDiff, isProcessing };
    }
};

createApp({ components: { HostApp, ClientApp }, setup() { const view = ref('landing'); return { view }; } }).mount('#app');