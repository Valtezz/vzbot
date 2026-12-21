const { addLog } = require('./utils.js');

// DevAPI платформы VK Video Live
const BASE_URL = 'https://apidev.live.vkvideo.ru/';
const OAUTH_TOKEN_URL = 'https://api.live.vkvideo.ru/oauth/server/token';

/**
 * Управление OAuth-токенами и запросами VK Video Live (DevAPI)
 */
class VkplayApi {
  constructor(config) {
    this.config = config || {};
    this.accessToken = null;
    this.refreshToken = null;
    this.expiresAt = null;
    this.clientId = null;
    this.clientSecret = null;
    this.redirectUri = null;
    this.channelSlug = null;
    this.refreshPromise = null;
    // Колбэк для сохранения обновлённых токенов (например, в db.json)
    this.onTokensUpdated = null;
  }

  setCredentials(clientId, clientSecret, accessToken, refreshToken, expiresAt, redirectUri) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.expiresAt = expiresAt ? Number(expiresAt) : null;
    this.redirectUri = redirectUri || this.config.VKPLAY_REDIRECT_URI || 'http://localhost:3456/api/vkplay/callback';
  }

  setChannelSlug(slug) {
    this.channelSlug = slug;
  }

  /**
   * Получить заголовок авторизации, обновив токен при необходимости
   */
  async getAuthHeader() {
    if (!this.accessToken) {
      throw new Error('Нет access_token');
    }

    // Проверяем, истёк ли токен (за 5 минут до истечения)
    if (this.expiresAt && Date.now() >= (this.expiresAt * 1000 - 5 * 60 * 1000)) {
      addLog('Обновление access_token VK Video Live...', 'info');
      await this.refreshAccessToken();
    }

    return `Bearer ${this.accessToken}`;
  }

  /**
   * Обновить access_token через refresh_token
   * Endpoint: POST https://api.live.vkvideo.ru/oauth/server/token
   * Authorization: Basic base64(client_id:client_secret)
   */
  async refreshAccessToken() {
    if (this.refreshPromise) return this.refreshPromise;
    if (!this.refreshToken) {
      throw new Error('Нет refresh_token для обновления');
    }

    this.refreshPromise = (async () => {
      try {
        const credentials = Buffer.from(`${this.clientId || ''}:${this.clientSecret || ''}`).toString('base64');
        const body = new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: this.refreshToken,
        });
        if (this.redirectUri) {
          body.set('redirect_uri', this.redirectUri);
        }

        const response = await fetch(OAUTH_TOKEN_URL, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        });

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`Token refresh failed: ${response.status} ${text}`);
        }

        const data = await response.json();
        this.accessToken = data.access_token;
        if (data.refresh_token) this.refreshToken = data.refresh_token;
        if (data.expires_in) {
          this.expiresAt = Math.floor(Date.now() / 1000) + Number(data.expires_in);
        }

        if (typeof this.onTokensUpdated === 'function') {
          try {
            this.onTokensUpdated({
              access_token: this.accessToken,
              refresh_token: this.refreshToken,
              expires_at: this.expiresAt,
            });
          } catch (e) {
            addLog(`Не удалось сохранить обновлённые токены VK Video Live: ${e.message}`, 'warn');
          }
        }

        addLog('access_token VK Video Live обновлён', 'success');
        return data;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  /**
   * Обмен OAuth code на tokens
   * Endpoint: POST https://api.live.vkvideo.ru/oauth/server/token
   */
  static async exchangeCode(clientId, clientSecret, code, redirectUri) {
    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const response = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: redirectUri,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Token exchange failed: ${response.status} ${text}`);
    }

    return response.json();
  }

  /**
   * Обработать ответ API: вернуть JSON или выбросить понятную ошибку
   */
  async handleResponse(response, label) {
    if (response.status === 204) return null;

    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch (e) {
        body = text;
      }
    }

    if (!response.ok) {
      const code = body && typeof body === 'object' ? body.error : '';
      const description = body && typeof body === 'object'
        ? (body.error_description || body.error || '')
        : String(body || '');
      let message = `VKLiveAPI [${response.status}] ${label}: ${code ? code + ' — ' : ''}${description}`;
      if (code === 'invalid_scope') {
        message += ' (нужно повторно авторизоваться в VK Video Live с расширенными правами)';
      }
      const err = new Error(message);
      err.status = response.status;
      err.code = code;
      throw err;
    }

    return body;
  }

  /**
   * Выполнить REST-запрос к DevAPI
   */
  async request(endpoint, options = {}) {
    if (!this.accessToken) {
      throw new Error('Нет access_token');
    }
    if (this.expiresAt && Date.now() >= (this.expiresAt * 1000 - 5 * 60 * 1000) && this.refreshToken) {
      await this.refreshAccessToken();
    }

    const normalized = endpoint.startsWith('/') ? endpoint.slice(1) : endpoint;
    const url = endpoint.startsWith('http') ? endpoint : `${BASE_URL}${normalized}`;

    const makeFetch = () =>
      fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
          ...options.headers,
        },
      });

    let response = await makeFetch();

    // При 401 — обновляем токен и повторяем
    if (response.status === 401 && this.refreshToken) {
      await this.refreshAccessToken();
      response = await makeFetch();
    }

    return this.handleResponse(response, `${options.method || 'GET'} ${endpoint}`);
  }

  /**
   * Выполнить запрос к полному URL (не к BASE_URL)
   */
  async requestFullUrl(fullUrl, options = {}) {
    return this.request(fullUrl, options);
  }

  /**
   * Получить данные авторизованного пользователя
   * GET /v1/current_user -> { user, channel: { url }, channels: [...] }
   */
  async getCurrentUser() {
    const res = await this.request('/v1/current_user');
    return res?.data || null;
  }

  /**
   * Получить информацию о канале (канал, владелец, текущий стрим)
   * GET /v1/channel?channel_url=...
   */
  async getChannelInfo(slug) {
    const channelUrl = slug || this.channelSlug;
    if (!channelUrl) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    const res = await this.request(`/v1/channel?channel_url=${encodeURIComponent(channelUrl)}`);
    return res?.data || null;
  }

  /**
   * Получить информацию о текущем стриме
   */
  async getStreamInfo(streamId) {
    let id = streamId;
    if (!id) {
      const info = await this.getChannelInfo();
      id = info?.stream?.id;
    }
    if (!id) return null;
    const res = await this.request(`/v1/stream?stream_id=${encodeURIComponent(id)}`);
    return res?.data || null;
  }

  /**
   * Получить данные для трансляции (rtmp url и stream key)
   * GET /v1/channel/credentials?channel_url=...
   */
  async getStreamCredentials() {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    const res = await this.request(`/v1/channel/credentials?channel_url=${encodeURIComponent(this.channelSlug)}`);
    return res?.data || null;
  }

  /**
   * Получить streamKey для трансляции
   */
  async getStreamKey() {
    const creds = await this.getStreamCredentials();
    return creds?.token || null;
  }

  /**
   * Изменить название стрима
   * POST /v1/channel/stream/edit?channel_url=...
   */
  async setStreamTitle(newTitle) {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    return this.request(`/v1/channel/stream/edit?channel_url=${encodeURIComponent(this.channelSlug)}`, {
      method: 'POST',
      body: JSON.stringify({ stream: { title: String(newTitle) } }),
    });
  }

  /**
   * Поиск категорий по названию
   * GET /v1/category/search?query=...&type=game|irl&limit=...
   */
  async searchCategory(query, limit = 5) {
    const result = [];
    const types = ['game', 'irl'];
    for (const type of types) {
      const res = await this.request(
        `/v1/category/search?query=${encodeURIComponent(query)}&type=${type}&limit=${encodeURIComponent(limit)}`
      );
      const categories = res?.data?.categories || [];
      for (const cat of categories) {
        if (!result.some(c => c.id === cat.id)) result.push(cat);
      }
      if (result.length >= limit) break;
    }
    return { categories: result.slice(0, limit) };
  }

  /**
   * Изменить категорию стрима
   * POST /v1/channel/stream/edit?channel_url=...
   */
  async setStreamCategory(categoryOrId) {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    let category;
    if (typeof categoryOrId === 'string') {
      category = { id: categoryOrId };
    } else if (categoryOrId && typeof categoryOrId === 'object') {
      category = {
        id: categoryOrId.id || categoryOrId.category_id,
        title: categoryOrId.title || categoryOrId.name || '',
        type: categoryOrId.type || 'game',
      };
      if (categoryOrId.cover_url) category.cover_url = categoryOrId.cover_url;
    }
    if (!category || !category.id) {
      throw new Error('Не указана категория стрима');
    }
    return this.request(`/v1/channel/stream/edit?channel_url=${encodeURIComponent(this.channelSlug)}`, {
      method: 'POST',
      body: JSON.stringify({ stream: { category } }),
    });
  }

  /**
   * Получить список наград канала (публичный список для покупки)
   */
  async getRewards() {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    const res = await this.request(`/v1/channel_point/rewards?channel_url=${encodeURIComponent(this.channelSlug)}`);
    return { rewards: res?.data?.rewards || [] };
  }

  /**
   * Получить список наград для управления
   */
  async getRewardsManage() {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    const res = await this.request(`/v1/channel_point/rewards/manage_info?channel_url=${encodeURIComponent(this.channelSlug)}`);
    return { rewards: res?.data?.rewards || [] };
  }

  /**
   * Включить награду
   */
  async enableReward(rewardId) {
    return this.request(
      `/v1/channel_point/reward/enable?channel_url=${encodeURIComponent(this.channelSlug)}&reward_id=${encodeURIComponent(rewardId)}`,
      { method: 'POST', body: '{}' }
    );
  }

  /**
   * Отключить награду
   */
  async disableReward(rewardId) {
    return this.request(
      `/v1/channel_point/reward/disable?channel_url=${encodeURIComponent(this.channelSlug)}&reward_id=${encodeURIComponent(rewardId)}`,
      { method: 'POST', body: '{}' }
    );
  }

  /**
   * Обновить параметр награды (is_enabled, is_paused, price, name и т.д.)
   */
  async updateReward(rewardId, updates = {}) {
    if (updates.is_enabled === true) return this.enableReward(rewardId);
    if (updates.is_enabled === false || updates.is_paused === true) return this.disableReward(rewardId);

    const reward = {};
    for (const key of ['name', 'description', 'price', 'background_color', 'is_message_required', 'max_uses_count', 'max_uses_count_per_user', 'repair_timeout']) {
      if (updates[key] !== undefined) reward[key] = updates[key];
    }
    return this.request(
      `/v1/channel_point/reward/edit?channel_url=${encodeURIComponent(this.channelSlug)}&reward_id=${encodeURIComponent(rewardId)}`,
      { method: 'POST', body: JSON.stringify({ reward }) }
    );
  }

  /**
   * Получить список запрошенных наград (активаций)
   */
  async getRewardRedemptions(status = 'pending') {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    const res = await this.request(
      `/v1/channel_point/reward/demands?channel_url=${encodeURIComponent(this.channelSlug)}&limit=50&offset=0`
    );
    const demands = res?.data?.demands || [];
    const filtered = status && status !== 'all'
      ? demands.filter(d => !d.status || d.status === status)
      : demands;
    return { demands: filtered, redemptions: filtered };
  }

  /**
   * Подтвердить активацию награды
   */
  async confirmRedemption(demandId) {
    const id = /^\d+$/.test(String(demandId)) ? Number(demandId) : demandId;
    return this.request(
      `/v1/channel_point/reward/demand/accept?channel_url=${encodeURIComponent(this.channelSlug)}`,
      { method: 'POST', body: JSON.stringify({ demands: [{ id }] }) }
    );
  }

  /**
   * Отклонить активацию награды
   */
  async rejectRedemption(demandId) {
    const id = /^\d+$/.test(String(demandId)) ? Number(demandId) : demandId;
    return this.request(
      `/v1/channel_point/reward/demand/reject?channel_url=${encodeURIComponent(this.channelSlug)}`,
      { method: 'POST', body: JSON.stringify({ demands: [{ id }] }) }
    );
  }

  /**
   * Получить имена WebSocket-каналов для подписки
   */
  async getWebSocketChannels() {
    const info = await this.getChannelInfo();
    return info?.channel?.web_socket_channels || {};
  }

  /**
   * Получить JWT для подключения к pubsub (Centrifugo V4)
   */
  async getWebSocketToken() {
    const res = await this.request('/v1/websocket/token');
    return res?.data?.token || res?.token || null;
  }

  /**
   * Получить токены подписки для ограниченных WebSocket-каналов
   */
  async getSubscriptionTokens(channels) {
    const list = Array.isArray(channels)
      ? channels
      : Object.values(channels || {}).filter(Boolean);
    if (!list.length) return {};
    const res = await this.request(
      `/v1/websocket/subscription_token?channels=${encodeURIComponent(list.join(','))}`
    );
    const raw = res?.data?.channel_tokens;
    const map = {};
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item && item.channel && item.token) map[item.channel] = item.token;
      }
    } else if (raw && typeof raw === 'object') {
      Object.assign(map, raw);
    }
    return map;
  }

  /**
   * Отправить сообщение в чат канала
   * POST /v1/chat/message/send?channel_url=...&stream_id=...
   */
  async sendChatMessage(text, streamId) {
    if (!this.channelSlug) {
      throw new Error('Не указан slug канала VK Video Live');
    }
    let sid = streamId;
    if (!sid) {
      const info = await this.getChannelInfo();
      sid = info?.stream?.id;
    }
    if (!sid) {
      throw new Error('Не найден stream_id трансляции VK Video Live');
    }
    return this.request(
      `/v1/chat/message/send?channel_url=${encodeURIComponent(this.channelSlug)}&stream_id=${encodeURIComponent(sid)}`,
      {
        method: 'POST',
        body: JSON.stringify({ parts: [{ text: { content: String(text) } }] }),
      }
    );
  }
}

module.exports = { VkplayApi };
