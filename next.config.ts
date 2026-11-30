import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/curriculum/slide/[courseId]/[classSlug]/[slideNum]": ["./private-slides/**/*"],
  },
};

export default nextConfig;
