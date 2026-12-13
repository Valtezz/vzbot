import { addLog } from './utils.js';

const BASE_URL = 'https://apidev.live.vkvideo.ru/';

/**
 * Управление OAuth-токенами VK Video Live
 */
export class VkplayApi {
  constructor(config) {
    this.config = config;
    this.accessToken = null;
    this.refreshToken = null;
    this.expiresAt = null;
    this.clientId = null;
    this.clientSecret = null;
    this.channelSlug = null;
    this.refreshPromise = null;
  }

  setCredentials(clientId, clientSecret, accessToken, refreshToken, expiresAt) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.expiresAt = expiresAt ? Number(expiresAt) : null;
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
   * Endpoint: POST /v1/token/refresh
   */
  async refreshAccessToken() {
    if (this.refreshPromise) return this.refreshPromise;
    if (!this.refreshToken) {
      throw new Error('Нет refresh_token для обновления');
    }

    this.refreshPromise = (async () => {
      try {
        const response = await fetch(`${BASE_URL}v1/token/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: this.clientId,
            client_secret: this.clientSecret,
            refresh_token: this.refreshToken,
            grant_type: 'refresh_token',
          }),
        });

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`Token refresh failed: ${response.status} ${text}`);
        }

        const data = await response.json();
        this.accessToken = data.access_token;
        if (data.refresh_token) this.refreshToken = data.refresh_token;
        if (data.expires_in) {
          this.expiresAt = Math.floor(Date.now() / 1000) + data.expires_in;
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
   * Endpoint: POST /oauth/server/token
   */
  static async exchangeCode(clientId, clientSecret, code, redirectUri) {
    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    
    const response = await fetch('https://api.live.vkvideo.ru/oauth/server/token', {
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
   * Выполнить REST-запрос к API
   */
  async request(endpoint, options = {}) {
    const url = `${BASE_URL}${endpoint}`;
    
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

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`VKLiveAPI [${response.status}] ${options.method || 'GET'} ${endpoint}: ${errBody}`);
    }

    return response.status === 204 ? null : response.json();
  }

  /**
   * Выполнить запрос к полному URL (не к BASE_URL)
   */
  async requestFullUrl(fullUrl, options = {}) {
    const makeFetch = () =>
      fetch(fullUrl, {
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

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`VKLiveAPI [${response.status}] ${options.method || 'GET'} ${fullUrl}: ${errBody}`);
    }

    return response.status === 204 ? null : response.json();
  }

  /**
   * Получить streamKey для WebSocket подключения
   */
  async getStreamKey() {
    const info = await this.getStreamInfo();
    return info?.stream?.streamKey || null;
  }

  /**
   * Получить информацию о канале
   * URL: GET https://vkvideo.ru/{channel_slug}
   */
  async getChannelInfo() {
    return this.requestFullUrl(`https://vkvideo.ru/${this.channelSlug}`);
  }

  /**
   * Получить информацию о текущем стриме
   */
  async getStreamInfo() {
    return this.request(`/v1/channel/${this.channelSlug}/stream`);
  }

  /**
   * Изменить название стрима
   */
  async setStreamTitle(newTitle) {
    return this.request(`/v1/channel/${this.channelSlug}/stream`, {
      method: 'PATCH',
      body: JSON.stringify({ title: newTitle }),
    });
  }

  /**
   * Изменить категорию стрима
   */
  async setStreamCategory(categoryId) {
    return this.request(`/v1/channel/${this.channelSlug}/stream`, {
      method: 'PATCH',
      body: JSON.stringify({ category_id: categoryId }),
    });
  }

  /**
   * Получить список наград канала
   */
  async getRewards() {
    return this.request(`/v1/channel/${this.channelSlug}/channel_points/rewards`);
  }

  /**
   * Обновить параметр награды (is_enabled, is_paused, cost)
   */
  async updateReward(rewardId, updates) {
    return this.request(`/v1/channel/${this.channelSlug}/channel_points/rewards/${rewardId}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  }

  /**
   * Получить список ожидающих активаций наград
   */
  async getRewardRedemptions(status = 'pending') {
    return this.request(`/v1/channel/${this.channelSlug}/channel_points/redemptions?status=${status}`);
  }

  /**
   * Подтвердить активацию награды
   */
  async confirmRedemption(redemptionId) {
    return this.request(`/v1/channel/${this.channelSlug}/channel_points/redemptions/${redemptionId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'confirmed' }),
    });
  }

  /**
   * Отклонить активацию награды (с возвратом баллов)
   */
  async rejectRedemption(redemptionId) {
    return this.request(`/v1/channel/${this.channelSlug}/channel_points/redemptions/${redemptionId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
  }

  /**
   * Получить WebSocket-каналы для подписки
   */
  async getWebSocketChannels() {
    const info = await this.getChannelInfo();
    return info.webSocketChannels || {};
  }
}
