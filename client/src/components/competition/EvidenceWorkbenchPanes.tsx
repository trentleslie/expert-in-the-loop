import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Bot,
  ExternalLink as ExternalLinkIcon,
  FileCheck2,
  Layers,
  Lock,
  ShieldAlert,
  Sparkles,
  Unlink2,
} from "lucide-react";
import type { AiVisibility, CampaignConfig } from "@shared/campaignConfig";
import type { CandidateOption, Pair } from "@shared/schema";
import type { PairMember } from "@shared/members";
import {
  formatCertificateEntries,
  formatMetadataEntries,
  humanizeIdentifier,
} from "@/lib/competitionHelpers";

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
    return <span className="font-mono text-xs">{id}</span>;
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

export function EntityEvidencePane({
  type,
  text,
  dataset,
  id,
  metadata,
  display,
  badgeLabel,
  itemShape,
}: {
  type: "source" | "target";
  text: string | null;
  dataset: string | null;
  id: string | null;
  metadata?: unknown;
  display: CampaignConfig["display"];
  badgeLabel?: string;
  itemShape?: string;
}) {
  const isUnmappedTarget = type === "target" && (!id || !text);
  const metaEntries = display.showMetadataPanel ? formatMetadataEntries(metadata, 6) : [];

  return (
    <Card
      className="border-card-border flex flex-col min-h-0 overflow-hidden bg-white"
      data-testid={`card-entity-${type}`}
    >
      <CardHeader className="px-3.5 py-2.5 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Badge
              variant="outline"
              className={`text-[11px] font-semibold uppercase tracking-wide ${
                type === "source"
                  ? "border-[#113682]/30 bg-[#113682]/5 text-[#113682]"
                  : isUnmappedTarget
                    ? "border-amber-500/40 bg-amber-50 text-amber-800"
                    : "border-[#3AC2CB]/50 bg-[#3AC2CB]/10 text-[#0B152D]"
              }`}
              data-testid={`badge-entity-type-${type}`}
            >
              {badgeLabel ?? (isUnmappedTarget ? "Unmapped Target" : type)}
            </Badge>
            <span
              className="text-xs font-medium text-muted-foreground truncate"
              data-testid={`text-dataset-${type}`}
            >
              {dataset || (isUnmappedTarget ? "No target dataset" : "Unspecified")}
            </span>
          </div>
          {id && (
            <div className="shrink-0 text-muted-foreground" data-testid={`text-entity-id-${type}`}>
              <ExternalEntityLink
                id={id}
                showExternalLinks={display.showExternalLinks && type === "target"}
                linkTemplate={display.linkTemplate}
              />
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-3.5 flex-1 min-h-0 overflow-y-auto space-y-2.5">
        {isUnmappedTarget ? (
          <div
            className="h-full flex flex-col items-center justify-center text-center py-4 px-3 rounded-md border border-dashed border-border bg-[#FAFBFD]"
            data-testid="panel-unmapped-target"
          >
            <Unlink2 className="w-5 h-5 text-muted-foreground mb-1.5" />
            <p className="text-sm font-medium text-foreground">
              One-sided item (no mapped target)
            </p>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs">
              This {itemShape ? humanizeIdentifier(itemShape).toLowerCase() : "source"} record has
              no proposed target mapping. Evaluate the source evidence, candidates, or certificate directly.
            </p>
          </div>
        ) : (
          <>
            <div
              className="text-sm sm:text-base font-medium text-[#0B152D] leading-snug break-words"
              data-testid={`text-entity-${type}`}
            >
              {(text ?? "")
                .split("\u2028")
                .filter(Boolean)
                .map((line, i) => (
                  <span key={i} className="block">
                    {line}
                  </span>
                ))}
            </div>
            {metaEntries.length > 0 && (
              <div className="pt-2 border-t border-border/60">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  {metaEntries.map((entry) => (
                    <div key={entry.key} className="min-w-0">
                      <dt className="text-[11px] text-muted-foreground truncate">{entry.label}</dt>
                      <dd className="text-foreground font-medium break-words">
                        {entry.isUrl ? (
                          <a
                            href={entry.value}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#113682] underline underline-offset-2 break-all"
                            data-testid={`link-metadata-${entry.key}`}
                          >
                            {entry.value}
                          </a>
                        ) : (
                          entry.value
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ExclusionMembersPane({
  members,
  flagged,
  onToggle,
  disabled,
}: {
  members: PairMember[];
  flagged: Record<string, boolean>;
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <Card
      className="border-card-border flex flex-col min-h-0 overflow-hidden bg-white"
      data-testid="card-exclusion-members"
    >
      <CardHeader className="px-3.5 py-2.5 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant="outline"
            className="text-[11px] font-semibold uppercase tracking-wide border-[#113682]/30 bg-[#113682]/5 text-[#113682]"
            data-testid="badge-exclusion-members"
          >
            Cohort Variables ({members.length})
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            Check any that do not belong
          </span>
        </div>
      </CardHeader>
      <CardContent className="p-3 flex-1 min-h-0 overflow-y-auto space-y-1.5">
        {members.length === 0 ? (
          <p className="text-xs text-muted-foreground" data-testid="exclusion-no-members">
            No member variables attached to this item.
          </p>
        ) : (
          members.map((m) => {
            const isFlagged = !!flagged[m.id];
            return (
              <label
                key={m.id}
                className={`flex items-start gap-2.5 rounded-md border px-2.5 py-2 cursor-pointer transition-colors ${
                  isFlagged
                    ? "border-[#E21C52]/60 bg-[#E21C52]/5"
                    : "border-border hover:bg-muted/30"
                }`}
                data-testid={`exclusion-member-${m.id}`}
              >
                <Checkbox
                  checked={isFlagged}
                  onCheckedChange={() => onToggle(m.id)}
                  disabled={disabled}
                  className="mt-0.5 shrink-0"
                  data-testid={`exclusion-checkbox-${m.id}`}
                />
                <span
                  className={`text-xs leading-snug ${
                    isFlagged ? "line-through text-[#E21C52]" : "text-foreground"
                  }`}
                >
                  {m.text}
                </span>
              </label>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

export function CertificateAndAiPane({
  pair,
  aiVisibility,
  needsReveal,
}: {
  pair: Pair;
  aiVisibility: AiVisibility;
  needsReveal: boolean;
}) {
  const certEntries = formatCertificateEntries(pair.resolutionCertificate);
  const hasAiData =
    Boolean(pair.llmReasoning) ||
    pair.llmConfidence != null ||
    Boolean(pair.llmModel) ||
    certEntries.length > 0;

  return (
    <Card
      className="border-card-border flex flex-col min-h-0 overflow-hidden bg-white"
      data-testid="card-evidence-certificate"
    >
      <CardHeader className="px-3.5 py-2 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-xs font-semibold uppercase tracking-wide text-foreground flex items-center gap-1.5">
            {needsReveal ? (
              <Lock className="w-3.5 h-3.5 text-amber-600" />
            ) : (
              <FileCheck2 className="w-3.5 h-3.5 text-[#113682]" />
            )}
            Resolution Certificate &amp; AI Evidence
          </CardTitle>
          {needsReveal ? (
            <Badge
              variant="outline"
              className="text-[10px] border-amber-500/40 bg-amber-50 text-amber-800"
              data-testid="badge-ai-locked"
            >
              Locked (Stage 1)
            </Badge>
          ) : aiVisibility === "blind_ai" ? (
            <Badge variant="outline" className="text-[10px]" data-testid="badge-ai-blinded">
              Blinded
            </Badge>
          ) : pair.llmConfidence != null ? (
            <Badge
              variant="outline"
              className="text-[10px] font-mono tabular-nums border-[#113682]/30 text-[#113682]"
            >
              AI {(pair.llmConfidence * 100).toFixed(0)}%
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="p-3 flex-1 min-h-0 overflow-y-auto space-y-2.5 text-xs">
        {needsReveal ? (
          <div
            className="h-full flex flex-col items-center justify-center text-center py-4 px-3 rounded-md border border-amber-500/30 bg-amber-50/50"
            data-testid="panel-ai-locked-gate"
          >
            <Lock className="w-5 h-5 text-amber-700 mb-1.5" />
            <p className="font-semibold text-amber-950">
              AI Evidence Locked Until Stage 1 Commitment
            </p>
            <p className="text-amber-900/80 mt-1 max-w-xs leading-snug">
              Record your independent judgment in the right panel to unlock AI reasoning,
              confidence, ResolutionCertificate details, and candidate scores.
            </p>
          </div>
        ) : aiVisibility === "blind_ai" ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-4 px-3 rounded-md border border-border bg-muted/30">
            <ShieldAlert className="w-5 h-5 text-muted-foreground mb-1.5" />
            <p className="font-medium text-foreground">AI Evidence Blinded</p>
            <p className="text-muted-foreground mt-1">
              This campaign hides model predictions and certificates to preserve independent rating.
            </p>
          </div>
        ) : !hasAiData ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-4 text-muted-foreground">
            <Bot className="w-4 h-4 mb-1 opacity-60" />
            <p>No ResolutionCertificate or AI reasoning recorded for this item.</p>
          </div>
        ) : (
          <>
            {certEntries.length > 0 && (
              <div
                className="rounded-md border border-border/80 bg-[#FAFBFD] p-2.5 space-y-1.5"
                data-testid="card-resolution-certificate"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#113682] flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    Resolution Certificate
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {humanizeIdentifier(pair.resolutionLayer || "unspecified")}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {certEntries.map((entry) => (
                    <div key={entry.key} className="min-w-0">
                      <dt className="text-[10px] text-muted-foreground truncate">{entry.label}</dt>
                      <dd className="text-xs text-foreground font-medium break-words">
                        {entry.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {(pair.llmConfidence != null || pair.llmModel || pair.llmReasoning) && (
              <div className="space-y-1.5" data-testid="panel-ai-reasoning">
                {pair.llmConfidence != null && (
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Confidence:</span>
                    <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#113682]"
                        style={{ width: `${Math.min(100, Math.max(0, pair.llmConfidence * 100))}%` }}
                      />
                    </div>
                    <span className="font-mono font-medium tabular-nums">
                      {(pair.llmConfidence * 100).toFixed(0)}%
                    </span>
                    {pair.llmModel && (
                      <span className="text-muted-foreground truncate">({pair.llmModel})</span>
                    )}
                  </div>
                )}
                {pair.llmReasoning && (
                  <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap bg-muted/40 rounded-md p-2 border border-border/50">
                    {pair.llmReasoning}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function CandidatesOrMembersPane({
  pair,
  members,
  needsReveal,
  selectedCandidateId,
  onSelectCandidate,
  isCandidateMode,
}: {
  pair: Pair;
  members: PairMember[];
  needsReveal: boolean;
  selectedCandidateId?: string | null;
  onSelectCandidate?: (cand: CandidateOption) => void;
  isCandidateMode: boolean;
}) {
  const candidates = pair.candidates ?? [];

  if (candidates.length > 0) {
    return (
      <Card
        className="border-card-border flex flex-col min-h-0 overflow-hidden bg-white"
        data-testid="card-candidates-table"
      >
        <CardHeader className="px-3.5 py-2 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-foreground flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#113682]" />
              Candidate Options ({candidates.length})
            </CardTitle>
            {needsReveal && (
              <span className="text-[10px] text-amber-700 font-medium">
                Scores hidden in Stage 1
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0 flex-1 min-h-0 overflow-y-auto">
          <Table className="table-fixed w-full">
            <TableHeader>
              <TableRow className="bg-[#FAFBFD]">
                <TableHead className="h-7 px-2 text-[11px] w-7">#</TableHead>
                <TableHead className="h-7 px-2 text-[11px]">Candidate</TableHead>
                <TableHead className="h-7 px-2 text-[11px] w-28">ID</TableHead>
                <TableHead className="h-7 px-2 text-[11px] w-14 text-right">Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {candidates.map((cand, idx) => {
                const isChosen = selectedCandidateId === cand.id;
                return (
                  <TableRow
                    key={cand.id}
                    className={`${
                      isCandidateMode && onSelectCandidate ? "cursor-pointer hover:bg-[#113682]/5" : ""
                    } ${isChosen ? "bg-[#113682]/10" : ""}`}
                    onClick={() => isCandidateMode && onSelectCandidate?.(cand)}
                    data-testid={`row-candidate-${cand.id}`}
                  >
                    <TableCell className="py-1.5 px-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {idx + 1}
                    </TableCell>
                    <TableCell className="py-1.5 px-2 text-xs font-medium text-foreground">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="truncate">{cand.label || cand.id}</span>
                        {!needsReveal && cand.isChosen && (
                          <Badge
                            variant="outline"
                            className="text-[9px] px-1 py-0 shrink-0 border-[#005B33]/40 text-[#005B33]"
                          >
                            AI top
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="py-1.5 px-2 font-mono text-[10px] text-muted-foreground truncate">
                      {cand.id}
                    </TableCell>
                    <TableCell className="py-1.5 px-2 font-mono text-[11px] text-right tabular-nums">
                      {needsReveal
                        ? "Hidden"
                        : cand.score != null
                          ? cand.score.toFixed(2)
                          : "-"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    );
  }

  if (members.length > 0) {
    return (
      <Card
        className="border-card-border flex flex-col min-h-0 overflow-hidden bg-white"
        data-testid="card-cohort-members"
      >
        <CardHeader className="px-3.5 py-2 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
          <CardTitle className="text-xs font-semibold uppercase tracking-wide text-foreground flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#113682]" />
            Group Members ({members.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-2.5 flex-1 min-h-0 overflow-y-auto space-y-1.5">
          {members.map((m) => (
            <div
              key={m.id}
              className="rounded border border-border/70 bg-[#FAFBFD] px-2.5 py-1.5 text-xs flex items-center justify-between gap-2"
            >
              <span className="text-foreground font-medium truncate">{m.text}</span>
              <span className="font-mono text-[10px] text-muted-foreground shrink-0">{m.id}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card
      className="border-card-border flex flex-col min-h-0 overflow-hidden bg-white"
      data-testid="card-item-provenance"
    >
      <CardHeader className="px-3.5 py-2 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
        <CardTitle className="text-xs font-semibold uppercase tracking-wide text-foreground flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[#113682]" />
          Item Provenance
        </CardTitle>
      </CardHeader>
      <CardContent className="p-3 flex-1 min-h-0 overflow-y-auto">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <dt className="text-[11px] text-muted-foreground">Item Shape</dt>
            <dd className="font-medium text-foreground">
              {humanizeIdentifier(pair.itemShape || "pair")}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Resolution Layer</dt>
            <dd className="font-medium text-foreground">
              {humanizeIdentifier(pair.resolutionLayer || "unspecified")}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Pair Type</dt>
            <dd className="font-medium text-foreground">{humanizeIdentifier(pair.pairType)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Evidence Tier</dt>
            <dd className="font-medium text-foreground">
              {humanizeIdentifier(pair.evidenceStatus || "unreviewed")}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
