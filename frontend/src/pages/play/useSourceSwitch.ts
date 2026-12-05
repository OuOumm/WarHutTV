import { useCallback } from 'react';
import { getPlayableUrl, parseEpisodes, applyResumeProgress, episodePageIndex } from './playUtils';
import { getCachedDetail } from './playApi';
import { filterYellowItems } from '../../utils/filter';
import type { SearchSiteData, VideoDetail } from './types';
import type { PlayControllerDeps } from './playContext';

/**
 * Switch the active playback source without remounting the player.
 * Preserves request ordering via `switchRequestId` so a stale switch can't
 * clobber a newer one.
 */
export function useSourceSwitch(
  deps: PlayControllerDeps,
  streamSearch: (wd: string) => Promise<SearchSiteData[]>,
  // 手动换源时作废旧优选任务：旧任务的异步 fallback 不得覆盖用户刚点的源。
  invalidateOptimize?: () => void,
) {
  const { dispatch, stateRef, setCurrentTime, toast } = deps;
  // 把异步回调里用到的 deps 字段提前解构成局部量，避免 exhaustive-deps
  // 因为 deps.xxx 形式而产生「缺失依赖」告警（ref 本身身份稳定）。
  const { switchRequestId, progressFlushRef, episodesPerPage, site, id } = deps;

  const handleSourceSwitch = useCallback(
    async (sourceKey: string) => {
      const currentSource = stateRef.current.currentSource;
      if (sourceKey === currentSource) return;
      const requestId = ++switchRequestId.current;
      // 换源先作废在途优选：旧源的异步续播（fallback）不得覆盖这次手动切换。
      invalidateOptimize?.();
      // 立即给出视觉反馈（spinner / 高亮）。放在 await 之前，消除点按死感。
      // `currentSource` 仍由 applySource 独占：只有新源真正加载完才改写，
      // 失败时不会让「显示的源」与「实际播放的源」脱节。
      dispatch({ type: 'patch', payload: { sourceSwitching: true, switchStartsFromZero: false } });
      // 持久化旧源实时进度后再查续播点：这是写前读屏障，
      // 防止换源读到过期历史而错误地从 0:00 续播。保留为屏障，但排在反馈之后。
      await progressFlushRef.current?.();
      // flush 期间用户可能又点了别的源：旧请求到此为止，不继续查源/写回。
      if (requestId !== switchRequestId.current) return;
      try {
        let siteData: SearchSiteData | undefined;
        const searchDataCache = stateRef.current.searchDataCache;
        if (searchDataCache && Array.isArray(searchDataCache)) {
          siteData = searchDataCache.find((item) => item.site_key === sourceKey);
        }
        if (!siteData) {
          const freshData = await streamSearch(stateRef.current.detail?.vod_name || '');
          if (requestId !== switchRequestId.current) return;
          if (freshData) {
            dispatch({ type: 'patch', payload: { searchDataCache: freshData } });
            siteData = freshData.find((item) => item.site_key === sourceKey);
          }
        }
        if (!siteData?.list || siteData.list.length === 0) {
          toast('该播放源暂无可用数据', 'error');
          return;
        }
        const filteredList = filterYellowItems(siteData.list);
        if (requestId !== switchRequestId.current) return;
        if (filteredList.length === 0) {
          toast('该播放源内容不可用', 'error');
          return;
        }
        const item = filteredList[0];
        const newDetail = await getCachedDetail(sourceKey, item.vod_id);
        if (requestId !== switchRequestId.current) return;
        if (!newDetail) {
          toast('无法加载该播放源详情', 'error');
          return;
        }
        const epList = newDetail.vod_play_url ? parseEpisodes(newDetail.vod_play_url) : [];
        const resumeEp = await applyResumeProgress(setCurrentTime, toast, site, id, epList);
        const url = epList.length > 0 ? await getPlayableUrl(resumeEp?.url || epList[0].url) : '';
        if (requestId !== switchRequestId.current) return;
        dispatch({
          type: 'applySource',
          source: {
            key: sourceKey,
            detail: newDetail as VideoDetail,
            episodes: epList,
            playUrl: url,
            currentEpisode: resumeEp,
          },
          activeTab: 'episodes',
        });
        dispatch({ type: 'patch', payload: { episodePage: episodePageIndex(epList, resumeEp, episodesPerPage) } });
      } catch (err) {
        console.error('切换源失败:', err);
        toast('切换源失败', 'error');
      } finally {
        // Only the latest switch request is allowed to clear the flag, so a
        // stale (superseded) request can never flicker the UI back to idle.
        if (requestId === switchRequestId.current) {
          dispatch({ type: 'patch', payload: { sourceSwitching: false } });
        }
      }
    },
    [dispatch, streamSearch, setCurrentTime, toast, stateRef, switchRequestId, progressFlushRef, episodesPerPage, site, id, invalidateOptimize],
  );

  return { handleSourceSwitch };
}
