import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ThamoPay', short_name: 'ThamoPay', description: 'Mobile wallet demo with scam protection', start_url: '/home',
    display: 'standalone', background_color: '#f4f5f2', theme_color: '#0a6b52',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
