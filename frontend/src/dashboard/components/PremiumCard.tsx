import { ReactNode } from 'react';

export function PremiumCard({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`glass rounded-2xl p-5 transition ${className ?? ''}`}>{children}</section>;
}
