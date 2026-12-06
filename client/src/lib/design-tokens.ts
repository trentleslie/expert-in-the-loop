/**
 * Design System Tokens (Phenome Health Web App Design System)
 *
 * Centralized light-first color and style definitions for consistent UI across
 * EITL, biomapper-ui, and ddharmon-ui.
 */

// Campaign and entity status colors
export const STATUS_COLORS = {
  active: {
    bg: 'bg-success-bg',
    text: 'text-success',
    border: 'border-success-border',
    dot: 'bg-success',
  },
  draft: {
    bg: 'bg-warning-bg',
    text: 'text-warning',
    border: 'border-warning-border',
    dot: 'bg-warning',
  },
  completed: {
    bg: 'bg-info-bg',
    text: 'text-info',
    border: 'border-info-border',
    dot: 'bg-info',
  },
  archived: {
    bg: 'bg-neutral-100',
    text: 'text-neutral-600',
    border: 'border-neutral-200',
    dot: 'bg-neutral-400',
  },
} as const;

// LLM confidence indicator colors
export const CONFIDENCE_COLORS = {
  high: {
    bg: 'bg-success',
    text: 'text-success',
  },
  medium: {
    bg: 'bg-warning',
    text: 'text-warning',
  },
  low: {
    bg: 'bg-danger',
    text: 'text-danger',
  },
} as const;

// Vote result badge colors
export const VOTE_COLORS = {
  match: {
    bg: 'bg-success-bg',
    text: 'text-success',
    border: 'border-success-border',
  },
  noMatch: {
    bg: 'bg-danger-bg',
    text: 'text-danger',
    border: 'border-danger-border',
  },
  unsure: {
    bg: 'bg-warning-bg',
    text: 'text-warning',
    border: 'border-warning-border',
  },
  skip: {
    bg: 'bg-neutral-100',
    text: 'text-neutral-600',
    border: 'border-neutral-200',
  },
} as const;

// Numeric score colors (1=red -> 3=amber -> 5=green)
export const SCORE_COLORS = {
  1: {
    bg: 'bg-danger-bg',
    text: 'text-danger',
    border: 'border-danger-border',
  },
  2: {
    bg: 'bg-warning-bg',
    text: 'text-warning',
    border: 'border-warning-border',
  },
  3: {
    bg: 'bg-neutral-100',
    text: 'text-neutral-700',
    border: 'border-neutral-300',
  },
  4: {
    bg: 'bg-info-bg',
    text: 'text-info',
    border: 'border-info-border',
  },
  5: {
    bg: 'bg-success-bg',
    text: 'text-success',
    border: 'border-success-border',
  },
} as const;

// Helper functions
export function getStatusColors(status: keyof typeof STATUS_COLORS) {
  return STATUS_COLORS[status] || STATUS_COLORS.archived;
}

export function getConfidenceLevel(confidence: number): keyof typeof CONFIDENCE_COLORS {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}

export function getConfidenceColors(confidence: number) {
  return CONFIDENCE_COLORS[getConfidenceLevel(confidence)];
}

export function getVoteColors(vote: 'match' | 'no_match' | 'unsure' | 'skip') {
  if (vote === 'no_match') return VOTE_COLORS.noMatch;
  return VOTE_COLORS[vote] || VOTE_COLORS.skip;
}

export function getScoreColors(score: number) {
  const clampedScore = Math.max(1, Math.min(5, Math.round(score))) as 1 | 2 | 3 | 4 | 5;
  return SCORE_COLORS[clampedScore];
}

// Type exports
export type StatusType = keyof typeof STATUS_COLORS;
export type ConfidenceLevel = keyof typeof CONFIDENCE_COLORS;
export type VoteType = 'match' | 'noMatch' | 'unsure' | 'skip';
export type ScoreType = 1 | 2 | 3 | 4 | 5;
