import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  AlertTriangle,
  Bot,
  Lock,
  ShieldCheck,
  Tag,
} from "lucide-react";
import type { Pair } from "@shared/schema";
import type { ResolvedCampaignConfig } from "@shared/campaignConfig";
import { formatStructuredEntries } from "@/lib/competitionCedar";

export function EvidenceReasonDrawer({
  open,
  onOpenChange,
  config,
  activePair,
  needsReveal,
  aiRevealed,
  selectedReasonCodes,
  onToggleReasonCode,
  reasonAlertMessage,
  expertSelectedCode,
  onExpertSelectedCodeChange,
  reviewerNotes,
  onReviewerNotesChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ResolvedCampaignConfig;
  activePair: Pair | null;
  needsReveal: boolean;
  aiRevealed: boolean;
  selectedReasonCodes: string[];
  onToggleReasonCode: (code: string) => void;
  reasonAlertMessage: string | null;
  expertSelectedCode: string | null;
  onExpertSelectedCodeChange: (val: string | null) => void;
  reviewerNotes: string;
  onReviewerNotesChange: (val: string) => void;
}) {
  const { reasonTaxonomy, display, blinding } = config;
  const certEntries = formatStructuredEntries(
    activePair?.resolutionCertificate ?? null,
    { maxEntries: 16 },
  );
  const isBlinded =
    blinding.aiVisibility === "blind_ai" ||
    (blinding.aiVisibility === "human_first_reveal" && !aiRevealed);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md overflow-y-auto space-y-5"
        data-testid="cedar-evidence-drawer"
      >
        <SheetHeader>
          <SheetTitle className="text-base font-semibold">
            Evidence, Reasons & Notes
          </SheetTitle>
          <SheetDescription className="text-xs">
            Attach structured override reasons, reviewer notes, and inspect unlocked AI or certificate metadata.
          </SheetDescription>
        </SheetHeader>

        {/* Reason Codes */}
        {reasonTaxonomy.enabled && reasonTaxonomy.codes.length > 0 && !activePair?.isWarmup && (
          <div className="space-y-2.5" data-testid="drawer-reason-taxonomy">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground inline-flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-primary" />
                Override / Rejection Reasons
              </span>
              {reasonTaxonomy.requireReasonOnReject && !needsReveal && (
                <Badge variant="outline" className="text-[10px] border-destructive/40 text-destructive">
                  Required on reject
                </Badge>
              )}
            </div>

            {reasonAlertMessage && (
              <div
                className="rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive flex items-start gap-2"
                role="alert"
                data-testid="alert-reason-required"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{reasonAlertMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {reasonTaxonomy.codes.map((rc) => {
                const isSelected = selectedReasonCodes.includes(rc.code);
                return (
                  <Button
                    key={rc.code}
                    type="button"
                    size="sm"
                    variant={isSelected ? "default" : "outline"}
                    className="h-auto py-1.5 px-2.5 text-xs text-left whitespace-normal"
                    onClick={() => onToggleReasonCode(rc.code)}
                    data-testid={`drawer-reason-${rc.code}`}
                  >
                    {rc.label}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {/* Suggested Alternative Match */}
        {display.showAlternatives && (
          <div className="space-y-1.5">
            <label htmlFor="drawer-expert-code" className="text-sm font-medium text-foreground">
              Suggest Alternative Identifier (Optional)
            </label>
            <Input
              id="drawer-expert-code"
              value={expertSelectedCode ?? ""}
              onChange={(e) =>
                onExpertSelectedCodeChange(e.target.value.trim() === "" ? null : e.target.value)
              }
              placeholder="e.g., CHEBI:17761 or LOINC code"
              maxLength={128}
              data-testid="drawer-input-expert-code"
            />
          </div>
        )}

        {/* Reviewer Notes */}
        <div className="space-y-1.5">
          <label htmlFor="drawer-reviewer-notes" className="text-sm font-medium text-foreground">
            Reviewer Notes (Optional)
          </label>
          <Textarea
            id="drawer-reviewer-notes"
            placeholder="Record rationale or edge-case context..."
            value={reviewerNotes}
            onChange={(e) => onReviewerNotesChange(e.target.value)}
            rows={3}
            maxLength={500}
            className="resize-none"
            data-testid="drawer-input-notes"
          />
          <p className="text-[11px] text-muted-foreground text-right tabular-nums">
            {reviewerNotes.length}/500
          </p>
        </div>

        <Separator />

        {/* AI Reasoning & Certificate Metadata */}
        <div className="space-y-3" data-testid="drawer-ai-metadata">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground inline-flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-primary" />
              AI & Certificate Metadata
            </span>
            <Badge variant={isBlinded ? "secondary" : "outline"} className="text-[10px]">
              {isBlinded ? "Locked" : "Unlocked"}
            </Badge>
          </div>

          {isBlinded ? (
            <div className="rounded-lg border border-border bg-muted/40 p-4 text-xs text-muted-foreground space-y-1.5">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <Lock className="w-3.5 h-3.5 text-primary" />
                <span>
                  {blinding.aiVisibility === "blind_ai"
                    ? "Blind AI mode active"
                    : "Stage 1 independent judgment required"}
                </span>
              </div>
              <p>
                {blinding.aiVisibility === "blind_ai"
                  ? "AI reasoning, confidence scores, and certificates are hidden for this campaign."
                  : "Commit your Stage 1 independent verdict on the main card to unlock AI reasoning, confidence, and certificate details."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {activePair?.llmConfidence != null && Number.isFinite(activePair.llmConfidence) && (
                <div className="rounded-md border border-border p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">AI Confidence</span>
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {(activePair.llmConfidence * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, activePair.llmConfidence * 100))}%` }}
                    />
                  </div>
                  {activePair.llmModel && (
                    <p className="text-[11px] font-mono text-muted-foreground">
                      Model: {activePair.llmModel}
                    </p>
                  )}
                </div>
              )}

              {activePair?.llmReasoning && (
                <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    AI Reasoning
                  </p>
                  <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                    {activePair.llmReasoning}
                  </p>
                </div>
              )}

              {certEntries.length > 0 && (
                <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                    Resolution Certificate
                  </p>
                  <dl className="space-y-1 text-xs">
                    {certEntries.map((entry) => (
                      <div key={entry.key} className="flex items-baseline justify-between gap-2">
                        <dt className="text-muted-foreground shrink-0">{entry.label}</dt>
                        <dd className="font-mono text-[11px] text-foreground text-right break-words min-w-0">
                          {entry.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {!activePair?.llmReasoning &&
                activePair?.llmConfidence == null &&
                certEntries.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No AI reasoning or certificate metadata attached to this item.
                  </p>
                )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
