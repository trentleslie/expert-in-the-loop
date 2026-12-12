import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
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
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ScoringControls } from "@/components/ScoringControls";
import { TriageQueueRail } from "@/components/competition/TriageQueueRail";
import { EvidenceReasonDrawer } from "@/components/competition/EvidenceReasonDrawer";
import {
  formatInitialVote,
  formatPendingVoteChoice,
  formatStructuredEntries,
  getScoringModeLabel,
  voteRequiresReason,
  type PendingVoteChoice,
} from "@/lib/competitionCedar";
import {
  SkipForward,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ExternalLink as ExternalLinkIcon,
  FileText,
  Bot,
  SlidersHorizontal,
  Lock,
  Unlock,
  GraduationCap,
  ShieldCheck,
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
  const isSentinel = !id || id === "NO_MATCH" || id.startsWith("NO_");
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
      className={`inline-flex items-center gap-1 text-primary hover:underline ${className || ""}`}
      data-testid={`link-external-${id}`}
    >
      {id}
      <ExternalLinkIcon className="w-3 h-3" />
    </a>
  );
}

function EntityCard({
  type,
  text,
  dataset,
  id,
  metadata,
  display,
  badgeLabel,
  oneSidedNotice,
}: {
  type: "source" | "target";
  text: string;
  dataset: string;
  id: string;
  metadata?: Record<string, unknown> | null;
  display: CampaignConfig["display"];
  badgeLabel?: string;
  oneSidedNotice?: boolean;
}) {
  const structuredMeta = display.showMetadataPanel
    ? formatStructuredEntries(metadata, { maxEntries: 6 })
    : [];

  return (
    <Card className="border-card-border h-full flex flex-col" data-testid={`card-entity-${type}`}>
      <CardHeader className="pb-2.5 pt-3.5 px-4 flex-shrink-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Badge
              variant={type === "source" ? "default" : "outline"}
              className="text-[11px] font-semibold uppercase tracking-wide shrink-0"
              data-testid={`badge-entity-type-${type}`}
            >
              {badgeLabel ?? type}
            </Badge>
            <span className="text-xs font-medium text-muted-foreground truncate" data-testid={`text-dataset-${type}`}>
              {dataset}
            </span>
          </div>
          {oneSidedNotice && (
            <Badge
              variant="secondary"
              className="text-[11px]"
              data-testid="badge-unmapped-item"
            >
              Unmapped (No Target Counterpart)
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col px-4 pb-4">
        <p
          className="text-base sm:text-lg font-medium text-foreground leading-relaxed flex-1 min-h-0 max-h-[38vh] break-words overflow-y-auto"
          data-testid={`text-entity-${type}`}
        >
          {text.split("\u2028").filter(Boolean).map((line, i) => (
            <span key={i} className="block">{line}</span>
          ))}
        </p>
        <div className="mt-3 pt-2.5 border-t border-border space-y-2">
          <p className="text-xs font-mono text-muted-foreground" data-testid={`text-entity-id-${type}`}>
            ID:{" "}
            <ExternalEntityLink
              id={id}
              showExternalLinks={display.showExternalLinks && type === "target"}
              linkTemplate={display.linkTemplate}
            />
          </p>
          {structuredMeta.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {structuredMeta.map((entry) => (
                <Badge
                  key={entry.key}
                  variant="secondary"
                  className="text-[11px] font-normal max-w-full break-words whitespace-normal"
                >
                  <span className="font-medium mr-1">{entry.label}:</span>
                  {entry.isUrl ? (
                    <a
                      href={entry.value}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-2 hover:opacity-80 break-all"
                      data-testid={`link-metadata-${entry.key}`}
                    >
                      {entry.value}
                    </a>
                  ) : (
                    entry.value
                  )}
                </Badge>
              ))}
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
  if (d === "proposed_concept") return "Proposed Concept";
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
    <Card className="border-card-border h-full flex flex-col" data-testid="card-exclusion-members">
      <CardHeader className="pb-2.5 pt-3.5 px-4 flex-shrink-0">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-medium uppercase tracking-wide" data-testid="badge-exclusion-members">
            Variables in Concept ({members.length})
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col min-h-0 px-4 pb-4">
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="exclusion-no-members">
            No member variables to review for this item.
          </p>
        ) : (
          <div className="space-y-2 overflow-y-auto max-h-[42vh]">
            {members.map((m) => {
              const isFlagged = !!flagged[m.id];
              return (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 rounded-md border p-2.5 cursor-pointer ${
                    isFlagged ? "border-destructive bg-destructive/5" : "border-border"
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
                  <span className={`text-sm leading-snug ${isFlagged ? "line-through text-destructive" : ""}`}>
                    {m.text}
                  </span>
                </label>
              );
            })}
          </div>
        )}
        <p className="text-xs text-muted-foreground mt-3 pt-2.5 border-t border-border">
          Check any variable that does NOT belong to this concept; leave all unchecked if they form one coherent concept.
        </p>
      </CardContent>
    </Card>
  );
}

export default function ReviewPage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [sessionStats, setSessionStats] = useState({ reviewCount: 0, streak: 0 });
  const [expertSelectedCode, setExpertSelectedCode] = useState<string | null>(null);
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [selectedReasonCodes, setSelectedReasonCodes] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [reasonAlertMessage, setReasonAlertMessage] = useState<string | null>(null);
  const [lastWarmupFeedback, setLastWarmupFeedback] = useState<WarmupFeedback | null>(null);
  const [revealedOverride, setRevealedOverride] = useState<{
    pairId: string;
    pair: Pair;
    aiRevealed: boolean;
    initialVote: Record<string, unknown> | null;
  } | null>(null);

  const [expandedPanels, setExpandedPanels] = useState<string[]>(() => getStoredExpandedPanels());

  useEffect(() => {
    try {
      localStorage.setItem(REVIEW_PANELS_STORAGE_KEY, JSON.stringify(expandedPanels));
    } catch {
      /* ignore storage errors */
    }
  }, [expandedPanels]);

  const panelProps = (panel: string) => ({
    value: expandedPanels.includes(panel) ? [panel] : [],
    onValueChange: (vals: string[]) =>
      setExpandedPanels((prev) => [...prev.filter((v) => v !== panel), ...vals]),
  });

  const [pendingVote, setPendingVote] = useState<PendingVoteChoice | null>(null);
  const [pendingSkip, setPendingSkip] = useState(false);

  const [exclusionFlagged, setExclusionFlagged] = useState<Record<string, boolean>>({});
  const toggleExclusion = useCallback((id: string) => {
    setExclusionFlagged((f) => ({ ...f, [id]: !f[id] }));
  }, []);

  const toggleReasonCode = useCallback((code: string) => {
    setReasonAlertMessage(null);
    setSelectedReasonCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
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

  const isOneSidedUnmapped = Boolean(
    activePair &&
      (activePair.itemShape === "unmapped" ||
        (!activePair.targetId && !activePair.targetText)),
  );

  const pairSourceMetadata = activePair?.sourceMetadata;
  const partitionMembers = useMemo(() => parseMembers(pairSourceMetadata), [pairSourceMetadata]);
  const exclusionMembers = partitionMembers;
  const exclusionExcludedIds = exclusionMembers
    .filter((m) => exclusionFlagged[m.id])
    .map((m) => m.id);

  useEffect(() => {
    setExclusionFlagged({});
    setSelectedReasonCodes([]);
    setReasonAlertMessage(null);
    setPendingVote(null);
    setRevealedOverride((prev) => (prev && prev.pairId === basePair?.id ? prev : null));
  }, [basePair?.id]);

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
      toast({
        title: "Stage 1 judgment locked",
        description: "AI evidence is now unlocked. Review it and confirm or revise your final vote.",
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
      scoreBinary,
      scoreNumeric,
      scorePartition,
      scoreExclusion,
      scoreCandidate,
      scoreSssom,
      scoreCertificate,
      reasonCodes,
      expertCode,
      notes,
      scoringMode,
    }: {
      pairId: string;
      scoreBinary: "match" | "no_match" | "unsure" | null;
      scoreNumeric: number | null;
      scorePartition: { groups: string[][] } | null;
      scoreExclusion: { excluded: string[] } | null;
      scoreCandidate?: CandidateVotePayload | null;
      scoreSssom?: SssomVoteValue | null;
      scoreCertificate?: CertificateVotePayload | null;
      reasonCodes?: string[] | null;
      expertCode: string | null;
      notes: string;
      scoringMode: ScoringMode;
    }) => {
      const res = await apiRequest("POST", `/api/pairs/${pairId}/vote`, {
        scoreBinary,
        scoreNumeric,
        scorePartition,
        scoreExclusion,
        scoreCandidate: scoreCandidate ?? null,
        scoreSssom: scoreSssom ?? null,
        scoreCertificate: scoreCertificate ?? null,
        reasonCodes: reasonCodes && reasonCodes.length > 0 ? reasonCodes : null,
        scoringMode,
        expertSelectedCode: expertCode,
        reviewerNotes: notes || null,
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
      setExpertSelectedCode(null);
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonAlertMessage(null);
      setRevealedOverride(null);
      setDrawerOpen(false);
      if (data?.warmupFeedback) {
        setLastWarmupFeedback(data.warmupFeedback);
        toast({
          title: data.warmupFeedback.isCorrect
            ? "Warmup matches reference"
            : "Warmup feedback ready",
          description:
            data.warmupFeedback.explanation ||
            "Review the warmup explanation banner before continuing.",
          duration: 3500,
        });
      } else {
        setLastWarmupFeedback(null);
        toast({
          title: "Vote recorded",
          description: "Loaded next item in queue.",
          duration: 1500,
        });
      }
      refetchPair();
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (error: Error) => {
      const msg = error?.message || "Failed to submit vote. Please try again.";
      if (msg.toLowerCase().includes("reason")) {
        setReasonAlertMessage(msg);
        setDrawerOpen(true);
      }
      toast({
        title: "Submission blocked",
        description: msg,
        variant: "destructive",
      });
    },
  });

  const skipMutation = useMutation({
    mutationFn: async (pairId: string) => {
      return apiRequest("POST", `/api/pairs/${pairId}/skip`, {});
    },
    onSuccess: () => {
      setSessionStats((prev) => ({ ...prev, streak: 0 }));
      setExpertSelectedCode(null);
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonAlertMessage(null);
      refetchPair();
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to skip item. Please try again.",
        variant: "destructive",
      });
    },
  });

  const [confirmBeforeSubmit, setConfirmBeforeSubmitState] = useState<boolean>(() =>
    getConfirmBeforeSubmit(),
  );
  const handleToggleConfirm = useCallback((checked: boolean) => {
    setConfirmBeforeSubmitState(checked);
    setConfirmBeforeSubmit(checked);
  }, []);

  const reasonList = selectedReasonCodes.length > 0 ? selectedReasonCodes : null;

  const checkReasonGate = useCallback(
    (choice: PendingVoteChoice): boolean => {
      if (!activePair || activePair.isWarmup || needsReveal) return true;
      if (voteRequiresReason(choice, config) && selectedReasonCodes.length === 0) {
        setReasonAlertMessage(
          "This campaign requires at least one override or rejection reason code before submitting this verdict.",
        );
        setDrawerOpen(true);
        toast({
          title: "Reason code required",
          description: "Select at least one override/rejection reason code, then submit again.",
          variant: "destructive",
        });
        return false;
      }
      return true;
    },
    [activePair, needsReveal, config, selectedReasonCodes.length, toast],
  );

  const executeChoice = useCallback(
    (choice: PendingVoteChoice) => {
      if (!activePair) return;
      if (!checkReasonGate(choice)) return;

      if (needsReveal) {
        const initialVotePayload: Record<string, unknown> =
          choice.type === "binary"
            ? { scoreBinary: choice.value }
            : choice.type === "numeric"
              ? { scoreNumeric: choice.value }
              : choice.type === "partition"
                ? { scorePartition: { groups: choice.value } }
                : choice.type === "exclusion"
                  ? { scoreExclusion: { excluded: choice.value } }
                  : choice.type === "candidate_selection"
                    ? { scoreCandidate: choice.value }
                    : choice.type === "sssom_relation"
                      ? { scoreSssom: choice.value }
                      : { scoreCertificate: choice.value };

        revealMutation.mutate({ pairId: activePair.id, initialVote: initialVotePayload });
        return;
      }

      voteMutation.mutate({
        pairId: activePair.id,
        scoreBinary: choice.type === "binary" ? choice.value : null,
        scoreNumeric: choice.type === "numeric" ? choice.value : null,
        scorePartition: choice.type === "partition" ? { groups: choice.value } : null,
        scoreExclusion: choice.type === "exclusion" ? { excluded: choice.value } : null,
        scoreCandidate: choice.type === "candidate_selection" ? choice.value : null,
        scoreSssom: choice.type === "sssom_relation" ? choice.value : null,
        scoreCertificate: choice.type === "certificate_review" ? choice.value : null,
        reasonCodes: reasonList,
        scoringMode: scoring.mode,
        expertCode: expertSelectedCode,
        notes: reviewerNotes,
      });
    },
    [
      activePair,
      checkReasonGate,
      needsReveal,
      revealMutation,
      voteMutation,
      reasonList,
      scoring.mode,
      expertSelectedCode,
      reviewerNotes,
    ],
  );

  const initiateChoice = useCallback(
    (choice: PendingVoteChoice) => {
      if (!activePair) return;
      if (!checkReasonGate(choice)) return;
      if (confirmBeforeSubmit) setPendingVote(choice);
      else executeChoice(choice);
    },
    [activePair, checkReasonGate, confirmBeforeSubmit, executeChoice],
  );

  const handleBinaryVote = useCallback(
    (score: "match" | "no_match" | "unsure") => initiateChoice({ type: "binary", value: score }),
    [initiateChoice],
  );
  const handleNumericVote = useCallback(
    (score: number) => initiateChoice({ type: "numeric", value: score }),
    [initiateChoice],
  );
  const handlePartitionVote = useCallback(
    (groups: string[][]) => initiateChoice({ type: "partition", value: groups }),
    [initiateChoice],
  );
  const handleExclusionSubmit = useCallback(() => {
    const excluded = exclusionMembers.filter((m) => exclusionFlagged[m.id]).map((m) => m.id);
    initiateChoice({ type: "exclusion", value: excluded });
  }, [exclusionMembers, exclusionFlagged, initiateChoice]);
  const handleCandidateVote = useCallback(
    (payload: CandidateVotePayload) =>
      initiateChoice({ type: "candidate_selection", value: payload }),
    [initiateChoice],
  );
  const handleSssomVote = useCallback(
    (value: SssomVoteValue) => initiateChoice({ type: "sssom_relation", value }),
    [initiateChoice],
  );
  const handleCertificateVote = useCallback(
    (payload: CertificateVotePayload) =>
      initiateChoice({ type: "certificate_review", value: payload }),
    [initiateChoice],
  );

  const submitSkip = useCallback(() => {
    if (!activePair) return;
    skipMutation.mutate(activePair.id);
  }, [activePair, skipMutation]);

  const handleSkip = useCallback(() => {
    if (!activePair) return;
    if (confirmBeforeSubmit) setPendingSkip(true);
    else submitSkip();
  }, [activePair, confirmBeforeSubmit, submitSkip]);

  const confirmVote = useCallback(() => {
    if (!pendingVote || !activePair) return;
    executeChoice(pendingVote);
    setPendingVote(null);
  }, [pendingVote, activePair, executeChoice]);

  const confirmSkip = useCallback(() => {
    if (!activePair) return;
    submitSkip();
    setPendingSkip(false);
  }, [activePair, submitSkip]);

  const cancelPendingAction = useCallback(() => {
    setPendingVote(null);
    setPendingSkip(false);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (pendingVote || pendingSkip) {
        if (e.key === "Enter") {
          e.preventDefault();
          pendingVote ? confirmVote() : confirmSkip();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          cancelPendingAction();
          return;
        }
        return;
      }

      const activeTag = (document.activeElement as HTMLElement)?.tagName;
      if (activeTag === "TEXTAREA" || activeTag === "INPUT") {
        return;
      }

      if (e.key.toLowerCase() === "e" && activePair) {
        e.preventDefault();
        setDrawerOpen((o) => !o);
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

      if (scoring.mode === "numeric") {
        const numKey = parseInt(e.key, 10);
        if (
          !Number.isNaN(numKey) &&
          numKey >= Math.max(scoring.numeric.min, 1) &&
          numKey <= Math.min(scoring.numeric.max, 9)
        ) {
          e.preventDefault();
          handleNumericVote(numKey);
          return;
        }
      } else if (scoring.mode === "binary") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          handleBinaryVote("no_match");
          return;
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          handleBinaryVote("match");
          return;
        } else if (e.key.toLowerCase() === "u") {
          e.preventDefault();
          handleBinaryVote("unsure");
          return;
        }
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        handleSkip();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleBinaryVote,
    handleNumericVote,
    handleSkip,
    voteMutation.isPending,
    skipMutation.isPending,
    revealMutation.isPending,
    activePair,
    scoring,
    pendingVote,
    pendingSkip,
    confirmVote,
    confirmSkip,
    cancelPendingAction,
  ]);

  const progress = pairData?.progress
    ? Math.round((pairData.progress.reviewed / Math.max(pairData.progress.total, 1)) * 100)
    : 0;
  const isSubmitting =
    voteMutation.isPending || skipMutation.isPending || revealMutation.isPending;

  const showReasonChipsInline =
    Boolean(activePair) &&
    !activePair?.isWarmup &&
    reasonTaxonomy.enabled &&
    reasonTaxonomy.codes.length > 0;

  const reasonLabelByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const rc of reasonTaxonomy.codes) map.set(rc.code, rc.label);
    return map;
  }, [reasonTaxonomy.codes]);

  const certEntries = useMemo(
    () => formatStructuredEntries(activePair?.resolutionCertificate ?? null, { maxEntries: 10 }),
    [activePair?.resolutionCertificate],
  );

  if (pairError) {
    if (classifyReviewError(pairErrorObj) === "access") {
      return (
        <div className="min-h-screen bg-background flex items-center justify-center p-6">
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
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-card-border">
          <CardContent className="flex flex-col items-center py-12">
            <AlertCircle className="w-12 h-12 text-destructive mb-4" />
            <h2 className="text-lg font-medium text-foreground mb-2">
              Unable to Load Review
            </h2>
            <p className="text-sm text-muted-foreground text-center mb-4">
              There was an error loading the review interface. Please try again.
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
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4">
        {/* Compact Cockpit Top Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-border pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLocation("/")}
              aria-label="Back to Home"
              data-testid="button-back-home"
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-semibold text-foreground truncate" data-testid="text-campaign-title">
                  {campaign?.name || "Review Campaign"}
                </h1>
                <Badge variant="outline" className="text-xs font-medium">
                  {getScoringModeLabel(scoring.mode)}
                </Badge>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5 lg:hidden">
                <span>Consensus: {pairData?.progress?.reviewed || 0}/{pairData?.progress?.total || 0} ({progress}%)</span>
                <span>Session: {sessionStats.reviewCount}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Switch
                id="confirm-before-submit"
                checked={confirmBeforeSubmit}
                onCheckedChange={handleToggleConfirm}
                data-testid="switch-confirm-before-submit"
              />
              <Label htmlFor="confirm-before-submit" className="text-xs text-muted-foreground font-normal cursor-pointer">
                Confirm submit
              </Label>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setDrawerOpen(true)}
              data-testid="button-open-evidence-drawer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Reasons & Evidence</span>
              {selectedReasonCodes.length > 0 && (
                <Badge variant="default" className="h-4 px-1.5 text-[10px] font-mono">
                  {selectedReasonCodes.length}
                </Badge>
              )}
            </Button>
          </div>
        </div>

        {/* Main 2-column Cedar Cockpit Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
          {/* Left Stratified Queue Rail (desktop left, stacks cleanly below on mobile) */}
          <div className="order-2 lg:order-1">
            <TriageQueueRail
              config={config}
              activePair={activePair}
              isWarmup={Boolean(activePair?.isWarmup)}
              warmupRemaining={pairData?.warmupRemaining ?? 0}
              needsReveal={needsReveal}
              aiRevealed={aiRevealed}
              campaignProgress={pairData?.progress ?? { reviewed: 0, total: 0 }}
              sessionStats={sessionStats}
            />
          </div>

          {/* Central Active Inspection Area */}
          <div className="order-1 lg:order-2 space-y-4 min-w-0">
            {/* Persistent Inline Warmup Feedback from previous warmup item */}
            {lastWarmupFeedback && (
              <div
                className={`rounded-lg border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
                  lastWarmupFeedback.isCorrect
                    ? "border-success-border bg-success-bg text-foreground"
                    : "border-warning-border bg-warning-bg text-foreground"
                }`}
                data-testid="banner-warmup-feedback"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 font-semibold">
                    <GraduationCap className="w-4 h-4 shrink-0 text-primary" />
                    <span>
                      {lastWarmupFeedback.isCorrect
                        ? "Calibration Warmup: Matched Reference"
                        : "Calibration Warmup: Reference Feedback"}
                    </span>
                  </div>
                  {lastWarmupFeedback.explanation && (
                    <p className="text-xs leading-relaxed text-foreground">
                      {lastWarmupFeedback.explanation}
                    </p>
                  )}
                </div>
                <Button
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
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Skeleton className="h-56" />
                  <Skeleton className="h-56" />
                </div>
                <Skeleton className="h-28" />
              </div>
            ) : !activePair ? (
              <Card className="border-card-border">
                <CardContent className="flex flex-col items-center py-14 text-center">
                  <div className="p-3.5 rounded-full bg-success-bg mb-3">
                    <CheckCircle2 className="w-9 h-9 text-success" />
                  </div>
                  <h2 className="text-xl font-semibold text-foreground mb-1.5">
                    Queue Complete
                  </h2>
                  <p className="text-sm text-muted-foreground max-w-md mb-5">
                    You have reviewed all available items in this campaign. Check your statistics or return to Home for other active campaigns.
                  </p>
                  <div className="flex items-center gap-2 flex-wrap justify-center">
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
              <>
                {/* Warmup Banner */}
                {activePair.isWarmup && (
                  <div
                    className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm text-foreground flex items-center justify-between gap-2 flex-wrap"
                    data-testid="banner-warmup-item"
                  >
                    <span className="inline-flex items-center gap-2">
                      <GraduationCap className="w-4 h-4 text-primary shrink-0" />
                      <span>
                        <strong>Calibration Warmup:</strong> Practice item excluded from stakeholder exports
                        {(pairData?.warmupRemaining ?? 0) > 0
                          ? ` (${pairData!.warmupRemaining} remaining)`
                          : ""}
                        .
                      </span>
                    </span>
                  </div>
                )}

                {/* Two-Stage Human-First Reveal Banner */}
                {!activePair.isWarmup && blinding.aiVisibility === "human_first_reveal" && (
                  <div
                    className={`rounded-lg border px-4 py-3 text-sm flex items-center justify-between gap-3 flex-wrap ${
                      needsReveal
                        ? "border-primary/30 bg-primary/[0.04] text-foreground"
                        : "border-success-border bg-success-bg text-foreground"
                    }`}
                    data-testid="banner-human-first-reveal"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {needsReveal ? (
                        <Lock className="w-4 h-4 text-primary shrink-0" />
                      ) : (
                        <Unlock className="w-4 h-4 text-success shrink-0" />
                      )}
                      <span>
                        {needsReveal ? (
                          <>
                            <strong>Stage 1 of 2 (Blind Judgment):</strong> Commit your independent verdict below to unlock AI reasoning, confidence, and certificate evidence.
                          </>
                        ) : (
                          <>
                            <strong>Stage 2 of 2 (Evidence Unlocked):</strong> Review the AI evidence below and confirm or revise your final vote.
                          </>
                        )}
                      </span>
                    </div>
                    {lockedInitialVote && (
                      <Badge
                        variant="outline"
                        className="font-mono text-xs bg-background"
                        data-testid="badge-initial-vote"
                      >
                        Stage 1: {formatInitialVote(scoring, lockedInitialVote)}
                      </Badge>
                    )}
                  </div>
                )}

                {/* Campaign Instructions */}
                {campaign?.instructions && campaign.instructions.trim() !== "" && (
                  <Accordion type="multiple" {...panelProps("instructions")}>
                    <AccordionItem value="instructions" className="border rounded-lg px-4 bg-card">
                      <AccordionTrigger className="hover:no-underline py-2.5">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <FileText className="w-4 h-4 text-muted-foreground" />
                          <span>Campaign Instructions</span>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="pb-3.5">
                        <div className="text-sm text-muted-foreground whitespace-pre-wrap bg-muted/40 rounded-md p-3">
                          {campaign.instructions}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                )}

                {/* Active Inspection Evidence Cards */}
                {scoring.mode === "exclusion" ? (
                  <div className={`grid grid-cols-1 ${isOneSidedUnmapped ? "" : "md:grid-cols-2"} gap-4`}>
                    <ExclusionMembersCard
                      members={exclusionMembers}
                      flagged={exclusionFlagged}
                      onToggle={toggleExclusion}
                      disabled={isSubmitting}
                    />
                    {!isOneSidedUnmapped && (
                      <EntityCard
                        type="target"
                        text={activePair.targetText || activePair.targetId || ""}
                        dataset={activePair.targetDataset || "Anchor"}
                        id={activePair.targetId || "-"}
                        metadata={activePair.targetMetadata as Record<string, unknown> | null}
                        display={display}
                        badgeLabel={anchorBadgeLabel(activePair.targetDataset)}
                      />
                    )}
                  </div>
                ) : isOneSidedUnmapped ? (
                  <EntityCard
                    type="source"
                    text={activePair.sourceText}
                    dataset={activePair.sourceDataset}
                    id={activePair.sourceId}
                    metadata={activePair.sourceMetadata as Record<string, unknown> | null}
                    display={display}
                    oneSidedNotice
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <EntityCard
                      type="source"
                      text={activePair.sourceText}
                      dataset={activePair.sourceDataset}
                      id={activePair.sourceId}
                      metadata={activePair.sourceMetadata as Record<string, unknown> | null}
                      display={display}
                    />
                    <EntityCard
                      type="target"
                      text={activePair.targetText || activePair.targetId || ""}
                      dataset={activePair.targetDataset || "Target"}
                      id={activePair.targetId || "-"}
                      metadata={activePair.targetMetadata as Record<string, unknown> | null}
                      display={display}
                    />
                  </div>
                )}

                {/* Unlocked Certificate Surface (non-certificate_review modes) */}
                {scoring.mode !== "certificate_review" && certEntries.length > 0 && (
                  <Card className="border-card-border" data-testid="card-pair-certificate">
                    <CardContent className="p-3.5 text-xs space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                        Resolution Certificate
                      </p>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                        {certEntries.map((entry) => (
                          <div key={entry.key} className="flex items-baseline gap-1.5 min-w-0">
                            <dt className="text-muted-foreground font-medium shrink-0">{entry.label}:</dt>
                            <dd className="text-foreground font-mono text-[11px] break-words min-w-0">
                              {entry.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </CardContent>
                  </Card>
                )}

                {/* Unlocked AI Reasoning Panel */}
                {(activePair.llmReasoning || activePair.llmConfidence !== null) && (
                  <Card className="border-card-border bg-muted/20" data-testid="card-llm-reasoning">
                    <CardContent className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                          <Bot className="w-4 h-4 text-primary" />
                          <span>AI Assessment</span>
                          {activePair.llmModel && (
                            <Badge variant="outline" className="text-[11px] font-mono">
                              {activePair.llmModel}
                            </Badge>
                          )}
                        </div>
                        {activePair.llmConfidence !== null && Number.isFinite(activePair.llmConfidence) && (
                          <div className="flex items-center gap-2 text-xs">
                            <span className="text-muted-foreground">Confidence</span>
                            <div className="w-20 h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary"
                                style={{ width: `${Math.min(100, Math.max(0, activePair.llmConfidence * 100))}%` }}
                              />
                            </div>
                            <span className="font-mono font-semibold tabular-nums">
                              {(activePair.llmConfidence * 100).toFixed(0)}%
                            </span>
                          </div>
                        )}
                      </div>
                      {activePair.llmReasoning && (
                        <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed bg-background rounded-md border border-border p-3">
                          {activePair.llmReasoning}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}

                {/* Decision Deck Card: Scoring Controls first above the fold, inline reason chips right below */}
                <Card className="border-card-border" data-testid="card-decision-deck">
                  <CardContent className="p-4 space-y-3.5">
                    {/* Scoring Controls across all 7 modes */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {needsReveal
                            ? "Stage 1: Select your independent verdict to unlock AI evidence"
                            : "Select your final verdict"}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1.5 text-xs text-muted-foreground"
                          onClick={handleSkip}
                          disabled={isSubmitting}
                          data-testid="button-skip"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                          Skip
                        </Button>
                      </div>

                      <ScoringControls
                        key={activePair.id}
                        scoring={scoring}
                        isSubmitting={isSubmitting}
                        requireReasonOnReject={
                          !needsReveal &&
                          !activePair.isWarmup &&
                          reasonTaxonomy.enabled &&
                          reasonTaxonomy.requireReasonOnReject
                        }
                        stageActionLabel={
                          needsReveal ? "Lock Initial Judgment & Reveal AI" : undefined
                        }
                        binaryValue={pendingVote?.type === "binary" ? pendingVote.value : null}
                        onBinarySelect={handleBinaryVote}
                        numericValue={pendingVote?.type === "numeric" ? pendingVote.value : null}
                        onNumericSelect={handleNumericVote}
                        members={partitionMembers}
                        onPartitionSelect={handlePartitionVote}
                        exclusionMemberCount={exclusionMembers.length}
                        exclusionExcludedCount={exclusionExcludedIds.length}
                        onExclusionSubmit={handleExclusionSubmit}
                        candidates={activePair.candidates}
                        candidateValue={
                          pendingVote?.type === "candidate_selection" ? pendingVote.value : null
                        }
                        onCandidateSelect={handleCandidateVote}
                        sssomValue={
                          pendingVote?.type === "sssom_relation" ? pendingVote.value : null
                        }
                        onSssomSelect={handleSssomVote}
                        resolutionCertificate={activePair.resolutionCertificate}
                        certificateValue={
                          pendingVote?.type === "certificate_review" ? pendingVote.value : null
                        }
                        onCertificateSelect={handleCertificateVote}
                      />
                    </div>

                    {/* Inline Quick Reason Taxonomy Selector */}
                    {showReasonChipsInline && (
                      <>
                        <Separator />
                        <div className="space-y-2" data-testid="reason-taxonomy-selector">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              Override / Rejection Reason Codes
                            </span>
                            {reasonTaxonomy.requireReasonOnReject && !needsReveal && (
                              <span className="text-xs text-destructive font-medium">
                                Required when rejecting or disagreeing
                              </span>
                            )}
                          </div>
                          {reasonAlertMessage && (
                            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive flex items-center gap-2">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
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
                                  className="h-7 px-2.5 text-xs"
                                  onClick={() => toggleReasonCode(rc.code)}
                                  data-testid={`button-reason-${rc.code}`}
                                >
                                  {rc.label}
                                </Button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Optional inline alternative / notes summary strip */}
                    {(display.showAlternatives || reviewerNotes.trim().length > 0) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {display.showAlternatives && (
                          <div className="space-y-1">
                            <Label htmlFor="input-expert-code" className="text-xs text-muted-foreground">
                              Alternative Identifier (optional)
                            </Label>
                            <Input
                              id="input-expert-code"
                              value={expertSelectedCode ?? ""}
                              onChange={(e) =>
                                setExpertSelectedCode(e.target.value.trim() === "" ? null : e.target.value)
                              }
                              placeholder="Enter replacement identifier..."
                              maxLength={128}
                              className="h-8 text-xs"
                              data-testid="input-expert-code"
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <Label htmlFor="input-reviewer-notes" className="text-xs text-muted-foreground">
                            Quick Note (optional)
                          </Label>
                          <Textarea
                            id="input-reviewer-notes"
                            placeholder="Add rationale..."
                            value={reviewerNotes}
                            onChange={(e) => setReviewerNotes(e.target.value)}
                            className="resize-none text-xs min-h-[32px]"
                            rows={1}
                            maxLength={500}
                            data-testid="input-reviewer-notes"
                          />
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Slide-Over Right Drawer for Reason Codes, Notes & AI/Certificate Metadata */}
      <EvidenceReasonDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        config={config}
        activePair={activePair}
        needsReveal={needsReveal}
        aiRevealed={aiRevealed}
        selectedReasonCodes={selectedReasonCodes}
        onToggleReasonCode={toggleReasonCode}
        reasonAlertMessage={reasonAlertMessage}
        expertSelectedCode={expertSelectedCode}
        onExpertSelectedCodeChange={setExpertSelectedCode}
        reviewerNotes={reviewerNotes}
        onReviewerNotesChange={setReviewerNotes}
      />

      {/* Vote Confirmation Dialog */}
      <AlertDialog open={!!pendingVote} onOpenChange={() => setPendingVote(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {needsReveal ? "Lock Stage 1 Judgment & Reveal Evidence" : "Confirm Final Vote"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  {needsReveal
                    ? "Stage 1 will lock your independent judgment and unlock AI reasoning and certificate evidence:"
                    : "You are about to submit your final vote:"}
                </p>
                <p className="text-xl font-semibold text-center text-foreground py-2 rounded-md bg-muted/50">
                  {formatPendingVoteChoice(scoring, pendingVote)}
                </p>
                {selectedReasonCodes.length > 0 && (
                  <div className="text-xs text-muted-foreground space-y-1">
                    <strong className="text-foreground">Reason codes:</strong>
                    <div className="flex flex-wrap gap-1">
                      {selectedReasonCodes.map((code) => (
                        <Badge key={code} variant="secondary" className="text-[11px]">
                          {reasonLabelByCode.get(code) ?? code}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  <strong className="text-foreground">Notes:</strong>{" "}
                  {reviewerNotes.trim() || "No notes"}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmVote}
              disabled={voteMutation.isPending || revealMutation.isPending}
              data-testid="button-confirm-vote"
            >
              {revealMutation.isPending
                ? "Locking..."
                : voteMutation.isPending
                  ? "Submitting..."
                  : needsReveal
                    ? "Lock & Reveal AI"
                    : "Submit Final Vote"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Skip Confirmation Dialog */}
      <AlertDialog open={pendingSkip} onOpenChange={() => setPendingSkip(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Skip This Item?</AlertDialogTitle>
            <AlertDialogDescription>
              This item will be removed from your active queue.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSkip} disabled={skipMutation.isPending}>
              {skipMutation.isPending ? "Skipping..." : "Skip Item"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
