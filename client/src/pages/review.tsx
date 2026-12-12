import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { classifyReviewError } from "@/lib/reviewError";
import { ScoringControls, type BinaryValue } from "@/components/ScoringControls";
import {
  InlineAiEvidencePanel,
  ReviewEvidenceCard,
} from "@/components/competition/ReviewEvidenceCard";
import {
  buildInitialVoteBody,
  formatApiError,
  formatDraftVoteSummary,
  formatInitialVoteSummary,
  formatScoringModeLabel,
  formatWarmupExpected,
  getCandidateDispositionForKey,
  isClientRejectionVote,
  parseInitialVoteToDraft,
  readJsonOrThrow,
  type DraftVote,
} from "@/lib/competitionHelpers";
import {
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  GraduationCap,
  Keyboard,
  Loader2,
  Lock,
  MessageSquarePlus,
  SkipForward,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import {
  CERTIFICATE_VERDICT_VALUES,
  SSSOM_VOTE_VALUES,
  type Campaign,
  type CandidateVotePayload,
  type CertificateVotePayload,
  type Pair,
  type SssomVoteValue,
} from "@shared/schema";
import {
  DEFAULT_CAMPAIGN_CONFIG,
  resolveCampaignConfig,
  type ScoringMode,
} from "@shared/campaignConfig";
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
  const [reasonValidationError, setReasonValidationError] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(true);
  const [instructionsTouched, setInstructionsTouched] = useState(false);
  const [lastWarmupFeedback, setLastWarmupFeedback] = useState<WarmupFeedback | null>(null);
  const [exclusionFlagged, setExclusionFlagged] = useState<Record<string, boolean>>({});
  const [submittedPairId, setSubmittedPairId] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");
  const [revealedOverride, setRevealedOverride] = useState<{
    pairId: string;
    pair: Pair;
    aiRevealed: boolean;
    initialVote: Record<string, unknown> | null;
  } | null>(null);

  const reasonSectionRef = useRef<HTMLDivElement>(null);

  const {
    data: campaign,
    isLoading: campaignLoading,
    refetch: refetchCampaign,
    isError: campaignError,
    error: campaignErrorObj,
  } = useQuery<Campaign>({
    queryKey: [`/api/campaigns/${campaignId}`],
    enabled: !!campaignId,
  });

  const config = resolveCampaignConfig(campaign?.config ?? DEFAULT_CAMPAIGN_CONFIG);
  const { scoring, display, blinding, reasonTaxonomy } = config;

  const {
    data: pairData,
    isLoading: pairLoading,
    isFetching: pairFetching,
    refetch: refetchPair,
    isError: pairError,
    error: pairErrorObj,
  } = useQuery<NextPairResponse>({
    queryKey: [`/api/campaigns/${campaignId}/next-pair`],
    enabled: !!campaignId && !!campaign,
  });

  const basePair = pairData?.pair ?? null;
  const serializedInitialVote = JSON.stringify(pairData?.initialVote ?? null);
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

  // Clear submitted guard whenever the loaded pair changes
  useEffect(() => {
    if (basePair?.id && submittedPairId && basePair.id !== submittedPairId) {
      setSubmittedPairId(null);
    } else if (!basePair && submittedPairId) {
      setSubmittedPairId(null);
    }
  }, [basePair?.id, submittedPairId]);

  // Auto-collapse instructions after warmups complete or after first vote (unless manually toggled)
  useEffect(() => {
    if (instructionsTouched) return;
    if (!basePair) return;
    if (basePair.isWarmup) {
      setInstructionsOpen(true);
    } else if (sessionStats.reviewCount > 0) {
      setInstructionsOpen(false);
    }
  }, [basePair?.id, basePair?.isWarmup, sessionStats.reviewCount, instructionsTouched]);

  // Reset per-pair state when moving to a new item, or hydrate Stage 2 draft on reload
  useEffect(() => {
    setExclusionFlagged({});
    setSelectedReasonCodes([]);
    setReasonValidationError(false);
    setExpertSelectedCode(null);
    setReviewerNotes("");
    setNotesOpen(false);
    setLiveAnnouncement("");
    setRevealedOverride((prev) => (prev && prev.pairId === basePair?.id ? prev : null));

    if (!basePair) {
      setDraftVote(null);
      return;
    }

    if (pairData?.aiRevealed && pairData?.initialVote) {
      const hydrated = parseInitialVoteToDraft(scoring.mode, pairData.initialVote);
      if (hydrated) {
        setDraftVote(hydrated);
        if (hydrated.type === "exclusion") {
          const flags: Record<string, boolean> = {};
          for (const id of hydrated.value) flags[id] = true;
          setExclusionFlagged(flags);
        }
        return;
      }
    }

    if (scoring.mode === "exclusion") {
      setDraftVote({ type: "exclusion", value: [] });
    } else if (scoring.mode === "partition") {
      const members = parseMembers(basePair.sourceMetadata);
      setDraftVote(
        members.length > 0 ? { type: "partition", value: [members.map((m) => m.id)] } : null,
      );
    } else {
      setDraftVote(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePair?.id, pairData?.aiRevealed, serializedInitialVote, scoring.mode]);

  const toggleExclusion = useCallback(
    (id: string) => {
      setExclusionFlagged((prev) => {
        const next = { ...prev, [id]: !prev[id] };
        const excluded = exclusionMembers.filter((m) => next[m.id]).map((m) => m.id);
        setDraftVote({ type: "exclusion", value: excluded });
        return next;
      });
    },
    [exclusionMembers],
  );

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
      return readJsonOrThrow<{
        pair: Pair;
        aiRevealed: boolean;
        initialVote: Record<string, unknown>;
      }>(response);
    },
    onSuccess: (data, vars) => {
      setRevealedOverride({
        pairId: vars.pairId,
        pair: data.pair,
        aiRevealed: data.aiRevealed,
        initialVote: data.initialVote,
      });
      setReasonValidationError(false);
      setLiveAnnouncement(
        "Stage 1 judgment locked. AI evidence is now unlocked inline. Confirm or revise your final vote.",
      );
      toast({
        title: "Stage 1 judgment locked",
        description: "AI evidence is now unlocked inline. Confirm or revise your final vote.",
        duration: 2400,
      });
    },
    onError: (error: unknown) => {
      toast({
        title: "Reveal failed",
        description: formatApiError(error, "Failed to lock Stage 1 judgment."),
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
      reasonCodes: string[] | null;
      expertCode: string | null;
      notes: string;
      scoringMode: ScoringMode;
    }) => {
      const res = await apiRequest("POST", `/api/pairs/${pairId}/vote`, {
        scoreBinary: draft.type === "binary" ? draft.value : null,
        scoreNumeric: draft.type === "numeric" ? draft.value : null,
        scorePartition: draft.type === "partition" ? { groups: draft.value } : null,
        scoreExclusion: draft.type === "exclusion" ? { excluded: draft.value } : null,
        scoreCandidate: draft.type === "candidate_selection" ? draft.value : null,
        scoreSssom: draft.type === "sssom_relation" ? draft.value : null,
        scoreCertificate: draft.type === "certificate_review" ? draft.value : null,
        reasonCodes: reasonCodes && reasonCodes.length > 0 ? reasonCodes : null,
        scoringMode,
        expertSelectedCode: expertCode,
        reviewerNotes: notes.trim() || null,
      });
      return res.json().catch(() => null) as Promise<{
        warmupFeedback?: WarmupFeedback | null;
      } | null>;
    },
    onSuccess: (data, vars) => {
      setSubmittedPairId(vars.pairId);
      setSessionStats((prev) => ({
        reviewCount: prev.reviewCount + 1,
        streak: prev.streak + 1,
      }));
      if (!instructionsTouched && !activePair?.isWarmup) {
        setInstructionsOpen(false);
      }
      setDraftVote(null);
      setExpertSelectedCode(null);
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonValidationError(false);
      setRevealedOverride(null);

      if (data?.warmupFeedback) {
        setLastWarmupFeedback(data.warmupFeedback);
        toast({
          title: data.warmupFeedback.isCorrect
            ? "Warmup: matches reference"
            : "Warmup calibration note",
          description:
            data.warmupFeedback.explanation ||
            `Expected: ${formatWarmupExpected(scoring, data.warmupFeedback.expected)}`,
          duration: 3500,
        });
      } else {
        setLastWarmupFeedback(null);
        toast({
          title: "Vote recorded",
          description: "Loaded next item.",
          duration: 1400,
        });
      }

      refetchPair();
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (error: unknown) => {
      toast({
        title: "Submission error",
        description: formatApiError(error, "Failed to submit vote."),
        variant: "destructive",
      });
    },
  });

  const skipMutation = useMutation({
    mutationFn: async (pairId: string) => apiRequest("POST", `/api/pairs/${pairId}/skip`, {}),
    onSuccess: (_data, pairId) => {
      setSubmittedPairId(pairId);
      setSessionStats((prev) => ({ ...prev, streak: 0 }));
      setDraftVote(null);
      setExpertSelectedCode(null);
      setReviewerNotes("");
      setSelectedReasonCodes([]);
      setReasonValidationError(false);
      setRevealedOverride(null);
      refetchPair();
    },
    onError: (error: unknown) => {
      toast({
        title: "Skip failed",
        description: formatApiError(error, "Failed to skip item."),
        variant: "destructive",
      });
    },
  });

  const isSubmitting =
    voteMutation.isPending ||
    skipMutation.isPending ||
    revealMutation.isPending ||
    pairFetching ||
    Boolean(basePair?.id && submittedPairId === basePair.id);

  const availableReasonCodes = reasonTaxonomy.codes ?? [];
  const showReasonTagOnReject = Boolean(
    activePair &&
      !activePair.isWarmup &&
      !needsReveal &&
      reasonTaxonomy.enabled &&
      reasonTaxonomy.requireReasonOnReject &&
      availableReasonCodes.length > 0,
  );

  const requiresReasonNow = Boolean(
    showReasonTagOnReject &&
      isClientRejectionVote(scoring.mode, draftVote, config),
  );

  const missingRequiredReason = requiresReasonNow && selectedReasonCodes.length === 0;

  const isRevisedFromStage1 = useMemo(() => {
    if (!lockedInitialVote || !draftVote) return false;
    const stage1 = parseInitialVoteToDraft(scoring.mode, lockedInitialVote);
    if (!stage1) return false;
    return JSON.stringify(stage1) !== JSON.stringify(draftVote);
  }, [lockedInitialVote, draftVote, scoring.mode]);

  const handlePrimaryAction = useCallback(() => {
    if (!activePair || !draftVote || isSubmitting) return;

    if (needsReveal) {
      revealMutation.mutate({
        pairId: activePair.id,
        initialVote: buildInitialVoteBody(draftVote),
      });
      return;
    }

    if (requiresReasonNow && selectedReasonCodes.length === 0) {
      setReasonValidationError(true);
      reasonSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      const firstBtn = reasonSectionRef.current?.querySelector("button");
      firstBtn?.focus();
      toast({
        title: "Reason code required",
        description: "Select at least one override/rejection reason code before submitting.",
        variant: "destructive",
      });
      return;
    }

    setReasonValidationError(false);
    voteMutation.mutate({
      pairId: activePair.id,
      draft: draftVote,
      reasonCodes: selectedReasonCodes.length > 0 ? selectedReasonCodes : null,
      expertCode: expertSelectedCode,
      notes: reviewerNotes,
      scoringMode: scoring.mode,
    });
  }, [
    activePair,
    draftVote,
    isSubmitting,
    needsReveal,
    revealMutation,
    requiresReasonNow,
    selectedReasonCodes,
    toast,
    voteMutation,
    expertSelectedCode,
    reviewerNotes,
    scoring.mode,
  ]);

  const handleSkip = useCallback(() => {
    if (!activePair || isSubmitting) return;
    skipMutation.mutate(activePair.id);
  }, [activePair, isSubmitting, skipMutation]);

  // Keyboard-driven rapid triage across all modes
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const activeTag = activeEl?.tagName;
      if (
        activeTag === "TEXTAREA" ||
        activeTag === "INPUT" ||
        activeTag === "SELECT" ||
        activeEl?.isContentEditable
      ) {
        return;
      }
      if (!activePair || isSubmitting) return;

      const isInteractiveFocused = Boolean(
        activeEl &&
          (activeTag === "BUTTON" ||
            activeTag === "A" ||
            activeEl.closest(
              "button, a, [role='button'], [role='menuitem'], [role='option'], [role='checkbox'], [role='radio'], [role='switch'], [role='tab']",
            )),
      );

      if (e.key === "Enter" && draftVote && !isInteractiveFocused) {
        e.preventDefault();
        handlePrimaryAction();
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        handleSkip();
        return;
      }

      if (scoring.mode === "binary") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setDraftVote({ type: "binary", value: "no_match" });
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          setDraftVote({ type: "binary", value: "match" });
          return;
        }
        if (e.key.toLowerCase() === "u") {
          e.preventDefault();
          setDraftVote({ type: "binary", value: "unsure" });
          return;
        }
      } else if (scoring.mode === "numeric") {
        const numKey = parseInt(e.key, 10);
        if (
          !Number.isNaN(numKey) &&
          numKey >= Math.max(scoring.numeric.min, 0) &&
          numKey <= Math.min(scoring.numeric.max, 9)
        ) {
          e.preventDefault();
          setDraftVote({ type: "numeric", value: numKey });
          return;
        }
      } else if (scoring.mode === "candidate_selection") {
        const idx = parseInt(e.key, 10) - 1;
        const cands = activePair.candidates ?? [];
        if (!Number.isNaN(idx) && idx >= 0 && idx < cands.length) {
          e.preventDefault();
          setDraftVote({
            type: "candidate_selection",
            value: { selectedId: cands[idx].id, disposition: "selected" },
          });
          setReasonValidationError(false);
          return;
        }
        const disp = getCandidateDispositionForKey(e.key);
        if (disp) {
          e.preventDefault();
          setDraftVote({
            type: "candidate_selection",
            value: { selectedId: null, disposition: disp },
          });
          setReasonValidationError(false);
          return;
        }
      } else if (scoring.mode === "sssom_relation") {
        const opts: readonly SssomVoteValue[] = scoring.sssom.exactOnly
          ? ["exactMatch", "no_match", "unsure"]
          : SSSOM_VOTE_VALUES;
        const idx = parseInt(e.key, 10) - 1;
        if (!Number.isNaN(idx) && idx >= 0 && idx < opts.length) {
          e.preventDefault();
          setDraftVote({ type: "sssom_relation", value: opts[idx] });
          return;
        }
      } else if (scoring.mode === "certificate_review") {
        const idx = parseInt(e.key, 10) - 1;
        if (!Number.isNaN(idx) && idx >= 0 && idx < CERTIFICATE_VERDICT_VALUES.length) {
          e.preventDefault();
          setDraftVote({
            type: "certificate_review",
            value: { verdict: CERTIFICATE_VERDICT_VALUES[idx] },
          });
          return;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activePair, draftVote, handlePrimaryAction, handleSkip, isSubmitting, scoring]);

  const campaignTotal = pairData?.progress?.total ?? 0;
  const campaignReviewed = pairData?.progress?.reviewed ?? 0;
  const campaignPct =
    campaignTotal > 0 ? Math.round((campaignReviewed / campaignTotal) * 100) : 0;
  const warmupRemaining = pairData?.warmupRemaining ?? 0;

  const loadErrorObj = campaignError ? campaignErrorObj : pairErrorObj;
  if (campaignError || pairError) {
    if (classifyReviewError(loadErrorObj) === "access") {
      return (
        <div className="min-h-screen bg-[#FAFBFD] flex items-center justify-center p-6">
          <Card className="max-w-md w-full border-border bg-white">
            <CardContent className="flex flex-col items-center py-12 text-center">
              <AlertCircle className="w-10 h-10 text-muted-foreground mb-3" />
              <h2 className="text-lg font-semibold text-[#0B152D] mb-1">
                Campaign not available
              </h2>
              <p className="text-sm text-muted-foreground mb-5">
                This campaign does not exist or has not been shared with you yet. Ask an owner for a join link.
              </p>
              <Button onClick={() => setLocation("/")} data-testid="button-go-home">
                Return Home
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#FAFBFD] flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-border bg-white">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <AlertCircle className="w-10 h-10 text-[#E21C52] mb-3" />
            <h2 className="text-lg font-semibold text-[#0B152D] mb-1">
              Unable to load review queue
            </h2>
            <p className="text-sm text-muted-foreground mb-5">
              {formatApiError(loadErrorObj, "Please try again.")}
            </p>
            <Button
              onClick={() => (campaignError ? refetchCampaign() : refetchPair())}
              data-testid="button-retry"
            >
              Try Again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const primaryLabel = needsReveal
    ? "Lock initial judgment & reveal evidence"
    : !activePair?.isWarmup && blinding.aiVisibility === "human_first_reveal"
      ? isRevisedFromStage1
        ? "Revise & confirm final vote"
        : "Confirm final vote"
      : "Submit vote";

  return (
    <div className="min-h-screen bg-[#FAFBFD]">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      <div className="max-w-3xl mx-auto px-1 sm:px-4 py-5 space-y-4">
        {/* Slim Progress Header */}
        <header className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() => setLocation("/")}
                aria-label="Back to home"
                data-testid="button-back-home"
              >
                <ArrowLeft className="w-4 h-4" />
              </Button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1
                    className="text-base sm:text-lg font-semibold text-[#0B152D] truncate"
                    data-testid="text-campaign-title"
                  >
                    {campaign?.name || "Review Session"}
                  </h1>
                  <Badge
                    variant="outline"
                    className="text-[11px] font-medium bg-white border-border text-[#113682]"
                  >
                    {formatScoringModeLabel(scoring.mode)}
                  </Badge>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                  <span data-testid="text-session-reviews" className="font-mono tabular-nums">
                    Your session: {sessionStats.reviewCount} done
                  </span>
                  {sessionStats.streak > 1 && (
                    <span className="inline-flex items-center gap-1 text-[#005B33] font-medium" data-testid="text-session-streak">
                      <Zap className="w-3 h-3" />
                      {sessionStats.streak} streak
                    </span>
                  )}
                  <span className="text-border">|</span>
                  <span data-testid="text-progress" className="font-mono tabular-nums">
                    Reviewed coverage: {campaignReviewed}/{campaignTotal} ({campaignPct}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {warmupRemaining > 0 && (
                <Badge
                  className="bg-[#3AC2CB]/15 text-[#0B152D] border border-[#3AC2CB]/50 gap-1 font-mono text-xs"
                  data-testid="badge-warmup-remaining"
                >
                  <GraduationCap className="w-3.5 h-3.5 text-[#113682]" />
                  Warmup: {warmupRemaining} left
                </Badge>
              )}
              {campaign?.instructions && campaign.instructions.trim() !== "" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs bg-white"
                  aria-expanded={instructionsOpen}
                  onClick={() => {
                    setInstructionsTouched(true);
                    setInstructionsOpen((o) => !o);
                  }}
                  data-testid="button-toggle-instructions"
                >
                  <FileText className="w-3.5 h-3.5 text-[#113682]" />
                  Guide
                  {instructionsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </Button>
              )}
            </div>
          </div>
          <Progress value={campaignPct} className="h-1.5 bg-[#E6ECF5]" />
        </header>

        {/* Collapsible Reviewer Instructions */}
        {instructionsOpen && campaign?.instructions && (
          <div
            className="rounded-lg border border-border bg-white p-3.5 text-sm text-[#0B152D] whitespace-pre-wrap"
            data-testid="panel-campaign-instructions"
          >
            {campaign.instructions}
          </div>
        )}

        {/* Inline Post-Vote Warmup Feedback */}
        {lastWarmupFeedback && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
              lastWarmupFeedback.isCorrect
                ? "border-[#005B33]/30 bg-[#005B33]/5 text-[#0B152D]"
                : "border-[#113682]/30 bg-[#F4F6FA] text-[#0B152D]"
            }`}
            data-testid="banner-warmup-feedback"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2
                  className={`w-4 h-4 ${
                    lastWarmupFeedback.isCorrect ? "text-[#005B33]" : "text-[#113682]"
                  }`}
                />
                <span>
                  {lastWarmupFeedback.isCorrect
                    ? "Warmup matched reference"
                    : "Warmup calibration feedback"}
                </span>
                {lastWarmupFeedback.expected != null && (
                  <Badge variant="outline" className="font-mono text-xs bg-white">
                    Reference: {formatWarmupExpected(scoring, lastWarmupFeedback.expected)}
                  </Badge>
                )}
              </div>
              {lastWarmupFeedback.explanation && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {lastWarmupFeedback.explanation}
                </p>
              )}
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

        {/* Single-Focus Centered Review Card */}
        {campaignLoading || !campaign || pairLoading ? (
          <Card className="border-border bg-white">
            <CardContent className="p-4 sm:p-6 space-y-4">
              <Skeleton className="h-5 w-48" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Skeleton className="h-36" />
                <Skeleton className="h-36" />
              </div>
              <Skeleton className="h-12 w-full" />
            </CardContent>
          </Card>
        ) : !activePair ? (
          <Card className="border-border bg-white">
            <CardContent className="flex flex-col items-center py-14 text-center">
              <div className="p-3.5 rounded-full bg-[#005B33]/10 mb-3">
                <CheckCircle2 className="w-8 h-8 text-[#005B33]" />
              </div>
              <h2 className="text-lg font-semibold text-[#0B152D] mb-1">
                Queue Complete
              </h2>
              <p className="text-sm text-muted-foreground max-w-md mb-5">
                You have reviewed all available items in this campaign. You can check your personal stats or review prior votes in Vote History.
              </p>
              <div className="flex items-center gap-2.5 flex-wrap justify-center">
                <Button onClick={() => setLocation("/")} data-testid="button-back-to-campaigns">
                  Back to Campaigns
                </Button>
                <Button variant="outline" onClick={() => setLocation("/vote-history")}>
                  Vote History
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-border bg-white shadow-sm" data-testid="card-focus-review">
            <CardContent className="p-3 sm:p-5 space-y-5">
              {/* Warmup Banner */}
              {activePair.isWarmup && (
                <div
                  className="rounded-md border border-[#3AC2CB]/50 bg-[#3AC2CB]/10 px-3.5 py-2 text-xs text-[#0B152D] flex items-center justify-between gap-2 flex-wrap"
                  data-testid="banner-warmup-item"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <GraduationCap className="w-4 h-4 text-[#113682]" />
                    Calibration Warmup: practice item excluded from stakeholder exports
                  </span>
                  {warmupRemaining > 0 && (
                    <span className="font-mono text-[#113682] font-semibold">
                      {warmupRemaining} remaining
                    </span>
                  )}
                </div>
              )}

              {/* Cognitive-Forcing Stage Indicator */}
              {!activePair.isWarmup && blinding.aiVisibility === "human_first_reveal" && (
                <div
                  className={`rounded-md border px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs ${
                    needsReveal
                      ? "border-[#113682]/30 bg-[#F4F6FA] text-[#0B152D]"
                      : "border-[#005B33]/30 bg-[#005B33]/5 text-[#0B152D]"
                  }`}
                  data-testid="banner-human-first-reveal"
                >
                  <div className="flex items-center gap-2">
                    {needsReveal ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-[#113682]" />
                        <span>
                          <strong>Stage 1 of 2:</strong> Form your independent human judgment first.
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5 text-[#005B33]" />
                        <span>
                          <strong>Stage 2 of 2:</strong> AI evidence unlocked below. Confirm or revise your final vote.
                        </span>
                      </>
                    )}
                  </div>
                  {lockedInitialVote && (
                    <Badge
                      variant="outline"
                      className="bg-white border-[#005B33]/30 text-[#005B33] font-medium text-xs"
                      data-testid="badge-initial-vote"
                    >
                      Stage 1 locked: {formatInitialVoteSummary(scoring, lockedInitialVote)}
                    </Badge>
                  )}
                </div>
              )}

              {/* Evidence Block */}
              <ReviewEvidenceCard
                pair={activePair}
                scoringMode={scoring.mode}
                display={display}
                exclusionMembers={exclusionMembers}
                exclusionFlagged={exclusionFlagged}
                onToggleExclusion={toggleExclusion}
                disabled={isSubmitting}
              />

              {/* Scoring Controls */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {needsReveal
                      ? "Step 1: Select Initial Judgment"
                      : !activePair.isWarmup && blinding.aiVisibility === "human_first_reveal"
                        ? "Step 2: Final Judgment"
                        : "Your Decision"}
                  </span>
                  {draftVote && (
                    <span className="text-xs font-medium text-[#113682]" data-testid="text-draft-selection">
                      Selected: {formatDraftVoteSummary(scoring, draftVote)}
                    </span>
                  )}
                </div>

                <ScoringControls
                  key={activePair.id}
                  scoring={scoring}
                  isSubmitting={isSubmitting}
                  hideEmbeddedSubmit
                  hideCertificateCard
                  showKeyboardHints
                  showReasonTagOnReject={showReasonTagOnReject}
                  binaryValue={draftVote?.type === "binary" ? draftVote.value : null}
                  onBinarySelect={(val: BinaryValue) => {
                    setDraftVote({ type: "binary", value: val });
                    setReasonValidationError(false);
                  }}
                  numericValue={draftVote?.type === "numeric" ? draftVote.value : null}
                  onNumericSelect={(val: number) => {
                    setDraftVote({ type: "numeric", value: val });
                    setReasonValidationError(false);
                  }}
                  members={partitionMembers}
                  partitionValue={draftVote?.type === "partition" ? draftVote.value : null}
                  onPartitionChange={(groups) => {
                    setDraftVote({ type: "partition", value: groups });
                    setReasonValidationError(false);
                  }}
                  onPartitionSelect={(groups) => {
                    setDraftVote({ type: "partition", value: groups });
                    setReasonValidationError(false);
                  }}
                  exclusionMemberCount={exclusionMembers.length}
                  exclusionExcludedCount={exclusionExcludedIds.length}
                  onExclusionSubmit={() => {
                    setDraftVote({ type: "exclusion", value: exclusionExcludedIds });
                  }}
                  candidates={activePair.candidates}
                  candidateValue={draftVote?.type === "candidate_selection" ? draftVote.value : null}
                  onCandidateSelect={(payload: CandidateVotePayload) => {
                    setDraftVote({ type: "candidate_selection", value: payload });
                    setReasonValidationError(false);
                  }}
                  sssomValue={draftVote?.type === "sssom_relation" ? draftVote.value : null}
                  onSssomSelect={(val: SssomVoteValue) => {
                    setDraftVote({ type: "sssom_relation", value: val });
                    setReasonValidationError(false);
                  }}
                  resolutionCertificate={activePair.resolutionCertificate}
                  certificateValue={draftVote?.type === "certificate_review" ? draftVote.value : null}
                  onCertificateSelect={(payload: CertificateVotePayload) => {
                    setDraftVote({ type: "certificate_review", value: payload });
                    setReasonValidationError(false);
                  }}
                />
              </div>

              {/* Inline Override / Rejection Reason Code Picker */}
              {reasonTaxonomy.enabled &&
                reasonTaxonomy.codes.length > 0 &&
                !activePair.isWarmup && (
                  <div
                    ref={reasonSectionRef}
                    className={`rounded-lg border p-3.5 space-y-2.5 transition-colors ${
                      reasonValidationError || missingRequiredReason
                        ? "border-[#E21C52] bg-[#E21C52]/5"
                        : "border-border bg-[#FAFBFD]"
                    }`}
                    data-testid="reason-taxonomy-selector"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-[#0B152D]">
                        Override / Rejection Reason Codes
                      </span>
                      {requiresReasonNow ? (
                        <Badge
                          className={`text-[11px] ${
                            selectedReasonCodes.length === 0
                              ? "bg-[#E21C52] text-white"
                              : "bg-[#005B33]/10 text-[#005B33] border border-[#005B33]/30"
                          }`}
                          data-testid="badge-reason-required"
                        >
                          {selectedReasonCodes.length === 0
                            ? "Required for this choice"
                            : `${selectedReasonCodes.length} selected`}
                        </Badge>
                      ) : reasonTaxonomy.requireReasonOnReject ? (
                        <span className="text-[11px] text-muted-foreground">
                          Required when rejecting or overriding
                        </span>
                      ) : null}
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
                            aria-pressed={isSelected}
                            className={`h-8 text-xs ${
                              isSelected
                                ? "bg-[#113682] hover:bg-[#0d2b69] text-white border-[#113682]"
                                : "bg-white border-border text-[#0B152D]"
                            }`}
                            onClick={() => {
                              setSelectedReasonCodes((prev) =>
                                prev.includes(rc.code)
                                  ? prev.filter((c) => c !== rc.code)
                                  : [...prev, rc.code],
                              );
                              setReasonValidationError(false);
                            }}
                            data-testid={`button-reason-${rc.code}`}
                          >
                            {rc.label}
                          </Button>
                        );
                      })}
                    </div>
                    {(reasonValidationError || missingRequiredReason) &&
                      selectedReasonCodes.length === 0 && (
                        <p className="text-xs text-[#E21C52] font-medium" data-testid="text-reason-error">
                          Select at least one reason code above to justify this rejection or override before submitting.
                        </p>
                      )}
                  </div>
                )}

              {/* Inline AI Evidence Reveal Panel (expands smoothly above Final Vote in Stage 2) */}
              <InlineAiEvidencePanel
                pair={activePair}
                aiVisibility={blinding.aiVisibility}
                aiRevealed={aiRevealed}
                needsReveal={needsReveal}
                showCertificateHere
              />

              {/* Compact Optional Notes & Alternative ID */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setNotesOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-[#113682] transition-colors"
                  data-testid="button-toggle-notes"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>
                    {notesOpen
                      ? "Hide notes"
                      : display.showAlternatives
                        ? "Add note or alternative identifier (optional)"
                        : "Add reviewer note (optional)"}
                  </span>
                </button>

                {notesOpen && (
                  <div className="rounded-lg border border-border bg-[#FAFBFD] p-3.5 space-y-3">
                    {display.showAlternatives && (
                      <div className="space-y-1">
                        <label
                          htmlFor="input-expert-code"
                          className="text-xs font-medium text-[#0B152D]"
                        >
                          Alternative target identifier (optional)
                        </label>
                        <Input
                          id="input-expert-code"
                          value={expertSelectedCode ?? ""}
                          onChange={(e) =>
                            setExpertSelectedCode(
                              e.target.value.trim() === "" ? null : e.target.value,
                            )
                          }
                          placeholder="Enter replacement identifier..."
                          maxLength={128}
                          className="h-9 bg-white font-mono text-xs"
                          data-testid="input-expert-code"
                        />
                      </div>
                    )}
                    <div className="space-y-1">
                      <label
                        htmlFor="input-reviewer-notes"
                        className="text-xs font-medium text-[#0B152D]"
                      >
                        Reviewer notes
                      </label>
                      <Textarea
                        id="input-reviewer-notes"
                        placeholder="Optional rationale for your decision..."
                        value={reviewerNotes}
                        onChange={(e) => setReviewerNotes(e.target.value)}
                        className="resize-none bg-white text-sm"
                        rows={2}
                        maxLength={500}
                        data-testid="input-reviewer-notes"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Single Primary Action Bar */}
              <div className="pt-2 border-t border-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 text-muted-foreground hover:text-[#0B152D] order-2 sm:order-1"
                  onClick={handleSkip}
                  disabled={isSubmitting}
                  data-testid="button-skip"
                >
                  <SkipForward className="w-4 h-4" />
                  Skip item
                </Button>

                <Button
                  type="button"
                  size="lg"
                  className="h-11 px-6 bg-[#113682] hover:bg-[#0d2b69] text-white font-medium gap-2 order-1 sm:order-2"
                  onClick={handlePrimaryAction}
                  disabled={!draftVote || isSubmitting}
                  data-testid="button-primary-review-action"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : needsReveal ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{primaryLabel}</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Quiet Keyboard Hint Footer */}
        {activePair && (
          <div className="flex items-center justify-center gap-4 text-[11px] text-muted-foreground flex-wrap pt-1">
            <span className="inline-flex items-center gap-1">
              <Keyboard className="w-3.5 h-3.5" />
              Shortcuts:
            </span>
            {scoring.mode === "binary" && (
              <>
                <span><kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">Left</kbd> {scoring.binary.labels.negative}</span>
                <span><kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">U</kbd> {scoring.binary.labels.neutral}</span>
                <span><kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">Right</kbd> {scoring.binary.labels.positive}</span>
              </>
            )}
            {(scoring.mode === "numeric" ||
              scoring.mode === "candidate_selection" ||
              scoring.mode === "sssom_relation" ||
              scoring.mode === "certificate_review") && (
              <span>
                <kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">
                  {scoring.mode === "numeric" && scoring.numeric.min === 0 ? "0-9" : "1-9"}
                </kbd>{" "}
                Select option
              </span>
            )}
            {scoring.mode === "candidate_selection" && (
              <span>
                <kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">N/M/X/U</kbd>{" "}
                Dispositions
              </span>
            )}
            <span><kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">Enter</kbd> {needsReveal ? "Lock & reveal" : "Confirm"}</span>
            <span><kbd className="px-1 py-0.5 bg-white border border-border rounded font-mono">Down</kbd> Skip</span>
          </div>
        )}
      </div>
    </div>
  );
}
