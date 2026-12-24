'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/play', 'Play'],
  ['/rules', 'Rules'],
  ['/profile', 'Profile'],
  ['/settings', 'Settings'],
];

export function Navbar() {
  const pathname = usePathname();
  // A match uses the whole screen and has its own controls.
  if (pathname.startsWith('/game/') || pathname.startsWith('/studio') || pathname === '/demo') return null;
  return (
    <header className="relative z-20 flex h-16 items-center justify-between gap-2 bg-soot-950/70 px-3 min-[380px]:px-4 sm:px-6">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10 focus:bg-ember focus:px-3 focus:py-2 focus:text-[#1d0f06]">
        Skip to content
      </a>
      <Link href="/" className="font-caps text-xl leading-none min-[380px]:text-2xl sm:text-3xl">
        Witches
      </Link>
      <nav aria-label="Main" className="flex">
        {LINKS.map(([href, label]) => {
          const here = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={here ? 'page' : undefined}
              className={`grid min-h-11 place-items-center px-1.5 font-bold max-[359px]:text-[15px] min-[380px]:px-2 sm:px-4 ${here ? 'text-ember' : 'text-bone hover:text-ember'}`}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
