import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { classifyReviewError } from "@/lib/reviewError";
import { getStoredExpandedPanels, REVIEW_PANELS_STORAGE_KEY } from "@/lib/reviewPanels";
import { getConfirmBeforeSubmit, setConfirmBeforeSubmit } from "@/lib/reviewPreferences";
import { ScoringControls, type BinaryValue } from "@/components/ScoringControls";
import {
  describeAiVisibility,
  describeScoringMode,
  formatCleanValue,
  formatDraftVote,
  formatExpectedReference,
  formatInitialVoteSummary,
  formatResolutionCertificate,
  initialVoteToDraft,
  isClientRejectionVote,
  type DraftVote,
} from "@/lib/competitionHelpers";
import {
  SkipForward,
  ArrowLeft,
  Keyboard,
  Zap,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ExternalLink as ExternalLinkIcon,
  FileText,
  Bot,
  Lock,
  Unlock,
  ShieldCheck,
  Loader2,
  X,
} from "lucide-react";
import type {
  Campaign,
  CandidateVotePayload,
  CertificateVotePayload,
  Pair,
  SssomVoteValue,
} from "@shared/schema";
import type { CampaignConfig, ScoringMode } from "@shared/campaignConfig";
import { DEFAULT_CAMPAIGN_CONFIG, resolveCampaignConfig } from "@shared/campaignConfig";
import { parseMembers } from "@shared/members";
import type { WarmupFeedback } from "@shared/statsTypes";

type NextPairResponse = {
  pair: Pair | null;
  aiRevealed?: boolean;
  initialVote?: Record<string, unknown> | null;
  isWarmup?: boolean;
  warmupRemaining?: number;
  progress: {
    reviewed: number;
    total: number;
  };
  sessionStats: {
    reviewCount: number;
    streak: number;
  };
};

function ExternalEntityLink({
  id,
  showExternalLinks,
  linkTemplate,
  className,
}: {
  id: string;
  showExternalLinks: boolean;
  linkTemplate?: string;
  className?: string;
}) {
  const isSentinel = !id || id === "NO_MATCH" || id.startsWith("NO_") || id === "-";
  const hasUsableTemplate = !!linkTemplate && linkTemplate.includes("{targetId}");

  if (!showExternalLinks || isSentinel || !hasUsableTemplate) {
    return <span className={`font-mono ${className || ""}`}>{id}</span>;
  }

  const href = linkTemplate!.replace("{targetId}", encodeURIComponent(id));
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 text-primary hover:underline font-mono ${className || ""}`}
      data-testid={`link-external-${id}`}
    >
      {id}
      <ExternalLinkIcon className="w-3 h-3" />
    </a>
  );
}

function EntityEvidenceCard({
  type,
  text,
  dataset,
  id,
  metadata,
  display,
  badgeLabel,
  subtitleTag,
}: {
  type: "source" | "target";
  text: string;
  dataset: string;
  id: string;
  metadata?: Record<string, unknown> | null;
  display: CampaignConfig["display"];
  badgeLabel?: string;
  subtitleTag?: string;
}) {
  const displayMetadata = useMemo(() => {
    if (!display.showMetadataPanel || !metadata) return [];
    return Object.entries(metadata)
      .filter(([k, v]) => k !== "members" && v !== null && v !== undefined && v !== "")
      .slice(0, 6);
  }, [display.showMetadataPanel, metadata]);

  return (
    <Card className="border-card-border flex flex-col" data-testid={`card-entity-${type}`}>
      <CardHeader className="pb-2.5 pt-4 px-4 flex-shrink-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Badge
              variant="outline"
              className={`text-[11px] font-semibold uppercase tracking-wide ${
                type === "source"
                  ? "bg-primary/5 text-primary border-primary/20"
                  : "bg-info-bg text-info border-info-border"
              }`}
              data-testid={`badge-entity-type-${type}`}
            >
              {badgeLabel ?? type}
            </Badge>
            <span className="text-xs font-medium text-muted-foreground truncate" data-testid={`text-dataset-${type}`}>
              {dataset}
            </span>
          </div>
          {subtitleTag && (
            <Badge variant="secondary" className="text-[11px]">
              {subtitleTag}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4 flex-1 flex flex-col gap-3">
        <p
          className="text-base font-medium text-foreground leading-relaxed break-words max-h-[40vh] overflow-y-auto"
          data-testid={`text-entity-${type}`}
        >
          {text
            .split("\u2028")
            .filter(Boolean)
            .map((line, i) => (
              <span key={i} className="block">
                {line}
              </span>
            ))}
        </p>

        <div className="pt-2.5 border-t border-border space-y-2 mt-auto">
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap" data-testid={`text-entity-id-${type}`}>
            <span className="font-medium">ID:</span>
            <ExternalEntityLink
              id={id}
              showExternalLinks={display.showExternalLinks && type === "target"}
              linkTemplate={display.linkTemplate}
              className="text-foreground"
            />
          </p>

          {displayMetadata.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {displayMetadata.map(([key, value]) => {
                const formatted = formatCleanValue(value);
                const isUrl = (() => {
                  try {
                    const u = new URL(formatted);
                    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "";
                  } catch {
                    return false;
                  }
                })();
                return (
                  <Badge
                    key={key}
                    variant="secondary"
                    className="text-xs max-w-full break-words whitespace-normal font-normal"
                  >
                    <span className="font-medium mr-1">{key}:</span>
                    {isUrl ? (
                      <a
                        href={formatted}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline underline-offset-2 hover:opacity-80 break-all"
                        data-testid={`link-metadata-${key}`}
                      >
                        {formatted}
                      </a>
                    ) : (
                      formatted
                    )}
                  </Badge>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function anchorBadgeLabel(dataset: string | null | undefined): string {
  const raw = (dataset ?? "").trim();
  if (!raw) return "Anchor";
  const d = raw.toLowerCase();
  if (d === "proposed_concept") return "Proposed concept";
  if (d.includes("cde")) return "Matched CDE";
  const spaced = raw.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function ExclusionMembersCard({
  members,
  flagged,
  onToggle,
  disabled,
}: {
  members: { id: string; text: string }[];
  flagged: Record<string, boolean>;
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <Card className="border-card-border flex flex-col" data-testid="card-exclusion-members">
      <CardHeader className="pb-2.5 pt-4 px-4">
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant="outline"
            className="text-[11px] font-semibold uppercase tracking-wide bg-primary/5 text-primary border-primary/20"
            data-testid="badge-exclusion-members"
          >
            Variables in this concept ({members.length})
          </Badge>
          <span className="text-xs text-muted-foreground">Check items that do NOT belong</span>
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4 flex-1 flex flex-col min-h-0">
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="exclusion-no-members">
            No member variables to review on this item.
          </p>
        ) : (
          <div className="space-y-2 overflow-y-auto max-h-[44vh] pr-1">
            {members.map((m) => {
              const isFlagged = !!flagged[m.id];
              return (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 rounded-md border p-2.5 cursor-pointer transition-colors ${
                    isFlagged ? "border-destructive bg-destructive/5" : "border-border hover:bg-muted/30"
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
                  <span className={`text-sm leading-snug ${isFlagged ? "line-through text-destructive" : "text-foreground"}`}>
                    {m.text}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function KeyboardShortcutsHint({ scoring }: { scoring: CampaignConfig["scoring"] }) {
  if (scoring.mode === "numeric") {
    const { min, max } = scoring.numeric;
    const keys: number[] = [];
    for (let i = Math.max(min, 1); i <= Math.min(max, 9); i++) keys.push(i);
    return (
      <div className="flex items-center gap-x-3 gap-y-1.5 pt-2 text-xs text-muted-foreground flex-wrap">
        <span className="inline-flex items-center gap-1 font-medium">
          <Keyboard className="w-3.5 h-3.5" />
          Shortcuts:
        </span>
        {keys.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">
              {keys[0]}-{keys[keys.length - 1]}
            </kbd>
            <span>Select score</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Enter</kbd>
          <span>Submit</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Down</kbd>
          <span>Skip</span>
        </span>
      </div>
    );
  }

  if (scoring.mode === "binary") {
    const { labels } = scoring.binary;
    return (
      <div className="flex items-center gap-x-3 gap-y-1.5 pt-2 text-xs text-muted-foreground flex-wrap">
        <span className="inline-flex items-center gap-1 font-medium">
          <Keyboard className="w-3.5 h-3.5" />
          Shortcuts:
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Left</kbd>
          <span>{labels.negative}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">U</kbd>
          <span>{labels.neutral}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Right</kbd>
          <span>{labels.positive}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Enter</kbd>
          <span>Submit</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Down</kbd>
          <span>Skip</span>
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-x-3 gap-y-1.5 pt-2 text-xs text-muted-foreground flex-wrap">
      <span className="inline-flex items-center gap-1 font-medium">
        <Keyboard className="w-3.5 h-3.5" />
        Shortcuts:
      </span>
      <span className="inline-flex items-center gap-1">
        <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Enter</kbd>
        <span>Submit</span>
      </span>
      <span className="inline-flex items-center gap-1">
        <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-[11px] font-mono">Down</kbd>
        <span>Skip</span>
      </span>
    </div>
  );
}

export default function ReviewPage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [sessionStats, setSessionStats] = useState({ reviewCount: 0, streak: 0 });
  const [draftVote, setDraftVote] = useState<DraftVote | null>(null);
  const [expertSelectedCode, setExpertSelectedCode] = useState<string | null>(null);
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [selectedReasonCodes, setSelectedReasonCodes] = useState<string[]>([]);
  const [reasonValidationError, setReasonValidationError] = useState<string | null>(null);
  const [lastWarmupFeedback, setLastWarmupFeedback] = useState<WarmupFeedback | null>(null);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [pendingSkip, setPendingSkip] = useState(false);

  const [revealedOverride, setRevealedOverride] = useState<{
    pairId: string;
    pair: Pair;
    aiRevealed: boolean;
    initialVote: Record<string, unknown> | null;
  } | null>(null);

  const reasonSectionRef = useRef<HTMLDivElement | null>(null);

  const [expandedPanels, setExpandedPanels] = useState<string[]>(() => getStoredExpandedPanels());
  useEffect(() => {
    try {
      localStorage.setItem(REVIEW_PANELS_STORAGE_KEY, JSON.stringify(expandedPanels));
    } catch {
      /* ignore */
    }
  }, [expandedPanels]);

  const panelProps = (panel: string) => ({
    value: expandedPanels.includes(panel) ? [panel] : [],
    onValueChange: (vals: string[]) =>
      setExpandedPanels((prev) => [...prev.filter((v) => v !== panel), ...vals]),
  });

  const [exclusionFlagged, setExclusionFlagged] = useState<Record<string, boolean>>({});
  const toggleExclusion = useCallback((id: string) => {
    setExclusionFlagged((f) => ({ ...f, [id]: !f[id] }));
  }, []);

  const [confirmBeforeSubmit, setConfirmBeforeSubmitState] = useState<boolean>(() =>
    getConfirmBeforeSubmit(),
  );
  const handleToggleConfirm = useCallback((checked: boolean) => {
    setConfirmBeforeSubmitState(checked);
    setConfirmBeforeSubmit(checked);
  }, []);

  const { data: campaign } = useQuery<Campaign>({
    queryKey: [`/api/campaigns/${campaignId}`, "detail", campaignId],
    enabled: !!campaignId,
  });

  const config = resolveCampaignConfig(campaign?.config ?? DEFAULT_CAMPAIGN_CONFIG);
  const { scoring, display, blinding, reasonTaxonomy } = config;

  const {
    data: pairData,
    isLoading: pairLoading,
    refetch: refetchPair,
    isError: pairError,
    error: pairErrorObj,
  } = useQuery<NextPairResponse>({
    queryKey: [`/api/campaigns/${campaignId}/next-pair`, "next-pair", campaignId],
    enabled: !!campaignId,
  });

  const basePair = pairData?.pair ?? null;
  const hasRevealOverride = Boolean(
    basePair && revealedOverride && revealedOverride.pairId === basePair.id,
  );
  const activePair = hasRevealOverride ? revealedOverride!.pair : basePair;
  const aiRevealed = hasRevealOverride
    ? revealedOverride!.aiRevealed
    : (pairData?.aiRevealed ?? blinding.aiVisibility === "always_show");
  const lockedInitialVote = hasRevealOverride
    ? revealedOverride!.initialVote
    : (pairData?.initialVote ?? null);
  const needsReveal = Boolean(
    activePair &&
      !activePair.isWarmup &&
      blinding.aiVisibility === "human_first_reveal" &&
      !aiRevealed,
  );

  const pairSourceMetadata = activePair?.sourceMetadata;
  const partitionMembers = useMemo(() => parseMembers(pairSourceMetadata), [pairSourceMetadata]);
  const exclusionMembers = partitionMembers;
  const exclusionExcludedIds = useMemo(
    () => exclusionMembers.filter((m) => exclusionFlagged[m.id]).map((m) => m.id),
    [exclusionMembers, exclusionFlagged],
  );

  // Sync draftVote for exclusion mode whenever checkboxes change.
  useEffect(() => {
    if (scoring.mode === "exclusion" && activePair) {
      setDraftVote({ mode: "exclusion", value: exclusionExcludedIds });
    }
  }, [scoring.mode, activePair, exclusionExcludedIds]);

  // Reset per-pair interactive state whenever the active item changes, and restore Stage 1 choice in Stage 2.
  useEffect(() => {
    setExclusionFlagged({});
    setSelectedReasonCodes([]);
    setReasonValidationError(null);
    setConfirmDialogOpen(false);
    setExpertSelectedCode(null);
    setReviewerNotes("");
    setRevealedOverride((prev) => (prev && prev.pairId === basePair?.id ? prev : null));

    if (!basePair) {
      setDraftVote(null);
      return;
    }

    const restored =
      pairData?.aiRevealed && pairData?.initialVote
        ? initialVoteToDraft(scoring.mode, pairData.initialVote)
        : null;

    if (restored) {
      setDraftVote(restored);
      if (restored.mode === "exclusion") {
        const flagMap: Record<string, boolean> = {};
        for (const id of restored.value) flagMap[id] = true;
        setExclusionFlagged(flagMap);
      }
    } else if (scoring.mode === "partition" && parseMembers(basePair.sourceMetadata).length > 0) {
      setDraftVote({
        mode: "partition",
        value: [parseMembers(basePair.sourceMetadata).map((m) => m.id)],
      });
    } else if (scoring.mode === "exclusion" && parseMembers(basePair.sourceMetadata).length > 0) {
      setDraftVote({ mode: "exclusion", value: [] });
    } else {
      setDraftVote(null);
    }
  }, [basePair?.id, pairData?.aiRevealed, pairData?.initialVote, scoring.mode]);

  const reasonRequiredNow = Boolean(
    activePair &&
      !activePair.isWarmup &&
      !needsReveal &&
      reasonTaxonomy.enabled &&
      reasonTaxonomy.requireReasonOnReject &&
      isClientRejectionVote(draftVote, config),
  );

  useEffect(() => {
    if (!reasonRequiredNow || selectedReasonCodes.length > 0) {
      setReasonValidationError(null);
    }
  }, [reasonRequiredNow, selectedReasonCodes.length]);

  const revealMutation = useMutation({
    mutationFn: async ({
      pairId,
      initialVote,
    }: {
      pairId: string;
      initialVote: Record<string, unknown>;
    }) => {
      const response = await apiRequest("POST", `/api/pairs/${pairId}/reveal`, {
        initialVote,
      });
      return (await response.json()) as {
        pair: Pair;
        aiRevealed: boolean;
        initialVote: Record<string, unknown>;
      };
    },
    onSuccess: (data, vars) => {
      setRevealedOverride({
        pairId: vars.pairId,
        pair: data.pair,
        aiRevealed: data.aiRevealed,
        initialVote: data.initialVote,
      });
      setConfirmDialogOpen(false);
      // Automatically expand AI reasoning in Stage 2 so reviewer sees newly unlocked evidence immediately.
      setExpandedPanels((prev) => (prev.includes("llm-reasoning") ? prev : [...prev, "llm-reasoning"]));
      toast({
        title: "Initial judgment locked",
        description: "AI evidence is now unlocked. Review it and submit your final decision.",
        duration: 2800,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Reveal failed",
        description: error?.message || "Failed to record Stage 1 judgment. Please try again.",
        variant: "destructive",
      });
    },
  });

  const voteMutation = useMutation({
    mutationFn: async ({
      pairId,
      draft,
      reasonCodes,
      expertCode,
      notes,
      scoringMode,
    }: {
      pairId: string;
      draft: DraftVote;
      reasonCodes?: string[] | null;
      expertCode: string | null;
      notes: string;
      scoringMode: ScoringMode;
    }) => {
      const res = await apiRequest("POST", `/api/pairs/${pairId}/vote`, {
        scoreBinary: draft.mode === "binary" ? draft.value : null,
        scoreNumeric: draft.mode === "numeric" ? draft.value : null,
        scorePartition: draft.mode === "partition" ? { groups: draft.value } : null,
        scoreExclusion: draft.mode === "exclusion" ? { excluded: draft.value } : null,
        scoreCandidate: draft.mode === "candidate_selection" ? draft.value : null,
        scoreSssom: draft.mode === "sssom_relation" ? draft.value : null,
        scoreCertificate: draft.mode === "certificate_review" ? draft.value : null,
        reasonCodes: reasonCodes && reasonCodes.length > 0 ? reasonCodes : null,
        scoringMode,
        expertSelectedCode: expertCode,
        reviewerNotes: notes.trim() || null,
      });
      return res.json().catch(() => null) as Promise<{
        warmupFeedback?: WarmupFeedback | null;
      } | null>;
    },
    onSuccess: (data) => {
      setSessionStats((prev) => ({
        reviewCount: prev.reviewCount + 1,
        streak: prev.streak + 1,
      }));
      setConfirmDialogOpen(false);
      setExpertSelectedCode(null);
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonValidationError(null);
      setRevealedOverride(null);

      if (data?.warmupFeedback) {
        setLastWarmupFeedback(data.warmupFeedback);
        toast({
          title: data.warmupFeedback.isCorrect
            ? "Warmup: matches reference"
            : "Warmup calibration feedback",
          description:
            data.warmupFeedback.explanation ||
            `Expected reference: ${formatExpectedReference(scoring, data.warmupFeedback.expected)}`,
          duration: 4500,
        });
      } else {
        setLastWarmupFeedback(null);
        toast({
          title: "Decision recorded",
          description: "Loading next item...",
          duration: 1500,
        });
      }
      refetchPair();
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (error: Error) => {
      setConfirmDialogOpen(false);
      toast({
        title: "Submission error",
        description: error?.message || "Failed to submit decision. Please try again.",
        variant: "destructive",
      });
    },
  });

  const skipMutation = useMutation({
    mutationFn: async (pairId: string) => apiRequest("POST", `/api/pairs/${pairId}/skip`, {}),
    onSuccess: () => {
      setSessionStats((prev) => ({ ...prev, streak: 0 }));
      setExpertSelectedCode(null);
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonValidationError(null);
      setRevealedOverride(null);
      refetchPair();
    },
    onError: () => {
      toast({
        title: "Skip failed",
        description: "Failed to skip item. Please try again.",
        variant: "destructive",
      });
    },
  });

  const buildInitialVotePayload = (draft: DraftVote): Record<string, unknown> => {
    switch (draft.mode) {
      case "binary":
        return { scoreBinary: draft.value };
      case "numeric":
        return { scoreNumeric: draft.value };
      case "partition":
        return { scorePartition: { groups: draft.value } };
      case "exclusion":
        return { scoreExclusion: { excluded: draft.value } };
      case "candidate_selection":
        return { scoreCandidate: draft.value };
      case "sssom_relation":
        return { scoreSssom: draft.value };
      case "certificate_review":
        return { scoreCertificate: draft.value };
    }
  };

  const executePrimarySubmit = useCallback(
    (overrideDraft?: DraftVote) => {
      const targetDraft = overrideDraft ?? draftVote;
      if (!activePair || !targetDraft) return;

      if (needsReveal) {
        revealMutation.mutate({
          pairId: activePair.id,
          initialVote: buildInitialVotePayload(targetDraft),
        });
        return;
      }

      const requiresReason =
        !activePair.isWarmup &&
        reasonTaxonomy.enabled &&
        reasonTaxonomy.requireReasonOnReject &&
        isClientRejectionVote(targetDraft, config);

      if (requiresReason && selectedReasonCodes.length === 0) {
        setReasonValidationError(
          "Select at least one reason code before submitting a rejection or override.",
        );
        reasonSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        toast({
          title: "Reason code required",
          description: "Select at least one reason code for this rejection before submitting.",
          variant: "destructive",
        });
        return;
      }

      voteMutation.mutate({
        pairId: activePair.id,
        draft: targetDraft,
        reasonCodes: selectedReasonCodes.length > 0 ? selectedReasonCodes : null,
        expertCode: expertSelectedCode,
        notes: reviewerNotes,
        scoringMode: scoring.mode,
      });
    },
    [
      activePair,
      draftVote,
      needsReveal,
      revealMutation,
      reasonTaxonomy,
      config,
      selectedReasonCodes,
      voteMutation,
      expertSelectedCode,
      reviewerNotes,
      scoring.mode,
      toast,
    ],
  );

  const handlePrimaryActionClick = useCallback(() => {
    if (!activePair || !draftVote) return;

    if (
      !needsReveal &&
      !activePair.isWarmup &&
      reasonTaxonomy.enabled &&
      reasonTaxonomy.requireReasonOnReject &&
      isClientRejectionVote(draftVote, config) &&
      selectedReasonCodes.length === 0
    ) {
      setReasonValidationError(
        "Select at least one reason code before submitting a rejection or override.",
      );
      reasonSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      toast({
        title: "Reason code required",
        description: "Select at least one reason code for this rejection before submitting.",
        variant: "destructive",
      });
      return;
    }

    if (confirmBeforeSubmit) {
      setConfirmDialogOpen(true);
    } else {
      executePrimarySubmit();
    }
  }, [
    activePair,
    draftVote,
    needsReveal,
    reasonTaxonomy,
    config,
    selectedReasonCodes.length,
    confirmBeforeSubmit,
    executePrimarySubmit,
    toast,
  ]);

  const handleSkip = useCallback(() => {
    if (!activePair) return;
    if (confirmBeforeSubmit) setPendingSkip(true);
    else skipMutation.mutate(activePair.id);
  }, [activePair, confirmBeforeSubmit, skipMutation]);

  // Keyboard shortcuts: select choices, Enter to trigger primary action, ArrowDown to skip.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (confirmDialogOpen || pendingSkip) {
        if (e.key === "Enter") {
          e.preventDefault();
          if (confirmDialogOpen) executePrimarySubmit();
          else if (pendingSkip && activePair) {
            skipMutation.mutate(activePair.id);
            setPendingSkip(false);
          }
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setConfirmDialogOpen(false);
          setPendingSkip(false);
          return;
        }
        return;
      }

      const activeTag = (document.activeElement as HTMLElement)?.tagName;
      if (activeTag === "TEXTAREA" || activeTag === "INPUT") {
        return;
      }

      if (
        voteMutation.isPending ||
        skipMutation.isPending ||
        revealMutation.isPending ||
        !activePair
      ) {
        return;
      }

      if (scoring.mode === "binary") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setDraftVote({ mode: "binary", value: "no_match" });
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          setDraftVote({ mode: "binary", value: "match" });
          return;
        }
        if (e.key.toLowerCase() === "u") {
          e.preventDefault();
          setDraftVote({ mode: "binary", value: "unsure" });
          return;
        }
      } else if (scoring.mode === "numeric") {
        const numKey = parseInt(e.key, 10);
        if (
          !Number.isNaN(numKey) &&
          numKey >= Math.max(scoring.numeric.min, 1) &&
          numKey <= Math.min(scoring.numeric.max, 9)
        ) {
          e.preventDefault();
          setDraftVote({ mode: "numeric", value: numKey });
          return;
        }
      }

      if (e.key === "Enter" && draftVote) {
        e.preventDefault();
        handlePrimaryActionClick();
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        handleSkip();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    confirmDialogOpen,
    pendingSkip,
    executePrimarySubmit,
    skipMutation,
    activePair,
    voteMutation.isPending,
    revealMutation.isPending,
    scoring,
    draftVote,
    handlePrimaryActionClick,
    handleSkip,
  ]);

  const campaignProgressPct = pairData?.progress
    ? Math.round((pairData.progress.reviewed / Math.max(pairData.progress.total, 1)) * 100)
    : 0;

  const isSubmitting =
    voteMutation.isPending || skipMutation.isPending || revealMutation.isPending;

  const isOneSidedItem = Boolean(
    activePair &&
      (activePair.itemShape === "unmapped" ||
        (!activePair.targetId && !activePair.targetText)),
  );

  const selectedReasonLabels = useMemo(() => {
    const byCode = new Map(reasonTaxonomy.codes.map((c) => [c.code, c.label]));
    return selectedReasonCodes.map((code) => byCode.get(code) ?? code);
  }, [reasonTaxonomy.codes, selectedReasonCodes]);

  const certificateFields = useMemo(
    () => formatResolutionCertificate(activePair?.resolutionCertificate),
    [activePair?.resolutionCertificate],
  );

  const canSubmitDraft = Boolean(
    activePair &&
      draftVote &&
      !(
        (scoring.mode === "partition" || scoring.mode === "exclusion") &&
        partitionMembers.length === 0
      ),
  );

  if (pairError) {
    if (classifyReviewError(pairErrorObj) === "access") {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <Card className="max-w-md w-full border-card-border">
            <CardContent className="flex flex-col items-center py-12">
              <AlertCircle className="w-12 h-12 text-muted-foreground mb-4" />
              <h2 className="text-lg font-medium text-foreground mb-2">
                Campaign not available
              </h2>
              <p className="text-sm text-muted-foreground text-center mb-4">
                This campaign does not exist or has not been shared with you. Ask an owner for a join link to get access.
              </p>
              <Button onClick={() => setLocation("/")} data-testid="button-go-home">
                Go to Home
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-card-border">
          <CardContent className="flex flex-col items-center py-12">
            <AlertCircle className="w-12 h-12 text-destructive mb-4" />
            <h2 className="text-lg font-medium text-foreground mb-2">Unable to Load Review</h2>
            <p className="text-sm text-muted-foreground text-center mb-4">
              {(pairErrorObj as Error)?.message || "There was an error loading the review queue. Please try again."}
            </p>
            <Button onClick={() => refetchPair()} data-testid="button-retry">
              Try Again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Compact Progress Header separating personal queue/warmup from campaign consensus */}
      <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="mt-0.5 shrink-0"
              onClick={() => setLocation("/")}
              aria-label="Back to Home"
              data-testid="button-back-home"
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-semibold text-foreground truncate" data-testid="text-campaign-title">
                  {campaign?.name || "Review Workspace"}
                </h1>
                <Badge variant="outline" className="text-xs">
                  {describeScoringMode(scoring.mode)}
                </Badge>
                <Badge variant="secondary" className="text-xs">
                  {describeAiVisibility(blinding.aiVisibility)}
                </Badge>
              </div>
              <div className="flex items-center gap-x-4 gap-y-1 mt-1 text-xs text-muted-foreground flex-wrap">
                <span className="tabular-nums" data-testid="text-progress">
                  Campaign completion:{" "}
                  <strong className="text-foreground">
                    {pairData?.progress?.reviewed ?? 0} / {pairData?.progress?.total ?? 0}
                  </strong>{" "}
                  items (<span data-testid="text-progress-percent">{campaignProgressPct}%</span>)
                </span>
                <span className="tabular-nums" data-testid="text-session-reviews">
                  Your session: <strong className="text-foreground">{sessionStats.reviewCount}</strong> reviewed
                </span>
                {sessionStats.streak > 1 && (
                  <span className="inline-flex items-center gap-1 text-foreground tabular-nums" data-testid="text-session-streak">
                    <Zap className="w-3.5 h-3.5 text-warning" />
                    Streak: {sessionStats.streak}
                  </span>
                )}
                {(pairData?.warmupRemaining ?? 0) > 0 && (
                  <Badge variant="outline" className="text-[11px] bg-primary/5 text-primary border-primary/20">
                    Warmup calibration: {pairData?.warmupRemaining} remaining
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>
        <Progress value={campaignProgressPct} className="h-1.5" />
      </div>

      {/* Inline warmup feedback from previous warmup item */}
      {lastWarmupFeedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
            lastWarmupFeedback.isCorrect
              ? "border-success-border bg-success-bg text-success"
              : "border-warning-border bg-warning-bg text-warning"
          }`}
          data-testid="banner-warmup-feedback"
        >
          <div className="space-y-1">
            <p className="font-semibold">
              {lastWarmupFeedback.isCorrect
                ? "Warmup complete: matched calibration reference"
                : "Warmup calibration feedback"}
            </p>
            <p className="text-xs opacity-90">
              {lastWarmupFeedback.explanation ||
                `Reference answer: ${formatExpectedReference(scoring, lastWarmupFeedback.expected)}`}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            onClick={() => setLastWarmupFeedback(null)}
            aria-label="Dismiss warmup feedback"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

      {pairLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <Skeleton className="h-56" />
            <Skeleton className="h-32" />
          </div>
          <div className="lg:col-span-5">
            <Skeleton className="h-80" />
          </div>
        </div>
      ) : !activePair ? (
        <Card className="border-card-border">
          <CardContent className="flex flex-col items-center py-16">
            <div className="p-4 rounded-full bg-success-bg mb-4">
              <CheckCircle2 className="w-10 h-10 text-success" />
            </div>
            <h2 className="text-xl font-semibold text-foreground mb-2">All Caught Up</h2>
            <p className="text-muted-foreground text-center max-w-md mb-6 text-sm">
              You have reviewed all available items in your queue for this campaign.
            </p>
            <div className="flex items-center gap-3 flex-wrap justify-center">
              <Button onClick={() => setLocation("/")} data-testid="button-back-to-campaigns">
                Back to Campaigns
              </Button>
              <Button variant="outline" onClick={() => setLocation("/vote-history")}>
                View Vote History
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Structured Evidence Workspace */}
          <div className="lg:col-span-7 space-y-4">
            {activePair.isWarmup && (
              <div
                className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground flex items-center justify-between gap-2 flex-wrap"
                data-testid="banner-warmup-item"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    <strong>Calibration Warmup:</strong> Practice item with immediate reference feedback (excluded from live stakeholder exports).
                  </span>
                </span>
                {(pairData?.warmupRemaining ?? 0) > 0 && (
                  <Badge variant="outline" className="text-xs tabular-nums">
                    {pairData?.warmupRemaining} remaining
                  </Badge>
                )}
              </div>
            )}

            {!activePair.isWarmup && blinding.aiVisibility === "human_first_reveal" && (
              <div
                className={`rounded-lg border px-4 py-3 text-sm flex items-center justify-between gap-3 flex-wrap ${
                  needsReveal
                    ? "border-warning-border bg-warning-bg text-warning"
                    : "border-success-border bg-success-bg text-success"
                }`}
                data-testid="banner-human-first-reveal"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {needsReveal ? (
                    <Lock className="w-4 h-4 mt-0.5 shrink-0" />
                  ) : (
                    <Unlock className="w-4 h-4 mt-0.5 shrink-0" />
                  )}
                  <div>
                    {needsReveal ? (
                      <>
                        <p className="font-semibold">Stage 1 of 2: Independent Judgment</p>
                        <p className="text-xs opacity-90">
                          Select your initial choice on the right and lock it to unlock AI reasoning, confidence, and certificate details.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold">Stage 2 of 2: Evidence Unlocked</p>
                        <p className="text-xs opacity-90">
                          Review the unlocked AI evidence below, then confirm or revise your decision on the right.
                        </p>
                      </>
                    )}
                  </div>
                </div>
                {lockedInitialVote && (
                  <Badge variant="outline" className="bg-background text-foreground text-xs" data-testid="badge-initial-vote">
                    Stage 1: {formatInitialVoteSummary(scoring, lockedInitialVote)}
                  </Badge>
                )}
              </div>
            )}

            {campaign?.instructions && campaign.instructions.trim() !== "" && (
              <Accordion type="multiple" {...panelProps("instructions")} className="space-y-2">
                <AccordionItem value="instructions" className="border rounded-lg px-4 bg-card">
                  <AccordionTrigger className="hover:no-underline py-3">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <FileText className="w-4 h-4 text-muted-foreground" />
                      <span>Campaign Instructions</span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-4">
                    <div className="text-sm text-muted-foreground whitespace-pre-wrap bg-muted/40 rounded-md p-3">
                      {campaign.instructions}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}

            {/* Entity evidence cards: exclusion, one-sided unmapped, or source/target pair */}
            {scoring.mode === "exclusion" ? (
              <div className="space-y-4">
                <ExclusionMembersCard
                  members={exclusionMembers}
                  flagged={exclusionFlagged}
                  onToggle={toggleExclusion}
                  disabled={isSubmitting}
                />
                {(activePair.targetText || activePair.targetId) && (
                  <EntityEvidenceCard
                    type="target"
                    text={activePair.targetText ?? activePair.targetId ?? ""}
                    dataset={activePair.targetDataset ?? "Concept Anchor"}
                    id={activePair.targetId ?? "-"}
                    metadata={activePair.targetMetadata as Record<string, unknown> | null}
                    display={display}
                    badgeLabel={anchorBadgeLabel(activePair.targetDataset)}
                  />
                )}
              </div>
            ) : isOneSidedItem ? (
              <EntityEvidenceCard
                type="source"
                text={activePair.sourceText}
                dataset={activePair.sourceDataset}
                id={activePair.sourceId}
                metadata={activePair.sourceMetadata as Record<string, unknown> | null}
                display={display}
                subtitleTag="Unmapped / Single-Entity Item"
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <EntityEvidenceCard
                  type="source"
                  text={activePair.sourceText}
                  dataset={activePair.sourceDataset}
                  id={activePair.sourceId}
                  metadata={activePair.sourceMetadata as Record<string, unknown> | null}
                  display={display}
                />
                <EntityEvidenceCard
                  type="target"
                  text={activePair.targetText ?? activePair.targetId ?? "Unmapped"}
                  dataset={activePair.targetDataset ?? "Target"}
                  id={activePair.targetId ?? "-"}
                  metadata={activePair.targetMetadata as Record<string, unknown> | null}
                  display={display}
                />
              </div>
            )}

            {/* Locked AI evidence placeholder in Stage 1 of human_first_reveal */}
            {needsReveal && (
              <Card className="border-dashed border-border bg-muted/20" data-testid="card-ai-locked">
                <CardContent className="py-5 px-4 flex items-center gap-3 text-sm text-muted-foreground">
                  <Lock className="w-4 h-4 shrink-0 text-warning" />
                  <span>
                    AI reasoning, confidence scores, and resolution certificate details are hidden until you lock your Stage 1 judgment.
                  </span>
                </CardContent>
              </Card>
            )}

            {/* Resolution Certificate Evidence (clean structured key-value grid, zero raw JSON) */}
            {!needsReveal && certificateFields.length > 0 && (
              <Card className="border-card-border" data-testid="card-resolution-certificate">
                <CardHeader className="pb-2 pt-4 px-4">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    Resolution Certificate Evidence
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                    {certificateFields.map((field) => (
                      <div key={field.key} className="space-y-0.5 rounded bg-muted/30 px-2.5 py-1.5">
                        <dt className="text-[11px] font-medium text-muted-foreground">
                          {field.label}
                        </dt>
                        <dd className="text-foreground font-mono break-words">{field.value}</dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
              </Card>
            )}

            {/* AI Reasoning & Confidence Panel (only when revealed or always_show) */}
            {!needsReveal && (activePair.llmReasoning || activePair.llmConfidence !== null) && (
              <Accordion
                type="multiple"
                {...panelProps("llm-reasoning")}
                className="space-y-2"
              >
                <AccordionItem value="llm-reasoning" className="border rounded-lg px-4 bg-card">
                  <AccordionTrigger className="hover:no-underline py-3">
                    <div className="flex items-center gap-2 text-sm font-medium flex-wrap">
                      <Bot className="w-4 h-4 text-primary" />
                      <span>AI Evidence & Reasoning</span>
                      {activePair.llmConfidence !== null && (
                        <Badge variant="outline" className="font-mono text-xs tabular-nums">
                          {(activePair.llmConfidence * 100).toFixed(0)}% confidence
                        </Badge>
                      )}
                      {blinding.aiVisibility === "always_show" && !expandedPanels.includes("llm-reasoning") && (
                        <span className="flex items-center gap-1 text-xs text-warning font-normal">
                          <AlertTriangle className="w-3 h-3" />
                          Form your own judgment first
                        </span>
                      )}
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-4 space-y-3">
                    {blinding.aiVisibility === "always_show" && (
                      <div className="flex items-start gap-2 p-2.5 rounded-md bg-warning-bg border border-warning-border">
                        <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
                        <p className="text-xs text-warning">
                          <strong>Bias Notice:</strong> AI reasoning can anchor judgment. Consider forming your own assessment before relying on it.
                        </p>
                      </div>
                    )}

                    {activePair.llmConfidence !== null && (
                      <div className="flex items-center gap-3 text-sm flex-wrap">
                        <span className="text-xs font-medium text-muted-foreground">Confidence:</span>
                        <div className="flex items-center gap-2">
                          <div className="w-28 h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                activePair.llmConfidence >= 0.8
                                  ? "bg-success"
                                  : activePair.llmConfidence >= 0.6
                                    ? "bg-warning"
                                    : "bg-destructive"
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, activePair.llmConfidence * 100))}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs tabular-nums">
                            {(activePair.llmConfidence * 100).toFixed(0)}%
                          </span>
                        </div>
                        {activePair.llmModel && (
                          <Badge variant="secondary" className="text-xs font-mono">
                            {activePair.llmModel}
                          </Badge>
                        )}
                      </div>
                    )}

                    {activePair.llmReasoning && (
                      <div className="text-sm text-foreground whitespace-pre-wrap bg-muted/40 rounded-md p-3 leading-relaxed">
                        {activePair.llmReasoning}
                      </div>
                    )}
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}
          </div>

          {/* RIGHT COLUMN: Decision & Controls Panel */}
          <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
            <Card className="border-card-border">
              <CardHeader className="pb-3 pt-4 px-4 border-b border-border">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    {needsReveal ? "Stage 1: Initial Judgment" : "Your Decision"}
                  </CardTitle>
                  {draftVote && (
                    <Badge variant="secondary" className="text-xs max-w-[60%] truncate">
                      {formatDraftVote(scoring, draftVote)}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                {/* 1. Scoring controls first */}
                <ScoringControls
                  key={activePair.id}
                  scoring={scoring}
                  isSubmitting={isSubmitting}
                  hideInlineSubmit
                  hideCertificateCard
                  binaryValue={draftVote?.mode === "binary" ? draftVote.value : null}
                  onBinarySelect={(val: BinaryValue) => setDraftVote({ mode: "binary", value: val })}
                  numericValue={draftVote?.mode === "numeric" ? draftVote.value : null}
                  onNumericSelect={(val: number) => setDraftVote({ mode: "numeric", value: val })}
                  members={partitionMembers}
                  partitionValue={draftVote?.mode === "partition" ? draftVote.value : null}
                  onPartitionChange={(groups) => setDraftVote({ mode: "partition", value: groups })}
                  onPartitionSelect={(groups) => setDraftVote({ mode: "partition", value: groups })}
                  exclusionMemberCount={exclusionMembers.length}
                  exclusionExcludedCount={exclusionExcludedIds.length}
                  onExclusionSubmit={handlePrimaryActionClick}
                  candidates={activePair.candidates}
                  candidateValue={draftVote?.mode === "candidate_selection" ? draftVote.value : null}
                  onCandidateSelect={(payload: CandidateVotePayload) =>
                    setDraftVote({ mode: "candidate_selection", value: payload })
                  }
                  sssomValue={draftVote?.mode === "sssom_relation" ? draftVote.value : null}
                  onSssomSelect={(val: SssomVoteValue) =>
                    setDraftVote({ mode: "sssom_relation", value: val })
                  }
                  resolutionCertificate={activePair.resolutionCertificate}
                  certificateValue={draftVote?.mode === "certificate_review" ? draftVote.value : null}
                  onCertificateSelect={(payload: CertificateVotePayload) =>
                    setDraftVote({ mode: "certificate_review", value: payload })
                  }
                />

                {/* Optional replacement ID for certificate_review wrong_node */}
                {scoring.mode === "certificate_review" &&
                  draftVote?.mode === "certificate_review" &&
                  draftVote.value.verdict === "wrong_node" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="input-cert-suggested-id" className="text-xs font-medium">
                        Suggested replacement ID (optional)
                      </Label>
                      <Input
                        id="input-cert-suggested-id"
                        value={draftVote.value.suggestedId ?? ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftVote({
                            mode: "certificate_review",
                            value: {
                              verdict: "wrong_node",
                              suggestedId: val.trim() ? val : null,
                            },
                          });
                        }}
                        placeholder="e.g., CHEBI:17761"
                        maxLength={128}
                        data-testid="input-certificate-suggested-id"
                      />
                    </div>
                  )}

                {/* 2. Conditional structured reason codes */}
                {reasonTaxonomy.enabled && reasonTaxonomy.codes.length > 0 && !activePair.isWarmup && (
                  <div
                    ref={reasonSectionRef}
                    className={`space-y-2 rounded-md border p-3 transition-colors ${
                      reasonValidationError
                        ? "border-destructive bg-destructive/5"
                        : reasonRequiredNow
                          ? "border-destructive/50 bg-destructive/[0.03]"
                          : "border-border bg-muted/20"
                    }`}
                    data-testid="reason-taxonomy-selector"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <Label className="text-xs font-semibold text-foreground">
                        Override / Rejection Reason Codes
                      </Label>
                      {reasonRequiredNow ? (
                        <Badge variant="destructive" className="text-[10px] px-1.5 py-0" data-testid="badge-reason-required">
                          Required
                        </Badge>
                      ) : reasonTaxonomy.requireReasonOnReject && !needsReveal ? (
                        <span className="text-[11px] text-muted-foreground">
                          Required on rejection
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Optional</span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {reasonTaxonomy.codes.map((rc) => {
                        const isSelected = selectedReasonCodes.includes(rc.code);
                        return (
                          <Button
                            key={rc.code}
                            type="button"
                            size="sm"
                            variant={isSelected ? "default" : "outline"}
                            className="h-auto py-1 px-2.5 text-xs whitespace-normal text-left"
                            onClick={() =>
                              setSelectedReasonCodes((prev) =>
                                prev.includes(rc.code)
                                  ? prev.filter((c) => c !== rc.code)
                                  : [...prev, rc.code],
                              )
                            }
                            aria-pressed={isSelected}
                            data-testid={`button-reason-${rc.code}`}
                          >
                            {rc.label}
                          </Button>
                        );
                      })}
                    </div>

                    {reasonValidationError && (
                      <p className="text-xs text-destructive font-medium" role="alert" data-testid="text-reason-error">
                        {reasonValidationError}
                      </p>
                    )}
                  </div>
                )}

                {/* 3. Alternative match input (if enabled in display config) */}
                {display.showAlternatives && (
                  <div className="space-y-1.5">
                    <Label htmlFor="input-expert-code" className="text-xs font-medium text-foreground">
                      Suggest alternative identifier (optional)
                    </Label>
                    <Input
                      id="input-expert-code"
                      value={expertSelectedCode ?? ""}
                      onChange={(e) =>
                        setExpertSelectedCode(e.target.value.trim() === "" ? null : e.target.value)
                      }
                      placeholder="Enter alternative identifier..."
                      maxLength={128}
                      data-testid="input-expert-code"
                    />
                  </div>
                )}

                {/* 4. Optional reviewer notes */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="input-reviewer-notes" className="text-xs font-medium text-foreground">
                      Reviewer notes (optional)
                    </Label>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {reviewerNotes.length}/500
                    </span>
                  </div>
                  <Textarea
                    id="input-reviewer-notes"
                    placeholder="Add brief rationale or edge-case notes..."
                    value={reviewerNotes}
                    onChange={(e) => setReviewerNotes(e.target.value)}
                    className="resize-none text-sm"
                    rows={2}
                    maxLength={500}
                    data-testid="input-reviewer-notes"
                  />
                </div>

                <Separator />

                {/* 5. Single Primary Action Button */}
                <div className="space-y-2.5">
                  <Button
                    type="button"
                    size="lg"
                    className="w-full h-11 font-medium gap-2"
                    onClick={handlePrimaryActionClick}
                    disabled={!canSubmitDraft || isSubmitting}
                    data-testid="button-primary-submit"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {needsReveal ? "Locking judgment..." : "Submitting..."}
                      </>
                    ) : needsReveal ? (
                      <>
                        <Lock className="w-4 h-4" />
                        Lock initial judgment & reveal evidence
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        Submit final decision
                      </>
                    )}
                  </Button>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="confirm-before-submit"
                        checked={confirmBeforeSubmit}
                        onCheckedChange={handleToggleConfirm}
                        data-testid="switch-confirm-before-submit"
                      />
                      <Label
                        htmlFor="confirm-before-submit"
                        className="text-xs text-muted-foreground font-normal cursor-pointer"
                      >
                        Confirm before submitting
                      </Label>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="gap-1.5 text-muted-foreground h-8"
                      onClick={handleSkip}
                      disabled={isSubmitting}
                      data-testid="button-skip"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      Skip item
                    </Button>
                  </div>

                  <KeyboardShortcutsHint scoring={scoring} />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <AlertDialog open={confirmDialogOpen} onOpenChange={setConfirmDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {needsReveal ? "Lock Stage 1 Judgment" : "Confirm Final Decision"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  {needsReveal
                    ? "Stage 1 locks your independent judgment and unlocks AI evidence for Stage 2 review:"
                    : "You are about to submit the following decision:"}
                </p>
                <div className="rounded-md bg-muted/50 border border-border p-3 text-center">
                  <p className="text-lg font-semibold text-foreground">
                    {formatDraftVote(scoring, draftVote)}
                  </p>
                </div>
                {selectedReasonLabels.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-foreground">Selected reason codes:</p>
                    <div className="flex flex-wrap gap-1">
                      {selectedReasonLabels.map((lbl) => (
                        <Badge key={lbl} variant="secondary" className="text-xs">
                          {lbl}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {reviewerNotes.trim() && (
                  <p className="text-xs text-muted-foreground">
                    <strong className="text-foreground">Notes:</strong> {reviewerNotes.trim()}
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                executePrimarySubmit();
              }}
              disabled={isSubmitting}
              data-testid="button-confirm-submit"
            >
              {revealMutation.isPending
                ? "Locking..."
                : voteMutation.isPending
                  ? "Submitting..."
                  : needsReveal
                    ? "Lock & Reveal Evidence"
                    : "Submit Final Decision"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Skip Confirmation Dialog */}
      <AlertDialog open={pendingSkip} onOpenChange={setPendingSkip}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Skip This Item?</AlertDialogTitle>
            <AlertDialogDescription>
              This item will be skipped in your active review queue so you can continue to the next item.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={skipMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (activePair) skipMutation.mutate(activePair.id);
                setPendingSkip(false);
              }}
              disabled={skipMutation.isPending}
              data-testid="button-confirm-skip"
            >
              {skipMutation.isPending ? "Skipping..." : "Skip Item"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
