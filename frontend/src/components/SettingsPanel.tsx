import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../store/auth';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useDropdownPresence } from '../hooks/useDropdownPresence';

interface Settings {
  /** Which third-party CDN rewrites 豆瓣 poster URLs. API data goes through our backend. */
  doubanProxy: 'tencent' | 'ali' | 'direct';
  defaultAggregate: boolean;
}

const defaultSettings: Settings = {
  doubanProxy: 'tencent',
  defaultAggregate: true,
};

function loadSettings(): Settings {
  try {
    const saved = localStorage.getItem('settings');
    return saved ? { ...defaultSettings, ...JSON.parse(saved) } : defaultSettings;
  } catch {
    return defaultSettings;
  }
}

function saveSettings(settings: Settings) {
  localStorage.setItem('settings', JSON.stringify(settings));
  localStorage.setItem('doubanProxy', settings.doubanProxy);
  localStorage.setItem('defaultAggregateSearch', JSON.stringify(settings.defaultAggregate));
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const update = (partial: Partial<Settings>) => {
    const next = { ...settings, ...partial };
    setSettings(next);
    saveSettings(next);
  };
  return { settings, update };
}

// Exported as UserMenu for usage context (it's the user avatar dropdown menu)
export default function UserMenu() {
  const [showDropdown, setShowDropdown] = useState(false);
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { settings, update } = useSettings();
  const menuRef = useRef<HTMLDivElement>(null);

  // Keep the menu mounted through its exit animation so it shrinks back into
  // the trigger instead of vanishing (see useDropdownPresence).
  const { mounted, visible } = useDropdownPresence(showDropdown);

  // Trap focus inside the menu; Esc closes it.
  const menuTrapRef = useFocusTrap<HTMLDivElement>(
    showDropdown,
    useCallback(() => setShowDropdown(false), []),
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setShowDropdown(!showDropdown)}
        aria-haspopup="menu"
        aria-expanded={showDropdown}
        aria-label="用户菜单"
        className="touch-target relative w-10 h-10 p-2 rounded-full flex items-center justify-center text-muted hover:text-primary hover:bg-primary-glow transition-all duration-200"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      </button>

      {mounted && (
        <div
          ref={menuTrapRef}
          role="menu"
          aria-label="用户菜单"
          className={`absolute right-0 top-full mt-2 w-56 glass-panel rounded-xl shadow-2xl overflow-hidden z-[100] origin-top-right ${
            visible ? 'dropdown-in' : 'dropdown-out pointer-events-none'
          }`}
        >
          <div className="px-4 py-3 space-y-3">
            <div>
              <h4 className="text-xs font-medium text-muted mb-1.5">豆瓣图片加速</h4>
              <select
                value={settings.doubanProxy}
                onChange={(e) => update({ doubanProxy: e.target.value as Settings['doubanProxy'] })}
                className="w-full px-3 py-2 text-sm bg-surface/50 border border-glass-border/50 rounded-lg text-text focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary/30 transition-all duration-200"
              >
                <option value="tencent">豆瓣 CDN By CMLiussss（腾讯云）</option>
                <option value="ali">豆瓣 CDN By CMLiussss（阿里云）</option>
                <option value="direct">直连豆瓣</option>
              </select>
              <p className="text-[11px] text-muted/70 mt-1">
                仅影响海报图片；豆瓣 API 数据统一由服务端代理。
              </p>
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <h4 className="text-sm text-text">默认聚合搜索</h4>
                <p className="text-xs text-muted/80">搜索时按标题和年份聚合</p>
              </div>
              <button
                onClick={() => update({ defaultAggregate: !settings.defaultAggregate })}
                className={`touch-target relative w-9 h-5 rounded-full transition-all duration-200 flex-shrink-0 active:scale-95 ${
                  settings.defaultAggregate
                    ? 'bg-primary shadow-sm shadow-primary/20'
                    : 'bg-white/10 hover:bg-white/20'
                }`}
                role="switch"
                aria-checked={settings.defaultAggregate}
                aria-label="默认聚合搜索"
              >
                <div className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-all duration-200 ${
                  settings.defaultAggregate ? 'translate-x-4' : 'translate-x-0'
                }`} />
              </button>
            </div>
          </div>

          <div className="border-t border-glass-border/50" />
          {/* Source diagnostics: probes every configured 采集站 for reachability
              and latency. Occasional operator tooling, so it lives here rather
              than in the main navigation. */}
          <button
            role="menuitem"
            onClick={() => {
              setShowDropdown(false);
              navigate('/speed');
            }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-text/90 hover:bg-primary-glow transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            源站测速
          </button>

          <div className="border-t border-glass-border/50" />
          <button
            role="menuitem"
            onClick={() => logout()}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            退出
          </button>
        </div>
      )}
    </div>
  );
}
