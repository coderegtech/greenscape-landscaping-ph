import type { MetadataRoute } from 'next';

// iOS and iPadOS deliver web push only to a site added to the Home Screen, which needs a manifest with a standalone display.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Greenscape',
    short_name: 'Greenscape',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F7FAF7',
    theme_color: '#193C2B',
    icons: [
      { src: '/icon.png', sizes: '512x512', type: 'image/png' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
