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
  // Триггеры могут быть строкой через запятую или точку с запятой
  const triggerStr = config.GIVEAWAY_TRIGGERS || config.GIVEAWAY_TRIGGER || '+';
  const triggers = triggerStr.split(/[,;]/).map(t => t.trim()).filter(t => t);
  const messageId = Date.now();
  
  addLog(`[handleGiveawayTrigger #${messageId}] giveawayActive=${giveawayActive}, text="${text}", triggers=${JSON.stringify(triggers)}`, 'debug');
  
  if (!giveawayActive || !triggers.some(trigger => text === trigger)) {
    addLog(`[handleGiveawayTrigger #${messageId}] Condition: !${giveawayActive} || text not in triggers => ${!giveawayActive || !triggers.includes(text)}`, 'debug');
    addLog(`[handleGiveawayTrigger #${messageId}] Returning false`, 'debug');
    return false;
  }

  addLog(`[handleGiveawayTrigger #${messageId}] Giveaway is active and text matches one of triggers`, 'info');
  
  if (state.giveaway.participants.has(userId)) {
    addLog(`[handleGiveawayTrigger #${messageId}] User ${user.name} already participating`, 'info');
    await sendChatMessage(`@${user.name}, вы уже участвуете в раздаче!`);
    return true;
  }

  state.giveaway.participants.set(userId, true);
  // Начисляем приз участнику
  const prize = state.giveaway.prize || 0;
  user.coins += prize;
  saveDb();
  broadcastAdmin('users', state.db.users);
  addLog(`🎁 Участник раздачи: ${user.name} (+${prize} ${config.CURRENCY_NAME})`, 'info');
  await sendChatMessage(`@${user.name}, вы участвуете в раздаче! (+${prize} ${config.CURRENCY_NAME})`);
  broadcastAdmin('status', getStatusSnapshot());
  broadcastWidgetState();
  return true;
}

module.exports = { checkCooldown, handleGiveawayTrigger };
