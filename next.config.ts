import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/curriculum/slide/[courseId]/[classSlug]/[slideNum]": ["./private-slides/**/*"],
  },
  async redirects() {
    return [
      {
        source: "/",
        has: [{ type: "host", value: "robobee-seven.vercel.app" }],
        destination: "https://robobeeinnovators.com/",
        permanent: true,
      },
      {
        source: "/:path((?!api(?:/|$)).+)",
        has: [{ type: "host", value: "robobee-seven.vercel.app" }],
        destination: "https://robobeeinnovators.com/:path",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
