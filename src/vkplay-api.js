import { addLog } from './utils.js';
import { createHash } from 'node:crypto';

const BASE_URL = 'https://apidev.live.vkvideo.ru/';

/**
 * Базовые credentials для OAuth (base64(client_id:secret))
 */
function getBasicAuth(clientId, clientSecret) {
  const credentials = `${clientId}:${clientSecret}`;
  return 'Basic ' + Buffer.from(credentials).toString('base64');
}

/**
 * Управление OAuth-токенами VK Play Live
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
    this.refreshTimer = null;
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
      addLog('Обновление access_token VK Play Live...', 'info');
      await this.refreshToken();
    }

    return `Bearer ${this.accessToken}`;
  }

  /**
   * Обновить access_token через refresh_token
   * Endpoint: https://api.live.vkvideo.ru/oauth/server/token
   */
  async refreshToken() {
    if (!this.refreshToken) {
      throw new Error('Нет refresh_token для обновления');
    }

    try {
      const authHeader = getBasicAuth(this.clientId, this.clientSecret);
      
      const response = await fetch('https://api.live.vkvideo.ru/oauth/server/token', {
        method: 'POST',
        headers: {
          'Authorization': authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: this.refreshToken,
          redirect_uri: this.config.VKPLAY_REDIRECT_URI || 'http://localhost:3456/api/vkplay/callback',
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Refresh token failed: ${response.status} ${text}`);
      }

      const data = await response.json();
      this.accessToken = data.access_token;
      this.refreshToken = data.refresh_token;
      this.expiresAt = data.expires_in ? Math.floor(Date.now() / 1000) + data.expires_in : null;

      addLog('access_token VK Play Live обновлён', 'success');
      return data;
    } catch (e) {
      addLog(`Ошибка обновления токена: ${e.message}`, 'error');
      throw e;
    }
  }

  /**
   * Обмен OAuth code на tokens (после редиректа с callback)
   * Endpoint: https://api.live.vkvideo.ru/oauth/server/token
   * Authorization: Basic base64(client_id:secret)
   */
  static async exchangeCode(clientId, clientSecret, code, redirectUri) {
    const authHeader = getBasicAuth(clientId, clientSecret);
    
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: redirectUri,
    });
    
    console.log('Request body:', body.toString());
    console.log('Auth header:', authHeader.substring(0, 50) + '...');
    
    const response = await fetch('https://api.live.vkvideo.ru/oauth/server/token', {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body,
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
  async request(path, options = {}) {
    const authHeader = await this.getAuthHeader();
    const url = `${BASE_URL}${path}`;

    const defaultOptions = {
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/json',
      },
      ...options,
    };

    if (defaultOptions.body && typeof defaultOptions.body === 'object') {
      defaultOptions.body = JSON.stringify(defaultOptions.body);
    }

    const response = await fetch(url, defaultOptions);

    // При 401 — пробуем обновить токен и повторить
    if (response.status === 401 && this.refreshToken) {
      try {
        await this.refreshToken();
        defaultOptions.headers['Authorization'] = await this.getAuthHeader();
        const retryResponse = await fetch(url, defaultOptions);
        if (!retryResponse.ok) {
          const text = await retryResponse.text();
          throw new Error(`Request failed after token refresh: ${retryResponse.status} ${text}`);
        }
        return retryResponse.json();
      } catch (e) {
        addLog(`Ошибка после обновления токена: ${e.message}`, 'error');
        throw e;
      }
    }

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Request failed: ${response.status} ${text}`);
    }

    return response.json();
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
   */
  async getChannelInfo() {
    return this.request(`channel/${this.channelSlug}`);
  }

  /**
   * Получить информацию о текущем стриме
   */
  async getStreamInfo() {
    return this.request(`stream/${this.channelSlug}`);
  }

  /**
   * Изменить название стрима
   */
  async setStreamTitle(newTitle) {
    return this.request(`stream/${this.channelSlug}`, {
      method: 'PATCH',
      body: { title: newTitle },
    });
  }

  /**
   * Изменить категорию стрима
   */
  async setStreamCategory(categoryId) {
    return this.request(`stream/${this.channelSlug}`, {
      method: 'PATCH',
      body: { category_id: categoryId },
    });
  }

  /**
   * Поиск категории по названию
   */
  async searchCategory(query, limit = 10) {
    return this.request(`category/search?query=${encodeURIComponent(query)}&limit=${limit}`);
  }

  /**
   * Получить список наград канала
   */
  async getRewards() {
    return this.request(`channel_points/${this.channelSlug}/rewards`);
  }

  /**
   * Обновить параметр награды (is_enabled, is_paused, cost)
   */
  async updateReward(rewardId, updates) {
    return this.request(`channel_points/${this.channelSlug}/rewards/${rewardId}`, {
      method: 'PATCH',
      body: updates,
    });
  }

  /**
   * Получить список ожидающих активаций наград
   */
  async getRewardRedemptions(status = 'pending') {
    return this.request(`channel_points/${this.channelSlug}/redemptions?status=${status}`);
  }

  /**
   * Подтвердить активацию награды
   */
  async confirmRedemption(redemptionId) {
    return this.request(`channel_points/${this.channelSlug}/redemptions/${redemptionId}/confirm`, {
      method: 'POST',
    });
  }

  /**
   * Отклонить активацию награды (с возвратом баллов)
   */
  async rejectRedemption(redemptionId) {
    return this.request(`channel_points/${this.channelSlug}/redemptions/${redemptionId}/reject`, {
      method: 'POST',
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
