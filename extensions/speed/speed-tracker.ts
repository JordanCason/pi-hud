import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { SpeedStats } from "../types/hud.js";

const MS_PER_SECOND = 1000;

/**
 * Tracks per-turn provider-request speed metrics for the HUD.
 *
 * The tracker hooks pi extension events to derive two rates:
 * - Preprocessing rate (prompt tokens/second): input + cache tokens divided
 *   by the time between `before_provider_request` and the first stream event
 *   (`message_start`). Response headers (`after_provider_response`) are not
 *   used as the endpoint because, for streaming responses, headers arrive
 *   before the actual prompt evaluation finishes.
 * - Generation rate (output tokens/second): output tokens divided by the time
 *   between the first stream event (`message_start`) and `message_end`.
 *
 * During streaming, the generation rate updates from `message_update` events
 * using the running `usage.output` value, so the HUD can show a live tok/s
 * number. The final values land when the message ends.
 */
export class SpeedTracker {
	private pendingRequestStartedAt: number | null = null;
	private pendingRequestInputTokens: number | null = null;
	private pendingRequestModelLabel: string | null = null;
	private firstResponseAt: number | null = null;
	private streamingStartedAt: number | null = null;
	private lastSpeed: SpeedStats = createEmptySpeedStats();
	private currentSpeed: SpeedStats = createEmptySpeedStats();

	/**
	 * Called from `pi.on("before_provider_request", ...)`. We only use this as
	 * the preprocessing start timestamp because the request payload does not
	 * include the input token count — that arrives with the provider response.
	 */
	beginProviderRequest(modelLabel: string | null): void {
		this.pendingRequestStartedAt = Date.now();
		this.pendingRequestInputTokens = null;
		this.pendingRequestModelLabel = modelLabel;
		this.firstResponseAt = null;
		this.streamingStartedAt = null;
		this.currentSpeed = {
			...createEmptySpeedStats(),
			currentPreprocessingStartedAt: this.pendingRequestStartedAt,
			currentPreprocessingDurationMs: 0,
			currentGenerationStartedAt: null,
			currentGenerationOutputTokens: 0,
			currentGenerationLastUpdateAt: null,
			currentModelLabel: modelLabel,
		};
	}

	/**
	 * Called from `pi.on("after_provider_response", ...)` when the provider
	 * exposes the input token count with the response headers. This only stores
	 * the token count; the prompt-processing end timestamp is taken from
	 * `recordMessageStart` because response headers arrive before the actual
	 * prompt evaluation completes for streaming responses.
	 */
	recordProviderResponse(inputTokens: number | null): void {
		if (this.pendingRequestStartedAt === null) return;
		this.pendingRequestInputTokens = inputTokens;
		if (inputTokens !== null && inputTokens > 0) {
			this.currentSpeed = {
				...this.currentSpeed,
				currentPreprocessingInputTokens: inputTokens,
			};
		}
	}

	/**
	 * Called from `pi.on("message_start", ...)`. Marks the first stream event
	 * (≈ TTFT) as both the end of prompt processing and the start of token
	 * generation.
	 */
	recordMessageStart(startedAt: number): void {
		if (this.firstResponseAt !== null) return;
		this.firstResponseAt = startedAt;
		this.streamingStartedAt = startedAt;
		if (this.pendingRequestStartedAt === null) return;
		const durationMs = Math.max(
			0,
			startedAt - this.pendingRequestStartedAt,
		);
		const tokens =
			this.pendingRequestInputTokens ??
			this.currentSpeed.currentPreprocessingInputTokens ??
			0;
		const rate = durationMs > 0 ? (tokens / durationMs) * MS_PER_SECOND : 0;
		this.currentSpeed = {
			...this.currentSpeed,
			currentPreprocessingDurationMs: durationMs,
			currentPreprocessingTokensPerSec:
				durationMs > 0 && tokens > 0 ? rate : null,
		};
	}

	/**
	 * Called from `pi.on("message_update", ...)`. Updates the running output
	 * token count so the HUD can show a live generation rate while streaming.
	 * Falls back to `message_start` time for the first update when
	 * `after_provider_response` did not fire.
	 */
	updateStreamingOutput(
		outputTokens: number,
		fallbackStartAt: number | null,
	): void {
		if (outputTokens <= 0) return;
		if (this.streamingStartedAt === null) {
			this.streamingStartedAt = this.firstResponseAt ?? fallbackStartAt;
		}
		const startedAt = this.streamingStartedAt;
		if (startedAt === null) return;
		// If message_start never fired, use the first message_update as the
		// generation start timestamp.
		if (this.firstResponseAt === null) {
			this.firstResponseAt = startedAt;
		}
		const now = Date.now();
		const durationMs = Math.max(0, now - startedAt);
		const rate = durationMs > 0 ? (outputTokens / durationMs) * MS_PER_SECOND : 0;
		this.currentSpeed = {
			...this.currentSpeed,
			currentGenerationOutputTokens: outputTokens,
			currentGenerationStartedAt: startedAt,
			currentGenerationLastUpdateAt: now,
			currentGenerationTokensPerSec: rate > 0 ? rate : null,
		};
	}

	/**
	 * Called from `pi.on("message_end", ...)` with the final assistant message.
	 * Computes the final rate values for the completed turn and stores them as
	 * the most-recent values for the next render.
	 */
	finalizeFromMessage(message: AssistantMessage): void {
		const now = Date.now();
		const usage = message.usage;
		const inputTokens = sumInputTokens(usage);
		const outputTokens = usage.output ?? 0;
		const startedAt =
			this.pendingRequestStartedAt ??
			this.streamingStartedAt ??
			null;
		const firstResponseAt = this.firstResponseAt;
		const generationStartedAt =
			firstResponseAt ?? this.streamingStartedAt ?? null;
		const generationDurationMs =
			generationStartedAt !== null
				? Math.max(0, now - generationStartedAt)
				: null;
		const preprocessingDurationMs =
			firstResponseAt !== null && this.pendingRequestStartedAt !== null
				? Math.max(0, firstResponseAt - this.pendingRequestStartedAt)
				: null;
		const preprocessingTokensPerSec =
			preprocessingDurationMs !== null &&
			preprocessingDurationMs > 0 &&
			inputTokens > 0
				? (inputTokens / preprocessingDurationMs) * MS_PER_SECOND
				: null;
		const generationTokensPerSec =
			generationDurationMs !== null &&
			generationDurationMs > 0 &&
			outputTokens > 0
				? (outputTokens / generationDurationMs) * MS_PER_SECOND
				: null;

		const next: SpeedStats = {
			lastPreprocessingDurationMs: preprocessingDurationMs,
			lastPreprocessingInputTokens: inputTokens > 0 ? inputTokens : null,
			lastPreprocessingTokensPerSec: preprocessingTokensPerSec,
			lastGenerationDurationMs: generationDurationMs,
			lastOutputTokens: outputTokens > 0 ? outputTokens : null,
			lastGenerationTokensPerSec: generationTokensPerSec,
			lastModelLabel: message.model ?? this.pendingRequestModelLabel,
			currentPreprocessingDurationMs: preprocessingDurationMs,
			currentPreprocessingInputTokens: inputTokens > 0 ? inputTokens : null,
			currentPreprocessingTokensPerSec: preprocessingTokensPerSec,
			currentPreprocessingStartedAt:
				this.pendingRequestStartedAt ?? this.currentSpeed.currentPreprocessingStartedAt ?? null,
			currentGenerationOutputTokens: outputTokens,
			currentGenerationDurationMs: generationDurationMs,
			currentGenerationStartedAt: generationStartedAt,
			currentGenerationLastUpdateAt: now,
			currentGenerationTokensPerSec: generationTokensPerSec,
			currentModelLabel:
				message.model ?? this.pendingRequestModelLabel ?? null,
		};
		this.lastSpeed = next;
		// Keep the running values visible briefly while the next turn hasn't
		// started so the most recent value lingers when the message has ended.
		this.currentSpeed = next;
		this.pendingRequestStartedAt = null;
		this.pendingRequestInputTokens = null;
		this.pendingRequestModelLabel = null;
		this.firstResponseAt = null;
		this.streamingStartedAt = startedAt;
	}

	/**
	 * Called when the user resets the session. Clears all derived metrics.
	 */
	reset(): void {
		this.pendingRequestStartedAt = null;
		this.pendingRequestInputTokens = null;
		this.pendingRequestModelLabel = null;
		this.firstResponseAt = null;
		this.streamingStartedAt = null;
		this.lastSpeed = createEmptySpeedStats();
		this.currentSpeed = createEmptySpeedStats();
	}

	getSpeedStats(): SpeedStats {
		return this.lastSpeed;
	}

	getCurrentSpeedStats(): SpeedStats {
		return this.currentSpeed;
	}
}

export function createEmptySpeedStats(): SpeedStats {
	return {
		lastPreprocessingDurationMs: null,
		lastPreprocessingInputTokens: null,
		lastPreprocessingTokensPerSec: null,
		lastGenerationDurationMs: null,
		lastOutputTokens: null,
		lastGenerationTokensPerSec: null,
		lastModelLabel: null,
		currentPreprocessingDurationMs: null,
		currentPreprocessingInputTokens: null,
		currentPreprocessingTokensPerSec: null,
		currentPreprocessingStartedAt: null,
		currentGenerationOutputTokens: null,
		currentGenerationStartedAt: null,
		currentGenerationLastUpdateAt: null,
		currentGenerationTokensPerSec: null,
		currentModelLabel: null,
	};
}

function sumInputTokens(usage: AssistantMessage["usage"]): number {
	// Count only tokens that are actually evaluated. `cacheRead` tokens are
	// reused from the KV cache and are not re-processed, so they are excluded.
	// `input` and `cacheWrite` tokens are evaluated during prompt processing.
	return (usage.input ?? 0) + (usage.cacheWrite ?? 0);
}

export function formatTokensPerSecond(value: number | null): string {
	if (value === null || !Number.isFinite(value) || value <= 0) return "—";
	if (value < 10) return `${value.toFixed(2)} tok/s`;
	if (value < 100) return `${value.toFixed(1)} tok/s`;
	return `${Math.round(value)} tok/s`;
}

export function formatDurationMs(value: number | null): string {
	if (value === null || !Number.isFinite(value) || value < 0) return "—";
	if (value < 1000) return `${Math.round(value)}ms`;
	if (value < 60_000) return `${(value / 1000).toFixed(1)}s`;
	return `${Math.floor(value / 60_000)}m${Math.round((value % 60_000) / 1000)}s`;
}
