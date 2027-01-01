import os from 'node:os';
import type {NextConfig} from 'next';

function lanDevOrigins(): string[] {
  const hosts = new Set<string>(['127.0.0.1']);
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const addr of addrs || []) {
      if ((addr.family === 'IPv4' || addr.family === 4) && !addr.internal) {
        hosts.add(addr.address);
      }
    }
  }
  return [...hosts];
}

const pdfRuntimeIncludes = [
  './node_modules/pdfkit/**/*',
  './node_modules/fontkit/**/*',
  './node_modules/linebreak/**/*',
  './node_modules/png-js/**/*',
  './node_modules/@noble/ciphers/**/*',
  './node_modules/@noble/hashes/**/*',
  './node_modules/fflate/**/*',
  './server/assets/fonts/**/*',
  './server/assets/branding/dyar-logo.png',
];

const nextConfig: NextConfig = {
  allowedDevOrigins: lanDevOrigins(),
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Allow access to remote image placeholder.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
  transpilePackages: ['motion'],
  // Hostinger injects standalone for Framework=Next.js. Set it here so local
  // production builds match the runtime Hostinger actually starts.
  output: 'standalone',
  serverExternalPackages: ['pg', 'pdfkit', 'fontkit', 'arabic-reshaper', 'bidi-js'],
  outputFileTracingIncludes: {
    // Hostinger standalone traces by route. webpackIgnore + dynamic import
    // hide pdfkit from NFT, so include the runtime files on every route.
    '/*': pdfRuntimeIncludes,
    '/api/[...path]': pdfRuntimeIncludes,
  },
  async headers() {
    return [
      {
        source: '/_next/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
  webpack: (config, {dev, isServer}) => {
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.js'],
    };
    if (isServer) {
      const pdfExternals = (
        {request}: {request?: string},
        callback: (error?: Error | null, result?: string) => void
      ) => {
        if (!request) return callback();
        const normalized = request.replaceAll('\\', '/');
        const pkg = ['pdfkit', 'fontkit'].find(
          (name) =>
            request === name ||
            request.startsWith(`${name}/`) ||
            normalized.includes(`/node_modules/${name}/`) ||
            normalized.endsWith(`/node_modules/${name}`)
        );
        if (pkg) return callback(null, `import ${pkg}`);
        callback();
      };
      const previous = config.externals;
      if (Array.isArray(previous)) previous.push(pdfExternals);
      else if (previous) config.externals = [previous, pdfExternals];
      else config.externals = [pdfExternals];
    }
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
