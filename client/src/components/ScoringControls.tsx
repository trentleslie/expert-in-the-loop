import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThumbsUp, ThumbsDown, HelpCircle, Loader2, Check, FileCheck2 } from "lucide-react";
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
  formatCertificateEntries,
  formatCertificateVerdictLabel,
  formatDispositionLabel,
  formatHumanToken,
  formatSssomLabel,
  getShortcutKeyForCandidateDisposition,
} from "@/lib/competitionHelpers";
import { partitionGroupLabel } from "@/lib/partitionEdit";

export type BinaryValue = "match" | "no_match" | "unsure";
export type ExclusionMember = { id: string; text: string };
export type PartitionMember = PairMember;

type ScoringConfig = CampaignConfig["scoring"];

type ScoringControlsProps = {
  scoring: ScoringConfig;
  isSubmitting?: boolean;
  hideEmbeddedSubmit?: boolean;
  hideCertificateCard?: boolean;
  showKeyboardHints?: boolean;
  showReasonTagOnReject?: boolean;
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

const MAX_BUTTONS = 10;

function KeyHint({ label }: { label: string }) {
  return (
    <kbd className="hidden sm:inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded border border-current/20 bg-black/5 text-[10px] font-mono leading-none opacity-80">
      {label}
    </kbd>
  );
}

function ReasonTag({ selected }: { selected: boolean }) {
  return (
    <span
      className={`text-[10px] font-normal px-1 py-0.5 rounded ${
        selected ? "bg-white/20 text-white" : "bg-[#E21C52]/10 text-[#E21C52]"
      }`}
    >
      (reason)
    </span>
  );
}

function BinaryControls({
  labels,
  value,
  onSelect,
  isSubmitting,
  showKeyboardHints,
  showReasonTagOnReject,
}: {
  labels: { positive: string; negative: string; neutral: string };
  value?: BinaryValue | null;
  onSelect: (value: BinaryValue) => void;
  isSubmitting?: boolean;
  showKeyboardHints?: boolean;
  showReasonTagOnReject?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
      <Button
        type="button"
        size="lg"
        variant={value === "no_match" ? "default" : "outline"}
        aria-pressed={value === "no_match"}
        className={`h-12 px-4 gap-2 justify-center font-medium ${
          value === "no_match"
            ? "bg-[#E21C52] hover:bg-[#c81848] text-white border-[#E21C52]"
            : "border-border text-[#0B152D] hover:border-[#E21C52]/50 hover:bg-[#E21C52]/5"
        }`}
        onClick={() => onSelect("no_match")}
        disabled={isSubmitting}
        data-testid="button-no-match"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsDown className="w-4 h-4" />}
        <span>{labels.negative}</span>
        {showReasonTagOnReject && <ReasonTag selected={value === "no_match"} />}
        {showKeyboardHints && <KeyHint label="Left" />}
      </Button>
      <Button
        type="button"
        size="lg"
        variant={value === "unsure" ? "default" : "outline"}
        aria-pressed={value === "unsure"}
        className={`h-12 px-4 gap-2 justify-center font-medium ${
          value === "unsure"
            ? "bg-[#113682] hover:bg-[#0d2b69] text-white border-[#113682]"
            : "border-border text-[#0B152D] hover:border-[#113682]/40 hover:bg-[#F4F6FA]"
        }`}
        onClick={() => onSelect("unsure")}
        disabled={isSubmitting}
        data-testid="button-unsure"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <HelpCircle className="w-4 h-4" />}
        <span>{labels.neutral}</span>
        {showKeyboardHints && <KeyHint label="U" />}
      </Button>
      <Button
        type="button"
        size="lg"
        variant={value === "match" ? "default" : "outline"}
        aria-pressed={value === "match"}
        className={`h-12 px-4 gap-2 justify-center font-medium ${
          value === "match"
            ? "bg-[#005B33] hover:bg-[#004a29] text-white border-[#005B33]"
            : "border-border text-[#0B152D] hover:border-[#005B33]/50 hover:bg-[#005B33]/5"
        }`}
        onClick={() => onSelect("match")}
        disabled={isSubmitting}
        data-testid="button-yes-match"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
        <span>{labels.positive}</span>
        {showKeyboardHints && <KeyHint label="Right" />}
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
      <div className="space-y-2.5">
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {range.map((score) => (
            <Button
              key={score}
              type="button"
              size="lg"
              variant={value === score ? "default" : "outline"}
              aria-pressed={value === score}
              className={`h-12 w-12 text-base font-mono font-semibold tabular-nums ${
                value === score
                  ? "bg-[#113682] hover:bg-[#0d2b69] text-white border-[#113682]"
                  : "border-border text-[#0B152D] hover:border-[#113682]/50"
              }`}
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
                  <strong className="font-mono text-[#0B152D]">{n}</strong> = {labelFor(n)}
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
    <div className="space-y-3 max-w-lg mx-auto px-2">
      <div className="flex items-center justify-center gap-3">
        <span className="text-2xl font-semibold font-mono tabular-nums text-[#113682]" data-testid="numeric-slider-value">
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
  partitionValue,
  onPartitionChange,
  onSubmit,
  isSubmitting,
  hideEmbeddedSubmit,
}: {
  members: PartitionMember[];
  maxGroups: number;
  partitionValue?: string[][] | null;
  onPartitionChange?: (groups: string[][]) => void;
  onSubmit: (groups: string[][]) => void;
  isSubmitting?: boolean;
  hideEmbeddedSubmit?: boolean;
}) {
  const [assign, setAssign] = useState<Record<string, number>>({});
  const lastMemberKeyRef = useRef<string | null>(null);
  const lastEmittedPartitionKeyRef = useRef<string | null>(null);
  const memberKey = JSON.stringify(members.map((m) => m.id));
  const partitionKey = JSON.stringify(partitionValue ?? null);

  const buildGroups = (nextAssign: Record<string, number>): string[][] => {
    const byGroup = new Map<number, string[]>();
    for (const m of members) {
      const g = nextAssign[m.id] ?? 0;
      (byGroup.get(g) ?? byGroup.set(g, []).get(g)!).push(m.id);
    }
    return Array.from(byGroup.entries())
      .sort(([a], [b]) => a - b)
      .map(([, ids]) => ids);
  };

  useEffect(() => {
    if (memberKey === lastMemberKeyRef.current && partitionKey === lastEmittedPartitionKeyRef.current) {
      return;
    }
    lastMemberKeyRef.current = memberKey;
    lastEmittedPartitionKeyRef.current = null;

    const initial: Record<string, number> = {};
    const hasHydratedValue = Boolean(partitionValue && partitionValue.length > 0);
    if (hasHydratedValue && partitionValue) {
      partitionValue.forEach((group, gIdx) => {
        for (const id of group) {
          initial[id] = gIdx;
        }
      });
    }
    for (const m of members) {
      if (initial[m.id] === undefined) initial[m.id] = 0;
    }
    setAssign(initial);
    // Only initialize parent draft when parent has not supplied a hydrated split
    if (!hasHydratedValue && members.length > 0) {
      const initGroups = buildGroups(initial);
      lastEmittedPartitionKeyRef.current = JSON.stringify(initGroups);
      onPartitionChange?.(initGroups);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey, partitionKey]);

  if (members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center" data-testid="partition-no-members">
        No member variables to group for this item.
      </p>
    );
  }

  const highest = Math.max(0, ...members.map((m) => assign[m.id] ?? 0));
  const groupCount = Math.min(maxGroups, highest + 2);
  const distinct = new Set(members.map((m) => assign[m.id] ?? 0)).size;

  const updateMemberGroup = (memberId: string, groupIdx: number) => {
    const nextAssign = { ...assign, [memberId]: groupIdx };
    const nextGroups = buildGroups(nextAssign);
    lastEmittedPartitionKeyRef.current = JSON.stringify(nextGroups);
    setAssign(nextAssign);
    onPartitionChange?.(nextGroups);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs text-muted-foreground">
          Keep all variables in group A if they represent one concept; assign any distinct concept to B, C, etc.
        </p>
        <Badge
          variant="outline"
          className={`text-xs ${
            distinct === 1
              ? "border-[#005B33]/40 text-[#005B33] bg-[#005B33]/5"
              : "border-[#E21C52]/40 text-[#E21C52] bg-[#E21C52]/5"
          }`}
          data-testid="partition-group-count"
        >
          {distinct === 1 ? "One concept" : `${distinct} distinct concepts`}
        </Badge>
      </div>
      <div className="space-y-2">
        {members.map((m) => (
          <div
            key={m.id}
            className="flex items-start gap-3 rounded-md border border-border bg-white p-2.5"
            data-testid={`partition-member-${m.id}`}
          >
            <div className="flex gap-1 flex-wrap pt-0.5 shrink-0">
              {Array.from({ length: groupCount }).map((_, g) => {
                const groupLabel = partitionGroupLabel(g);
                const isAssigned = (assign[m.id] ?? 0) === g;
                return (
                  <Button
                    key={g}
                    type="button"
                    size="sm"
                    variant={isAssigned ? "default" : "outline"}
                    aria-pressed={isAssigned}
                    aria-label={`Assign ${m.text} to group ${groupLabel}`}
                    className={`h-7 w-7 p-0 text-xs font-semibold ${
                      isAssigned ? "bg-[#113682] hover:bg-[#0d2b69] text-white" : ""
                    }`}
                    onClick={() => updateMemberGroup(m.id, g)}
                    disabled={isSubmitting}
                    data-testid={`partition-${m.id}-group-${g}`}
                  >
                    {groupLabel}
                  </Button>
                );
              })}
            </div>
            <span className="text-sm text-[#0B152D] leading-snug">{m.text}</span>
          </div>
        ))}
      </div>
      {!hideEmbeddedSubmit && (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            size="lg"
            className="h-11 px-6 bg-[#113682] hover:bg-[#0d2b69]"
            onClick={() => onSubmit(buildGroups(assign))}
            disabled={isSubmitting}
            data-testid="button-submit-partition"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Submit grouping"}
          </Button>
        </div>
      )}
    </div>
  );
}

function ExclusionControls({
  memberCount,
  excludedCount,
  onSubmit,
  isSubmitting,
  hideEmbeddedSubmit,
}: {
  memberCount: number;
  excludedCount: number;
  onSubmit: () => void;
  isSubmitting?: boolean;
  hideEmbeddedSubmit?: boolean;
}) {
  if (memberCount === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center" data-testid="exclusion-no-members">
        No member variables to review for this item.
      </p>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-[#FAFBFD] px-4 py-2.5">
      <span
        className={`text-sm font-medium ${
          excludedCount === 0 ? "text-[#005B33]" : "text-[#E21C52]"
        }`}
        data-testid="exclusion-verdict"
      >
        {excludedCount === 0
          ? "One concept (0 flagged)"
          : `Over-merge (${excludedCount} flagged for exclusion)`}
      </span>
      {!hideEmbeddedSubmit && (
        <Button
          type="button"
          size="sm"
          className="bg-[#113682] hover:bg-[#0d2b69]"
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
  showKeyboardHints,
  showReasonTagOnReject,
}: {
  candidates: CandidateOption[];
  value?: CandidateVotePayload | null;
  onSelect?: (payload: CandidateVotePayload) => void;
  isSubmitting?: boolean;
  showKeyboardHints?: boolean;
  showReasonTagOnReject?: boolean;
}) {
  return (
    <div className="space-y-3" data-testid="controls-candidate-selection">
      {candidates.length > 0 && (
        <div className="grid grid-cols-1 gap-2">
          {candidates.map((cand, idx) => {
            const isSelected =
              value?.disposition === "selected" && value.selectedId === cand.id;
            return (
              <button
                key={cand.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect?.({ selectedId: cand.id, disposition: "selected" })}
                disabled={isSubmitting || !onSelect}
                className={`w-full rounded-lg border px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-3 ${
                  isSelected
                    ? "border-[#113682] bg-[#113682] text-white"
                    : "border-border bg-white hover:border-[#113682]/50 hover:bg-[#FAFBFD] text-[#0B152D]"
                }`}
                data-testid={`button-candidate-${cand.id}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {showKeyboardHints && idx < 9 && (
                    <span
                      className={`inline-flex items-center justify-center w-5 h-5 rounded text-[11px] font-mono shrink-0 ${
                        isSelected ? "bg-white/20 text-white" : "bg-[#F4F6FA] text-[#113682] border border-border"
                      }`}
                    >
                      {idx + 1}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{cand.label || cand.id}</div>
                    <div className={`text-xs font-mono truncate ${isSelected ? "text-white/80" : "text-muted-foreground"}`}>
                      {cand.id}
                      {cand.dataset ? ` | ${cand.dataset}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {cand.score != null && Number.isFinite(cand.score) && (
                    <span
                      className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                        isSelected ? "bg-white/20 text-white" : "bg-[#F4F6FA] text-[#0B152D]"
                      }`}
                    >
                      {(cand.score * 100).toFixed(0)}%
                    </span>
                  )}
                  {isSelected && <Check className="w-4 h-4" />}
                </div>
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        {(["none_match", "mixture", "unmappable", "unsure"] as const).map((disp) => {
          const isSelected = value?.disposition === disp;
          const isReject = disp !== "unsure";
          const shortcut = getShortcutKeyForCandidateDisposition(disp);
          return (
            <Button
              key={disp}
              type="button"
              variant={isSelected ? "default" : "outline"}
              size="sm"
              aria-pressed={isSelected}
              className={`gap-1.5 ${
                isSelected
                  ? isReject
                    ? "bg-[#E21C52] hover:bg-[#c81848] text-white border-[#E21C52]"
                    : "bg-[#113682] hover:bg-[#0d2b69] text-white border-[#113682]"
                  : "border-border text-[#0B152D] hover:bg-[#F4F6FA]"
              }`}
              onClick={() => onSelect?.({ selectedId: null, disposition: disp })}
              disabled={isSubmitting || !onSelect}
              data-testid={`button-disposition-${disp}`}
            >
              {showKeyboardHints && shortcut && <KeyHint label={shortcut} />}
              <span>{formatDispositionLabel(disp)}</span>
              {showReasonTagOnReject && isReject && <ReasonTag selected={isSelected} />}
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
  showKeyboardHints,
  showReasonTagOnReject,
}: {
  exactOnly: boolean;
  value?: SssomVoteValue | null;
  onSelect?: (value: SssomVoteValue) => void;
  isSubmitting?: boolean;
  showKeyboardHints?: boolean;
  showReasonTagOnReject?: boolean;
}) {
  const options: readonly SssomVoteValue[] = exactOnly
    ? ["exactMatch", "no_match", "unsure"]
    : SSSOM_VOTE_VALUES;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2" data-testid="controls-sssom-relation">
      {options.map((rel, idx) => {
        const isSelected = value === rel;
        const isReject = rel === "no_match";
        return (
          <Button
            key={rel}
            type="button"
            variant={isSelected ? "default" : "outline"}
            aria-pressed={isSelected}
            className={`h-10 px-3.5 gap-1.5 ${
              isSelected
                ? isReject
                  ? "bg-[#E21C52] hover:bg-[#c81848] text-white border-[#E21C52]"
                  : "bg-[#113682] hover:bg-[#0d2b69] text-white border-[#113682]"
                : "border-border text-[#0B152D] hover:border-[#113682]/40"
            }`}
            onClick={() => onSelect?.(rel)}
            disabled={isSubmitting || !onSelect}
            data-testid={`button-sssom-${rel}`}
          >
            {showKeyboardHints && idx < 9 && <KeyHint label={String(idx + 1)} />}
            <span>{formatSssomLabel(rel)}</span>
            {showReasonTagOnReject && isReject && <ReasonTag selected={isSelected} />}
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
  showKeyboardHints,
  showReasonTagOnReject,
}: {
  certificate?: Record<string, unknown> | null;
  value?: CertificateVotePayload | null;
  onSelect?: (payload: CertificateVotePayload) => void;
  isSubmitting?: boolean;
  hideCertificateCard?: boolean;
  showKeyboardHints?: boolean;
  showReasonTagOnReject?: boolean;
}) {
  const entries = formatCertificateEntries(certificate);
  const showSuggestedInput =
    value?.verdict === "wrong_node" || Boolean(value?.suggestedId);

  return (
    <div className="space-y-3" data-testid="controls-certificate-review">
      {!hideCertificateCard && (
        <div
          className="rounded-md border border-border bg-[#FAFBFD] p-3 text-xs space-y-2"
          data-testid="card-resolution-certificate"
        >
          <div className="flex items-center gap-1.5 font-semibold text-[#113682] uppercase tracking-wide">
            <FileCheck2 className="w-3.5 h-3.5" />
            Resolution Certificate Evidence
          </div>
          {entries.length > 0 ? (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
              {entries.map((entry) => (
                <div key={entry.key} className="flex flex-col">
                  <dt className="text-muted-foreground font-medium">{entry.label}</dt>
                  <dd className="text-[#0B152D] font-mono break-words">
                    {formatHumanToken(entry.value)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">
              Certificate evidence will appear once AI evidence is unlocked.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2">
        {CERTIFICATE_VERDICT_VALUES.map((verdict, idx) => {
          const isSelected = value?.verdict === verdict;
          const isReject = verdict === "wrong_node" || verdict === "missing_evidence";
          const preservedSuggestedId =
            value?.suggestedId && (verdict === "wrong_node" || verdict === value.verdict)
              ? value.suggestedId
              : undefined;
          return (
            <Button
              key={verdict}
              type="button"
              variant={isSelected ? "default" : "outline"}
              aria-pressed={isSelected}
              className={`h-10 px-3.5 gap-1.5 ${
                isSelected
                  ? isReject
                    ? "bg-[#E21C52] hover:bg-[#c81848] text-white border-[#E21C52]"
                    : verdict === "confirmed" || verdict === "correct_refusal"
                      ? "bg-[#005B33] hover:bg-[#004a29] text-white border-[#005B33]"
                      : "bg-[#113682] hover:bg-[#0d2b69] text-white border-[#113682]"
                  : "border-border text-[#0B152D] hover:border-[#113682]/40"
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
              {showKeyboardHints && idx < 9 && <KeyHint label={String(idx + 1)} />}
              <span>{formatCertificateVerdictLabel(verdict)}</span>
              {showReasonTagOnReject && isReject && <ReasonTag selected={isSelected} />}
            </Button>
          );
        })}
      </div>

      {showSuggestedInput && onSelect && (
        <div className="max-w-md mx-auto space-y-1 pt-1">
          <Label htmlFor="cert-suggested-id" className="text-xs text-muted-foreground">
            Suggested replacement identifier (optional)
          </Label>
          <Input
            id="cert-suggested-id"
            value={value?.suggestedId ?? ""}
            onChange={(e) => {
              const val = e.target.value;
              onSelect({
                verdict: value?.verdict ?? "wrong_node",
                suggestedId: val.length > 0 ? val : null,
              });
            }}
            placeholder="e.g., CHEBI:17761"
            maxLength={128}
            className="font-mono text-xs h-9"
            data-testid="input-certificate-suggested-id"
          />
        </div>
      )}
    </div>
  );
}

export function ScoringControls({
  scoring,
  isSubmitting,
  hideEmbeddedSubmit,
  hideCertificateCard,
  showKeyboardHints,
  showReasonTagOnReject,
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
          showKeyboardHints={showKeyboardHints}
          showReasonTagOnReject={showReasonTagOnReject}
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
          partitionValue={handlers.partitionValue}
          onPartitionChange={handlers.onPartitionChange}
          onSubmit={handlers.onPartitionSelect}
          isSubmitting={isSubmitting}
          hideEmbeddedSubmit={hideEmbeddedSubmit}
        />
      );
    case "exclusion":
      return (
        <ExclusionControls
          memberCount={handlers.exclusionMemberCount ?? 0}
          excludedCount={handlers.exclusionExcludedCount ?? 0}
          onSubmit={handlers.onExclusionSubmit ?? (() => {})}
          isSubmitting={isSubmitting}
          hideEmbeddedSubmit={hideEmbeddedSubmit}
        />
      );
    case "candidate_selection":
      return (
        <CandidateSelectionControls
          candidates={handlers.candidates ?? []}
          value={handlers.candidateValue}
          onSelect={handlers.onCandidateSelect}
          isSubmitting={isSubmitting}
          showKeyboardHints={showKeyboardHints}
          showReasonTagOnReject={showReasonTagOnReject}
        />
      );
    case "sssom_relation":
      return (
        <SssomRelationControls
          exactOnly={scoring.sssom.exactOnly}
          value={handlers.sssomValue}
          onSelect={handlers.onSssomSelect}
          isSubmitting={isSubmitting}
          showKeyboardHints={showKeyboardHints}
          showReasonTagOnReject={showReasonTagOnReject}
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
          showKeyboardHints={showKeyboardHints}
          showReasonTagOnReject={showReasonTagOnReject}
        />
      );
    default: {
      const _exhaustive: never = scoring;
      return _exhaustive;
    }
  }
}
