import { ReactNode, useState } from 'react';
import { Header } from './Header';
import { SidebarNav } from '../dashboard/SidebarNav';

export function Layout({ children }: { children: ReactNode }) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-950 to-black text-slate-200">
      <Header onOpenSidebar={() => setMobileSidebarOpen(true)} />

      <div className="flex">
        <aside className="hidden w-72 border-r border-white/10 md:block">
          <div
            className="sticky top-[var(--app-header-height,64px)] h-[calc(100vh-var(--app-header-height,64px))] overflow-y-auto p-4"
          >
            <SidebarNav />
          </div>
        </aside>

        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <button
              aria-label="Close sidebar"
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
              onClick={() => setMobileSidebarOpen(false)}
            />

            <div className="absolute left-0 top-0 h-full w-72 border-r border-white/10 bg-slate-950/90 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold tracking-tight">Navigation</div>
                <button
                  className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200 transition hover:bg-white/10"
                  onClick={() => setMobileSidebarOpen(false)}
                >
                  Close
                </button>
              </div>

              <div className="mt-4 h-[calc(100vh-64px)] overflow-y-auto">
                <SidebarNav onNavigate={() => setMobileSidebarOpen(false)} />
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 px-4 py-6 sm:px-6 md:px-8">
          {children}
          <footer className="mt-12 border-t border-white/10 pt-6 text-xs text-slate-400">
            © {new Date().getFullYear()} DevGuardian-AI
          </footer>
        </main>
      </div>
    </div>
  );
}
