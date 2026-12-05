import { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useToast } from '../../components/ToastProvider';
import { usePlayReducer } from './usePlayReducer';
import { useSourceSearch } from './useSourceSearch';
import { useSourceSwitch } from './useSourceSwitch';
import { useEpisodeNav } from './useEpisodeNav';
import { usePlaybackProgress } from './usePlaybackProgress';
import { useFavoriteToggle } from './useFavoriteToggle';
import { useDetailLoader } from './useDetailLoader';
import { watchedStore } from '../../store/watchedEpisodes';
import type { PlayControllerDeps } from './playContext';
import type { VideoDetail } from './types';

const EPISODES_PER_PAGE = 50;

/**
 * Composition root for the Play page.
 *
 * Formerly a 532-line god hook. Now it owns the shared refs/state and injects
 * them into focused sub-hooks (search / switch / episode / progress / favorite
 * / detail), each in its own file. Behaviour is unchanged — every mutation
 * still flows through the single `usePlayReducer` instance.
 */
export function usePlayController() {
  const { site, id } = useParams<{ site: string; id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { state, dispatch } = usePlayReducer();

  // Mirror the latest reducer state for use inside async callbacks without
  // stale-closure bugs (the former code relied on functional setState updates).
  const stateRef = useRef(state);
  // eslint-disable-next-line react-hooks/refs -- intentional "latest value" ref mirror
  stateRef.current = state;

  const optimizeStarted = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);
  const playRequestId = useRef(0);
  const switchRequestId = useRef(0);
  const sourceListRef = useRef<HTMLDivElement>(null);
  // Written by the effect below (never during render) so `useSourceSwitch` can
  // await the progress writer without mutating the deps object.
  const progressFlushRef = useRef<(() => Promise<void>) | null>(null);

  // 已观看集数列表（按剧集名 vod_name 聚合，换源天然同步）
  const [watchedEpisodes, setWatchedEpisodes] = useState<string[]>([]);

  const setCurrentTime = useCallback(
    (time: number) => dispatch({ type: 'patch', payload: { currentTime: time } }),
    [dispatch],
  );

  const deps: PlayControllerDeps = {
    state,
    dispatch,
    stateRef,
    toast,
    navigate,
    site,
    id,
    episodesPerPage: EPISODES_PER_PAGE,
    setCurrentTime,
    searchAbortRef,
    playRequestId,
    switchRequestId,
    optimizeStarted,
    sourceListRef,
    progressFlushRef,
  };

  const { streamSearch, startOptimize, invalidateOptimize } = useSourceSearch(deps);
  const { handleSourceSwitch } = useSourceSwitch(deps, streamSearch, invalidateOptimize);
  const { handleEpisodeClick, handleNextEpisode } = useEpisodeNav(deps);
  const { tick, flush, clearInvalidHistory } = usePlaybackProgress(deps);
  const { toggleFavorite } = useFavoriteToggle(deps);
  const { loadDetail } = useDetailLoader(deps, startOptimize);

  // Single-writer plumbing: let the source-switch hook flush the live playback
  // position into history *before* it swaps sources, so cross-source resume
  // (time + episode index) stays continuous. Synced in an effect — assigning
  // during render is a `react-hooks/refs` violation (and made CI fail).
  useEffect(() => {
    progressFlushRef.current = flush;
  }, [flush]);

  // 仅当「当前源 key」或「源列表 key 集合」变化时才考虑滚动。
  // sources 每次测速状态更新都会生成新数组，直接作依赖会让并发测速反复滚动，
  // 抢走用户手动滚动的位置；用稳定的 key 串做依赖即可消除这类噪声。
  const sourceKeys = useMemo(() => state.sources.map((s) => s.key).join(','), [state.sources]);
  useEffect(() => {
    const container = sourceListRef.current;
    if (!container) return;
    const active = container.querySelector('[data-active="true"]');
    if (!active) return;

    // 只有当前源元素确实不在可视区内才滚动；已在视野内时绝不打扰用户。
    const elRect = active.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const above = elRect.top < containerRect.top;
    const below = elRect.bottom > containerRect.bottom;
    if (!above && !below) return;

    const offset =
      elRect.top - containerRect.top - containerRect.height / 2 + elRect.height / 2;
    // 用 auto 而非 smooth：即时定位，不与用户滚动手势竞争动画。
    container.scrollBy({ top: offset, behavior: 'auto' });
  }, [state.currentSource, sourceKeys]);

  useEffect(() => {
    if (site && id) {
      optimizeStarted.current = false;
      loadDetail();
    }

    return () => {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
    };
  }, [site, id, loadDetail]);

  // 已观看集数：按剧集名(vod_name)聚合，换源时 vod_name 不变 → 标记自动同步
  const vodName = state.detail?.vod_name;
  useEffect(() => {
    if (!vodName) return;
    let cancelled = false;
    watchedStore.getWatched(vodName).then((list) => {
      if (!cancelled) setWatchedEpisodes(list);
    });
    return () => { cancelled = true; };
  }, [vodName]);

  useEffect(() => {
    const ep = state.currentEpisode;
    if (!vodName || !ep) return;
    let cancelled = false;
    watchedStore.markWatched(vodName, ep.name).then((list) => {
      if (!cancelled) setWatchedEpisodes(list);
    });
    return () => { cancelled = true; };
  }, [vodName, state.currentEpisode]);

  // 稳定回调身份：Play.tsx 里 SourcePanel/VideoInfo 用 React.memo 包裹，
  // currentTime 每 500ms 的 dispatch 不应让 50 个分集按钮跟着重绘。
  const setActiveTab = useCallback(
    (tab: 'episodes' | 'sources') => dispatch({ type: 'patch', payload: { activeTab: tab } }),
    [dispatch],
  );
  const setEpisodePage = useCallback(
    (page: number) => dispatch({ type: 'patch', payload: { episodePage: page } }),
    [dispatch],
  );

  // Interrupt an in-flight source optimization (Apple §3): invalidate the task
  // so its in-flight dispatches (especially the fallback) are dropped, then
  // clear the overlay state ourselves — the aborted task's finally is gated by
  // isCurrent() and won't do it.
  const stopOptimize = useCallback(() => {
    invalidateOptimize();
    dispatch({
      type: 'patch',
      payload: { isOptimizing: false, optimizeComplete: true, searchProgress: null, sourceLoading: false },
    });
  }, [invalidateOptimize, dispatch]);

  // 是否有下一集（供「下一集」按钮的禁用态使用）
  const hasNextEpisode = useMemo(() => {
    const eps = state.episodes;
    const cur = state.currentEpisode;
    if (!cur || eps.length === 0) return false;
    const idx = eps.findIndex((e) => e.name === cur.name);
    return idx !== -1 && idx + 1 < eps.length;
  }, [state.episodes, state.currentEpisode]);

  return {
    activeTab: state.activeTab,
    clearInvalidHistory,
    currentDetail:
      state.detail || { vod_id: id || '', vod_name: '', vod_pic: '', vod_play_url: '' } satisfies VideoDetail,
    currentEpisode: state.currentEpisode,
    currentTime: state.currentTime,
    detail: state.detail,
    episodePage: state.episodePage,
    episodeSwitching: state.episodeSwitching ?? false,
    episodes: state.episodes,
    episodesPerPage: EPISODES_PER_PAGE,
    handleEpisodeClick,
    handleNextEpisode,
    handleSourceSwitch,
    handleTimeUpdate: tick,
    handleFlush: flush,
    hasNextEpisode,
    isFavorite: state.isFavorite,
    isOptimizing: state.isOptimizing,
    loading: state.loading,
    optimizeComplete: state.optimizeComplete,
    playUrl: state.playUrl,
    searchProgress: state.searchProgress,
    setActiveTab,
    setEpisodePage,
    sourceListRef,
    sourceLoading: state.sourceLoading,
    sourceSwitching: state.sourceSwitching,
    sources: state.sources,
    stopOptimize,
    switchStartsFromZero: state.switchStartsFromZero,
    watchedEpisodes,
    currentSource: state.currentSource,
    site,
    toggleFavorite,
  };
}
