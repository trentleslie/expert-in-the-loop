import { stringify } from "csv-stringify/sync";
import { DEFAULT_CAMPAIGN_CONFIG, type CampaignConfig } from "@shared/campaignConfig";
import type { Pair, Vote } from "@shared/schema";
import type { VerificationReportBundle } from "@shared/statsTypes";
import { renderHtmlReport, renderMarkdownReport, serializeSssomTsv } from "./stats/reportBuilder";

/**
 * Single source of truth for campaign export serialization.
 *
 * Supports csv, tsv, json, sssom, html, and md formats while excluding
 * warmup and sentinel items from stakeholder export rows.
 */

export const EXPORT_FORMATS = ["csv", "tsv", "json", "sssom", "html", "md"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isExportFormat(value: unknown): value is ExportFormat {
  return typeof value === "string" && (EXPORT_FORMATS as readonly string[]).includes(value);
}

/** Element shape returned by `storage.getCampaignExportData`. */
export type ExportItem = {
  pair: Pair;
  votes: Vote[];
  positiveRate: number | null;
  totalVoteCount: number;
};

/** The canonical, format-agnostic row. Field order is the CSV/TSV column order. */
export type ExportRow = {
  pair_id: string;
  item_shape: string;
  source_text: string;
  source_dataset: string;
  source_id: string;
  target_text: string;
  target_dataset: string;
  target_id: string;
  evidence_status: string;
  adjudication_status: string;
  resolution_layer: string;
  llm_confidence: number | null;
  llm_model: string | null;
  active_vote_count: number;
  total_vote_count: number;
  positive_votes: number;
  negative_votes: number;
  unsure_votes: number;
  coherent_votes: number;
  over_merge_votes: number;
  partition_groupings: string;
  excluded_members: string;
  candidate_selections: string;
  winning_candidate: string;
  sssom_relations: string;
  certificate_verdicts: string;
  reason_codes: string;
  positive_rate: string;
  mean_score: string;
  expert_selections: string;
  reviewer_notes: string;
};

export function buildExportRows(exportData: ExportItem[]): ExportRow[] {
  return exportData
    .filter((item) => !item.pair.isWarmup && !item.pair.isSentinel)
    .map((item) => {
      let positive = 0;
      let negative = 0;
      let unsure = 0;
      const candidateCounts = new Map<string, number>();

      for (const v of item.votes) {
        if (v.scoreBinary != null) {
          if (v.scoreBinary === "match") positive += 1;
          else if (v.scoreBinary === "no_match") negative += 1;
          else if (v.scoreBinary === "unsure") unsure += 1;
        } else if (v.scoreCandidate != null) {
          if (v.scoreCandidate.disposition === "selected") {
            positive += 1;
            if (v.scoreCandidate.selectedId) {
              candidateCounts.set(
                v.scoreCandidate.selectedId,
                (candidateCounts.get(v.scoreCandidate.selectedId) ?? 0) + 1,
              );
            }
          } else if (v.scoreCandidate.disposition === "unsure") {
            unsure += 1;
          } else {
            negative += 1;
          }
        } else if (v.scoreSssom != null) {
          if (v.scoreSssom === "no_match") negative += 1;
          else if (v.scoreSssom === "unsure") unsure += 1;
          else positive += 1;
        } else if (v.scoreCertificate != null) {
          if (
            v.scoreCertificate.verdict === "confirmed" ||
            v.scoreCertificate.verdict === "correct_refusal"
          ) {
            positive += 1;
          } else if (v.scoreCertificate.verdict === "unsure") {
            unsure += 1;
          } else {
            negative += 1;
          }
        }
      }

      const nominalTotal = positive + negative + unsure;
      const numericScores = item.votes
        .map((v) => v.scoreNumeric)
        .filter((s): s is number => s != null);
      const coherent = item.votes.filter(
        (v) =>
          (v.scorePartition?.groups?.length ?? 0) === 1 ||
          (v.scoreExclusion != null && v.scoreExclusion.excluded.length === 0) ||
          v.scoreCertificate?.verdict === "confirmed" ||
          v.scoreCertificate?.verdict === "correct_refusal",
      ).length;
      const overMerge = item.votes.filter(
        (v) =>
          (v.scorePartition?.groups?.length ?? 0) > 1 ||
          (v.scoreExclusion != null && v.scoreExclusion.excluded.length > 0) ||
          v.scoreCertificate?.verdict === "wrong_node" ||
          v.scoreCertificate?.verdict === "missing_evidence",
      ).length;

      const adjPayload =
        item.pair.adjudicationPayload &&
        typeof item.pair.adjudicationPayload === "object" &&
        !Array.isArray(item.pair.adjudicationPayload)
          ? (item.pair.adjudicationPayload as Record<string, unknown>)
          : null;
      const adjCandidate = adjPayload
        ? [adjPayload.selectedId, adjPayload.targetId, adjPayload.suggestedId].find(
            (x): x is string => typeof x === "string" && x.trim() !== "",
          )
        : undefined;
      const modalCandidate = Array.from(candidateCounts.entries()).sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      )[0]?.[0];
      const winningCandidate =
        item.pair.adjudicationStatus === "adjudicated_rejected" ||
        item.pair.evidenceStatus === "expert_rejected"
          ? ""
          : adjCandidate?.trim() ?? modalCandidate ?? "";

      const reasonCodes = Array.from(
        new Set(
          item.votes.flatMap((v) => (Array.isArray(v.reasonCodes) ? v.reasonCodes : [])),
        ),
      ).join("; ");

      return {
        pair_id: item.pair.id,
        item_shape: item.pair.itemShape ?? "pair",
        source_text: item.pair.sourceText,
        source_dataset: item.pair.sourceDataset,
        source_id: item.pair.sourceId,
        target_text: item.pair.targetText ?? "",
        target_dataset: item.pair.targetDataset ?? "",
        target_id: item.pair.targetId ?? "",
        evidence_status: item.pair.evidenceStatus,
        adjudication_status: item.pair.adjudicationStatus ?? "",
        resolution_layer: item.pair.resolutionLayer,
        llm_confidence: item.pair.llmConfidence,
        llm_model: item.pair.llmModel,
        active_vote_count: item.votes.length,
        total_vote_count: item.totalVoteCount,
        positive_votes: positive,
        negative_votes: negative,
        unsure_votes: unsure,
        coherent_votes: coherent,
        over_merge_votes: overMerge,
        partition_groupings: item.votes
          .filter((v) => v.scorePartition?.groups?.length)
          .map((v) => JSON.stringify(v.scorePartition!.groups))
          .join(" | "),
        excluded_members: item.votes
          .filter((v) => v.scoreExclusion != null && v.scoreExclusion.excluded.length > 0)
          .map((v) => JSON.stringify(v.scoreExclusion!.excluded))
          .join(" | "),
        candidate_selections: item.votes
          .filter((v) => v.scoreCandidate != null)
          .map((v) =>
            v.scoreCandidate!.disposition === "selected" && v.scoreCandidate!.selectedId
              ? v.scoreCandidate!.selectedId
              : v.scoreCandidate!.disposition,
          )
          .join(" | "),
        winning_candidate: winningCandidate,
        sssom_relations: item.votes
          .filter((v) => v.scoreSssom != null)
          .map((v) => v.scoreSssom!)
          .join(" | "),
        certificate_verdicts: item.votes
          .filter((v) => v.scoreCertificate != null)
          .map((v) =>
            v.scoreCertificate!.suggestedId
              ? `${v.scoreCertificate!.verdict}:${v.scoreCertificate!.suggestedId}`
              : v.scoreCertificate!.verdict,
          )
          .join(" | "),
        reason_codes: reasonCodes,
        positive_rate: nominalTotal > 0 ? (positive / nominalTotal).toFixed(3) : "",
        mean_score: numericScores.length
          ? (numericScores.reduce((a, b) => a + b, 0) / numericScores.length).toFixed(3)
          : "",
        expert_selections: item.votes
          .filter((v) => v.expertSelectedCode)
          .map((v) => v.expertSelectedCode)
          .join("; "),
        reviewer_notes: item.votes
          .filter((v) => v.reviewerNotes)
          .map((v) => v.reviewerNotes)
          .join(" | "),
      };
    });
}

// Neutralize CSV/spreadsheet formula injection on string cells.
const FORMULA_INJECTION = /^[=+\-@\t\r]/;
const neutralize = (value: string): string => (FORMULA_INJECTION.test(value) ? `'${value}` : value);

export type ExportMeta = {
  campaignId?: string;
  campaignName: string;
  exportedAt: string;
  config?: CampaignConfig;
  rawItems?: ExportItem[];
  report?: VerificationReportBundle;
};

export function serializeExport(
  rows: ExportRow[],
  format: ExportFormat,
  meta: ExportMeta,
): string {
  if (format === "json") {
    return JSON.stringify(
      { campaign: meta.campaignName, exportedAt: meta.exportedAt, total: rows.length, pairs: rows },
      null,
      2,
    );
  }
  if (format === "sssom") {
    return serializeSssomTsv({
      campaignId: meta.campaignId ?? "campaign",
      campaignName: meta.campaignName,
      config: meta.config ?? DEFAULT_CAMPAIGN_CONFIG,
      items: meta.rawItems ?? [],
    });
  }
  if (format === "html") {
    if (!meta.report) {
      throw new Error("VerificationReportBundle is required for html export");
    }
    return renderHtmlReport(meta.report);
  }
  if (format === "md") {
    if (!meta.report) {
      throw new Error("VerificationReportBundle is required for md export");
    }
    return renderMarkdownReport(meta.report);
  }
  return stringify(rows, {
    header: true,
    delimiter: format === "tsv" ? "\t" : ",",
    cast: { string: (value) => neutralize(value) },
  });
}

export function exportContentType(format: ExportFormat): string {
  switch (format) {
    case "json":
      return "application/json";
    case "tsv":
    case "sssom":
      return "text/tab-separated-values";
    case "html":
      return "text/html; charset=utf-8";
    case "md":
      return "text/markdown; charset=utf-8";
    default:
      return "text/csv";
  }
}

/** Safe `Content-Disposition` filename segment from an arbitrary campaign name. */
export function exportFilename(campaignName: string, format: ExportFormat): string {
  const safe = (campaignName || "campaign").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "campaign";
  const ext = format === "sssom" ? "sssom.tsv" : format;
  return `${safe}_export.${ext}`;
}
