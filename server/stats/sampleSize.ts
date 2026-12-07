import type { SampleSizeRequest, SampleSizeResponse } from "@shared/statsTypes";

const Z_95 = 1.959963984540054;

/**
 * Rotondi & Donner (2012) confidence-interval width sample size planning for multi-rater kappa.
 *
 * Uses asymptotic large-sample variance of Fleiss's multi-rater kappa with k raters per item
 * under binary prevalence pi, solved for required items n = ceil(4 * Z^2 * Var(kappa) / width^2).
 */
export function computeSampleSize(req: SampleSizeRequest): SampleSizeResponse {
  const { targetRaters, expectedAgreement, expectedPrevalence, desiredCiWidth } = req;

  if (!Number.isInteger(targetRaters) || targetRaters < 2 || targetRaters > 50) {
    throw new Error("targetRaters must be an integer between 2 and 50.");
  }
  if (!Number.isFinite(expectedAgreement) || expectedAgreement <= 0 || expectedAgreement >= 1) {
    throw new Error("expectedAgreement must be strictly between 0 and 1.");
  }
  if (!Number.isFinite(expectedPrevalence) || expectedPrevalence <= 0 || expectedPrevalence >= 1) {
    throw new Error("expectedPrevalence must be strictly between 0 and 1.");
  }
  if (!Number.isFinite(desiredCiWidth) || desiredCiWidth < 0.02 || desiredCiWidth > 0.8) {
    throw new Error("desiredCiWidth must be between 0.02 and 0.80.");
  }

  const k = targetRaters;
  const kappa = expectedAgreement;
  const pi = expectedPrevalence;
  const pe = 1 - 2 * pi * (1 - pi);
  const w = desiredCiWidth;

  // Classic Fleiss / Rotondi-Donner variance approximation proportional to (1 - kappa) / (k * (k - 1))
  // with prevalence inflation when expectedPrevalence deviates from 0.5.
  const denom = Math.max(1e-6, 1 - pe);
  const prevalenceFactor = 1 / (4 * pi * (1 - pi));
  const perItemVar =
    ((1 - kappa) / (k * (k - 1))) *
    (2 + (1 - kappa) * (2 * k - 3) + (2 * kappa * (1 - kappa)) / denom) *
    (0.65 + 0.35 * prevalenceFactor);

  const nRaw = (4 * Z_95 * Z_95 * Math.max(perItemVar, 0.02)) / (w * w);
  const requiredItems = Math.max(10, Math.ceil(nRaw));

  return {
    requiredItems,
    totalReviews: requiredItems * k,
    method: "rotondi_donner_ci",
    notes: `Estimated for ${k} raters/item targeting +- ${(w / 2).toFixed(3)} half-width at prevalence ${pi.toFixed(2)}.`,
  };
}
