import { useCallback } from 'react';
import { getPlayableUrl } from './playUtils';
import type { Episode } from './types';
import type { PlayControllerDeps } from './playContext';

/**
 * Episode selection → playable URL resolution.
 * Guards against out-of-order clicks with `playRequestId`.
 *
 * Every episode produced by `parseEpisodes` carries its own URL (ADR-0001:
 * the client is the sole parser). A missing URL means malformed upstream data,
 * so we surface a clear message instead of calling a server-side fallback that
 * would have to re-parse the same payload — a second, divergent implementation.
 */
export function useEpisodeNav(deps: PlayControllerDeps) {
  const { dispatch, toast, stateRef } = deps;

  const handleEpisodeClick = useCallback(
    (ep: Episode) => {
      const requestId = ++deps.playRequestId.current;
      // 同步派发：标题与分集高亮立即切到目标集，并点亮 episodeSwitching 反馈，
      // 消除等待 getPlayableUrl 期间的「点了没反应」空窗。
      // 此时不碰 playUrl/currentTime：旧视频继续播放，URL 就绪后一次性切换。
      dispatch({
        type: 'patch',
        payload: { currentEpisode: ep, episodeSwitching: true },
      });
      // URL 就绪后应用：currentTime + playUrl + switchStartsFromZero 合并到同一次
      // dispatch，并顺手清掉 episodeSwitching。switchStartsFromZero=true 告知 Player
      // 本次是「切集」而非换源，不要回退到上一集的 video.currentTime。
      const apply = (url: string) => {
        if (requestId !== deps.playRequestId.current) return;
        dispatch({
          type: 'patch',
          payload: {
            currentEpisode: ep,
            currentTime: 0,
            playUrl: url,
            switchStartsFromZero: true,
            episodeSwitching: false,
          },
        });
      };
      const fail = (err: unknown) => {
        console.warn('Play: failed to resolve episode URL', err);
        // 只有最新请求才负责复位；过期失败的点击不得清掉新请求的 loading。
        if (requestId !== deps.playRequestId.current) return;
        toast('切换分集失败，请重试', 'error');
        dispatch({ type: 'patch', payload: { episodeSwitching: false } });
      };
      if (!ep.url) {
        toast('该分集缺少播放地址，可能上游数据异常', 'error');
        dispatch({ type: 'patch', payload: { episodeSwitching: false } });
        return;
      }
      getPlayableUrl(ep.url).then(apply, fail);
    },
    [dispatch, toast, deps.playRequestId],
  );

  /**
   * Jump to the episode immediately after the current one.
   * Returns false when there is no next episode (or no selection yet).
   */
  const handleNextEpisode = useCallback((): boolean => {
    const eps = stateRef.current.episodes;
    const cur = stateRef.current.currentEpisode;
    if (!cur || eps.length === 0) return false;
    const idx = eps.findIndex((e) => e.name === cur.name);
    if (idx === -1 || idx + 1 >= eps.length) return false;
    handleEpisodeClick(eps[idx + 1]);
    return true;
  }, [stateRef, handleEpisodeClick]);

  return { handleEpisodeClick, handleNextEpisode };
}
