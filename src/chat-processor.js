const { state } = require('./state.js');
const { sendChatMessage } = require('./youtube.js');
const { saveDb } = require('./storage.js');
const { addLog, broadcastAdmin, broadcastWidgetState, getStatusSnapshot } = require('./utils.js');

async function checkCooldown(userId, cmd) {
  const config = state.config;
  const key = userId + ':' + cmd;
  const now = Date.now();
  const lastTime = state.cooldowns.get(key);
  
  addLog(`[checkCooldown] userId=${userId}, cmd=${cmd}, lastTime=${lastTime}, now=${now}, diff=${lastTime ? now - lastTime : 'none'}`, 'debug');
  
  if (lastTime && now - lastTime < config.COMMAND_COOLDOWN_MS) {
    const remaining = Math.ceil((config.COMMAND_COOLDOWN_MS - (now - lastTime)) / 1000);
    addLog(`[checkCooldown] Cooldown active: ${remaining} sec remaining`, 'debug');
    await sendChatMessage('⏳ Подождите ' + remaining + ' сек.');
    return true;
  }
  
  state.cooldowns.set(key, now);
  addLog(`[checkCooldown] No cooldown or expired, setting new time`, 'debug');
  return false;
}

async function handleGiveawayTrigger(userId, user, text) {
  const config = state.config;
  const giveawayActive = state.giveaway.active;
  const giveawayTrigger = config.GIVEAWAY_TRIGGER || '+';
  const messageId = Date.now();
  
  addLog(`[handleGiveawayTrigger #${messageId}] giveawayActive=${giveawayActive}, text="${text}", GIVEAWAY_TRIGGER="${giveawayTrigger}"`, 'debug');
  
  if (!giveawayActive || text !== giveawayTrigger) {
    addLog(`[handleGiveawayTrigger #${messageId}] Condition: !${giveawayActive} || "${text}" !== "${giveawayTrigger}" = ${!giveawayActive || text !== giveawayTrigger}`, 'debug');
    addLog(`[handleGiveawayTrigger #${messageId}] Returning false`, 'debug');
    return false;
  }

  addLog(`[handleGiveawayTrigger #${messageId}] Giveaway is active and text matches trigger`, 'info');
  
  if (state.giveaway.participants.has(userId)) {
    addLog(`[handleGiveawayTrigger #${messageId}] User ${user.name} already participating`, 'info');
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

module.exports = { checkCooldown, handleGiveawayTrigger };
