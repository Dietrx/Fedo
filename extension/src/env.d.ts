import type { AnalyzerConfig } from "@contracts";

declare global {
  /** Injected at build time from .env by scripts/build.mjs */
  const __FEDO_CONFIG__: AnalyzerConfig;
  /** Injected at build time: which browser family this build is for. */
  const __FEDO_TARGET__: "chromium" | "firefox" | "safari";
}
