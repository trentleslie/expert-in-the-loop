import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ThumbsUp, ThumbsDown, HelpCircle, Loader2 } from "lucide-react";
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

/**
 * Config-driven scoring controls for the review UI.
 *
 * Renders binary or numeric scoring controls based on `config.scoring.mode`.
 * All labels (binary positive/negative/neutral, numeric per-value) come from the
 * campaign config — nothing is hardcoded here. The mode switch is structured so a
 * future third scoring mode is additive (extend the union, add a branch).
 */

export type BinaryValue = "match" | "no_match" | "unsure";

/** A member variable the reviewer can flag as not-belonging (exclusion mode). */
export type ExclusionMember = { id: string; text: string };

type ScoringConfig = CampaignConfig["scoring"];

/** A member variable the reviewer partitions into a concept group (partition mode). */
export type PartitionMember = PairMember;

type ScoringControlsProps = {
  scoring: ScoringConfig;
  isSubmitting?: boolean;
  compact?: boolean;
  hideCertificateCard?: boolean;
} & (
  | {
      mode?: never;
      // Binary selection
      binaryValue?: BinaryValue | null;
      onBinarySelect: (value: BinaryValue) => void;
      // Numeric selection
      numericValue?: number | null;
      onNumericSelect: (value: number) => void;
      // Partition selection: the members to group + the submit callback (groups = a partition of ids).
      members?: PartitionMember[];
      onPartitionSelect: (groups: string[][]) => void;
      // Exclusion mode: selection state is lifted to the review page (checkboxes live in the
      // left entity card). These are a controlled readout + the submit trigger.
      exclusionMemberCount?: number;
      exclusionExcludedCount?: number;
      onExclusionSubmit?: () => void;
      // BioMapper modes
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

// Group labels A, B, C … (maxGroups <= 26, enforced by campaignConfig).
const GROUP_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

// Threshold at/below which numeric scales render as a button row rather than a
// slider. Larger ranges become unwieldy as buttons, so they get a slider.
const MAX_BUTTONS = 10;

function BinaryControls({
  labels,
  onSelect,
  isSubmitting,
  compact,
}: {
  labels: { positive: string; negative: string; neutral: string };
  onSelect: (value: BinaryValue) => void;
  isSubmitting?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "grid grid-cols-3 gap-2" : "flex items-center justify-center gap-3 flex-wrap"}>
      <Button
        size={compact ? "default" : "lg"}
        variant="outline"
        className={compact ? "h-11 px-2.5 gap-1.5 text-xs border-[#E21C52]/30 hover:bg-[#E21C52]/5" : "h-14 px-6 gap-2"}
        onClick={() => onSelect("no_match")}
        disabled={isSubmitting}
        data-testid="button-no-match"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsDown className="w-4 h-4 text-[#E21C52]" />}
        <span className="truncate">{labels.negative}</span>
      </Button>
      <Button
        size={compact ? "default" : "lg"}
        variant="secondary"
        className={compact ? "h-11 px-2.5 gap-1.5 text-xs" : "h-14 px-6 gap-2"}
        onClick={() => onSelect("unsure")}
        disabled={isSubmitting}
        data-testid="button-unsure"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <HelpCircle className="w-4 h-4" />}
        <span className="truncate">{labels.neutral}</span>
      </Button>
      <Button
        size={compact ? "default" : "lg"}
        className={compact ? "h-11 px-2.5 gap-1.5 text-xs" : "h-14 px-6 gap-2"}
        onClick={() => onSelect("match")}
        disabled={isSubmitting}
        data-testid="button-yes-match"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
        <span className="truncate">{labels.positive}</span>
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
              className="h-14 w-14 text-lg font-semibold"
              onClick={() => onSelect(score)}
              disabled={isSubmitting}
              data-testid={`button-score-${score}`}
            >
              {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : score}
            </Button>
          ))}
        </div>
        {labels && Object.keys(labels).length > 0 && (
          <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground flex-wrap">
            {range
              .filter((n) => labelFor(n))
              .map((n) => (
                <span key={n} data-testid={`label-score-${n}`}>
                  {n} = {labelFor(n)}
                </span>
              ))}
          </div>
        )}
      </div>
    );
  }

  // Large range: slider. Track the dragged value locally and only COMMIT the
  // vote on release (onValueCommit) — wiring onValueChange straight to onSelect
  // re-fired the confirmation dialog on every drag tick (finding #15). Reset to
  // the parent's value when it changes (e.g. after a vote resets the form).
  return <NumericSlider min={min} max={max} labelFor={labelFor} value={value} onSelect={onSelect} isSubmitting={isSubmitting} />;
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
        <span className="text-3xl font-semibold tabular-nums" data-testid="numeric-slider-value">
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
}: {
  members: PartitionMember[];
  maxGroups: number;
  onSubmit: (groups: string[][]) => void;
  isSubmitting?: boolean;
}) {
  // member id -> group index (0-based). Default: all in group 0 ⇒ "one concept" (coherent).
  const [assign, setAssign] = useState<Record<string, number>>({});
  // Reset only when the SET of members changes (a new pair), never on a parent rerender: keying
  // on the array identity would wipe the reviewer's grouping every time the page rerenders.
  const memberKey = JSON.stringify(members.map((m) => m.id));
  useEffect(() => {
    setAssign(Object.fromEntries(members.map((m) => [m.id, 0])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey]);

  if (members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center" data-testid="partition-no-members">
        No member variables to group (this pair has no <code>sourceMetadata.members</code>).
      </p>
    );
  }

  // Show every group in use + one spare slot to split into (bounded by maxGroups).
  const highest = Math.max(0, ...members.map((m) => assign[m.id] ?? 0));
  const groupCount = Math.min(maxGroups, highest + 2);
  const distinct = new Set(members.map((m) => assign[m.id] ?? 0)).size;

  const submit = () => {
    const byGroup = new Map<number, string[]>();
    for (const m of members) {
      const g = assign[m.id] ?? 0;
      (byGroup.get(g) ?? byGroup.set(g, []).get(g)!).push(m.id);
    }
    onSubmit(Array.from(byGroup.values())); // groups with no members are never created
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground text-center">
        Tag each variable with the concept it belongs to. Keep them all in group A if they are ONE concept;
        move any that measure a different concept into another group.
      </p>
      <div className="space-y-2">
        {members.map((m) => (
          <div
            key={m.id}
            className="flex items-start gap-3 rounded-md border p-2"
            data-testid={`partition-member-${m.id}`}
          >
            <div className="flex gap-1 flex-wrap pt-0.5 shrink-0">
              {Array.from({ length: groupCount }).map((_, g) => (
                <Button
                  key={g}
                  size="sm"
                  variant={(assign[m.id] ?? 0) === g ? "default" : "outline"}
                  className="h-7 w-7 p-0 text-xs font-semibold"
                  onClick={() => setAssign((a) => ({ ...a, [m.id]: g }))}
                  disabled={isSubmitting}
                  data-testid={`partition-${m.id}-group-${g}`}
                >
                  {GROUP_LABELS[g] ?? g + 1}
                </Button>
              ))}
            </div>
            <span className="text-sm leading-snug">{m.text}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-4">
        <span className="text-xs text-muted-foreground" data-testid="partition-group-count">
          {distinct === 1 ? "One concept" : `${distinct} distinct concepts`}
        </span>
        <Button
          size="lg"
          className="h-12 px-6"
          onClick={submit}
          disabled={isSubmitting}
          data-testid="button-submit-partition"
        >
          {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : "Submit grouping"}
        </Button>
      </div>
    </div>
  );
}

/**
 * The exclusion verdict + Submit bar. The per-member checkboxes live in the review page's
 * LEFT entity card (the approved two-column layout), so selection state is lifted there; this
 * control is a thin, fully-controlled readout of that state. `memberCount === 0` ⇒ nothing to
 * submit (a degenerate pair or the admin preview).
 */
function ExclusionControls({
  memberCount,
  excludedCount,
  onSubmit,
  isSubmitting,
}: {
  memberCount: number;
  excludedCount: number;
  onSubmit: () => void;
  isSubmitting?: boolean;
}) {
  if (memberCount === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center" data-testid="exclusion-no-members">
        No member variables to review (this pair has no <code>sourceMetadata.members</code>).
      </p>
    );
  }

  return (
    <div className="flex items-center justify-center gap-4">
      <span
        className={`text-sm ${excludedCount === 0 ? "text-muted-foreground" : "text-destructive font-medium"}`}
        data-testid="exclusion-verdict"
      >
        {excludedCount === 0 ? "One concept" : `Over-merge (${excludedCount} flagged)`}
      </span>
      <Button
        size="lg"
        className="h-12 px-6"
        onClick={onSubmit}
        disabled={isSubmitting}
        data-testid="button-submit-exclusion"
      >
        {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : "Submit"}
      </Button>
    </div>
  );
}

function CandidateSelectionControls({
  candidates,
  value,
  onSelect,
  isSubmitting,
}: {
  candidates: CandidateOption[];
  value?: CandidateVotePayload | null;
  onSelect?: (payload: CandidateVotePayload) => void;
  isSubmitting?: boolean;
}) {
  return (
    <div className="space-y-3" data-testid="controls-candidate-selection">
      {candidates.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {candidates.map((cand) => {
            const isSelected =
              value?.disposition === "selected" && value.selectedId === cand.id;
            return (
              <Button
                key={cand.id}
                type="button"
                variant={isSelected ? "default" : "outline"}
                className="h-auto py-2 px-3 justify-between text-left"
                onClick={() => onSelect?.({ selectedId: cand.id, disposition: "selected" })}
                disabled={isSubmitting || !onSelect}
                data-testid={`button-candidate-${cand.id}`}
              >
                <span className="truncate font-medium">{cand.label || cand.id}</span>
                <span className="ml-2 font-mono text-xs opacity-80 shrink-0">
                  {cand.id}
                </span>
              </Button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {(["none_match", "mixture", "unmappable", "unsure"] as const).map((disp) => {
          const isSelected = value?.disposition === disp;
          return (
            <Button
              key={disp}
              type="button"
              variant={isSelected ? "default" : "secondary"}
              size="sm"
              onClick={() => onSelect?.({ selectedId: null, disposition: disp })}
              disabled={isSubmitting || !onSelect}
              data-testid={`button-disposition-${disp}`}
            >
              {disp.replace("_", " ")}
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
}: {
  exactOnly: boolean;
  value?: SssomVoteValue | null;
  onSelect?: (value: SssomVoteValue) => void;
  isSubmitting?: boolean;
}) {
  const options: readonly SssomVoteValue[] = exactOnly
    ? ["exactMatch", "no_match", "unsure"]
    : SSSOM_VOTE_VALUES;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2" data-testid="controls-sssom-relation">
      {options.map((rel) => {
        const isSelected = value != null ? value === rel : rel === "exactMatch";
        return (
          <Button
            key={rel}
            type="button"
            variant={value != null ? (isSelected ? "default" : "outline") : rel === "exactMatch" ? "default" : "outline"}
            className="h-10 px-4"
            onClick={() => onSelect?.(rel)}
            disabled={isSubmitting || !onSelect}
            data-testid={`button-sssom-${rel}`}
          >
            {rel}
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
  hideCertificateCard,
}: {
  certificate?: Record<string, unknown> | null;
  value?: CertificateVotePayload | null;
  onSelect?: (payload: CertificateVotePayload) => void;
  isSubmitting?: boolean;
  hideCertificateCard?: boolean;
}) {
  const entries = certificate ? Object.entries(certificate) : [];
  return (
    <div className="space-y-3" data-testid="controls-certificate-review">
      {!hideCertificateCard && (
        <div
          className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1.5"
          data-testid="card-resolution-certificate"
        >
          <div className="font-semibold text-foreground">Resolution Certificate Evidence</div>
          {entries.length > 0 ? (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
              {entries.map(([k, v]) => (
                <div key={k} className="flex items-baseline gap-1.5">
                  <dt className="font-mono text-muted-foreground">{k}:</dt>
                  <dd className="text-foreground break-all">
                    {Array.isArray(v)
                      ? v.map((item) => String(item)).join(", ")
                      : typeof v === "object" && v !== null
                        ? Object.entries(v as Record<string, unknown>)
                            .map(([nk, nv]) => `${nk}: ${String(nv)}`)
                            .join("; ")
                        : String(v ?? "")}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">
              No certificate payload available yet (hidden until Stage 1 commitment in blinded mode).
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {CERTIFICATE_VERDICT_VALUES.map((verdict) => {
          const isSelected = value?.verdict === verdict;
          const preservedSuggestedId =
            value?.suggestedId && (verdict === "wrong_node" || verdict === value.verdict)
              ? value.suggestedId
              : undefined;
          return (
            <Button
              key={verdict}
              type="button"
              variant={value != null ? (isSelected ? "default" : "outline") : verdict === "confirmed" ? "default" : "outline"}
              className="h-9 px-3 text-xs capitalize"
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
              {verdict.replace(/_/g, " ")}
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
  compact,
  hideCertificateCard,
  ...handlers
}: ScoringControlsProps) {
  switch (scoring.mode) {
    case "binary":
      return (
        <BinaryControls
          labels={scoring.binary.labels}
          onSelect={handlers.onBinarySelect}
          isSubmitting={isSubmitting}
          compact={compact}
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
        />
      );
    case "exclusion":
      return (
        <ExclusionControls
          memberCount={handlers.exclusionMemberCount ?? 0}
          excludedCount={handlers.exclusionExcludedCount ?? 0}
          onSubmit={handlers.onExclusionSubmit ?? (() => {})}
          isSubmitting={isSubmitting}
        />
      );
    case "candidate_selection":
      return (
        <CandidateSelectionControls
          candidates={handlers.candidates ?? []}
          value={handlers.candidateValue}
          onSelect={handlers.onCandidateSelect}
          isSubmitting={isSubmitting}
        />
      );
    case "sssom_relation":
      return (
        <SssomRelationControls
          exactOnly={scoring.sssom.exactOnly}
          value={handlers.sssomValue}
          onSelect={handlers.onSssomSelect}
          isSubmitting={isSubmitting}
        />
      );
    case "certificate_review":
      return (
        <CertificateReviewControls
          certificate={handlers.resolutionCertificate}
          value={handlers.certificateValue}
          onSelect={handlers.onCertificateSelect}
          isSubmitting={isSubmitting}
          hideCertificateCard={hideCertificateCard}
        />
      );
    default: {
      // Exhaustiveness guard: a new scoring mode must add a branch above.
      const _exhaustive: never = scoring;
      return _exhaustive;
    }
  }
}
