import withPWAInit from "@ducanh2912/next-pwa";
const withPWA = withPWAInit({
  dest: "public", register: true, skipWaiting: true,
  disable: process.env.NODE_ENV === "development",
});

const securityHeaders = [
  // Forces HTTPS for 2 years incl. subdomains. Only meaningful once the
  // domain is served over HTTPS — Vercel does this by default.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  // Stops browsers from guessing content types (e.g. interpreting a .json as HTML).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Blocks the site from being framed by other origins (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // Don't leak full URL paths to cross-origin destinations.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Disable powerful APIs we don't use. Mic + camera are kept on so the
  // voice flow and image input still work.
  { key: "Permissions-Policy", value: "geolocation=(), microphone=(self), camera=(self), payment=(), usb=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: {},
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};
export default withPWA(nextConfig);
