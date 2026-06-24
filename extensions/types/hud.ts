import type { OverlayAnchor, OverlayMargin } from "@earendil-works/pi-tui";

export interface SessionStats {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	totalTokens: number;
	cost: number;
	assistantMessages: number;
}

export interface AgentStatus {
	running: number;
	completed: number;
}

export interface SubagentActiveItem {
	id: string;
	label: string;
	startedAt?: number;
	tokens?: number;
	source: "message" | "tool";
}

export interface SubagentStatus {
	running: number;
	completed: number;
	failed: number;
	seen: boolean;
	activeLabel?: string;
	activeStartedAt?: number;
	tokens: number;
	activeItems: SubagentActiveItem[];
}

export interface SubagentRunCounts {
	running: number;
	completed: number;
	failed: number;
	tokens: number;
	activeLabel?: string;
	activeStartedAt?: number;
	activeItems: SubagentActiveItem[];
}

export interface ActiveSubagentToolRun {
	label: string;
	startedAt: number;
	activeItems: SubagentActiveItem[];
}

/**
 * Per-turn speed metrics derived from pi extension events.
 *
 * All numeric fields are in tokens-per-second. The preprocessing rate uses
 * the input token count for the last completed provider request
 * (`usage.input + usage.cacheWrite`; `usage.cacheRead` is excluded because
 * those tokens are reused from cache and not re-evaluated) divided by the
 * time between `before_provider_request` and the first stream event. The
 * generation rate uses the assistant message `usage.output` divided by the
 * time from the first stream event through `message_end`.
 *
 * Both fields are null until a turn completes successfully enough to derive
 * them. `currentGenerationTokensPerSec` is updated live while the model is
 * still streaming; it is replaced by `lastGenerationTokensPerSec` when the
 * message ends. `currentPreprocessingTokensPerSec` stays at its last value
 * until the next `before_provider_request` completes.
 */
export interface SpeedStats {
	lastPreprocessingTokensPerSec: number | null;
	lastPreprocessingDurationMs: number | null;
	lastPreprocessingInputTokens: number | null;
	lastGenerationTokensPerSec: number | null;
	lastGenerationDurationMs: number | null;
	lastOutputTokens: number | null;
	lastModelLabel: string | null;
	currentPreprocessingTokensPerSec: number | null;
	currentPreprocessingDurationMs: number | null;
	currentPreprocessingStartedAt: number | null;
	currentGenerationTokensPerSec: number | null;
	currentGenerationOutputTokens: number | null;
	currentGenerationStartedAt: number | null;
	currentGenerationLastUpdateAt: number | null;
	currentModelLabel: string | null;
}

export type HudMode = "overlay" | "footer";

export type HudUsageDisplay = "metered" | "subscription";

export type HudContextIndicator = "icon" | "bar";

export type HudVisibilityKey =
	| "context"
	| "project"
	| "worktrees"
	| "mcps"
	| "speed";

export type HudVisibility = Record<HudVisibilityKey, boolean>;

export interface HudSettings {
	mode: HudMode;
	position: OverlayAnchor;
	shortcut: string;
	switchShortcut: string;
	minimizeShortcut: string;
	autoCompactWhileStreaming: boolean;
	startupNotification: boolean;
	usageDisplay: HudUsageDisplay;
	contextIndicator: HudContextIndicator;
	expandedWidth: number;
	compactWidth: number;
	minTerminalWidth: number;
	margin: OverlayMargin;
	visibility: HudVisibility;
}

export interface ReleaseNotes {
	version: string;
	previousTag?: string;
	generatedAt?: string;
	commits: Array<{ hash: string; subject: string }>;
}

export interface ReleaseNotesState {
	lastReleaseNotesShown?: string;
	footerModeTipShownVersion?: string;
}
