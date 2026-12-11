import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useLocation, Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { getConfirmBeforeSubmit, setConfirmBeforeSubmit } from "@/lib/reviewPreferences";
import { ScoringControls } from "@/components/ScoringControls";
import {
  CertificateAndAiPane,
  CandidatesOrMembersPane,
  EntityEvidencePane,
  ExclusionMembersPane,
} from "@/components/competition/EvidenceWorkbenchPanes";
import {
  formatInitialVoteSummary,
  formatPendingVoteLabel,
  humanizeIdentifier,
  isRejectionOrOverrideVote,
  type PendingVotePayload,
} from "@/lib/competitionHelpers";
import {
  SkipForward,
  ArrowLeft,
  Keyboard,
  Zap,
  CheckCircle2,
  AlertCircle,
  FileText,
  History,
  Lock,
  Unlock,
  GraduationCap,
  X,
} from "lucide-react";
import type {
  Campaign,
  CandidateOption,
  CandidateVotePayload,
  CertificateVotePayload,
  Pair,
  SssomVoteValue,
} from "@shared/schema";
import type { WarmupFeedback } from "@shared/statsTypes";
import type { CampaignConfig, ScoringMode } from "@shared/campaignConfig";
import { DEFAULT_CAMPAIGN_CONFIG, resolveCampaignConfig } from "@shared/campaignConfig";
import { parseMembers } from "@shared/members";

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

function anchorBadgeLabel(dataset: string | null | undefined): string {
  const raw = (dataset ?? "").trim();
  if (!raw) return "Anchor";
  const d = raw.toLowerCase();
  if (d === "proposed_concept") return "Proposed Concept";
  if (d.includes("cde")) return "Matched CDE";
  const spaced = raw.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function CompactKeyboardHints({ scoring }: { scoring: CampaignConfig["scoring"] }) {
  if (scoring.mode === "binary") {
    const { labels } = scoring.binary;
    return (
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
        <Keyboard className="w-3 h-3 shrink-0" />
        <span>
          <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">Left</kbd>{" "}
          {labels.negative}
        </span>
        <span>
          <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">U</kbd>{" "}
          {labels.neutral}
        </span>
        <span>
          <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">Right</kbd>{" "}
          {labels.positive}
        </span>
        <span>
          <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">Down</kbd> Skip
        </span>
      </div>
    );
  }
  if (scoring.mode === "numeric") {
    const lo = Math.max(scoring.numeric.min, 1);
    const hi = Math.min(scoring.numeric.max, 9);
    return (
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
        <Keyboard className="w-3 h-3 shrink-0" />
        <span>
          <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">
            {lo}-{hi}
          </kbd>{" "}
          Score
        </span>
        <span>
          <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">Down</kbd> Skip
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
      <Keyboard className="w-3 h-3 shrink-0" />
      <span>
        <kbd className="px-1 py-0.5 bg-muted rounded font-mono text-[10px]">Down</kbd> Skip item
      </span>
    </div>
  );
}

export default function ReviewPage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const reasonSectionRef = useRef<HTMLDivElement | null>(null);

  const [sessionStats, setSessionStats] = useState({ reviewCount: 0, streak: 0 });
  const [expertSelectedCode, setExpertSelectedCode] = useState<string | null>(null);
  const [certSuggestedId, setCertSuggestedId] = useState("");
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [selectedReasonCodes, setSelectedReasonCodes] = useState<string[]>([]);
  const [reasonValidationError, setReasonValidationError] = useState<string | null>(null);
  const [lastWarmupFeedback, setLastWarmupFeedback] = useState<WarmupFeedback | null>(null);
  const [revealedOverride, setRevealedOverride] = useState<{
    pairId: string;
    pair: Pair;
    aiRevealed: boolean;
    initialVote: Record<string, unknown> | null;
  } | null>(null);

  const [pendingVote, setPendingVote] = useState<PendingVotePayload | null>(null);
  const [pendingSkip, setPendingSkip] = useState(false);

  const [exclusionFlagged, setExclusionFlagged] = useState<Record<string, boolean>>({});
  const toggleExclusion = useCallback((id: string) => {
    setExclusionFlagged((f) => ({ ...f, [id]: !f[id] }));
  }, []);

  const { data: campaign } = useQuery<Campaign>({
    queryKey: [`/api/campaigns/${campaignId}`, "detail", campaignId],
    enabled: !!campaignId,
  });

  const config = resolveCampaignConfig(campaign?.config ?? DEFAULT_CAMPAIGN_CONFIG);
  const { scoring, display, blinding, reasonTaxonomy, consensus } = config;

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
  const exclusionExcludedIds = exclusionMembers
    .filter((m) => exclusionFlagged[m.id])
    .map((m) => m.id);

  useEffect(() => {
    setExclusionFlagged({});
    setSelectedReasonCodes([]);
    setReasonValidationError(null);
    setCertSuggestedId("");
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
        description: "AI evidence and certificate are now unlocked. Review and submit your final vote.",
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
      setCertSuggestedId("");
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonValidationError(null);
      setRevealedOverride(null);
      if (data?.warmupFeedback) {
        setLastWarmupFeedback(data.warmupFeedback);
        toast({
          title: data.warmupFeedback.isCorrect
            ? "Warmup matches reference"
            : "Warmup calibration feedback",
          description:
            data.warmupFeedback.explanation ||
            "Review the calibration note before continuing.",
          duration: 3500,
        });
      } else {
        setLastWarmupFeedback(null);
        toast({
          title: "Vote recorded",
          description: "Loaded next item in your queue.",
          duration: 1500,
        });
      }
      refetchPair();
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (error: Error) => {
      toast({
        title: "Vote not recorded",
        description: error?.message || "Failed to submit vote. Please try again.",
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
      setCertSuggestedId("");
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonValidationError(null);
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

  const validateReasonGate = useCallback(
    (payload: PendingVotePayload): boolean => {
      if (
        !activePair ||
        activePair.isWarmup ||
        needsReveal ||
        !reasonTaxonomy.enabled ||
        !reasonTaxonomy.requireReasonOnReject
      ) {
        setReasonValidationError(null);
        return true;
      }
      if (isRejectionOrOverrideVote(payload, consensus) && selectedReasonCodes.length === 0) {
        const msg = "Select at least one override or rejection reason code before submitting.";
        setReasonValidationError(msg);
        reasonSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        toast({
          title: "Reason code required",
          description: msg,
          variant: "destructive",
        });
        return false;
      }
      setReasonValidationError(null);
      return true;
    },
    [activePair, needsReveal, reasonTaxonomy, consensus, selectedReasonCodes.length, toast],
  );

  const dispatchPayload = useCallback(
    (payload: PendingVotePayload) => {
      if (!activePair) return;
      if (!validateReasonGate(payload)) return;

      if (needsReveal) {
        const initialVote: Record<string, unknown> =
          payload.type === "binary"
            ? { scoreBinary: payload.value }
            : payload.type === "numeric"
              ? { scoreNumeric: payload.value }
              : payload.type === "partition"
                ? { scorePartition: { groups: payload.value } }
                : payload.type === "exclusion"
                  ? { scoreExclusion: { excluded: payload.value } }
                  : payload.type === "candidate_selection"
                    ? { scoreCandidate: payload.value }
                    : payload.type === "sssom_relation"
                      ? { scoreSssom: payload.value }
                      : { scoreCertificate: payload.value };
        revealMutation.mutate({ pairId: activePair.id, initialVote });
        return;
      }

      voteMutation.mutate({
        pairId: activePair.id,
        scoreBinary: payload.type === "binary" ? payload.value : null,
        scoreNumeric: payload.type === "numeric" ? payload.value : null,
        scorePartition: payload.type === "partition" ? { groups: payload.value } : null,
        scoreExclusion: payload.type === "exclusion" ? { excluded: payload.value } : null,
        scoreCandidate: payload.type === "candidate_selection" ? payload.value : null,
        scoreSssom: payload.type === "sssom_relation" ? payload.value : null,
        scoreCertificate: payload.type === "certificate_review" ? payload.value : null,
        reasonCodes: reasonList,
        scoringMode: scoring.mode,
        expertCode: expertSelectedCode,
        notes: reviewerNotes,
      });
    },
    [
      activePair,
      validateReasonGate,
      needsReveal,
      revealMutation,
      voteMutation,
      reasonList,
      scoring.mode,
      expertSelectedCode,
      reviewerNotes,
    ],
  );

  const queueOrDispatch = useCallback(
    (payload: PendingVotePayload) => {
      if (!activePair) return;
      if (!validateReasonGate(payload)) return;
      if (confirmBeforeSubmit) setPendingVote(payload);
      else dispatchPayload(payload);
    },
    [activePair, validateReasonGate, confirmBeforeSubmit, dispatchPayload],
  );

  const handleBinaryVote = useCallback(
    (score: "match" | "no_match" | "unsure") => queueOrDispatch({ type: "binary", value: score }),
    [queueOrDispatch],
  );
  const handleNumericVote = useCallback(
    (score: number) => queueOrDispatch({ type: "numeric", value: score }),
    [queueOrDispatch],
  );
  const handlePartitionVote = useCallback(
    (groups: string[][]) => queueOrDispatch({ type: "partition", value: groups }),
    [queueOrDispatch],
  );
  const handleExclusionSubmit = useCallback(() => {
    const excluded = exclusionMembers.filter((m) => exclusionFlagged[m.id]).map((m) => m.id);
    queueOrDispatch({ type: "exclusion", value: excluded });
  }, [exclusionMembers, exclusionFlagged, queueOrDispatch]);
  const handleCandidateVote = useCallback(
    (payload: CandidateVotePayload) => queueOrDispatch({ type: "candidate_selection", value: payload }),
    [queueOrDispatch],
  );
  const handleSssomVote = useCallback(
    (value: SssomVoteValue) => queueOrDispatch({ type: "sssom_relation", value }),
    [queueOrDispatch],
  );
  const handleCertificateVote = useCallback(
    (payload: CertificateVotePayload) => {
      const trimmed = certSuggestedId.trim();
      const enriched: CertificateVotePayload =
        payload.verdict === "wrong_node" && trimmed
          ? { verdict: payload.verdict, suggestedId: trimmed }
          : payload;
      queueOrDispatch({ type: "certificate_review", value: enriched });
    },
    [certSuggestedId, queueOrDispatch],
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
    dispatchPayload(pendingVote);
    setPendingVote(null);
  }, [pendingVote, activePair, dispatchPayload]);

  const confirmSkip = useCallback(() => {
    if (!activePair) return;
    submitSkip();
    setPendingSkip(false);
  }, [activePair, submitSkip]);

  const cancelPendingAction = useCallback(() => {
    setPendingVote(null);
    setPendingSkip(false);
  }, []);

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
      if (activeTag === "TEXTAREA" || activeTag === "INPUT") return;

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

  const consensusProgress = pairData?.progress
    ? Math.round((pairData.progress.reviewed / Math.max(pairData.progress.total, 1)) * 100)
    : 0;
  const isSubmitting =
    voteMutation.isPending || skipMutation.isPending || revealMutation.isPending;

  const reasonLabelByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const rc of reasonTaxonomy.codes) map.set(rc.code, rc.label);
    return map;
  }, [reasonTaxonomy.codes]);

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
                This campaign does not exist or has not been shared with you. Ask an owner for a
                join link to get access.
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
            <h2 className="text-lg font-medium text-foreground mb-2">Unable to Load Review</h2>
            <p className="text-sm text-muted-foreground text-center mb-4">
              There was an error loading the review workbench. Please try again.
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
    <div className="min-h-screen lg:h-screen bg-[#FAFBFD] flex flex-col lg:overflow-hidden">
      {/* Compact Dual-Progress Workbench Header */}
      <header className="bg-white border-b border-border px-4 py-2.5 flex-shrink-0">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setLocation("/")}
              data-testid="button-back-home"
              aria-label="Back to home"
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1
                  className="text-base font-semibold text-[#0B152D] truncate"
                  data-testid="text-campaign-title"
                >
                  {campaign?.name || "Evidence Workbench"}
                </h1>
                <Badge variant="outline" className="text-[10px] font-medium">
                  {humanizeIdentifier(scoring.mode)}
                </Badge>
                {blinding.aiVisibility !== "always_show" && (
                  <Badge
                    variant="outline"
                    className="text-[10px] border-[#113682]/30 text-[#113682]"
                  >
                    {humanizeIdentifier(blinding.aiVisibility)}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Dual Progress: Personal Queue/Warmup vs Campaign Consensus */}
          <div className="flex items-center gap-4 flex-wrap text-xs">
            <div
              className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#FAFBFD] border border-border"
              data-testid="panel-personal-progress"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#005B33]" />
              <span className="font-medium text-foreground" data-testid="text-session-reviews">
                Your session: {sessionStats.reviewCount}
              </span>
              {sessionStats.streak > 1 && (
                <span
                  className="inline-flex items-center gap-0.5 text-amber-700 font-medium"
                  data-testid="text-session-streak"
                >
                  <Zap className="w-3 h-3" />
                  {sessionStats.streak}
                </span>
              )}
              {(activePair?.isWarmup || (pairData?.warmupRemaining ?? 0) > 0) && (
                <Badge
                  variant="secondary"
                  className="text-[10px] bg-[#113682]/10 text-[#113682] border-0"
                  data-testid="badge-warmup-remaining"
                >
                  <GraduationCap className="w-3 h-3 mr-1" />
                  Warmup: {pairData?.warmupRemaining ?? 1} left
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2 min-w-[210px]" data-testid="panel-consensus-progress">
              <div className="flex-1">
                <div className="flex items-center justify-between gap-2 text-[11px] mb-0.5">
                  <span className="text-muted-foreground whitespace-nowrap">Campaign consensus</span>
                  <span className="font-mono tabular-nums text-foreground whitespace-nowrap" data-testid="text-progress">
                    {pairData?.progress?.reviewed ?? 0}/{pairData?.progress?.total ?? 0}
                    <span className="text-muted-foreground ml-1" data-testid="text-progress-percent">
                      ({consensusProgress}%)
                    </span>
                  </span>
                </div>
                <Progress value={consensusProgress} className="h-1.5" />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {campaign?.instructions && campaign.instructions.trim() !== "" && (
                <Dialog>
                  <DialogTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs gap-1"
                      data-testid="button-open-instructions"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Instructions
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Campaign Instructions</DialogTitle>
                      <DialogDescription>{campaign.name}</DialogDescription>
                    </DialogHeader>
                    <div className="text-sm text-foreground whitespace-pre-wrap bg-muted/40 rounded-md p-3 border border-border">
                      {campaign.instructions}
                    </div>
                  </DialogContent>
                </Dialog>
              )}
              <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1">
                <Link href="/vote-history">
                  <History className="w-3.5 h-3.5" />
                  History
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Workbench Area */}
      <main className="flex-1 min-h-0 max-w-[1440px] w-full mx-auto p-3 flex flex-col gap-2.5 lg:overflow-hidden">
        {/* Inline Warmup Feedback from previous warmup vote */}
        {lastWarmupFeedback && (
          <div
            className={`rounded-md border px-3.5 py-2 text-xs flex items-center justify-between gap-3 flex-shrink-0 ${
              lastWarmupFeedback.isCorrect
                ? "border-[#005B33]/30 bg-[#005B33]/5 text-[#005B33]"
                : "border-amber-500/40 bg-amber-50 text-amber-950"
            }`}
            data-testid="banner-warmup-feedback"
          >
            <div className="flex items-center gap-2 min-w-0">
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span className="truncate">
                <strong>
                  {lastWarmupFeedback.isCorrect
                    ? "Previous warmup matched reference."
                    : "Previous warmup calibration note:"}
                </strong>{" "}
                {lastWarmupFeedback.explanation || "Compare against the reference protocol."}
              </span>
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

        {/* Active Warmup OR Stage 1/2 Human-First Reveal Status Strip */}
        {activePair?.isWarmup && (
          <div
            className="rounded-md border border-[#113682]/30 bg-[#113682]/5 px-3.5 py-2 text-xs text-[#0B152D] flex items-center justify-between gap-2 flex-shrink-0"
            data-testid="banner-warmup-item"
          >
            <span className="flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[#113682] shrink-0" />
              <span>
                <strong>Calibration Warmup:</strong> Practice item with immediate reference
                feedback. Excluded from live consensus exports.
              </span>
            </span>
            {(pairData?.warmupRemaining ?? 0) > 0 && (
              <Badge variant="outline" className="text-[10px] font-mono bg-white">
                {pairData!.warmupRemaining} remaining
              </Badge>
            )}
          </div>
        )}

        {activePair && !activePair.isWarmup && blinding.aiVisibility === "human_first_reveal" && (
          <div
            className={`rounded-md border px-3.5 py-2 text-xs flex items-center justify-between gap-2 flex-wrap flex-shrink-0 ${
              needsReveal
                ? "border-amber-500/40 bg-amber-50/80 text-amber-950"
                : "border-[#005B33]/30 bg-[#005B33]/5 text-[#005B33]"
            }`}
            data-testid="banner-human-first-reveal"
          >
            <span className="flex items-center gap-2">
              {needsReveal ? (
                <Lock className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Unlock className="w-3.5 h-3.5 shrink-0" />
              )}
              {needsReveal ? (
                <span>
                  <strong>Stage 1 of 2 (Independent Judgment):</strong> Choose your initial
                  judgment on the right to lock it and reveal AI reasoning, certificate, and
                  candidate scores.
                </span>
              ) : (
                <span>
                  <strong>Stage 2 of 2 (AI Evidence Unlocked):</strong> Inspect the unlocked AI
                  evidence below, adjust your choice if needed, and submit your final vote.
                </span>
              )}
            </span>
            {lockedInitialVote && (
              <Badge
                variant="outline"
                className="text-[11px] bg-white border-[#005B33]/30 text-[#0B152D]"
                data-testid="badge-initial-vote"
              >
                Stage 1 locked: {formatInitialVoteSummary(scoring, lockedInitialVote)}
              </Badge>
            )}
          </div>
        )}

        {pairLoading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3">
              <Skeleton className="h-52" />
              <Skeleton className="h-52" />
              <Skeleton className="h-52" />
              <Skeleton className="h-52" />
            </div>
            <Skeleton className="lg:col-span-4 h-96" />
          </div>
        ) : !activePair ? (
          <Card className="border-card-border bg-white my-auto max-w-lg mx-auto w-full">
            <CardContent className="flex flex-col items-center py-14 text-center">
              <div className="p-3.5 rounded-full bg-[#005B33]/10 mb-3">
                <CheckCircle2 className="w-9 h-9 text-[#005B33]" />
              </div>
              <h2 className="text-lg font-semibold text-[#0B152D] mb-1.5">All Caught Up</h2>
              <p className="text-sm text-muted-foreground max-w-sm mb-5">
                You have reviewed all available items in this campaign. Check back later or inspect
                your vote history.
              </p>
              <div className="flex items-center gap-2">
                <Button onClick={() => setLocation("/")} data-testid="button-back-to-campaigns">
                  Back to Campaigns
                </Button>
                <Button asChild variant="outline">
                  <Link href="/vote-history">Vote History</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
            {/* Left + Center Multi-Pane Evidence Canvas (8 cols) */}
            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 lg:grid-rows-2 gap-3 min-h-0">
              {scoring.mode === "exclusion" ? (
                <>
                  <ExclusionMembersPane
                    members={exclusionMembers}
                    flagged={exclusionFlagged}
                    onToggle={toggleExclusion}
                    disabled={isSubmitting}
                  />
                  <EntityEvidencePane
                    type="target"
                    text={activePair.targetText}
                    dataset={activePair.targetDataset}
                    id={activePair.targetId}
                    metadata={activePair.targetMetadata}
                    display={display}
                    badgeLabel={anchorBadgeLabel(activePair.targetDataset)}
                    itemShape={activePair.itemShape}
                  />
                </>
              ) : (
                <>
                  <EntityEvidencePane
                    type="source"
                    text={activePair.sourceText}
                    dataset={activePair.sourceDataset}
                    id={activePair.sourceId}
                    metadata={activePair.sourceMetadata}
                    display={display}
                    itemShape={activePair.itemShape}
                  />
                  <EntityEvidencePane
                    type="target"
                    text={activePair.targetText}
                    dataset={activePair.targetDataset}
                    id={activePair.targetId}
                    metadata={activePair.targetMetadata}
                    display={display}
                    itemShape={activePair.itemShape}
                  />
                </>
              )}

              <CertificateAndAiPane
                pair={activePair}
                aiVisibility={blinding.aiVisibility}
                needsReveal={needsReveal}
              />

              <CandidatesOrMembersPane
                pair={activePair}
                members={partitionMembers}
                needsReveal={needsReveal}
                isCandidateMode={scoring.mode === "candidate_selection"}
                selectedCandidateId={
                  pendingVote?.type === "candidate_selection" ? pendingVote.value.selectedId : null
                }
                onSelectCandidate={(cand: CandidateOption) =>
                  handleCandidateVote({ selectedId: cand.id, disposition: "selected" })
                }
              />
            </div>

            {/* Right-Docked Decision & Controls Pane (4 cols) */}
            <Card className="lg:col-span-4 border-card-border bg-white flex flex-col min-h-0 overflow-hidden">
              <CardHeader className="px-3.5 py-2.5 border-b border-border/70 bg-[#FAFBFD] flex-shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wide text-[#0B152D]">
                    {needsReveal ? "Stage 1: Initial Judgment" : "Decision Controls"}
                  </CardTitle>
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      needsReveal
                        ? "border-amber-500/40 bg-amber-50 text-amber-800"
                        : "border-[#113682]/30 text-[#113682]"
                    }`}
                  >
                    {needsReveal ? "Locks & Reveals AI" : "Final Vote"}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="p-3.5 flex-1 min-h-0 overflow-y-auto space-y-3.5">
                {/* Primary Scoring Controls */}
                <ScoringControls
                  key={activePair.id}
                  scoring={scoring}
                  isSubmitting={isSubmitting}
                  compact
                  hideCertificateCard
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
                  sssomValue={pendingVote?.type === "sssom_relation" ? pendingVote.value : null}
                  onSssomSelect={handleSssomVote}
                  resolutionCertificate={activePair.resolutionCertificate}
                  certificateValue={
                    pendingVote?.type === "certificate_review" ? pendingVote.value : null
                  }
                  onCertificateSelect={handleCertificateVote}
                />

                {/* Certificate wrong_node optional replacement ID */}
                {scoring.mode === "certificate_review" && !needsReveal && (
                  <div className="space-y-1">
                    <Label htmlFor="input-cert-suggested-id" className="text-xs text-muted-foreground">
                      Suggested replacement ID (for Wrong Node)
                    </Label>
                    <Input
                      id="input-cert-suggested-id"
                      value={certSuggestedId}
                      onChange={(e) => setCertSuggestedId(e.target.value)}
                      placeholder="e.g., CHEBI:17761"
                      className="h-8 text-xs font-mono"
                      maxLength={128}
                      data-testid="input-certificate-suggested-id"
                    />
                  </div>
                )}

                {/* Reason Taxonomy Selector */}
                {reasonTaxonomy.enabled &&
                  reasonTaxonomy.codes.length > 0 &&
                  !activePair.isWarmup && (
                    <div
                      ref={reasonSectionRef}
                      className={`rounded-md border p-2.5 space-y-2 ${
                        reasonValidationError
                          ? "border-[#E21C52] bg-[#E21C52]/5"
                          : "border-border bg-[#FAFBFD]"
                      }`}
                      data-testid="reason-taxonomy-selector"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-foreground">
                          Override / Rejection Reasons
                        </span>
                        {reasonTaxonomy.requireReasonOnReject && !needsReveal && (
                          <Badge
                            variant="outline"
                            className="text-[10px] border-[#E21C52]/40 text-[#E21C52]"
                          >
                            Required on reject
                          </Badge>
                        )}
                      </div>
                      {reasonValidationError && (
                        <p className="text-[11px] font-medium text-[#E21C52]" role="alert">
                          {reasonValidationError}
                        </p>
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
                              className="h-7 px-2 text-[11px] font-normal"
                              onClick={() => {
                                setReasonValidationError(null);
                                setSelectedReasonCodes((prev) =>
                                  prev.includes(rc.code)
                                    ? prev.filter((c) => c !== rc.code)
                                    : [...prev, rc.code],
                                );
                              }}
                              data-testid={`button-reason-${rc.code}`}
                            >
                              {rc.label}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* Optional Alternative ID */}
                {display.showAlternatives && (
                  <div className="space-y-1">
                    <Label htmlFor="input-expert-code" className="text-xs font-medium">
                      Suggest alternative match (optional)
                    </Label>
                    <Input
                      id="input-expert-code"
                      value={expertSelectedCode ?? ""}
                      onChange={(e) =>
                        setExpertSelectedCode(
                          e.target.value.trim() === "" ? null : e.target.value,
                        )
                      }
                      placeholder="Type replacement identifier..."
                      className="h-8 text-xs font-mono"
                      maxLength={128}
                      data-testid="input-expert-code"
                    />
                  </div>
                )}

                {/* Compact Reviewer Notes */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="input-reviewer-notes" className="text-xs font-medium">
                      Reviewer notes (optional)
                    </Label>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {reviewerNotes.length}/500
                    </span>
                  </div>
                  <Textarea
                    id="input-reviewer-notes"
                    placeholder="Add brief rationale..."
                    value={reviewerNotes}
                    onChange={(e) => setReviewerNotes(e.target.value)}
                    className="resize-none text-xs"
                    rows={2}
                    maxLength={500}
                    data-testid="input-reviewer-notes"
                  />
                </div>
              </CardContent>

              {/* Docked Footer: Skip + Confirm Toggle + Keyboard Shortcuts */}
              <div className="px-3.5 py-2.5 border-t border-border bg-[#FAFBFD] space-y-2 flex-shrink-0">
                <div className="flex items-center justify-between gap-2">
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
                      Confirm submit
                    </Label>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 gap-1.5 text-xs text-muted-foreground"
                    onClick={handleSkip}
                    disabled={isSubmitting}
                    data-testid="button-skip"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    Skip
                  </Button>
                </div>
                <CompactKeyboardHints scoring={scoring} />
              </div>
            </Card>
          </div>
        )}
      </main>

      {/* Vote / Stage 1 Confirmation Dialog */}
      <AlertDialog open={!!pendingVote} onOpenChange={() => setPendingVote(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {needsReveal ? "Lock Initial Judgment & Reveal Evidence" : "Confirm Final Vote"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>
                  {needsReveal
                    ? "Stage 1 will persist your independent choice and unlock AI reasoning, ResolutionCertificate, and candidate scores:"
                    : "You are about to submit your final decision:"}
                </p>
                <p className="text-xl font-semibold text-center text-[#0B152D] py-2 bg-[#FAFBFD] rounded-md border border-border">
                  {pendingVote ? formatPendingVoteLabel(scoring, pendingVote) : ""}
                </p>
                {selectedReasonCodes.length > 0 && !needsReveal && (
                  <div className="text-xs space-y-1">
                    <strong className="text-foreground">Selected reason codes:</strong>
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
                  <strong>Notes:</strong> {reviewerNotes.trim() || "None"}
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
                    ? "Lock initial judgment & reveal evidence"
                    : "Submit final vote"}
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
              This item will be removed from your active queue for this session.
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
