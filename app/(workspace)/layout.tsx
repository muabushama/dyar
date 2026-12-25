'use client';

import { DyarWorkspace } from '@/components/dyar-workspace';

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DyarWorkspace />
      <div hidden>{children}</div>
    </>
  );
}
