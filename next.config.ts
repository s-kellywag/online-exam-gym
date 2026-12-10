import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The subject folder (notes, exam.yaml, bank) is read from disk at request time.
  outputFileTracingIncludes: { "/**": ["./sample/**/*"] },
};

export default nextConfig;
