import { useState, useEffect, useCallback, useRef } from 'react';
import { getCurrentTheme } from '../store/theme';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface AnnouncementProps {
  content: string;
  siteName: string;
  onDismiss: () => void;
}

const EXIT_ANIMATION_MS = 400;

const Announcement = ({ content, siteName, onDismiss }: AnnouncementProps) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const theme = getCurrentTheme();
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDismiss = useCallback(() => {
    setIsExiting(true);
    // Match the delay to the actual visual transition. Under prefers-reduced-
    // motion the global CSS zeroes durations to ~0ms, so waiting the full 400ms
    // would keep the scrim/body-lock alive long after the dialog vanished —
    // feedback and causality drift apart (§13/§14). Read the media query here.
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = reduced ? 0 : EXIT_ANIMATION_MS;
    // Keep a handle so an unmount (route change, logout) can cancel the timer —
    // otherwise it fires after the component is gone and calls a stale onDismiss.
    exitTimerRef.current = setTimeout(onDismiss, delay);
  }, [onDismiss]);

  // Dialog semantics: trap focus, close on Esc, restore focus on close.
  const dialogRef = useFocusTrap<HTMLDivElement>(true, handleDismiss);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 300);
    return () => clearTimeout(timer);
  }, []);

  useEffect(
    () => () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    },
    [],
  );

  // A modal dialog must not scroll the page behind it.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const getThemeDecoration = () => {
    const { accentEffect } = theme.visual;
    const decorations: Record<string, { icon: string; gradient: string }> = {
      curtain: {
        icon: '🎭',
        gradient: 'linear-gradient(135deg, rgba(225, 29, 72, 0.08), rgba(244, 114, 182, 0.04))',
      },
      filmstrip: {
        icon: '🎬',
        gradient: 'linear-gradient(135deg, rgba(230, 185, 30, 0.08), rgba(251, 191, 36, 0.04))',
      },
      nebula: {
        icon: '✨',
        gradient: 'linear-gradient(135deg, rgba(0, 212, 255, 0.08), rgba(139, 92, 246, 0.04))',
      },
      ember: {
        icon: '🌿',
        gradient: 'linear-gradient(135deg, rgba(245, 158, 11, 0.08), rgba(16, 185, 129, 0.04))',
      },
      frost: {
        icon: '❄️',
        gradient: 'linear-gradient(135deg, rgba(96, 165, 250, 0.08), rgba(147, 197, 253, 0.04))',
      },
      petal: {
        icon: '🌸',
        gradient: 'linear-gradient(135deg, rgba(249, 168, 212, 0.08), rgba(244, 114, 182, 0.04))',
      },
    };
    return decorations[accentEffect] || decorations.curtain;
  };

  const decoration = getThemeDecoration();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="announcement-title"
      aria-describedby="announcement-body"
      className={`fixed inset-0 z-[100] flex items-center justify-center p-4 transition-all duration-400 ${
        isVisible && !isExiting ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      style={{ background: 'rgba(0, 0, 0, 0.6)' }}
      onClick={(e) => {
        // Only a click that both starts and ends on the backdrop dismisses the
        // dialog. A drag that begins inside the card (e.g. selecting the
        // announcement text) and ends on the backdrop must not close it — the
        // old code closed on any click reaching the overlay.
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div
        ref={dialogRef}
        className={`relative w-full max-w-md transform transition-all duration-500 ${
          isVisible && !isExiting ? 'scale-100 translate-y-0' : 'scale-95 translate-y-8'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Background glow */}
        <div
          className="absolute -inset-8 rounded-3xl blur-3xl opacity-30 pointer-events-none"
          style={{ background: decoration.gradient }}
        />

        {/* Card */}
        <div className="relative overflow-hidden rounded-2xl border border-glass-border"
          style={{
            background: 'linear-gradient(180deg, var(--color-card), var(--color-surface))',
            boxShadow: '0 0 0 1px var(--color-glass-border), 0 20px 60px rgba(0, 0, 0, 0.5), 0 0 40px var(--color-primary-glow)',
          }}
        >
          {/* Top decorative bar */}
          <div className="absolute top-0 left-0 right-0 h-1 announcement-glow-bar"
            style={{
              background: 'linear-gradient(90deg, transparent, var(--color-primary), transparent)',
            }}
          />

          {/* Theme texture overlay */}
          <div
            className="absolute inset-0 pointer-events-none opacity-50"
            style={{ background: decoration.gradient }}
          />

          {/* Content */}
          <div className="relative p-6 sm:p-8">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{decoration.icon}</span>
                <div>
                  <h2 id="announcement-title" className="text-xl font-bold tracking-tight text-text">
                    {siteName}
                  </h2>
                  <p className="text-xs tracking-wider uppercase mt-0.5 text-muted">
                    站点公告
                  </p>
                </div>
              </div>
            </div>

            {/* Content body */}
            <div id="announcement-body" className="rounded-xl p-4 mb-6 bg-glass border border-glass-border">
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-text">
                {content}
              </p>
            </div>

            {/* Action button */}
            <button
              onClick={handleDismiss}
              className="w-full py-3.5 rounded-xl font-semibold text-sm tracking-wider transition-all duration-300 hover:scale-[1.02] active:scale-[0.98]"
              style={{
                background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-dim))',
                color: 'var(--color-deep)',
                boxShadow: '0 4px 16px var(--color-primary-glow), 0 0 0 1px var(--color-glass-border)',
              }}
            >
              我已知晓
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes announcementSlideUp {
          from { opacity: 0; transform: translateY(30px) scale(0.95); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes announcementGlow {
          0%, 100% { opacity: 0.3; transform: scaleX(0.8); }
          50%      { opacity: 0.8; transform: scaleX(1); }
        }
        .announcement-glow-bar {
          animation: announcementGlow 3s ease-in-out infinite;
        }
        .announcement-card {
          animation: announcementSlideUp 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }
      `}</style>
    </div>
  );
};

export default Announcement;
