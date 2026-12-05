import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { authApi } from '../api/auth';

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const checkAuth = async () => {
      // 会话令牌是 HttpOnly cookie，客户端无法读取；只能通过后端接口判断登录状态。
      try {
        const valid = await authApi.verify();
        setIsAuthenticated(valid);
      } catch (err) {
        // 非 401 错误（网络故障、服务端异常等）不代表会话失效，保留当前状态即可。
        // verify 内部只对 401 返回 false，这里收到的异常一律不清除登录态。
        console.warn('验证登录状态失败，保留当前认证状态：', err);
      } finally {
        setIsLoading(false);
      }
    };
    void checkAuth();
  }, []);

  const login = useCallback(async (password: string) => {
    await authApi.login({ password });
    // 刷新站点配置（现在包含 api_site）由 AppContent 在 isAuthenticated 变为 true 后处理。
    setIsAuthenticated(true);
  }, [setIsAuthenticated]);

  const logout = useCallback(async () => {
    // 先等后端清除 HttpOnly cookie 成功，再更新 UI 状态；否则服务端会话仍在但 UI 已登出。
    await authApi.logout();
    setIsAuthenticated(false);
    // 失败时不清除登录态，错误继续抛给调用方，由 UI 层决定是否提示用户。
  }, [setIsAuthenticated]);

  // 缓存 context 值，避免 AuthProvider 每次渲染都让消费者（如 Layout）重渲染。
  // login/logout 已通过 useCallback 稳定。
  const value = useMemo(
    () => ({ isAuthenticated, isLoading, login, logout }),
    [isAuthenticated, isLoading, login, logout],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
