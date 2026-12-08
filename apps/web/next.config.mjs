/** @type {import('next').NextConfig} */
const nextConfig = {
  // Linux Docker builds use the small standalone runtime. Windows local builds
  // use `next start`, which avoids requiring OS symlink privileges for packaging.
  output: process.platform === "win32" ? undefined : "standalone",
  reactStrictMode: true,
  transpilePackages: ["@sector/shared"], // the plan table is shared TypeScript source
};

export default nextConfig;
