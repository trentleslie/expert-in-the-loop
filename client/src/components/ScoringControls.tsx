import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { ThumbsUp, ThumbsDown, HelpCircle, Loader2, Check } from "lucide-react";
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
import {
  formatCandidateDisposition,
  formatCertificateVerdict,
  formatResolutionCertificate,
  formatSssomLabel,
} from "@/lib/competitionHelpers";

/**
 * Config-driven scoring controls for the review UI, vote editor, and organizer preview.
 * Supports all 7 scoring modes cleanly with explicit selected states and zero raw JSON.
 */

export type BinaryValue = "match" | "no_match" | "unsure";

export type ExclusionMember = { id: string; text: string };

type ScoringConfig = CampaignConfig["scoring"];

export type PartitionMember = PairMember;

type ScoringControlsProps = {
  scoring: ScoringConfig;
  isSubmitting?: boolean;
  hideInlineSubmit?: boolean;
  hideCertificateCard?: boolean;
  binaryValue?: BinaryValue | null;
  onBinarySelect: (value: BinaryValue) => void;
  numericValue?: number | null;
  onNumericSelect: (value: number) => void;
  members?: PartitionMember[];
  partitionValue?: string[][] | null;
  onPartitionChange?: (groups: string[][]) => void;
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
};

const GROUP_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const MAX_BUTTONS = 10;

function BinaryControls({
  labels,
  value,
  onSelect,
  isSubmitting,
}: {
  labels: { positive: string; negative: string; neutral: string };
  value?: BinaryValue | null;
  onSelect: (value: BinaryValue) => void;
  isSubmitting?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5" data-testid="controls-binary">
      <Button
        type="button"
        size="lg"
        variant={value === "no_match" ? "destructive" : "outline"}
        className={`h-12 px-4 gap-2 justify-center ${
          value === "no_match" ? "ring-2 ring-destructive/30" : "hover:border-destructive/50"
        }`}
        onClick={() => onSelect("no_match")}
        disabled={isSubmitting}
        aria-pressed={value === "no_match"}
        data-testid="button-no-match"
      >
        <ThumbsDown className="w-4 h-4 shrink-0" />
        <span className="truncate">{labels.negative}</span>
      </Button>
      <Button
        type="button"
        size="lg"
        variant={value === "unsure" ? "default" : "outline"}
        className={`h-12 px-4 gap-2 justify-center ${
          value === "unsure" ? "ring-2 ring-primary/30" : ""
        }`}
        onClick={() => onSelect("unsure")}
        disabled={isSubmitting}
        aria-pressed={value === "unsure"}
        data-testid="button-unsure"
      >
        <HelpCircle className="w-4 h-4 shrink-0" />
        <span className="truncate">{labels.neutral}</span>
      </Button>
      <Button
        type="button"
        size="lg"
        variant={value === "match" ? "default" : "outline"}
        className={`h-12 px-4 gap-2 justify-center ${
          value === "match"
            ? "bg-success text-white hover:bg-success/90 ring-2 ring-success/30"
            : "hover:border-success/50"
        }`}
        onClick={() => onSelect("match")}
        disabled={isSubmitting}
        aria-pressed={value === "match"}
        data-testid="button-yes-match"
      >
        <ThumbsUp className="w-4 h-4 shrink-0" />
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
      <div className="space-y-2.5" data-testid="controls-numeric">
        <div className="flex items-center justify-start gap-2 flex-wrap">
          {range.map((score) => (
            <Button
              key={score}
              type="button"
              size="lg"
              variant={value === score ? "default" : "outline"}
              className="h-12 min-w-12 px-3 text-base font-semibold tabular-nums"
              onClick={() => onSelect(score)}
              disabled={isSubmitting}
              aria-pressed={value === score}
              data-testid={`button-score-${score}`}
            >
              {score}
            </Button>
          ))}
        </div>
        {labels && Object.keys(labels).length > 0 && (
          <div className="flex items-center gap-x-4 gap-y-1 text-xs text-muted-foreground flex-wrap">
            {range
              .filter((n) => labelFor(n))
              .map((n) => (
                <span key={n} data-testid={`label-score-${n}`}>
                  <strong className="font-mono text-foreground">{n}</strong> = {labelFor(n)}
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
    <div className="space-y-3 px-1">
      <div className="flex items-center gap-3">
        <span className="text-2xl font-semibold tabular-nums" data-testid="numeric-slider-value">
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
        <span>
          {min}
          {labelFor(min) ? ` = ${labelFor(min)}` : ""}
        </span>
        <span>
          {max}
          {labelFor(max) ? ` = ${labelFor(max)}` : ""}
        </span>
      </div>
    </div>
  );
}

function PartitionControls({
  members,
  maxGroups,
  initialGroups,
  onChange,
  onSubmit,
  hideInlineSubmit,
  isSubmitting,
}: {
  members: PartitionMember[];
  maxGroups: number;
  initialGroups?: string[][] | null;
  onChange?: (groups: string[][]) => void;
  onSubmit: (groups: string[][]) => void;
  hideInlineSubmit?: boolean;
  isSubmitting?: boolean;
}) {
  const buildAssign = (mList: PartitionMember[], groups?: string[][] | null) => {
    const map: Record<string, number> = {};
    for (const m of mList) map[m.id] = 0;
    if (groups && groups.length > 0) {
      groups.forEach((grp, idx) => {
        for (const id of grp) {
          if (id in map) map[id] = idx;
        }
      });
    }
    return map;
  };

  const [assign, setAssign] = useState<Record<string, number>>(() =>
    buildAssign(members, initialGroups),
  );

  const memberKey = JSON.stringify(members.map((m) => m.id));
  useEffect(() => {
    const next = buildAssign(members, initialGroups);
    setAssign(next);
    if (onChange && members.length > 0) {
      onChange(computeGroups(members, next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey]);

  const computeGroups = (mList: PartitionMember[], assignment: Record<string, number>) => {
    const byGroup = new Map<number, string[]>();
    for (const m of mList) {
      const g = assignment[m.id] ?? 0;
      const arr = byGroup.get(g) ?? [];
      arr.push(m.id);
      byGroup.set(g, arr);
    }
    return Array.from(byGroup.values());
  };

  if (members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="partition-no-members">
        No member variables to group (this item has no member list).
      </p>
    );
  }

  const highest = Math.max(0, ...members.map((m) => assign[m.id] ?? 0));
  const groupCount = Math.min(maxGroups, highest + 2);
  const distinct = new Set(members.map((m) => assign[m.id] ?? 0)).size;

  const handleGroupClick = (memberId: string, groupIdx: number) => {
    const next = { ...assign, [memberId]: groupIdx };
    setAssign(next);
    onChange?.(computeGroups(members, next));
  };

  const submit = () => {
    onSubmit(computeGroups(members, assign));
  };

  return (
    <div className="space-y-3" data-testid="controls-partition">
      <p className="text-xs text-muted-foreground">
        Assign each member variable to a concept group. Keep all in group A if they represent one concept;
        move divergent variables into group B, C, etc. to split an over-merge.
      </p>
      <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
        {members.map((m) => (
          <div
            key={m.id}
            className="flex items-start gap-2.5 rounded-md border border-border bg-background p-2.5"
            data-testid={`partition-member-${m.id}`}
          >
            <div className="flex gap-1 flex-wrap pt-0.5 shrink-0">
              {Array.from({ length: groupCount }).map((_, g) => (
                <Button
                  key={g}
                  type="button"
                  size="sm"
                  variant={(assign[m.id] ?? 0) === g ? "default" : "outline"}
                  className="h-7 w-7 p-0 text-xs font-semibold"
                  onClick={() => handleGroupClick(m.id, g)}
                  disabled={isSubmitting}
                  data-testid={`partition-${m.id}-group-${g}`}
                >
                  {GROUP_LABELS[g] ?? g + 1}
                </Button>
              ))}
            </div>
            <span className="text-sm leading-snug text-foreground">{m.text}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 pt-1">
        <Badge
          variant={distinct === 1 ? "secondary" : "destructive"}
          className="text-xs"
          data-testid="partition-group-count"
        >
          {distinct === 1 ? "One concept" : `Over-merge: ${distinct} distinct concepts`}
        </Badge>
        {!hideInlineSubmit && (
          <Button
            type="button"
            size="default"
            onClick={submit}
            disabled={isSubmitting}
            data-testid="button-submit-partition"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Submit grouping"}
          </Button>
        )}
      </div>
    </div>
  );
}

function ExclusionControls({
  memberCount,
  excludedCount,
  onSubmit,
  hideInlineSubmit,
  isSubmitting,
}: {
  memberCount: number;
  excludedCount: number;
  onSubmit: () => void;
  hideInlineSubmit?: boolean;
  isSubmitting?: boolean;
}) {
  if (memberCount === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="exclusion-no-members">
        No member variables available to flag on this item.
      </p>
    );
  }

  return (
    <div className="space-y-3" data-testid="controls-exclusion">
      <div className="rounded-md border border-border bg-muted/40 p-3 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Current verdict</span>
        <span
          className={`text-sm font-medium ${
            excludedCount === 0 ? "text-success" : "text-destructive"
          }`}
          data-testid="exclusion-verdict"
        >
          {excludedCount === 0
            ? "One concept (0 flagged)"
            : `Over-merge: ${excludedCount} flagged`}
        </span>
      </div>
      {!hideInlineSubmit && (
        <Button
          type="button"
          size="lg"
          className="w-full h-11"
          onClick={onSubmit}
          disabled={isSubmitting}
          data-testid="button-submit-exclusion"
        >
          {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Submit"}
        </Button>
      )}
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
      {candidates.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Ranked Candidates ({candidates.length})
          </p>
          <div className="space-y-1.5 max-h-[36vh] overflow-y-auto pr-1">
            {candidates.map((cand) => {
              const isSelected =
                value?.disposition === "selected" && value.selectedId === cand.id;
              return (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => onSelect?.({ selectedId: cand.id, disposition: "selected" })}
                  disabled={isSubmitting || !onSelect}
                  aria-pressed={isSelected}
                  data-testid={`button-candidate-${cand.id}`}
                  className={`w-full rounded-md border px-3 py-2.5 text-left transition-colors flex items-start justify-between gap-3 ${
                    isSelected
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : "border-border bg-background hover:border-primary/50 hover:bg-muted/40"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-foreground break-words">
                        {cand.label || cand.id}
                      </span>
                      {cand.isChosen && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                          AI pick
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                      <span className="font-mono">{cand.id}</span>
                      {cand.dataset && <span>({cand.dataset})</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {cand.score != null && Number.isFinite(cand.score) && (
                      <Badge variant="outline" className="font-mono text-xs tabular-nums">
                        {(cand.score <= 1 ? cand.score * 100 : cand.score).toFixed(0)}%
                      </Badge>
                    )}
                    {isSelected && <Check className="w-4 h-4 text-primary" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No candidate list attached to this item. Select a disposition below.
        </p>
      )}

      <div className="space-y-1.5 pt-1">
        <p className="text-xs font-medium text-muted-foreground">Or record disposition</p>
        <div className="grid grid-cols-2 gap-2">
          {(["none_match", "mixture", "unmappable", "unsure"] as const).map((disp) => {
            const isSelected = value?.disposition === disp;
            return (
              <Button
                key={disp}
                type="button"
                variant={isSelected ? "default" : "outline"}
                size="sm"
                className="justify-center"
                onClick={() => onSelect?.({ selectedId: null, disposition: disp })}
                disabled={isSubmitting || !onSelect}
                aria-pressed={isSelected}
                data-testid={`button-disposition-${disp}`}
              >
                {formatCandidateDisposition(disp)}
              </Button>
            );
          })}
        </div>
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
    <div className="space-y-2" data-testid="controls-sssom-relation">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {options.map((rel) => {
          const isSelected = value === rel;
          return (
            <Button
              key={rel}
              type="button"
              variant={isSelected ? "default" : "outline"}
              className="h-auto py-2 px-3 justify-between text-left"
              onClick={() => onSelect?.(rel)}
              disabled={isSubmitting || !onSelect}
              aria-pressed={isSelected}
              data-testid={`button-sssom-${rel}`}
            >
              <span className="font-medium text-sm">{formatSssomLabel(rel)}</span>
              <span className="font-mono text-[11px] opacity-75 ml-2">{rel}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function CertificateReviewControls({
  certificate,
  value,
  onSelect,
  hideCertificateCard,
  isSubmitting,
}: {
  certificate?: Record<string, unknown> | null;
  value?: CertificateVotePayload | null;
  onSelect?: (payload: CertificateVotePayload) => void;
  hideCertificateCard?: boolean;
  isSubmitting?: boolean;
}) {
  const fields = formatResolutionCertificate(certificate);
  return (
    <div className="space-y-3" data-testid="controls-certificate-review">
      {!hideCertificateCard && (
        <div
          className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-2"
          data-testid="card-resolution-certificate"
        >
          <div className="font-semibold text-foreground">Resolution Certificate Evidence</div>
          {fields.length > 0 ? (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
              {fields.map((f) => (
                <div key={f.key} className="space-y-0.5">
                  <dt className="text-[11px] font-medium text-muted-foreground">{f.label}</dt>
                  <dd className="text-foreground break-words font-mono text-xs">{f.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">
              Certificate evidence is hidden until Stage 1 commitment or not provided for this item.
            </p>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
              variant={isSelected ? "default" : "outline"}
              className="h-10 px-3 justify-between"
              onClick={() =>
                onSelect?.(
                  preservedSuggestedId != null
                    ? { verdict, suggestedId: preservedSuggestedId }
                    : { verdict },
                )
              }
              disabled={isSubmitting || !onSelect}
              aria-pressed={isSelected}
              data-testid={`button-certificate-${verdict}`}
            >
              <span>{formatCertificateVerdict(verdict)}</span>
              {isSelected && <Check className="w-4 h-4 shrink-0" />}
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
  hideInlineSubmit,
  hideCertificateCard,
  ...handlers
}: ScoringControlsProps) {
  switch (scoring.mode) {
    case "binary":
      return (
        <BinaryControls
          labels={scoring.binary.labels}
          value={handlers.binaryValue}
          onSelect={handlers.onBinarySelect}
          isSubmitting={isSubmitting}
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
          initialGroups={handlers.partitionValue}
          onChange={handlers.onPartitionChange}
          onSubmit={handlers.onPartitionSelect}
          hideInlineSubmit={hideInlineSubmit}
          isSubmitting={isSubmitting}
        />
      );
    case "exclusion":
      return (
        <ExclusionControls
          memberCount={handlers.exclusionMemberCount ?? 0}
          excludedCount={handlers.exclusionExcludedCount ?? 0}
          onSubmit={handlers.onExclusionSubmit ?? (() => {})}
          hideInlineSubmit={hideInlineSubmit}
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
          hideCertificateCard={hideCertificateCard}
          isSubmitting={isSubmitting}
        />
      );
    default: {
      const _exhaustive: never = scoring;
      return _exhaustive;
    }
  }
}
