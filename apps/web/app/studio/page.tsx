import { notFound } from 'next/navigation';
import { Studio } from './Studio';

/** Development only: renders the artwork saved in public/art. */
export default function StudioPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Studio />;
}
