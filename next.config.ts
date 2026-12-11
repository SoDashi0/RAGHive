// Next.js configuration.
// Why it is almost empty: all settings live inside the application,
// not in the bundler config - that keeps the project simple to change.
//
// devIndicators: false - disables the built-in Next indicator in the corner
// (Route/Bundler/Preferences). Our own badge with the RAGHive version and
// update button replaces it (components/VersionBadge.tsx).
const nextConfig = {
  devIndicators: false,
  async headers() {
    return [];
  },
};

export default nextConfig;
