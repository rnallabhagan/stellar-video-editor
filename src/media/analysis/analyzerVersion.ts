/**
 * Version of the browser's signal extraction (spec §4 rule 2, §16 rule 7).
 * Part of the analysis cache key: bump it whenever extraction changes, so
 * clips are analysed again.
 *
 * Versions are per platform but numbers are never reused (Android
 * AnalyzerVersion.kt, iOS Core/StellarError.swift): Android and iOS are 6,
 * web is 7 (2026-11-30: first web analyzer, iOS-style full decode).
 * The next change on any platform takes 8.
 */
export const WEB_ANALYZER_VERSION = 7;
