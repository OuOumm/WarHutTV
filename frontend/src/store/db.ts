import Dexie, { type Table } from 'dexie';
import type { VideoItem } from '../types';

export interface Favorite extends VideoItem {
  id?: number;
  addedAt: number;
}

/** 精简的“续播位置”记录——每个影片一行，以 `site:vod_id` 为键。 */
export interface WatchHistory {
  id?: number;
  key: string;
  vod_id: string | number;
  site_key: string;
  vod_name: string;
  vod_pic: string;
  /** 上次观看的分集名（单文件视频为 null）。 */
  episode: string | null;
  /**
   * 上次观看的分集在该播放源分集列表中的位置。
   * 当各播放源分集名不一致时，可据此回退到正确的索引
   * （仅靠分集名匹配不一定能对齐）。
   */
  episodeIndex?: number | null;
  /** 在 `episode` 中的播放秒数。 */
  progress: number;
  duration: number;
  watchedAt: number;
}

export interface DetailCache {
  id?: number;
  cacheKey: string;
  data: unknown;
  cachedAt: number;
}

export interface WatchedEpisode {
  id?: number;
  vod_name: string;
  episodes: string[];
  updatedAt: number;
}

class WarHutTVDatabase extends Dexie {
  favorites!: Table<Favorite>;
  watchHistory!: Table<WatchHistory>;
  detailCache!: Table<DetailCache>;
  watchedEpisodes!: Table<WatchedEpisode>;

  constructor() {
    super('WarHutTV');
    this.version(1).stores({
      favorites: '++id, vod_id, vod_name, addedAt',
      watchHistory: '++id, vod_id, vod_name, watchedAt',
    });
    this.version(2).stores({
      favorites: '++id, vod_id, vod_name, addedAt',
      watchHistory: '++id, vod_id, vod_name, watchedAt',
      detailCache: '++id, cacheKey, cachedAt',
    });
    this.version(3).stores({
      favorites: '++id, vod_id, vod_name, addedAt',
      watchHistory: '++id, vod_id, vod_name, watchedAt, playback_key',
      detailCache: '++id, cacheKey, cachedAt',
    });
    this.version(4).stores({
      favorites: '++id, vod_id, vod_name, addedAt',
      watchHistory: '++id, vod_id, vod_name, watchedAt, playback_key',
      detailCache: '++id, cacheKey, cachedAt',
      watchedEpisodes: '++id, vod_name',
    });
    // v5：精简续播逻辑——每个影片一条记录，以 `site:vod_id` 为键，
    // 只存上次观看的分集与进度。`&key` 唯一索引按 site:vod_id 去重。
    // 此处只改表结构；保留既有历史行（缺少 `key` 的行会被索引为未设置，
    // Dexie 的唯一索引不把这种情况视为冲突）。
    this.version(5).stores({
      favorites: '++id, vod_id, vod_name, addedAt',
      watchHistory: '++id, &key, vod_id, vod_name, watchedAt',
      detailCache: '++id, cacheKey, cachedAt',
      watchedEpisodes: '++id, vod_name',
    });
    // v6：为 v5 留下未建索引的行回填 `key`。不回填的话这些行对 `where('key')`
    // 查询（续播）不可见，却仍占用表，导致旧历史记录静默丢失。
    // 无法生成 key 的行（没有 vod_id）直接丢弃——它们本就无法访问。
    this.version(6)
      .stores({
        favorites: '++id, vod_id, vod_name, addedAt',
        watchHistory: '++id, &key, vod_id, vod_name, watchedAt',
        detailCache: '++id, cacheKey, cachedAt',
        watchedEpisodes: '++id, vod_name',
      })
      .upgrade(async (tx) => {
        const table = tx.table<WatchHistory>('watchHistory');
        const rows = await table.toArray();
        const orphans: number[] = [];
        const repairedByKey = new Map<string, WatchHistory>();

        for (const row of rows) {
          if (row.key) continue;
          const vodId = row.vod_id;
          if (vodId === undefined || vodId === null || vodId === '') {
            if (row.id != null) orphans.push(row.id);
            continue;
          }
          const key = `${row.site_key || 'default'}:${vodId}`;
          const candidate: WatchHistory = {
            ...row,
            key,
            watchedAt: row.watchedAt ?? Date.now(),
            episode: row.episode ?? null,
            progress: row.progress ?? 0,
            duration: row.duration ?? 0,
          };
          // 按生成的 key 去重：旧数据可能存在多行同 vod_id / site_key，直接 bulkPut 会撞
          // &key 唯一索引抛 ConstraintError，导致整个 upgrade 回滚、库打不开。保留 watchedAt 最新的一行。
          const existing = repairedByKey.get(key);
          if (!existing || (candidate.watchedAt ?? 0) > (existing.watchedAt ?? 0)) {
            repairedByKey.set(key, candidate);
          }
        }

        // 被同 key 新行取代的旧行也要删除，否则旧的无 key 行仍留在表里
        const keepIds = new Set(
          [...repairedByKey.values()].map((row) => row.id).filter((id): id is number => id != null),
        );
        for (const row of rows) {
          if (!row.key && row.id != null && !keepIds.has(row.id)) {
            orphans.push(row.id);
          }
        }

        try {
          if (repairedByKey.size > 0) await table.bulkPut([...repairedByKey.values()]);
          if (orphans.length > 0) await table.bulkDelete(orphans);
        } catch (error) {
          // 兜底：升级阶段的意外冲突不应让整个 upgrade 事务回滚、锁死所有 store
          console.warn('[db] v6 升级回填 watchHistory key 失败，已忽略：', error);
        }
      });
  }
}

export const db = new WarHutTVDatabase();
