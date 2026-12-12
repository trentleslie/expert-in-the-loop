import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { ThumbsUp, ThumbsDown, HelpCircle, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import type { CampaignConfig } from "@shared/campaignConfig";
import type { PairMember } from "@shared/members";
import {
  SSSOM_VOTE_VALUES,
  CERTIFICATE_VERDICT_VALUES,
  type CandidateOption,
  type CandidateVotePayload,
  type CertificateVotePayload,
  type SssomVoteValue,
} from "@shared/schema";
import { formatStructuredEntries, formatTokenLabel } from "@/lib/competitionCedar";

/**
 * Config-driven scoring controls for the Cedar Triage Cockpit.
 * Renders all 7 scoring modes from campaign config with accessible names
 * and clean Phenome Health light-first styling.
 */

export type BinaryValue = "match" | "no_match" | "unsure";

export type ExclusionMember = { id: string; text: string };

type ScoringConfig = CampaignConfig["scoring"];

export type PartitionMember = PairMember;

type ScoringControlsProps = {
  scoring: ScoringConfig;
  isSubmitting?: boolean;
  requireReasonOnReject?: boolean;
  stageActionLabel?: string;
} & (
  | {
      mode?: never;
      binaryValue?: BinaryValue | null;
      onBinarySelect: (value: BinaryValue) => void;
      numericValue?: number | null;
      onNumericSelect: (value: number) => void;
      members?: PartitionMember[];
      onPartitionSelect: (groups: string[][]) => void;
      exclusionMemberCount?: number;
      exclusionExcludedCount?: number;
      onExclusionSubmit?: () => void;
      candidates?: CandidateOption[] | null;
      candidateValue?: CandidateVotePayload | null;
      onCandidateSelect?: (payload: CandidateVotePayload) => void;
      sssomValue?: SssomVoteValue | null;
      onSssomSelect?: (value: SssomVoteValue) => void;
      resolutionCertificate?: Record<string, unknown> | null;
      certificateValue?: CertificateVotePayload | null;
      onCertificateSelect?: (payload: CertificateVotePayload) => void;
    }
);

const GROUP_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const MAX_BUTTONS = 10;

function BinaryControls({
  labels,
  onSelect,
  isSubmitting,
  requireReasonOnReject,
}: {
  labels: { positive: string; negative: string; neutral: string };
  onSelect: (value: BinaryValue) => void;
  isSubmitting?: boolean;
  requireReasonOnReject?: boolean;
}) {
  return (
    <div className="flex items-center justify-center gap-3 flex-wrap">
      <Button
        size="lg"
        variant="outline"
        className="h-12 px-5 gap-2 border-destructive/40 text-destructive hover:bg-destructive/5"
        onClick={() => onSelect("no_match")}
        disabled={isSubmitting}
        data-testid="button-no-match"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsDown className="w-4 h-4" />}
        <span>{labels.negative}</span>
        {requireReasonOnReject && (
          <span className="text-[10px] font-medium uppercase tracking-wide opacity-80">
            (reason)
          </span>
        )}
      </Button>
      <Button
        size="lg"
        variant="secondary"
        className="h-12 px-5 gap-2"
        onClick={() => onSelect("unsure")}
        disabled={isSubmitting}
        data-testid="button-unsure"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <HelpCircle className="w-4 h-4" />}
        <span>{labels.neutral}</span>
      </Button>
      <Button
        size="lg"
        className="h-12 px-6 gap-2"
        onClick={() => onSelect("match")}
        disabled={isSubmitting}
        data-testid="button-yes-match"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
        <span>{labels.positive}</span>
      </Button>
    </div>
  );
}

function NumericControls({
  min,
  max,
  labels,
  value,
  onSelect,
  isSubmitting,
}: {
  min: number;
  max: number;
  labels?: Record<string, string>;
  value?: number | null;
  onSelect: (value: number) => void;
  isSubmitting?: boolean;
}) {
  const range: number[] = [];
  for (let i = min; i <= max; i++) range.push(i);
  const labelFor = (n: number) => labels?.[String(n)];

  if (range.length <= MAX_BUTTONS) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {range.map((score) => (
            <Button
              key={score}
              size="lg"
              variant={value === score ? "default" : "outline"}
              className="h-12 w-12 text-base font-semibold font-mono tabular-nums"
              onClick={() => onSelect(score)}
              disabled={isSubmitting}
              data-testid={`button-score-${score}`}
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : score}
            </Button>
          ))}
        </div>
        {labels && Object.keys(labels).length > 0 && (
          <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground flex-wrap">
            {range
              .filter((n) => labelFor(n))
              .map((n) => (
                <span key={n} data-testid={`label-score-${n}`}>
                  <strong className="font-mono">{n}</strong> = {labelFor(n)}
                </span>
              ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <NumericSlider
      min={min}
      max={max}
      labelFor={labelFor}
      value={value}
      onSelect={onSelect}
      isSubmitting={isSubmitting}
    />
  );
}

function NumericSlider({
  min,
  max,
  labelFor,
  value,
  onSelect,
  isSubmitting,
}: {
  min: number;
  max: number;
  labelFor: (n: number) => string | undefined;
  value?: number | null;
  onSelect: (value: number) => void;
  isSubmitting?: boolean;
}) {
  const [pending, setPending] = useState<number>(value ?? min);
  useEffect(() => {
    setPending(value ?? min);
  }, [value, min]);

  return (
    <div className="space-y-4 max-w-xl mx-auto px-2">
      <div className="flex items-center justify-center gap-3">
        <span className="text-3xl font-semibold font-mono tabular-nums" data-testid="numeric-slider-value">
          {pending}
        </span>
        {labelFor(pending) && (
          <span className="text-sm text-muted-foreground" data-testid="numeric-slider-label">
            {labelFor(pending)}
          </span>
        )}
      </div>
      <Slider
        min={min}
        max={max}
        step={1}
        value={[pending]}
        onValueChange={(vals) => setPending(vals[0])}
        onValueCommit={(vals) => onSelect(vals[0])}
        disabled={isSubmitting}
        data-testid="slider-score"
        aria-label="Score"
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{min}{labelFor(min) ? ` = ${labelFor(min)}` : ""}</span>
        <span>{max}{labelFor(max) ? ` = ${labelFor(max)}` : ""}</span>
      </div>
    </div>
  );
}

function PartitionControls({
  members,
  maxGroups,
  onSubmit,
  isSubmitting,
  stageActionLabel,
}: {
  members: PartitionMember[];
  maxGroups: number;
  onSubmit: (groups: string[][]) => void;
  isSubmitting?: boolean;
  stageActionLabel?: string;
}) {
  const [assign, setAssign] = useState<Record<string, number>>({});
  const memberKey = JSON.stringify(members.map((m) => m.id));
  useEffect(() => {
    setAssign(Object.fromEntries(members.map((m) => [m.id, 0])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey]);

  if (members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center" data-testid="partition-no-members">
        No member variables to group (this item has no member list).
      </p>
    );
  }

  const highest = Math.max(0, ...members.map((m) => assign[m.id] ?? 0));
  const groupCount = Math.min(maxGroups, highest + 2);
  const distinct = new Set(members.map((m) => assign[m.id] ?? 0)).size;

  const submit = () => {
    const byGroup = new Map<number, string[]>();
    for (const m of members) {
      const g = assign[m.id] ?? 0;
      (byGroup.get(g) ?? byGroup.set(g, []).get(g)!).push(m.id);
    }
    onSubmit(Array.from(byGroup.values()));
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Assign each member variable to a concept group. Keep all in Group A if they represent one coherent concept, or split distinct concepts into B, C, and beyond.
      </p>
      <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
        {members.map((m) => (
          <div
            key={m.id}
            className="flex items-start gap-3 rounded-md border border-border bg-card p-2.5"
            data-testid={`partition-member-${m.id}`}
          >
            <div className="flex gap-1 flex-wrap pt-0.5 shrink-0">
              {Array.from({ length: groupCount }).map((_, g) => (
                <Button
                  key={g}
                  size="sm"
                  type="button"
                  variant={(assign[m.id] ?? 0) === g ? "default" : "outline"}
                  className="h-7 w-7 p-0 text-xs font-semibold font-mono"
                  onClick={() => setAssign((a) => ({ ...a, [m.id]: g }))}
                  disabled={isSubmitting}
                  data-testid={`partition-${m.id}-group-${g}`}
                >
                  {GROUP_LABELS[g] ?? g + 1}
                </Button>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-sm leading-snug text-foreground block">{m.text}</span>
              <span className="text-[11px] font-mono text-muted-foreground">{m.id}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 flex-wrap">
        <Badge
          variant={distinct === 1 ? "secondary" : "destructive"}
          data-testid="partition-group-count"
        >
          {distinct === 1 ? "One coherent concept" : `Over-merge: ${distinct} distinct concepts`}
        </Badge>
        <Button
          size="lg"
          className="h-11 px-6"
          onClick={submit}
          disabled={isSubmitting}
          data-testid="button-submit-partition"
        >
          {isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            stageActionLabel || "Submit Grouping"
          )}
        </Button>
      </div>
    </div>
  );
}

function ExclusionControls({
  memberCount,
  excludedCount,
  onSubmit,
  isSubmitting,
  stageActionLabel,
}: {
  memberCount: number;
  excludedCount: number;
  onSubmit: () => void;
  isSubmitting?: boolean;
  stageActionLabel?: string;
}) {
  if (memberCount === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center" data-testid="exclusion-no-members">
        No member variables to review (this item has no member list).
      </p>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 flex-wrap">
      <span
        className={`text-sm font-medium ${excludedCount === 0 ? "text-muted-foreground" : "text-destructive"}`}
        data-testid="exclusion-verdict"
      >
        {excludedCount === 0
          ? "One coherent concept (0 flagged)"
          : `Over-merge: ${excludedCount} flagged`}
      </span>
      <Button
        size="lg"
        className="h-11 px-6"
        onClick={onSubmit}
        disabled={isSubmitting}
        data-testid="button-submit-exclusion"
      >
        {isSubmitting ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          stageActionLabel || "Submit Exclusion Verdict"
        )}
      </Button>
    </div>
  );
}

function CandidateSelectionControls({
  candidates,
  value,
  onSelect,
  isSubmitting,
  requireReasonOnReject,
}: {
  candidates: CandidateOption[];
  value?: CandidateVotePayload | null;
  onSelect?: (payload: CandidateVotePayload) => void;
  isSubmitting?: boolean;
  requireReasonOnReject?: boolean;
}) {
  const rejectDispositions = new Set(["none_match", "mixture", "unmappable"]);
  return (
    <div className="space-y-3" data-testid="controls-candidate-selection">
      {candidates.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {candidates.map((cand, idx) => {
            const isSelected =
              value?.disposition === "selected" && value.selectedId === cand.id;
            return (
              <Button
                key={cand.id}
                type="button"
                variant={isSelected ? "default" : "outline"}
                className="h-auto py-2.5 px-3.5 justify-between items-start text-left gap-2"
                onClick={() => onSelect?.({ selectedId: cand.id, disposition: "selected" })}
                disabled={isSubmitting || !onSelect}
                data-testid={`button-candidate-${cand.id}`}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-mono opacity-70">#{idx + 1}</span>
                    <span className="font-medium text-sm truncate">{cand.label || cand.id}</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] opacity-80">
                    <span className="font-mono">{cand.id}</span>
                    {cand.dataset && <span>({cand.dataset})</span>}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {cand.score != null && Number.isFinite(cand.score) && (
                    <span className="font-mono text-xs tabular-nums px-1.5 py-0.5 rounded bg-muted text-foreground">
                      {(cand.score <= 1 ? cand.score * 100 : cand.score).toFixed(0)}%
                    </span>
                  )}
                  {cand.isChosen && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-primary">
                      <Sparkles className="w-3 h-3" />
                      AI pick
                    </span>
                  )}
                </div>
              </Button>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground text-center">
          No ranked candidates listed for this item. Choose a disposition below.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        {(["none_match", "mixture", "unmappable", "unsure"] as const).map((disp) => {
          const isSelected = value?.disposition === disp;
          const needsReason = requireReasonOnReject && rejectDispositions.has(disp);
          return (
            <Button
              key={disp}
              type="button"
              variant={isSelected ? "default" : "secondary"}
              size="sm"
              className="gap-1.5"
              onClick={() => onSelect?.({ selectedId: null, disposition: disp })}
              disabled={isSubmitting || !onSelect}
              data-testid={`button-disposition-${disp}`}
            >
              <span>{formatTokenLabel(disp)}</span>
              {needsReason && (
                <span className="text-[10px] opacity-75">(reason)</span>
              )}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function SssomRelationControls({
  exactOnly,
  value,
  onSelect,
  isSubmitting,
  requireReasonOnReject,
}: {
  exactOnly: boolean;
  value?: SssomVoteValue | null;
  onSelect?: (value: SssomVoteValue) => void;
  isSubmitting?: boolean;
  requireReasonOnReject?: boolean;
}) {
  const options: readonly SssomVoteValue[] = exactOnly
    ? ["exactMatch", "no_match", "unsure"]
    : SSSOM_VOTE_VALUES;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2" data-testid="controls-sssom-relation">
      {options.map((rel) => {
        const isSelected = value != null ? value === rel : false;
        const isNoMatch = rel === "no_match";
        return (
          <Button
            key={rel}
            type="button"
            variant={
              isSelected
                ? "default"
                : rel === "exactMatch" && value == null
                  ? "default"
                  : "outline"
            }
            className={`h-10 px-4 gap-1.5 ${
              isNoMatch && !isSelected ? "border-destructive/40 text-destructive hover:bg-destructive/5" : ""
            }`}
            onClick={() => onSelect?.(rel)}
            disabled={isSubmitting || !onSelect}
            data-testid={`button-sssom-${rel}`}
          >
            <span className="font-mono text-xs">{rel}</span>
            {isNoMatch && requireReasonOnReject && (
              <span className="text-[10px] opacity-80">(reason)</span>
            )}
          </Button>
        );
      })}
    </div>
  );
}

function CertificateReviewControls({
  certificate,
  value,
  onSelect,
  isSubmitting,
  requireReasonOnReject,
}: {
  certificate?: Record<string, unknown> | null;
  value?: CertificateVotePayload | null;
  onSelect?: (payload: CertificateVotePayload) => void;
  isSubmitting?: boolean;
  requireReasonOnReject?: boolean;
}) {
  const entries = formatStructuredEntries(certificate, { maxEntries: 12 });
  const rejectVerdicts = new Set(["wrong_node", "missing_evidence"]);

  return (
    <div className="space-y-3" data-testid="controls-certificate-review">
      <div
        className="rounded-md border border-border bg-muted/30 p-3.5 text-xs space-y-2"
        data-testid="card-resolution-certificate"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-primary" />
            Resolution Certificate Evidence
          </span>
          {entries.length > 0 && (
            <Badge variant="outline" className="text-[11px] font-mono">
              {entries.length} fields
            </Badge>
          )}
        </div>
        {entries.length > 0 ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {entries.map((entry) => (
              <div key={entry.key} className="flex items-baseline gap-1.5 min-w-0">
                <dt className="text-muted-foreground font-medium shrink-0">{entry.label}:</dt>
                <dd className="text-foreground break-words min-w-0 font-mono text-[11px]">
                  {entry.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground">
            Certificate evidence is locked until Stage 1 commitment (or not attached to this item).
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {CERTIFICATE_VERDICT_VALUES.map((verdict) => {
          const isSelected = value?.verdict === verdict;
          const isReject = rejectVerdicts.has(verdict);
          const preservedSuggestedId =
            value?.suggestedId && (verdict === "wrong_node" || verdict === value.verdict)
              ? value.suggestedId
              : undefined;
          return (
            <Button
              key={verdict}
              type="button"
              variant={
                isSelected
                  ? "default"
                  : verdict === "confirmed" && value == null
                    ? "default"
                    : "outline"
              }
              className={`h-10 px-4 gap-1.5 ${
                isReject && !isSelected ? "border-destructive/40 text-destructive hover:bg-destructive/5" : ""
              }`}
              onClick={() =>
                onSelect?.(
                  preservedSuggestedId != null
                    ? { verdict, suggestedId: preservedSuggestedId }
                    : { verdict },
                )
              }
              disabled={isSubmitting || !onSelect}
              data-testid={`button-certificate-${verdict}`}
            >
              <span>{formatTokenLabel(verdict)}</span>
              {isReject && requireReasonOnReject && (
                <span className="text-[10px] opacity-80">(reason)</span>
              )}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

export function ScoringControls({
  scoring,
  isSubmitting,
  requireReasonOnReject,
  stageActionLabel,
  ...handlers
}: ScoringControlsProps) {
  switch (scoring.mode) {
    case "binary":
      return (
        <BinaryControls
          labels={scoring.binary.labels}
          onSelect={handlers.onBinarySelect}
          isSubmitting={isSubmitting}
          requireReasonOnReject={requireReasonOnReject}
        />
      );
    case "numeric":
      return (
        <NumericControls
          min={scoring.numeric.min}
          max={scoring.numeric.max}
          labels={scoring.numeric.labels}
          value={handlers.numericValue}
          onSelect={handlers.onNumericSelect}
          isSubmitting={isSubmitting}
        />
      );
    case "partition":
      return (
        <PartitionControls
          members={handlers.members ?? []}
          maxGroups={scoring.partition.maxGroups}
          onSubmit={handlers.onPartitionSelect}
          isSubmitting={isSubmitting}
          stageActionLabel={stageActionLabel}
        />
      );
    case "exclusion":
      return (
        <ExclusionControls
          memberCount={handlers.exclusionMemberCount ?? 0}
          excludedCount={handlers.exclusionExcludedCount ?? 0}
          onSubmit={handlers.onExclusionSubmit ?? (() => {})}
          isSubmitting={isSubmitting}
          stageActionLabel={stageActionLabel}
        />
      );
    case "candidate_selection":
      return (
        <CandidateSelectionControls
          candidates={handlers.candidates ?? []}
          value={handlers.candidateValue}
          onSelect={handlers.onCandidateSelect}
          isSubmitting={isSubmitting}
          requireReasonOnReject={requireReasonOnReject}
        />
      );
    case "sssom_relation":
      return (
        <SssomRelationControls
          exactOnly={scoring.sssom.exactOnly}
          value={handlers.sssomValue}
          onSelect={handlers.onSssomSelect}
          isSubmitting={isSubmitting}
          requireReasonOnReject={requireReasonOnReject}
        />
      );
    case "certificate_review":
      return (
        <CertificateReviewControls
          certificate={handlers.resolutionCertificate}
          value={handlers.certificateValue}
          onSelect={handlers.onCertificateSelect}
          isSubmitting={isSubmitting}
          requireReasonOnReject={requireReasonOnReject}
        />
      );
    default: {
      const _exhaustive: never = scoring;
      return _exhaustive;
    }
  }
}
