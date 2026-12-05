import { useCallback } from 'react';
import { favoritesStore } from '../../store/favorites';
import type { PlayControllerDeps } from './playContext';

/**
 * Toggle favorite state for the currently loaded detail.
 */
export function useFavoriteToggle(deps: PlayControllerDeps) {
  const { dispatch, stateRef, toast } = deps;

  const toggleFavorite = useCallback(async () => {
    const detail = stateRef.current.detail;
    if (!detail) return;
    // Optimistic: flip the heart in the same frame as the tap (Apple §1 —
    // feedback starts on pointer-down, not after the IndexedDB write).
    const previous = !!stateRef.current.isFavorite;
    const optimistic = !previous;
    dispatch({ type: 'patch', payload: { isFavorite: optimistic } });
    try {
      const result = await favoritesStore.toggle(detail);
      // Reconcile with the durable result (guards against concurrent toggles).
      if (result !== optimistic) dispatch({ type: 'patch', payload: { isFavorite: result } });
    } catch (error) {
      // Roll back on failure and tell the user — a silent heart flip that
      // reverts on reload is worse than an honest error.
      dispatch({ type: 'patch', payload: { isFavorite: previous } });
      console.warn('[favorites] toggle failed', error);
      toast('收藏失败，请重试', 'error');
    }
  }, [dispatch, stateRef, toast]);

  return { toggleFavorite };
}
