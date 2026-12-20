import { ReactNode } from 'react';

export function SectionSubtle({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300 ${className ?? ''}`}>
      {children}
    </div>
  );
}
