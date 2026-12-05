import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { configApi } from '../api/config';
import { getCachedConfig, setCachedConfig, clearCachedConfig } from './configCache';
import type { SiteConfig } from '../types';

const DEFAULT_SITE_NAME = 'WarHutTV';

// 首次拉取失败后的自动重试策略：最多 3 次，每次间隔 3 秒。
const AUTO_RETRY_MAX = 3;
const AUTO_RETRY_DELAY_MS = 3000;

interface ConfigContextType {
  config: SiteConfig | null;
  siteName: string;
  isLoading: boolean;
  /** 最近一次拉取的错误，成功时为 null；UI 可据此展示失败提示。 */
  error: unknown;
  /** 手动重试：清空缓存并重新拉取，重置自动重试计数。 */
  retry: () => Promise<void>;
  /** Force a refetch (used after login, when `api_site` becomes available). */
  refresh: () => Promise<void>;
}

const ConfigContext = createContext<ConfigContextType>({
  config: null,
  siteName: DEFAULT_SITE_NAME,
  isLoading: true,
  error: null,
  retry: async () => {},
  refresh: async () => {},
});

export const useConfig = () => useContext(ConfigContext);

export const ConfigProvider = ({ children }: { children: ReactNode }) => {
  const [config, setConfig] = useState<SiteConfig | null>(getCachedConfig());
  const [isLoading, setIsLoading] = useState(() => getCachedConfig() === null);
  const [error, setError] = useState<unknown>(null);
  // 自动重试计数与定时器用 ref 维护，避免触发 Provider 重渲染或 effect 重跑。
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 用 ref 保存 fetch 自身，供定时器回调调用，避免 useCallback 内自引用触发 lint 警告。
  const fetchConfigRef = useRef<() => Promise<void>>(async () => {});

  const fetchConfig = useCallback(async () => {
    try {
      const data = await configApi.getConfig();
      setCachedConfig(data);
      setConfig(data);
      setError(null);
      retryCountRef.current = 0;
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    } catch (err) {
      console.error('Failed to fetch config:', err);
      setError(err);
      // 失败后安排一次延迟重试，最多 AUTO_RETRY_MAX 次，避免无限循环。
      if (retryCountRef.current < AUTO_RETRY_MAX) {
        retryCountRef.current += 1;
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          void fetchConfigRef.current();
        }, AUTO_RETRY_DELAY_MS);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  // 同步 ref 到最新实现，并清理未触发的重试定时器，避免卸载后仍 setState。
  useEffect(() => {
    fetchConfigRef.current = fetchConfig;
    return () => {
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
      }
    };
  }, [fetchConfig]);

  /**
   * 清空缓存并立即重新拉取。
   * 之前的实现只清缓存并依赖挂载 effect 重新拉取，但 effect 不会再次运行，
   * 导致登录后拿不到需要认证才能获取的字段（api_site）。
   */
  const refresh = useCallback(async () => {
    clearCachedConfig();
    await fetchConfig();
  }, [fetchConfig]);

  /** 手动重试入口：重置自动重试计数，清空缓存后重新拉取。 */
  const retry = useCallback(async () => {
    clearCachedConfig();
    setIsLoading(true);
    retryCountRef.current = 0;
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    await fetchConfig();
  }, [fetchConfig]);

  useEffect(() => {
    // 只有首次挂载需要拉取；StrictMode 的双挂载与重新挂载复用模块缓存。
    if (getCachedConfig()) return;
    void fetchConfigRef.current();
  }, []);

  const value = useMemo(
    () => ({
      config,
      siteName: config?.site_name || DEFAULT_SITE_NAME,
      isLoading,
      error,
      retry,
      refresh,
    }),
    [config, isLoading, error, retry, refresh],
  );

  return (
    <ConfigContext.Provider value={value}>
      {children}
    </ConfigContext.Provider>
  );
};
