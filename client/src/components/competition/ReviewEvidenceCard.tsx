import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  formatCertificateEntries,
  formatHumanToken,
  formatMetadataValue,
  humanizeKey,
} from "@/lib/competitionHelpers";
import type { CampaignConfig } from "@shared/campaignConfig";
import type { PairMember } from "@shared/members";
import type { Pair } from "@shared/schema";
import {
  Bot,
  ExternalLink as ExternalLinkIcon,
  FileCheck2,
  Lock,
  Sparkles,
  Unlink,
} from "lucide-react";

function ExternalEntityLink({
  id,
  showExternalLinks,
  linkTemplate,
}: {
  id: string;
  showExternalLinks: boolean;
  linkTemplate?: string;
}) {
  const isSentinel = !id || id === "NO_MATCH" || id.startsWith("NO_");
  const hasUsableTemplate = !!linkTemplate && linkTemplate.includes("{targetId}");

  if (!showExternalLinks || isSentinel || !hasUsableTemplate) {
    return <span className="font-mono text-xs text-muted-foreground">{id}</span>;
  }

  const href = linkTemplate!.replace("{targetId}", encodeURIComponent(id));
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-mono text-xs text-[#113682] hover:underline"
      data-testid={`link-external-${id}`}
    >
      {id}
      <ExternalLinkIcon className="w-3 h-3" />
    </a>
  );
}

function CleanMetadataChips({
  metadata,
  show,
}: {
  metadata: unknown;
  show: boolean;
}) {
  if (!show || !metadata || typeof metadata !== "object") return null;
  const entries = Object.entries(metadata as Record<string, unknown>)
    .filter(([key, val]) => key !== "members" && val !== null && val !== undefined && val !== "")
    .map(([key, val]) => ({
      key,
      label: humanizeKey(key),
      value: formatMetadataValue(val),
    }))
    .filter((item) => item.value.length > 0)
    .slice(0, 5);

  if (entries.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5 pt-2">
      {entries.map((entry) => {
        const isUrl = (() => {
          try {
            const u = new URL(entry.value);
            return (u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "";
          } catch {
            return false;
          }
        })();
        return (
          <Badge
            key={entry.key}
            variant="secondary"
            className="text-xs font-normal bg-[#F4F6FA] text-[#0B152D] border border-border max-w-full break-words whitespace-normal"
          >
            <span className="text-muted-foreground mr-1">{entry.label}:</span>
            {isUrl ? (
              <a
                href={entry.value}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#113682] underline underline-offset-2 break-all"
              >
                {entry.value}
              </a>
            ) : (
              formatHumanToken(entry.value)
            )}
          </Badge>
        );
      })}
    </div>
  );
}

function EntityPanel({
  role,
  badgeLabel,
  dataset,
  text,
  id,
  metadata,
  display,
}: {
  role: "source" | "target";
  badgeLabel: string;
  dataset: string;
  text: string;
  id: string;
  metadata?: unknown;
  display: CampaignConfig["display"];
}) {
  return (
    <div
      className="rounded-lg border border-border bg-[#FAFBFD] p-4 flex flex-col justify-between gap-3"
      data-testid={`card-entity-${role}`}
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Badge
              variant="outline"
              className={`text-[11px] font-semibold uppercase tracking-wide ${
                role === "source"
                  ? "border-[#113682]/30 text-[#113682] bg-white"
                  : "border-[#3AC2CB]/50 text-[#0B152D] bg-white"
              }`}
              data-testid={`badge-entity-type-${role}`}
            >
              {badgeLabel}
            </Badge>
            <span
              className="text-xs text-muted-foreground truncate"
              data-testid={`text-dataset-${role}`}
            >
              {dataset}
            </span>
          </div>
          <ExternalEntityLink
            id={id}
            showExternalLinks={display.showExternalLinks && role === "target"}
            linkTemplate={display.linkTemplate}
          />
        </div>
        <p
          className="text-base sm:text-lg font-medium text-[#0B152D] leading-snug break-words"
          data-testid={`text-entity-${role}`}
        >
          {text.split("\u2028").filter(Boolean).map((line, i) => (
            <span key={i} className="block">
              {line}
            </span>
          ))}
        </p>
      </div>
      <CleanMetadataChips metadata={metadata} show={display.showMetadataPanel} />
    </div>
  );
}

export function ReviewEvidenceCard({
  pair,
  scoringMode,
  display,
  exclusionMembers,
  exclusionFlagged,
  onToggleExclusion,
  disabled,
}: {
  pair: Pair;
  scoringMode: CampaignConfig["scoring"]["mode"];
  display: CampaignConfig["display"];
  exclusionMembers: PairMember[];
  exclusionFlagged: Record<string, boolean>;
  onToggleExclusion: (id: string) => void;
  disabled?: boolean;
}) {
  const hasTarget = Boolean(pair.targetId || pair.targetText);

  if (scoringMode === "exclusion") {
    return (
      <div className="space-y-4">
        <div
          className="rounded-lg border border-border bg-[#FAFBFD] p-4 space-y-3"
          data-testid="card-exclusion-members"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Badge
              variant="outline"
              className="text-[11px] font-semibold uppercase tracking-wide border-[#113682]/30 text-[#113682] bg-white"
              data-testid="badge-exclusion-members"
            >
              Concept Members ({exclusionMembers.length})
            </Badge>
            <span className="text-xs text-muted-foreground">
              Check any member that does not belong to this concept
            </span>
          </div>
          {exclusionMembers.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="exclusion-no-members">
              No member variables found for this item.
            </p>
          ) : (
            <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
              {exclusionMembers.map((member) => {
                const isFlagged = !!exclusionFlagged[member.id];
                return (
                  <label
                    key={member.id}
                    className={`flex items-start gap-3 rounded-md border p-2.5 cursor-pointer transition-colors ${
                      isFlagged
                        ? "border-[#E21C52] bg-[#E21C52]/5"
                        : "border-border bg-white hover:border-[#113682]/40"
                    }`}
                    data-testid={`exclusion-member-${member.id}`}
                  >
                    <Checkbox
                      checked={isFlagged}
                      onCheckedChange={() => onToggleExclusion(member.id)}
                      disabled={disabled}
                      className="mt-0.5 shrink-0"
                      data-testid={`exclusion-checkbox-${member.id}`}
                    />
                    <span
                      className={`text-sm leading-snug ${
                        isFlagged ? "line-through text-[#E21C52]" : "text-[#0B152D]"
                      }`}
                    >
                      {member.text}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {hasTarget && (
          <EntityPanel
            role="target"
            badgeLabel={
              pair.targetDataset === "proposed_concept"
                ? "Proposed Concept"
                : pair.targetDataset || "Anchor Concept"
            }
            dataset={pair.targetDataset || "Reference"}
            text={pair.targetText || pair.targetId || ""}
            id={pair.targetId || "Reference"}
            metadata={pair.targetMetadata}
            display={display}
          />
        )}
      </div>
    );
  }

  // One-sided unmapped or cohort_group item without target
  if (!hasTarget) {
    const isCohortGroup = pair.itemShape === "cohort_group";
    return (
      <div className="space-y-3" data-testid="card-one-sided-item">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Unlink className="w-3.5 h-3.5 text-[#113682]" />
          <span>
            {isCohortGroup
              ? "Multi-cohort concept group (evaluate coherence across members below)"
              : "One-sided unmapped item (no target identifier assigned)"}
          </span>
        </div>
        <EntityPanel
          role="source"
          badgeLabel={isCohortGroup ? "Concept Group" : "Source Item"}
          dataset={pair.sourceDataset || "Source"}
          text={pair.sourceText}
          id={pair.sourceId}
          metadata={pair.sourceMetadata}
          display={display}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <EntityPanel
        role="source"
        badgeLabel="Source"
        dataset={pair.sourceDataset || "Source"}
        text={pair.sourceText}
        id={pair.sourceId}
        metadata={pair.sourceMetadata}
        display={display}
      />
      <EntityPanel
        role="target"
        badgeLabel="Target"
        dataset={pair.targetDataset || "Target"}
        text={pair.targetText || pair.targetId || ""}
        id={pair.targetId || "Unassigned"}
        metadata={pair.targetMetadata}
        display={display}
      />
    </div>
  );
}

export function InlineAiEvidencePanel({
  pair,
  aiVisibility,
  aiRevealed,
  needsReveal,
  showCertificateHere,
}: {
  pair: Pair;
  aiVisibility: CampaignConfig["blinding"] extends { aiVisibility: infer V } ? V : string;
  aiRevealed: boolean;
  needsReveal: boolean;
  showCertificateHere: boolean;
}) {
  if (aiVisibility === "blind_ai") {
    return null;
  }

  if (needsReveal) {
    return (
      <div
        className="rounded-lg border border-dashed border-[#113682]/30 bg-[#F4F6FA] px-4 py-3 flex items-center gap-3 text-xs text-[#0B152D]"
        data-testid="panel-ai-locked"
      >
        <Lock className="w-4 h-4 text-[#113682] shrink-0" />
        <span>
          AI reasoning, confidence score, and resolution certificate are blinded for Stage 1. Select your independent judgment and click{" "}
          <strong>Lock initial judgment &amp; reveal evidence</strong> to inspect them inline.
        </span>
      </div>
    );
  }

  const certEntries = showCertificateHere
    ? formatCertificateEntries(pair.resolutionCertificate)
    : [];
  const hasAiData =
    pair.llmConfidence !== null ||
    Boolean(pair.llmReasoning) ||
    certEntries.length > 0;

  if (!aiRevealed || !hasAiData) {
    return null;
  }

  const confidencePct =
    pair.llmConfidence !== null && Number.isFinite(pair.llmConfidence)
      ? Math.round(pair.llmConfidence * 100)
      : null;

  return (
    <div
      className="rounded-lg border border-[#3AC2CB]/50 bg-[#FAFBFD] p-4 space-y-3"
      data-testid="panel-ai-evidence-inline"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {aiVisibility === "human_first_reveal" ? (
            <Sparkles className="w-4 h-4 text-[#113682]" />
          ) : (
            <Bot className="w-4 h-4 text-[#113682]" />
          )}
          <span className="text-sm font-semibold text-[#0B152D]">
            {aiVisibility === "human_first_reveal"
              ? "Unlocked AI Evidence (Stage 2)"
              : "AI Evidence"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {confidencePct !== null && (
            <div className="flex items-center gap-2">
              <div className="w-20 h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full ${
                    confidencePct >= 80
                      ? "bg-[#005B33]"
                      : confidencePct >= 60
                        ? "bg-[#113682]"
                        : "bg-[#E21C52]"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, confidencePct))}%` }}
                />
              </div>
              <Badge variant="outline" className="font-mono tabular-nums text-xs bg-white">
                {confidencePct}% confidence
              </Badge>
            </div>
          )}
          {pair.llmModel && (
            <Badge variant="secondary" className="font-mono text-xs bg-[#F4F6FA] text-[#0B152D]">
              {pair.llmModel}
            </Badge>
          )}
        </div>
      </div>

      {pair.llmReasoning && (
        <p className="text-sm text-[#0B152D] leading-relaxed bg-white rounded-md border border-border p-3 whitespace-pre-wrap">
          {pair.llmReasoning}
        </p>
      )}

      {certEntries.length > 0 && (
        <div
          className="rounded-md border border-border bg-white p-3 space-y-2"
          data-testid="card-resolution-certificate"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#113682] uppercase tracking-wide">
            <FileCheck2 className="w-3.5 h-3.5" />
            Resolution Certificate
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {certEntries.map((entry) => (
              <div key={entry.key} className="flex flex-col">
                <dt className="text-muted-foreground font-medium">{entry.label}</dt>
                <dd className="text-[#0B152D] font-mono break-words">
                  {formatHumanToken(entry.value)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
