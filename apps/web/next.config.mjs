/** @type {import('next').NextConfig} */
const nextConfig = {
  // Linux Docker builds use the small standalone runtime. Windows local builds
  // use `next start`, which avoids requiring OS symlink privileges for packaging.
  output: process.platform === "win32" ? undefined : "standalone",
  reactStrictMode: true,
  transpilePackages: ["@sector/shared"], // the plan table is shared TypeScript source
  poweredByHeader: false,
  // Baseline browser protections (security review 2026-10, L12). No page is meant to be
  // framed by another site; a full script CSP needs nonces and is a separate change.
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // payment: Razorpay Checkout's frame may use the browser's Payment Request API (UPI apps, Google Pay).
        { key: "Permissions-Policy", value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")' },
      ],
    }];
  },
  // Default API/CORS/session URLs use localhost; keep loopback spellings from
  // creating different browser sites in dev. Explicit API settings win.
  async redirects() {
    if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_API_URL) return [];
    return [{ source: "/:path*", has: [{ type: "host", value: "127\\.0\\.0\\.1" }], destination: "http://localhost:3000/:path*", permanent: false }];
  },
};

export default nextConfig;
