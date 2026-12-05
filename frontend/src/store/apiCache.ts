import { db } from './db';

// 缓存 TTL 配置（毫秒）
const CACHE_TTL = {
  bangumi: 24 * 60 * 60 * 1000,      // 24小时
  config: 24 * 60 * 60 * 1000,       // 24小时
  logo: 7 * 24 * 60 * 60 * 1000,     // 7天
  search: 2 * 60 * 60 * 1000,        // 2小时
  douban: 2 * 60 * 60 * 1000,        // 2小时
} as const;

type CacheType = keyof typeof CACHE_TTL;

// 通用缓存键前缀
const PREFIX = 'api_cache:';

export const apiCacheStore = {
  async get<T = unknown>(type: CacheType, key: string): Promise<T | null> {
    const cacheKey = `${PREFIX}${type}:${key}`;
    try {
      const cached = await db.detailCache.where('cacheKey').equals(cacheKey).first();
      const ttl = CACHE_TTL[type];

      if (cached && Date.now() - cached.cachedAt < ttl) {
        return cached.data as T;
      }
      // 过期则删除；删除失败也按 cache miss 处理，绝不把 IndexedDB 故障冒泡给调用方
      if (cached) {
        await db.detailCache.where('cacheKey').equals(cacheKey).delete();
      }
      return null;
    } catch (error) {
      // 缓存只是加速手段，读取异常一律降级为 cache miss，避免页面崩溃
      console.warn(`[apiCache] get 读取缓存失败，降级为 cache miss：`, error);
      return null;
    }
  },

  async set(type: CacheType, key: string, data: unknown): Promise<void> {
    const cacheKey = `${PREFIX}${type}:${key}`;
    try {
      // cacheKey 不是唯一索引，用读写事务包裹「查改」，避免并发写同一 key 产生重复行
      await db.transaction('rw', db.detailCache, async () => {
        const existing = await db.detailCache.where('cacheKey').equals(cacheKey).first();
        if (existing) {
          await db.detailCache.update(existing.id!, { data, cachedAt: Date.now() });
        } else {
          await db.detailCache.add({ cacheKey, data, cachedAt: Date.now() });
        }
      });
    } catch (error) {
      // 写入失败静默忽略，缓存不可用不影响主流程
      console.warn(`[apiCache] set 写入缓存失败，已忽略：`, error);
    }
  },

  // 清理指定类型的缓存
  async clearType(type: CacheType): Promise<void> {
    const prefix = `${PREFIX}${type}:`;
    await db.detailCache.where('cacheKey').startsWith(prefix).delete();
  },

  // 清理所有 API 缓存
  async clearAll(): Promise<void> {
    const keys = await db.detailCache.toArray();
    const apiKeys = keys.filter(k => k.cacheKey.startsWith(PREFIX));
    await db.detailCache.bulkDelete(apiKeys.map(k => k.id!));
  },

  // 清理过期缓存
  async cleanExpired(): Promise<void> {
    try {
      const now = Date.now();
      const types = Object.keys(CACHE_TTL) as CacheType[];
      for (const type of types) {
        // 命中 cachedAt 索引，只扫描该类型 TTL 之前写入的行，避免全表扫描
        const cutoff = now - CACHE_TTL[type];
        const prefix = `${PREFIX}${type}:`;
        const candidates = await db.detailCache.where('cachedAt').below(cutoff).toArray();
        // 只删本类型前缀的行；未知类型（不在 CACHE_TTL 中）的行不会被任何前缀命中，直接跳过
        const expiredIds = candidates
          .filter((row) => row.cacheKey.startsWith(prefix))
          .map((row) => row.id!)
          .filter((id) => id != null);
        if (expiredIds.length > 0) {
          await db.detailCache.bulkDelete(expiredIds);
        }
      }
    } catch (error) {
      // App.tsx 调用处未挂 .catch，这里自行吞掉异常，静默失败即可
      console.warn(`[apiCache] cleanExpired 清理缓存失败，已忽略：`, error);
    }
  },
};
