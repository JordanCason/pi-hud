import type { SpeedStats } from "../types/hud.js";
import { formatTokensPerSecond } from "./speed-tracker.js";

export interface SpeedStatusLines {
	preprocessingLine: string | null;
	generationLine: string | null;
	activeLine: string | null;
	compactLine: string | null;
}

const ACTIVE_MARKER = "[·]";
const COMPACT_MARKER = "⚡";

/**
 * Formats speed stats into human-readable lines for the HUD.
 *
 * - `preprocessingLine` shows the last completed turn's prompt-processing
 *   rate (input tokens / time-to-first-token).
 * - `generationLine` shows the last completed turn's output generation rate.
 * - `activeLine` shows the live streaming generation rate while a response is
 *   still being produced.
 * - `compactLine` provides a single-token speed indicator for compact HUD
 *   mode, preferring the live generation rate when streaming and falling back
 *   to the last preprocessing rate.
 */
export function formatSpeedStatus(
	current: SpeedStats,
	last: SpeedStats,
): SpeedStatusLines {
	const preprocessingLine = formatPreprocessingLine(last);
	const generationLine = formatGenerationLine(last);
	const activeLine = formatActiveLine(current, last);
	const compactLine = formatCompactLine(current, last);
	return { preprocessingLine, generationLine, activeLine, compactLine };
}

function formatPreprocessingLine(last: SpeedStats): string | null {
	const rate = last.lastPreprocessingTokensPerSec;
	if (rate === null || rate <= 0) return null;
	const tokens = last.lastPreprocessingInputTokens;
	const rateText = formatTokensPerSecond(rate);
	if (tokens !== null && tokens > 0) {
		return `${formatTokenCount(tokens)} prompt tokens · ${rateText}`;
	}
	return rateText;
}

function formatGenerationLine(last: SpeedStats): string | null {
	const rate = last.lastGenerationTokensPerSec;
	if (rate === null || rate <= 0) return null;
	const tokens = last.lastOutputTokens;
	const rateText = formatTokensPerSecond(rate);
	if (tokens !== null && tokens > 0) {
		return `${formatTokenCount(tokens)} output tokens · ${rateText}`;
	}
	return rateText;
}

function formatActiveLine(
	current: SpeedStats,
	last: SpeedStats,
): string | null {
	const rate = current.currentGenerationTokensPerSec;
	if (rate === null || rate <= 0) return null;
	if (current.currentGenerationOutputTokens === null) return null;
	if (current.currentGenerationOutputTokens <= 0) return null;
	// The current rate is the live streaming rate when it differs from the
	// last completed turn's finalized rate. After message_end the tracker
	// copies the finalized values into both, so equality means the stream has
	// finished.
	if (rate === last.lastGenerationTokensPerSec) return null;
	return `${ACTIVE_MARKER} ${formatTokensPerSecond(rate)}`;
}

function formatCompactLine(
	current: SpeedStats,
	last: SpeedStats,
): string | null {
	// Prefer the live generation rate while streaming.
	if (
		current.currentGenerationTokensPerSec !== null &&
		current.currentGenerationTokensPerSec > 0 &&
		current.currentGenerationOutputTokens !== null &&
		current.currentGenerationOutputTokens > 0 &&
		current.currentGenerationTokensPerSec !== last.lastGenerationTokensPerSec
	) {
		return `${COMPACT_MARKER} ${formatTokensPerSecond(current.currentGenerationTokensPerSec)}`;
	}
	// Fall back to the last preprocessing rate, then the last generation rate.
	if (last.lastPreprocessingTokensPerSec !== null && last.lastPreprocessingTokensPerSec > 0) {
		return `${COMPACT_MARKER} ${formatTokensPerSecond(last.lastPreprocessingTokensPerSec)}`;
	}
	if (last.lastGenerationTokensPerSec !== null && last.lastGenerationTokensPerSec > 0) {
		return `${COMPACT_MARKER} ${formatTokensPerSecond(last.lastGenerationTokensPerSec)}`;
	}
	return null;
}

function formatNumericTokensPerSecond(value: number): string {
	if (value < 10) return value.toFixed(2);
	if (value < 100) return value.toFixed(1);
	return String(Math.round(value));
}

function formatTokenCount(value: number): string {
	if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
	return String(value);
}

/**
 * Formats a footer segment with both prompt-processing and generation speed
 * values when available.
 *
 * Returns `null` when no speed data is available. The segment is designed to
 * be appended to the context line with a leading separator. The format is
 * `⚡ <prompt>/gen tok/s` when both rates are known, falling back to a single
 * rate when only one is available.
 */
export function formatFooterSpeedSegment(
	current: SpeedStats,
	last: SpeedStats,
): string | null {
	const promptRate = last.lastPreprocessingTokensPerSec;
	const genRate = last.lastGenerationTokensPerSec;
	const liveGenRate =
		current.currentGenerationTokensPerSec !== null &&
		current.currentGenerationOutputTokens !== null &&
		current.currentGenerationOutputTokens > 0 &&
		current.currentGenerationTokensPerSec !== last.lastGenerationTokensPerSec
			? current.currentGenerationTokensPerSec
			: null;

	if (liveGenRate !== null) {
		return ` │ ${COMPACT_MARKER} ${formatTokensPerSecond(liveGenRate)}`;
	}

	if (promptRate !== null && promptRate > 0 && genRate !== null && genRate > 0) {
		return ` │ ${COMPACT_MARKER} ${formatNumericTokensPerSecond(promptRate)}/${formatNumericTokensPerSecond(genRate)} tok/s`;
	}
	if (promptRate !== null && promptRate > 0) {
		return ` │ ${COMPACT_MARKER} ${formatTokensPerSecond(promptRate)}`;
	}
	if (genRate !== null && genRate > 0) {
		return ` │ ${COMPACT_MARKER} ${formatTokensPerSecond(genRate)}`;
	}
	return null;
}
