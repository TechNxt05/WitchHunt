'use client';

import { useEffect } from 'react';

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="grid min-h-[80dvh] place-items-center px-4">
      <div className="slab max-w-md rounded p-7 text-center">
        <h1 className="font-display text-3xl">Something broke on this page</h1>
        <p className="mb-5 mt-2 text-bone-dim">Your seat in any running game is safe. Load the page again to carry on.</p>
        <button type="button" className="btn btn-ember" onClick={reset}>Load it again</button>
      </div>
    </div>
  );
}
