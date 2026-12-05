import axios from 'axios';
import apiClient from './client';
import type { LoginRequest, LoginResponse } from '../types';

export const authApi = {
  login: async (data: LoginRequest): Promise<LoginResponse> => {
    const response = await apiClient.post('/auth/login', data);
    return response.data;
  },

  logout: async (): Promise<void> => {
    await apiClient.post('/auth/logout');
  },

  verify: async (): Promise<boolean> => {
    try {
      const response = await apiClient.get('/auth/verify');
      return response.data.valid;
    } catch (err) {
      // 只有 401 才表示会话确实无效；网络超时、CORS、5xx 等错误需要向上抛出，
      // 让调用方（AuthProvider）保留当前登录状态，避免偶发故障导致误登出。
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        return false;
      }
      throw err;
    }
  },
};
