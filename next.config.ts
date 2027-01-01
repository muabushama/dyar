import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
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
  serverExternalPackages: ['pg', 'pdfkit', 'fontkit', 'arabic-reshaper', 'bidi-js'],
  outputFileTracingIncludes: {
    '/api/[...path]': [
      './node_modules/pdfkit/**/*',
      './node_modules/fontkit/**/*',
      './node_modules/linebreak/**/*',
      './node_modules/png-js/**/*',
      './server/assets/fonts/**/*',
    ],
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
