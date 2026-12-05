import { db } from './db';

/**
 * 逐集“已观看”记录，以 `vod_name`（剧名）而非 `vod_id` 为键。
 * 这是有意为之：切换播放源会改变 `vod_id` 但剧名不变，
 * 因此以剧名聚合的观看集合天然能在各播放源间保持同步。
 * 跨播放源通过分集名匹配，用于驱动分集列表中的高亮。
 */

// 轻量发布订阅：仿 favorites.ts，让跨组件的观看状态在写入后即时同步
const watchedListeners = new Set<() => void>();

/** 订阅观看记录变化，返回取消订阅函数。 */
export function subscribeWatched(fn: () => void): () => void {
  watchedListeners.add(fn);
  return () => {
    watchedListeners.delete(fn);
  };
}

function emitWatchedChanged() {
  watchedListeners.forEach((fn) => fn());
}

export const watchedStore = {
  /** 返回指定剧名的已观看分集名列表。 */
  async getWatched(vodName: string): Promise<string[]> {
    if (!vodName) return [];
    const rec = await db.watchedEpisodes.where('vod_name').equals(vodName).first();
    return rec?.episodes ?? [];
  },

  /** 将某分集标记为已观看，返回更新后的完整观看列表。 */
  async markWatched(vodName: string, episodeName: string): Promise<string[]> {
    if (!vodName || !episodeName) return [];
    // vod_name 不是唯一索引，把存在性检查和写入放进同一个读写事务，避免并发连点丢集或产生重复行
    let changed = false;
    const result = await db.transaction('rw', db.watchedEpisodes, async () => {
      const rec = await db.watchedEpisodes.where('vod_name').equals(vodName).first();
      if (!rec) {
        const episodes = [episodeName];
        await db.watchedEpisodes.add({ vod_name: vodName, episodes, updatedAt: Date.now() });
        changed = true;
        return episodes;
      }
      if (rec.episodes.includes(episodeName)) return rec.episodes;
      const episodes = [...rec.episodes, episodeName];
      await db.watchedEpisodes.update(rec.id!, { episodes, updatedAt: Date.now() });
      changed = true;
      return episodes;
    });
    // 事务提交后再通知订阅者，避免监听器读到未提交的数据
    if (changed) emitWatchedChanged();
    return result;
  },

  /** 清空指定剧集的观看记录。 */
  async clear(vodName: string): Promise<void> {
    if (!vodName) return;
    await db.watchedEpisodes.where('vod_name').equals(vodName).delete();
    emitWatchedChanged();
  },

  /** 清空全部观看记录。 */
  async clearAll(): Promise<void> {
    await db.watchedEpisodes.clear();
    emitWatchedChanged();
  },
};
