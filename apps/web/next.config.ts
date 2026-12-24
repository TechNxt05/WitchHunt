import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@witches/shared-types', '@witches/validation', '@witches/game-modes', 'three'],
  devIndicators: false,
  async headers() {
    return [
      {
        // Artwork is large and rarely changes.
        source: '/:dir(models|textures|art)/:file*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=2592000' },
        ],
      },
    ];
  },
};

export default nextConfig;
