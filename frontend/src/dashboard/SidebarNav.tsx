import { useEffect, useMemo, useState } from 'react';

const navItems = [
  { id: 'overview', label: 'Overview', icon: OverviewIcon },
  { id: 'upload', label: 'Upload & Paste', icon: CodeIcon },
  { id: 'quality', label: 'Quality', icon: SparkIcon },
  { id: 'vulnerabilities', label: 'Vulnerabilities', icon: ShieldAlertIcon },
  { id: 'bugs', label: 'Bugs', icon: BugIcon },
  { id: 'charts', label: 'Charts', icon: ChartIcon },
  { id: 'ai', label: 'AI Suggestions', icon: BrainIcon },
  { id: 'omega', label: 'Omega Advisory', icon: OmegaIcon },
  { id: 'history', label: 'History', icon: ClockIcon },
  { id: 'settings', label: 'Settings', icon: CogIcon },
  { id: 'backend', label: 'Backend Status', icon: PlugIcon }
] as const;

type NavId = (typeof navItems)[number]['id'];

function OverviewIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 13.5V20h6.5v-6.5H4Z"
        stroke="currentColor"
        strokeWidth="2"
        opacity={active ? 1 : 0.9}
      />
      <path
        d="M13.5 4H20v6.5h-6.5V4Z"
        stroke="currentColor"
        strokeWidth="2"
        opacity={active ? 1 : 0.9}
      />
      <path
        d="M13.5 13.5H20V20h-6.5v-6.5Z"
        stroke="currentColor"
        strokeWidth="2"
        opacity={active ? 1 : 0.9}
      />
      <path d="M4 4h6.5v6.5H4V4Z" stroke="currentColor" strokeWidth="2" opacity={active ? 1 : 0.9} />
    </svg>
  );
}

function CodeIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 9 5 12l3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m16 9 3 3-3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 6 10 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SparkIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2l1.2 6.4L20 12l-6.8 3.6L12 22l-1.2-6.4L4 12l6.8-3.6L12 2Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        opacity={active ? 1 : 0.9}
      />
    </svg>
  );
}

function ShieldAlertIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 20 6v7c0 5-3.4 9.4-8 9-4.6.4-8-4-8-9V6l8-4Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        opacity={active ? 1 : 0.9}
      />
      <path d="M12 11v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 7h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function BugIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 9h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M10 5 8 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M14 5 16 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M12 14c2 0 4 1 4 3v3H8v-3c0-2 2-3 4-3Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M10 10c0-2 1-4 2-4s2 2 2 4v4h-4v-4Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        opacity={active ? 1 : 0.9}
      />
    </svg>
  );
}

function ChartIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 19V5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M4 19h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 16v-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 16V9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 16V7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 10h0" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity={active ? 1 : 0.9} />
    </svg>
  );
}

function BrainIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M8.5 21c-1.9 0-3.5-1.6-3.5-3.5V11c0-2.2 1.8-4 4-4h.3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M15.5 21c1.9 0 3.5-1.6 3.5-3.5V11c0-2.2-1.8-4-4-4h-.3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M9 10.2c0-1.2 1-2.2 2.2-2.2h1.6C14 8 15 9 15 10.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 13c0-1.1 1-2 2.2-2h1.6c1.2 0 2.2.9 2.2 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity={active ? 1 : 0.9} />
      <path d="M9.6 15.6c.4.8 1.2 1.4 2.2 1.4h.9c1 0 1.8-.6 2.2-1.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function OmegaIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 20h6v-3a8 8 0 1 1 6 0v3h6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={active ? 1 : 0.9}
      />
    </svg>
  );
}

function ClockIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 22c5.5 0 10-4.5 10-10S17.5 2 12 2 2 6.5 2 12s4.5 10 10 10Z" stroke="currentColor" strokeWidth="2" opacity={active ? 1 : 0.9} />
      <path d="M12 6v6l4 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CogIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"
        stroke="currentColor"
        strokeWidth="2"
        opacity={active ? 1 : 0.9}
      />
      <path
        d="M19.4 15a7.8 7.8 0 0 0 .1-1 7.8 7.8 0 0 0-.1-1l2-1.6-2-3.5-2.4 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6H9.1L8.7 5.9a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.5L4.6 13a7.8 7.8 0 0 0-.1 1 7.8 7.8 0 0 0 .1 1l-2 1.6 2 3.5 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.6h5.8l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.5-2-1.6Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlugIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M9 3v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M15 3v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M5 9h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M7 9v5a5 5 0 0 0 10 0V9" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" opacity={active ? 1 : 0.9} />
    </svg>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const [activeId, setActiveId] = useState<NavId>('overview');

  const ids = useMemo(() => navItems.map((n) => n.id) as NavId[], []);

  useEffect(() => {
    // Keep active highlighting in sync with section switching.
    const applyHash = () => {
      const hash = window.location.hash.replace('#', '') as NavId;
      if (!ids.includes(hash)) return;

      setActiveId(hash);

      const el = document.getElementById(hash);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, [ids]);

  useEffect(() => {
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter(Boolean) as HTMLElement[];

    if (elements.length === 0) return;

    const getHeaderHeight = () => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--app-header-height');
      const parsed = Number.parseFloat(raw);
      return Number.isFinite(parsed) ? parsed : 64;
    };

    const getSectionTop = (el: HTMLElement) => el.getBoundingClientRect().top + window.scrollY;

    const updateActiveFromScroll = () => {
      const headerH = getHeaderHeight();
      // Section components use scrollMarginTop = header + 16px; bias slightly lower to account for padding.
      const anchorY = window.scrollY + headerH + 16;

      // Prefer the section whose vertical range contains the viewport anchor.
      let current: NavId | null = null;
      for (const el of elements) {
        const top = getSectionTop(el);
        const bottom = top + el.offsetHeight;
        if (top <= anchorY && anchorY < bottom) {
          current = el.id as NavId;
          break;
        }
      }

      // Near-bottom: ensure the last section is highlighted.
      const nearBottom = window.scrollY + window.innerHeight >= document.body.scrollHeight - 4;

      // Fallback: last section whose top is above the anchor (handles near-bottom where
      // the anchor may move past the last section’s bottom).
      if (nearBottom && elements.length > 0) {
        current = elements[elements.length - 1].id as NavId;
      } else if (!current) {
        let last: NavId = 'overview';
        for (const el of elements) {
          const top = getSectionTop(el);
          if (top <= anchorY) last = el.id as NavId;
        }
        current = last;
      }

      const safeCurrent = current ?? 'overview';
      setActiveId(safeCurrent);

      // Keep hash in sync without triggering additional scroll jumps.
      const desiredHash = `#${safeCurrent}`;
      if (window.location.hash !== desiredHash) {
        window.history.replaceState(null, '', desiredHash);
      }
    };

    // Initial sync.
    updateActiveFromScroll();

    window.addEventListener('scroll', updateActiveFromScroll, { passive: true });
    window.addEventListener('resize', updateActiveFromScroll);
    return () => {
      window.removeEventListener('scroll', updateActiveFromScroll);
      window.removeEventListener('resize', updateActiveFromScroll);
    };
  }, [ids]);

  return (
    <nav className="space-y-3">
      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-cyan-400/10 to-purple-500/10 p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold">Premium Security</div>
            <div className="mt-1 text-xs text-slate-300">AI-powered code review</div>
          </div>
          <div className="rounded-xl bg-white/5 px-3 py-1 text-xs text-slate-200">UI</div>
        </div>
      </div>

      {navItems.map((item) => {
        const active = activeId === item.id;
        const Icon = item.icon;
        return (
          <a
            key={item.id}
            href={`#${item.id}`}
            onClick={(e) => {
              e.preventDefault();
              setActiveId(item.id);
              window.location.hash = item.id;

              const el = document.getElementById(item.id);
              if (el) {
                // Use smooth scrolling so the active section and the user's context stay aligned.
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }

              onNavigate?.();
            }}
            aria-current={active ? 'page' : undefined}
            className={`group flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition hover:bg-white/5 ${
              active ? 'bg-white/10 text-slate-50' : 'text-slate-300'
            }`}
          >
            <span
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition group-hover:bg-white/10 ${
                active ? 'border-cyan-400/30 shadow-[0_0_24px_rgba(34,211,238,0.25)]' : ''
              }`}
            >
              <Icon active={active} />
            </span>
            <span className="truncate">{item.label}</span>
          </a>
        );
      })}

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="text-xs text-slate-400">Tip</div>
        <div className="mt-1 text-sm text-slate-200">
          Use the upload panel to generate real static metrics and quality findings.
        </div>
      </div>
    </nav>
  );
}
