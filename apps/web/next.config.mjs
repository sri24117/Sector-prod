/** @type {import('next').NextConfig} */
const nextConfig = {
  // Linux Docker builds use the small standalone runtime. Windows local builds
  // use `next start`, which avoids requiring OS symlink privileges for packaging.
  output: process.platform === "win32" ? undefined : "standalone",
  reactStrictMode: true,
  transpilePackages: ["@sector/shared"], // the plan table is shared TypeScript source
  // Default API/CORS/session URLs use localhost; keep loopback spellings from
  // creating different browser sites in dev. Explicit API settings win.
  async redirects() {
    if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_API_URL) return [];
    return [{ source: "/:path*", has: [{ type: "host", value: "127\\.0\\.0\\.1" }], destination: "http://localhost:3000/:path*", permanent: false }];
  },
};

export default nextConfig;
