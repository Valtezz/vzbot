// Обновить размеры BotLikesWidget в OBS
import { WebSocket } from 'ws';

const OBS_URL = 'ws://localhost:4455';
const OBS_PASSWORD = '';

async function main() {
  const obs = new WebSocket(OBS_URL);
  
  await new Promise((resolve, reject) => {
    obs.on('open', resolve);
    obs.on('error', reject);
  });
  
  // Авторизация
  if (OBS_PASSWORD) {
    obs.send(JSON.stringify({
      requestType: 'Auth',
      requestBody: { password: OBS_PASSWORD }
    }));
    await new Promise(r => setTimeout(r, 500));
  }
  
  // Обновляем размеры BotLikesWidget
  obs.send(JSON.stringify({
    requestType: 'SetInputSettings',
    requestBody: {
      inputName: 'BotLikesWidget',
      inputSettings: {
        width: 900,
        height: 120
      }
    },
    requestId: 'update-widget-size'
  }));
  
  await new Promise(r => setTimeout(r, 1000));
  
  // Перезагружаем источник
  obs.send(JSON.stringify({
    requestType: 'GetInputPropertiesListItem',
    requestBody: {
      inputName: 'BotLikesWidget',
      listName: 'refreshnocache'
    },
    requestId: 'get-refresh'
  }));
  
  await new Promise(r => setTimeout(r, 500));
  
  obs.send(JSON.stringify({
    requestType: 'SetInputSettings',
    requestBody: {
      inputName: 'BotLikesWidget',
      inputSettings: {
        refreshnocache: Date.now()
      }
    },
    requestId: 'refresh-widget'
  }));
  
  await new Promise(r => setTimeout(r, 1000));
  
  obs.close();
  console.log('Готово! Перезапусти бота.');
}

main().catch(console.error);
