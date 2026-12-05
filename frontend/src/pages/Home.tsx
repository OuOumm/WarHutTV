import { useState, useEffect, useRef, useMemo, useCallback, useContext, memo } from 'react';
import { Link } from 'react-router-dom';
import VideoCard from '../components/VideoCard';
import ScrollableRow from '../components/ScrollableRow';
import PageContainer from '../components/PageContainer';
import VideoGrid from '../components/VideoGrid';
import { HomeTabContext } from '../components/Layout';
import { getDoubanCategories } from '../api/douban';
import { getBangumiCalendar } from '../api/bangumi';
import { historyStore } from '../store/history';
import { favoritesStore } from '../store/favorites';
import { apiCacheStore } from '../store/apiCache';
import { useConfig } from '../store/config';
import type { DoubanItem, DoubanResult, BangumiCalendarData, VideoItem } from '../types';
import type { Favorite, WatchHistory } from '../store/db';

// Section with scroll reveal. `immediate` skips the IntersectionObserver for
// panels that begin hidden (display:none): an observer attached while hidden
// never fires, so when the panel is shown the section would stay invisible
// forever. Favorites uses this because both tabs now stay mounted.
const Section = ({ children, className = '', immediate = false }: {
  children: React.ReactNode;
  className?: string;
  immediate?: boolean;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(immediate);

  useEffect(() => {
    if (immediate) return;
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } },
      { threshold: 0.1, rootMargin: '50px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate]);

  return (
    <div
      ref={ref}
      className={`transition-all duration-500 ease-out ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'
      } ${className}`}
    >
      {children}
    </div>
  );
};

const SectionHeader = ({ title, href, icon }: { title: string; href?: string; icon?: React.ReactNode }) => (
  <div className="mb-4 flex items-center justify-between">
    <h2 className="text-xl font-bold text-text flex items-center gap-2.5">
      {icon && <span className="text-primary/80">{icon}</span>}
      {title}
    </h2>
    {href && (
      <Link to={href} className="flex items-center text-sm text-muted hover:text-primary transition-colors duration-200 group/link">
        查看更多
        <svg className="w-4 h-4 ml-1 transition-transform duration-200 group-hover/link:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
      </Link>
    )}
  </div>
);

// Section icons - 提取为静态常量，避免每次渲染重新创建
const FilmIcon = memo(() => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
  </svg>
));

const TvIcon = memo(() => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
));

const StarIcon = memo(() => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
  </svg>
));

const ClockIcon = memo(() => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
));

const Home = () => {
  const { activeTab } = useContext(HomeTabContext);
  const [hotMovies, setHotMovies] = useState<DoubanItem[]>([]);
  const [hotTvShows, setHotTvShows] = useState<DoubanItem[]>([]);
  const [hotVariety, setHotVariety] = useState<DoubanItem[]>([]);
  const [bangumiData, setBangumiData] = useState<BangumiCalendarData[]>([]);
  const [continueWatching, setContinueWatching] = useState<WatchHistory[]>([]);
  const [favoriteItems, setFavoriteItems] = useState<Favorite[]>([]);
  const [loading, setLoading] = useState(true);
  // Distinguish "genuinely empty" from "all sources failed" — a network outage
  // must not be dressed up as the friendly welcome empty state (§13 error feedback).
  const [loadFailed, setLoadFailed] = useState(false);
  // After the first entrance animation finishes, mark the panels so subsequent
  // tab switches (display:none -> shown) don't replay ~88 card/section entrance
  // animations — a major source of toggle lag that worsened with every switch.
  const [entranceDone, setEntranceDone] = useState(false);
  const { siteName } = useConfig();

  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => setEntranceDone(true), 800);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    void loadCachedData();
    void refreshData();
  }, []);

  /**
   * Paint from the persisted API cache before the network round-trips finish.
   *
   * The old version read `localStorage['douban_cache_…']` / `['bangumi_calendar']`,
   * but nothing has written those keys since the caches moved to IndexedDB
   * (`apiCacheStore`), so the branch never hit and the home page always waited
   * for three sequential requests before showing anything.
   */
  const loadCachedData = async () => {
    const [movies, tv, variety, bangumi] = await Promise.allSettled([
      apiCacheStore.get<DoubanResult>('douban', 'cat:movie:热门:全部:20:0'),
      apiCacheStore.get<DoubanResult>('douban', 'cat:tv:tv:tv:20:0'),
      apiCacheStore.get<DoubanResult>('douban', 'cat:tv:show:show:20:0'),
      apiCacheStore.get<BangumiCalendarData[]>('bangumi', 'calendar'),
    ]);

    let hasCache = false;
    if (movies.status === 'fulfilled' && movies.value?.list?.length) {
      setHotMovies(movies.value.list);
      hasCache = true;
    }
    if (tv.status === 'fulfilled' && tv.value?.list?.length) {
      setHotTvShows(tv.value.list);
      hasCache = true;
    }
    if (variety.status === 'fulfilled' && variety.value?.list?.length) {
      setHotVariety(variety.value.list);
      hasCache = true;
    }
    if (bangumi.status === 'fulfilled' && bangumi.value?.length) {
      setBangumiData(bangumi.value);
      hasCache = true;
    }
    // Render cached content immediately instead of waiting for the network
    // refresh — the loading gate used to keep the skeleton up until every
    // remote request settled, defeating the local cache.
    if (hasCache) setLoading(false);
  };

  const refreshData = async () => {
    // All three 豆瓣 requests are independent: fire them together instead of
    // waiting for movie+tv before even starting the variety request.
    const [primary, varietyRes] = await Promise.all([
      Promise.allSettled([
        getDoubanCategories({ kind: 'movie', category: '热门', type: '全部' }),
        getDoubanCategories({ kind: 'tv', category: 'tv', type: 'tv' }),
        getDoubanCategories({ kind: 'tv', category: 'show', type: 'show' }),
      ]),
      getBangumiCalendar().catch((error) => {
        console.warn('[home] bangumi calendar failed', error);
        return [] as BangumiCalendarData[];
      }),
    ]);

    const [movieRes, tvRes, showRes] = primary;
    if (movieRes.status === 'fulfilled' && movieRes.value.code === 200) setHotMovies(movieRes.value.list);
    if (tvRes.status === 'fulfilled' && tvRes.value.code === 200) setHotTvShows(tvRes.value.list);
    if (showRes.status === 'fulfilled' && showRes.value.code === 200) setHotVariety(showRes.value.list);
    if (varietyRes.length) setBangumiData(varietyRes);

    // If every remote source failed on a cold start (no cached titles to fall
    // back on), surface an error state instead of the welcome empty state.
    const allFailed = [movieRes, tvRes, showRes].every(
      (r) => r.status === 'rejected' || (r.status === 'fulfilled' && r.value.code !== 200),
    );
    // Cache may already have populated content via loadCachedData; read the
    // persisted cache directly rather than the stale state snapshot in this
    // mount-time closure.
    const cachedOk = await Promise.all([
      apiCacheStore.get<DoubanResult>('douban', 'cat:movie:热门:全部:20:0'),
      apiCacheStore.get<DoubanResult>('douban', 'cat:tv:tv:tv:20:0'),
    ]).then(([a, b]) => !!a?.list?.length || !!b?.list?.length).catch(() => false);
    setLoadFailed(allFailed && !cachedOk);

    // Local reads run in parallel with the network work above and don't gate
    // the first paint.
    void historyStore.getRecent(20).then(setContinueWatching).catch(() => {});
    void favoritesStore.getAll().then(setFavoriteItems).catch(() => {});

    setLoading(false);
  };

  // 使用 useMemo 缓存今日番剧数据，避免每次渲染重新计算
  const todayBangumi = useMemo(() => {
    const today = new Date();
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const currentWeekday = weekdays[today.getDay()];
    const todayData = bangumiData.find((item) => item.weekday.en === currentWeekday);
    return todayData?.items || [];
  }, [bangumiData]);

  // Two-step destructive confirm (§16 Agency/Forgiveness). The first click arms
  // the button ("确认清空？") and a timer disarms it after 5s; only a second
  // click within that window clears. No data is touched until confirmation.
  const [confirmClear, setConfirmClear] = useState<'history' | 'favorites' | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const armClear = useCallback((which: 'history' | 'favorites') => {
    setConfirmClear(which);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirmClear(null), 5000);
  }, []);

  useEffect(() => () => {
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
  }, []);

  const handleClearHistory = useCallback(async () => {
    if (confirmClear !== 'history') { armClear('history'); return; }
    await historyStore.clear();
    setContinueWatching([]);
    setConfirmClear(null);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
  }, [confirmClear, armClear]);

  const handleClearFavorites = useCallback(async () => {
    if (confirmClear !== 'favorites') { armClear('favorites'); return; }
    await favoritesStore.clear();
    setFavoriteItems([]);
    setConfirmClear(null);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
  }, [confirmClear, armClear]);

  // Stable handlers passed straight to VideoCard's `onDelete` (typed
  // (video) => void) so the card's memo isn't broken by a fresh inline
  // closure on every parent render.
  const handleRemoveFromHistory = useCallback(async (video: VideoItem) => {
    // VideoCard passes the underlying WatchHistory row at runtime; read the
    // stable site:vod_id key fields so we delete exactly this record instead
    // of every history row sharing the same vod_name (the old removeByName
    // bug that cross-deleted same-named titles).
    const wh = video as unknown as WatchHistory;
    await historyStore.remove(wh.site_key, wh.vod_id);
    setContinueWatching((prev) => prev.filter((i) => i.key !== wh.key));
  }, []);

  const handleRemoveFromFavoritesHome = useCallback(async (video: VideoItem) => {
    await favoritesStore.remove(video.vod_id);
    setFavoriteItems((prev) => prev.filter((i) => i.vod_id !== video.vod_id));
  }, []);

  return (
    <PageContainer className="page-enter">
      {/* Landmark h1 for document outline + screen readers (visually hidden).
          The page otherwise jumped straight to <h2> section headers. */}
      <h1 className="sr-only">{siteName}</h1>
      {/* Both panels stay mounted. The old conditional (`activeTab === 'home' ?
          … : …`) destroyed/rebuilt 1500+ DOM nodes on every toggle, replayed
          every Section observer and card entrance animation, and re-read the
          favorites IndexedDB table — the source of the toggle lag that grew
          worse with repeated switches. CSS `hidden` (display:none) swaps
          instantly with no remount, no animation replay, no re-query. */}
      <div hidden={activeTab !== 'home'} className={entranceDone ? 'entrance-done' : ''}>
        {loading ? (
            <div className="space-y-8">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i}>
                  <div className="h-6 w-32 bg-surface rounded-lg animate-pulse mb-4" />
                  <VideoGrid variant="home">
                    {Array.from({ length: 10 }).map((_, j) => (
                      <div key={j} className="w-full">
                        <div className="aspect-[2/3] bg-surface rounded-xl animate-pulse" />
                        <div className="mt-2.5 h-4 bg-surface rounded animate-pulse w-3/4" />
                        <div className="mt-1.5 h-3 bg-surface/60 rounded animate-pulse w-1/2" />
                      </div>
                    ))}
                  </VideoGrid>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-10 content-fade-in">
              {continueWatching.length > 0 && (
                <Section>
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-xl font-bold text-text flex items-center gap-2.5">
                      <ClockIcon />
                      继续观看
                    </h2>
                    <button
                      onClick={handleClearHistory}
                      aria-label={confirmClear === 'history' ? '确认清空观看历史' : '清空观看历史'}
                      className={`touch-target text-sm transition-colors ${confirmClear === 'history' ? 'text-red-500 font-medium' : 'text-muted hover:text-primary'}`}
                    >{confirmClear === 'history' ? '确认清空？' : '清空'}</button>
                  </div>
                  <ScrollableRow>
                    {continueWatching.map((item, i) => (
                      <VideoCard
                        key={item.key}
                        video={item}
                        from="vod"
                        showActions
                        eager={i < 8}
                        onDelete={handleRemoveFromHistory}
                      />
                    ))}
                  </ScrollableRow>
                </Section>
              )}

              {hotMovies.length > 0 && (
                <Section>
                  <SectionHeader title="热门电影" href="/douban?type=movie" icon={<FilmIcon />} />
                  <ScrollableRow>
                    {hotMovies.map((movie, i) => (
                      <VideoCard key={movie.id} douban={movie} from="douban" eager={i < 8} />
                    ))}
                  </ScrollableRow>
                </Section>
              )}

              {hotTvShows.length > 0 && (
                <Section>
                  <SectionHeader title="热门剧集" href="/douban?type=tv" icon={<TvIcon />} />
                  <ScrollableRow>
                    {hotTvShows.map((show, i) => (
                      <VideoCard key={show.id} douban={show} from="douban" eager={i < 8} />
                    ))}
                  </ScrollableRow>
                </Section>
              )}

              {todayBangumi.length > 0 && (
                <Section>
                  <SectionHeader title="新番放送" href="/douban?type=anime" icon={<StarIcon />} />
                  <ScrollableRow>
                    {todayBangumi.map((anime, i) => (
                      <VideoCard key={anime.id} bangumi={anime} from="bangumi" eager={i < 8} />
                    ))}
                  </ScrollableRow>
                </Section>
              )}

              {hotVariety.length > 0 && (
                <Section>
                  <SectionHeader title="热门综艺" href="/douban?type=show" icon={<StarIcon />} />
                  <ScrollableRow>
                    {hotVariety.map((show, i) => (
                      <VideoCard key={show.id} douban={show} from="douban" eager={i < 8} />
                    ))}
                  </ScrollableRow>
                </Section>
              )}

              {!loading && loadFailed && (
                <div className="text-center text-muted py-20">
                  <div className="w-16 h-16 rounded-full bg-surface mx-auto mb-4 flex items-center justify-center">
                    <svg className="w-8 h-8 text-primary/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <p className="text-lg text-text/80">内容加载失败</p>
                  <p className="mt-2 text-sm">网络似乎有问题，请稍后重试</p>
                  <button
                    onClick={() => { setLoadFailed(false); void refreshData(); }}
                    className="touch-target mt-4 px-5 py-2 rounded-lg bg-primary text-deep text-sm font-medium hover:opacity-90"
                  >重试</button>
                </div>
              )}
              {!loading && !loadFailed && hotMovies.length === 0 && hotTvShows.length === 0 && (
                <div className="text-center text-muted py-20">
                  <div className="w-16 h-16 rounded-full bg-surface mx-auto mb-4 flex items-center justify-center">
                    <svg className="w-8 h-8 text-primary/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>
                  <p className="text-lg text-text/80">欢迎使用 {siteName}</p>
                  <p className="mt-2 text-sm">使用搜索栏查找你想看的影片</p>
                </div>
              )}
            </div>
          )}
      </div>

      <div hidden={activeTab !== 'favorites'} className={entranceDone ? 'entrance-done' : ''}>
          <Section immediate>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-text">我的收藏</h2>
              {favoriteItems.length > 0 && (
                <button
                  onClick={handleClearFavorites}
                  aria-label={confirmClear === 'favorites' ? '确认清空收藏' : '清空收藏'}
                  className={`touch-target text-sm transition-colors ${confirmClear === 'favorites' ? 'text-red-500 font-medium' : 'text-muted hover:text-primary'}`}
                >{confirmClear === 'favorites' ? '确认清空？' : '清空'}</button>
              )}
            </div>
            {favoriteItems.length === 0 ? (
              <div className="text-center text-muted py-20">
                <div className="w-16 h-16 rounded-full bg-surface mx-auto mb-4 flex items-center justify-center">
                  <svg className="w-8 h-8 text-primary/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                  </svg>
                </div>
                <p className="text-lg text-text/80">暂无收藏内容</p>
                <p className="mt-2 text-sm">浏览影片时点击爱心图标收藏</p>
              </div>
            ) : (
              <VideoGrid variant="favorites">
                {favoriteItems.map((item, i) => (
                  <div key={item.vod_id} className="w-full">
                    <VideoCard video={item} from="vod" showActions eager={i < 8} onDelete={handleRemoveFromFavoritesHome} />
                  </div>
                ))}
              </VideoGrid>
            )}
          </Section>
      </div>
    </PageContainer>
  );
};

export default Home;
