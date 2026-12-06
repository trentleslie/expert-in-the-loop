import { describe, expect, it } from "vitest";
import {
  STATUS_COLORS,
  CONFIDENCE_COLORS,
  VOTE_COLORS,
  SCORE_COLORS,
} from "./design-tokens";
import { EVIDENCE_TIER_META, EVIDENCE_TIER_ORDER } from "./evidenceTiers";

function collectStringValues(obj: unknown): string[] {
  if (typeof obj === "string") return [obj];
  if (!obj || typeof obj !== "object") return [];
  return Object.values(obj).flatMap(collectStringValues);
}

describe("Phenome design tokens", () => {
  it("STATUS_COLORS, CONFIDENCE_COLORS, VOTE_COLORS, and SCORE_COLORS are non-empty and light-only", () => {
    const tokenGroups = [STATUS_COLORS, CONFIDENCE_COLORS, VOTE_COLORS, SCORE_COLORS];
    for (const group of tokenGroups) {
      const classes = collectStringValues(group);
      expect(classes.length).toBeGreaterThan(0);
      for (const cls of classes) {
        expect(cls.trim().length).toBeGreaterThan(0);
        expect(cls).not.toMatch(/\bdark:/);
      }
    }
  });

  it("EVIDENCE_TIER_META covers every evidence status with Phenome semantic classes and zero dark: classes", () => {
    for (const tier of EVIDENCE_TIER_ORDER) {
      const meta = EVIDENCE_TIER_META[tier];
      expect(meta).toBeDefined();
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.badgeClass.trim().length).toBeGreaterThan(0);
      expect(meta.badgeClass).not.toMatch(/\bdark:/);
      expect(meta.barColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});
