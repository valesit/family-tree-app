import { ReactNode } from 'react';
import { TreeNavigationProvider } from '@/components/tree/TreeNavigationProvider';
import { TreeDataProvider } from '@/components/tree/TreeDataProvider';

export default function TreeLayout({ children }: { children: ReactNode }) {
  return <TreeDataProvider><TreeNavigationProvider>{children}</TreeNavigationProvider></TreeDataProvider>;
}
