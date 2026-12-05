"""Time budgets shared by the review process, the Codex hook and its state."""

REVIEW_TIMEOUT_SECONDS = 5 * 60
# Leave room for startup, process-tree cleanup and persisting a failure report.
STOP_TIMEOUT_SECONDS = REVIEW_TIMEOUT_SECONDS + 30
STALE_REVIEW_SECONDS = STOP_TIMEOUT_SECONDS + 5
