import { state } from './state.js';
import { sendChatMessage } from './youtube.js';
import { saveDb } from './storage.js';
import { addLog, broadcastAdmin, broadcastWidgetState } from './utils.js';
import { getStatusSnapshot } from './utils.js';

export async function checkCooldown(userId, cmd) {
  const config = state.config;
  const key = userId + ':' + cmd;
  const now = Date.now();
  const lastTime = state.cooldowns.get(key);
  if (lastTime && now - lastTime < config.COMMAND_COOLDOWN_MS) {
    const remaining = Math.ceil((config.COMMAND_COOLDOWN_MS - (now - lastTime)) / 1000);
    await sendChatMessage('⏳ Подождите ' + remaining + ' сек.');
    return true;
  }
  state.cooldowns.set(key, now);
  return false;
}

export async function handleGiveawayTrigger(userId, user, text) {
  const config = state.config;
  if (!state.giveaway.active || text !== config.GIVEAWAY_TRIGGER) return false;

  if (state.giveaway.participants.has(userId)) {
    await sendChatMessage(`@${user.name}, вы уже участвуете в раздаче!`);
    return true;
  }

  state.giveaway.participants.set(userId, true);
  saveDb();
  broadcastAdmin('users', state.db.users);
  addLog(`🎁 Участник раздачи: ${user.name}`, 'info');
  await sendChatMessage(`@${user.name}, вы участвуете в раздаче!`);
  broadcastAdmin('status', getStatusSnapshot());
  broadcastWidgetState();
  return true;
}
