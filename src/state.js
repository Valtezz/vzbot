const state = {
  config: {},
  db: {
    users: {},
    likes: 0,
    testLikes: 0,
    lastSoundLikeMilestone: 0,
    lastTestSoundLikeMilestone: 0,
    lastGiveawayLikeMilestone: 0,
    widgetStyle: '',
    chatTheme: 'default'
  },
  obsConnected: false,
  ytConnected: false,
  twitchConnected: false,
  vkplayConnected: false,
  liveChatId: null,
  currentStreamId: null, // Уникальный ID текущей трансляции (платформа:id)
  currentVideoId: null, // ID текущего live-видео YouTube (для обновления лайков)
  soundQueue: [],
  isPlayingSound: false,
  cooldowns: new Map(),
  lastChatActivity: Date.now(),
  linkIndex: 0,
  giveaway: {
    active: false,
    participants: new Map(),
    prize: 0,
    timer: null,
    endTime: 0,
    processedThresholds: new Set()
  },
  adminClients: new Set(),
  chatClients: new Set(),
  likeClients: new Set(),
  widgetClients: new Set(),
  logs: [],
  chatHistory: []
};

// Принудительная инициализация объектов, которые могут не инициализироваться при импорте
if (!(state.giveaway.participants instanceof Map)) {
  state.giveaway.participants = new Map();
}
if (!(state.cooldowns instanceof Map)) {
  state.cooldowns = new Map();
}
if (!(state.adminClients instanceof Set)) {
  state.adminClients = new Set();
}
if (!(state.chatClients instanceof Set)) {
  state.chatClients = new Set();
}
if (!(state.likeClients instanceof Set)) {
  state.likeClients = new Set();
}
if (!(state.widgetClients instanceof Set)) {
  state.widgetClients = new Set();
}

module.exports = { state };
