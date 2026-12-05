import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { streamSearchResults } from '../../api/searchStream';
import { getPlayableUrl, parseEpisodes, parseSpeed, pickProbeUrl, applyResumeProgress, episodePageIndex } from './playUtils';
import { getCachedDetail } from './playApi';
import { filterYellowItems, isExactMatch, isExactMatchEnabled } from '../../utils/filter';
import type {
  Episode,
  SearchSiteData,
  SourceItem,
  SpeedTestResultWithDetail,
  VideoDetail,
} from './types';
import type { PlayControllerDeps } from './playContext';

/**
 * SSE source search + speed-test optimization.
 *
 * Extracted from the former god hook. Owns `streamSearch` (the streaming
 * search with abort + 30s timeout, cached to sessionStorage) and
 * `startOptimize` (builds the candidate source list, measures each, and
 * applies the best). All mutations still go through the shared reducer.
 */
export function useSourceSearch(deps: PlayControllerDeps) {
  const { dispatch, toast, site, id, setCurrentTime } = deps;

  // Optimization finishes with a couple of cosmetic delays so the UI can show
  // the "done" state before the spinner disappears. They used to be bare
  // `setTimeout`s: navigating away mid-optimization then dispatched into an
  // unmounted component and leaked the timers, so every one is tracked here and
  // cleared on unmount.
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // 优选任务递增编号：换源 / 重新进入页面会作废当前优选，
  // 过期任务的异步续播（fallback）不得覆盖新任务已应用的结果。
  const optimizeRequestId = useRef(0);
  // 优选专用 SSE 控制器：与手动换源使用的 searchAbortRef 完全隔离，
  // 换源中断不会误伤优选，优选也不会取消正在进行的换源搜索。
  const optimizeAbortRef = useRef<AbortController | null>(null);
  const later = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timersRef.current = timersRef.current.filter((entry) => entry !== timer);
      fn();
    }, ms);
    timersRef.current.push(timer);
  }, []);

  useEffect(
    () => () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
    },
    [],
  );

  // SSE search with abort + 30s timeout, caching results in sessionStorage.
  const streamSearch = useCallback(
    // 可选 abortRef：手动换源传自己的独立控制器；优选走下方专用控制器，
    // 两者不再共用 searchAbortRef，避免换源 abort 掉优选、或优选覆盖换源结果。
    (wd: string, abortRef?: MutableRefObject<AbortController | null>): Promise<SearchSiteData[]> => {
      return new Promise((resolve) => {
        const ownerRef = abortRef ?? deps.searchAbortRef;
        ownerRef.current?.abort();
        const controller = new AbortController();
        ownerRef.current = controller;
        const allResults: SearchSiteData[] = [];
        let settled = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          if (ownerRef.current === controller) ownerRef.current = null;
          resolve(allResults);
        };

        const timeoutId = setTimeout(() => {
          // The socket may still be open after the backend finishes; abort it
          // so we don't keep a dead stream around for the rest of the session.
          console.warn('Play: search timeout, resolving with partial results');
          controller.abort();
          finish();
        }, 30000);

        streamSearchResults<SearchSiteData>(
          wd,
          {
            onStart: (data) =>
              dispatch({
                type: 'patch',
                payload: { searchProgress: { completed: 0, total: data.site_count, currentSite: '' } },
              }),
            onResult: (data) => {
              const siteResult = data.data;
              if (siteResult) allResults.push(siteResult);
              dispatch({
                type: 'patch',
                payload: {
                  searchProgress: {
                    completed: data.completed,
                    total: data.total,
                    currentSite: data.name,
                  },
                },
              });
            },
            // Discarded/timed-out sources still count toward the total so the
            // overlay never stalls on a dead source.
            onErrorEvent: (data) =>
              dispatch({
                type: 'patch',
                payload: {
                  searchProgress: {
                    completed: data.completed ?? 0,
                    total: data.total ?? 0,
                    currentSite: data.discarded ? `${data.name} 超时丢弃` : (data.name || '失败'),
                  },
                },
              }),
            onDone: () => {
              try {
                sessionStorage.setItem(`search_results:${wd}`, JSON.stringify(allResults));
              } catch (err) {
                console.warn('Play: failed to cache search results', err);
              }
              finish();
            },
            onTimeout: finish,
          },
          { signal: controller.signal },
        ).catch((err: unknown) => {
          if (!controller.signal.aborted) {
            console.warn('Play: stream search failed', err);
          }
          finish();
        });
      });
    },
    [dispatch, deps.searchAbortRef],
  );

  const startOptimize = useCallback(
    async (title: string, initialEpisodes: Episode[]) => {
      // 每次优选领取唯一编号；换源通过 invalidateOptimize() 让旧任务过期。
      // 过期任务即便异步流程仍在跑，也不得 dispatch 任何结果（尤其 fallback），
      // 否则旧源的续播会覆盖用户刚点的新源。
      const requestId = ++optimizeRequestId.current;
      const isCurrent = () => requestId === optimizeRequestId.current;

      dispatch({
        type: 'patch',
        payload: { sourceLoading: true, searchProgress: { completed: 0, total: 0, currentSite: '' } },
      });

      try {
        let data: SearchSiteData[] | null = null;
        try {
          const cached = sessionStorage.getItem(`search_results:${title}`);
          if (cached) data = JSON.parse(cached) as SearchSiteData[];
        } catch (err) {
          console.warn('Play: failed to parse sessionStorage cache', err);
        }

        // 用优选专用控制器发 SSE，不再抢占换源的 searchAbortRef。
        if (!data) data = await streamSearch(title, optimizeAbortRef);
        if (!isCurrent()) return;

        const playFallback = async () => {
          const targetEp = await applyResumeProgress(setCurrentTime, toast, site, id, initialEpisodes);
          // 续播读取是异步的，期间可能已被换源作废；写回前再校验一次。
          if (!isCurrent()) return;
          if (targetEp?.url) {
            const url = await getPlayableUrl(targetEp.url);
            if (!isCurrent()) return;
            dispatch({ type: 'patch', payload: { playUrl: url, switchStartsFromZero: false } });
          }
          dispatch({ type: 'patch', payload: { currentEpisode: targetEp, episodePage: episodePageIndex(initialEpisodes, targetEp, deps.episodesPerPage) } });
        };

        if (!data || !Array.isArray(data) || data.length === 0) {
          await playFallback();
          if (!isCurrent()) return;
          dispatch({ type: 'patch', payload: { optimizeComplete: true, searchProgress: null } });
          later(() => dispatch({ type: 'patch', payload: { isOptimizing: false } }), 500);
          return;
        }

        // 「精确匹配」默认关闭，是否与手动换源保持一致由用户开关决定：
        // 只有用户显式开启（localStorage 'searchExactMatch' === 'true'）时才做精确过滤，
        // 否则仅过滤黄色内容，避免把「凡人修仙传」这类片名的全部候选源误删。
        let exactMatchEnabled = false;
        try {
          exactMatchEnabled = isExactMatchEnabled(localStorage.getItem('searchExactMatch'));
        } catch (err) {
          console.warn('Play: failed to read exact-match preference', err);
        }

        const sourceList: SourceItem[] = [];
        data.forEach((item) => {
          if (item?.list && item.list.length > 0) {
            let filteredList = filterYellowItems(item.list);
            if (exactMatchEnabled) {
              filteredList = filteredList.filter((entry) => isExactMatch(entry.vod_name || '', title));
            }
            if (filteredList.length === 0) return;

            const firstItem = filteredList[0];
            sourceList.push({
              key: item.site_key,
              name: firstItem.source_name || item.name || item.site_key,
              poster: firstItem.vod_pic,
              episodeCount: filteredList.length,
              speed: null,
              status: 'pending' as const,
              vodId: firstItem.vod_id,
            });
          }
        });

        if (sourceList.length === 0) {
          await playFallback();
          if (!isCurrent()) return;
          dispatch({ type: 'patch', payload: { optimizeComplete: true, searchProgress: null } });
          later(() => dispatch({ type: 'patch', payload: { isOptimizing: false } }), 500);
          return;
        }

        dispatch({
          type: 'patch',
          payload: { sources: sourceList, searchDataCache: data, sourceLoading: false, searchProgress: null },
        });

        if (sourceList.length === 1) {
          const onlySource = sourceList[0];
          const siteData = data.find((item) => item.site_key === onlySource.key);
          if (siteData?.list && siteData.list.length > 0) {
            const onlyDetail = await getCachedDetail(onlySource.key, onlySource.vodId);
            if (!isCurrent()) return;
            if (onlyDetail) {
              const epList = onlyDetail.vod_play_url ? parseEpisodes(onlyDetail.vod_play_url) : [];
              const targetEp = await applyResumeProgress(setCurrentTime, toast, site, id, epList);
              if (!isCurrent()) return;
              const url = targetEp ? await getPlayableUrl(targetEp.url) : '';
              if (!isCurrent()) return;
              dispatch({
                type: 'applySource',
                source: {
                  key: onlySource.key,
                  detail: onlyDetail,
                  episodes: epList,
                  playUrl: url,
                  currentEpisode: targetEp,
                },
              });
              // currentEpisode is now part of applySource; only the page needs a patch.
              dispatch({ type: 'patch', payload: { episodePage: episodePageIndex(epList, targetEp, deps.episodesPerPage) } });
            }
          }
          dispatch({ type: 'patch', payload: { optimizeComplete: true, searchProgress: null } });
          later(() => dispatch({ type: 'patch', payload: { isOptimizing: false } }), 500);
          return;
        }

        const testPromises = sourceList.map(async (source, index) => {
          if (!isCurrent()) return null;
          dispatch({ type: 'setSourceStatus', index, status: 'testing' });

          try {
            const siteData = data!.find((item) => item.site_key === source.key);
            if (siteData?.list && siteData.list.length > 0) {
              const vodDetail = await getCachedDetail(source.key, source.vodId);
              if (!isCurrent()) return null;
              // Pick the first playable URL across *all* lines (线路) instead of
              // only the first entry of the first line, and don't require
              // `.m3u8`: HLS is the common case but direct mp4 sources exist and
              // used to be skipped entirely, so their source showed no speed.
              const epUrl = pickProbeUrl(vodDetail?.vod_play_url);
              if (epUrl) {
                const { testVideoSpeed } = await import('../../utils/speedtest');
                const result = await testVideoSpeed(epUrl);
                if (!isCurrent()) return null;
                dispatch({ type: 'setSourceStatus', index, status: 'done', speed: result });
                return { source, result, vodDetail } as SpeedTestResultWithDetail;
              }
            }
            if (!isCurrent()) return null;
            dispatch({ type: 'setSourceStatus', index, status: 'done' });
          } catch (err) {
            console.warn(`Play: speed test failed for source ${source.key}`, err);
            if (isCurrent()) dispatch({ type: 'setSourceStatus', index, status: 'error' });
          }
          return null;
        });

        const results = await Promise.allSettled(testPromises);
        if (!isCurrent()) return;
        const validResults: SpeedTestResultWithDetail[] = [];
        for (const result of results) {
          if (result.status === 'fulfilled' && result.value !== null) {
            validResults.push(result.value);
          }
        }

        const applyPicked = async (picked: { key: string; detail: VideoDetail }) => {
          const epList = picked.detail.vod_play_url ? parseEpisodes(picked.detail.vod_play_url) : [];
          const targetEp = await applyResumeProgress(setCurrentTime, toast, site, id, epList);
          if (!isCurrent()) return;
          const url = targetEp ? await getPlayableUrl(targetEp.url) : '';
          if (!isCurrent()) return;
          dispatch({
            type: 'applySource',
            source: {
              key: picked.key,
              detail: picked.detail,
              episodes: epList,
              playUrl: url,
              currentEpisode: targetEp,
            },
          });
          // currentEpisode is now part of applySource; only the page needs a patch.
          dispatch({ type: 'patch', payload: { episodePage: episodePageIndex(epList, targetEp, deps.episodesPerPage) } });
        };

        if (validResults.length > 0) {
          validResults.sort((a, b) => parseSpeed(b.result.loadSpeed) - parseSpeed(a.result.loadSpeed));
          const best = validResults[0];
          if (!isCurrent()) return;
          toast(`已选择最佳源: ${best.source.name} (${best.result.loadSpeed})`);
          if (best.vodDetail) await applyPicked({ key: best.source.key, detail: best.vodDetail });
        } else if (sourceList.length > 0) {
          const firstSource = sourceList[0];
          if (!isCurrent()) return;
          toast(`测速失败，使用默认源: ${firstSource.name}`);
          const siteData = data.find((item) => item.site_key === firstSource.key);
          if (siteData?.list && siteData.list.length > 0) {
            const detail = await getCachedDetail(firstSource.key, firstSource.vodId);
            if (isCurrent() && detail) await applyPicked({ key: firstSource.key, detail });
          }
        } else {
          await playFallback();
        }
    } catch (err) {
      console.error('优选失败:', err);
      // 过期任务的异常也不得写回续播：核心是别让旧源 fallback 覆盖新源。
      if (!isCurrent()) return;
      const targetEp = await applyResumeProgress(setCurrentTime, toast, site, id, initialEpisodes);
      if (!isCurrent()) return;
      if (targetEp?.url) {
        const url = await getPlayableUrl(targetEp.url);
        if (!isCurrent()) return;
        dispatch({ type: 'patch', payload: { playUrl: url, switchStartsFromZero: false } });
      }
      dispatch({ type: 'patch', payload: { currentEpisode: targetEp, episodePage: episodePageIndex(initialEpisodes, targetEp, deps.episodesPerPage) } });
    } finally {
        // 仅当前任务允许收尾：过期任务连 finally 的全局标志都不能碰。
        if (isCurrent()) {
          dispatch({
            type: 'patch',
            payload: { sourceLoading: false, optimizeComplete: true, searchProgress: null },
          });
          // 统一走 later() 登记定时器：否则卸载/重新进入页面后仍会 dispatch，
          // 绕过 unmount 清理并把新页面的 isOptimizing 错误地复位。
          later(() => dispatch({ type: 'patch', payload: { isOptimizing: false } }), 800);
        }
      }
    },
    [site, id, toast, setCurrentTime, streamSearch, dispatch, deps.episodesPerPage, later],
  );

  // 换源 / 重新进入页面时调用：作废当前优选并中断其专用 SSE，
  // 让所有在途 dispatch（尤其 fallback）被 isCurrent() 挡下。
  const invalidateOptimize = useCallback(() => {
    optimizeRequestId.current += 1;
    optimizeAbortRef.current?.abort();
    optimizeAbortRef.current = null;
  }, []);

  return { streamSearch, startOptimize, invalidateOptimize };
}
