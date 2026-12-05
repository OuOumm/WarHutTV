import { db } from './db';
import type { Favorite } from './db';
import type { VideoItem } from '../types';

/**
 * 轻量发布订阅：让任何已挂载的卡片都能在其他位置（例如另一张卡片或页面切换收藏）发生变化时即时响应，无需轮询。
 */
const favoritesListeners = new Set<() => void>();
export function subscribeFavorites(fn: () => void): () => void {
  favoritesListeners.add(fn);
  return () => {
    favoritesListeners.delete(fn);
  };
}
function emitFavoritesChanged() {
  favoritesListeners.forEach((fn) => fn());
}

/**
 * 统一收藏键的格式。各视频源数据不一致：API 列表里的 `vod_id` 是数字，
 * 而播放路由存的是字符串（URL 参数）。Dexie 的 `.equals()` 严格区分类型，
 * 数字 42 和字符串 "42" 永不相等——这曾导致历史页里已收藏的影片显示为空心。
 * 这里统一用字符串形式存储和比较来修复该问题。
 */
function normId(id: string | number): string {
  return String(id);
}

export const favoritesStore = {
  async add(video: VideoItem): Promise<void> {
    const id = normId(video.vod_id);
    // vod_id 不是唯一索引，把存在性检查和写入放进同一个读写事务，避免快速双击产生重复收藏
    let added = false;
    await db.transaction('rw', db.favorites, async () => {
      const exists = await db.favorites.where('vod_id').equals(id).first();
      if (!exists) {
        await db.favorites.add({
          ...video,
          vod_id: id,
          addedAt: Date.now(),
        });
        added = true;
      }
    });
    // 通知放在事务外：事务提交后再 emit，避免监听器读到未提交的数据
    if (added) emitFavoritesChanged();
  },

  async remove(vodId: string | number): Promise<void> {
    await db.favorites.where('vod_id').equals(normId(vodId)).delete();
    emitFavoritesChanged();
  },

  async toggle(video: VideoItem): Promise<boolean> {
    const id = normId(video.vod_id);
    const exists = await db.favorites.where('vod_id').equals(id).first();
    if (exists) {
      await this.remove(id);
      return false;
    } else {
      await this.add(video);
      return true;
    }
  },

  async isFavorite(vodId: string | number): Promise<boolean> {
    const id = normId(vodId);
    if (await db.favorites.where('vod_id').equals(id).first()) return true;
    // 兼容早期在 vod_id 统一为字符串之前写入的旧记录。
    if (id !== vodId) {
      return !!(await db.favorites.where('vod_id').equals(vodId).first());
    }
    return false;
  },

  async getAll(): Promise<Favorite[]> {
    return db.favorites.orderBy('addedAt').reverse().toArray();
  },

  async clear(): Promise<void> {
    await db.favorites.clear();
    emitFavoritesChanged();
  },
};
