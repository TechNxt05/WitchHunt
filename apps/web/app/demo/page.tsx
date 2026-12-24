import type { Metadata } from 'next';
import { Practice } from '@/components/game/Practice';

export const metadata: Metadata = { title: 'Practice round' };

export default function DemoPage() {
  return <Practice />;
}
