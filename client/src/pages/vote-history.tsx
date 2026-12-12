import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Checkbox } from "@/components/ui/checkbox";
import {
  binaryVoteLabel,
  exclusionVoteLabel,
  numericVoteLabel,
  partitionVoteLabel,
} from "@/lib/scoringLabels";
import {
  formatApiError,
  formatVotePayloadSummary,
  isClientRejectionVote,
  type DraftVote,
} from "@/lib/competitionHelpers";
import {
  assignmentToGroups,
  groupsToAssignment,
  partitionGroupLabel,
} from "@/lib/partitionEdit";
import { ScoringControls } from "@/components/ScoringControls";
import {
  resolveCampaignConfig,
  type CampaignConfig,
  type ScoringMode,
} from "@shared/campaignConfig";
import { parseMembers } from "@shared/members";
import type {
  Vote,
  Pair,
  CandidateVotePayload,
  SssomVoteValue,
  CertificateVotePayload,
} from "@shared/schema";
import {
  ArrowLeft,
  ThumbsUp,
  ThumbsDown,
  HelpCircle,
  Edit,
  ExternalLink,
  AlertCircle,
} from "lucide-react";

type VoteWithPair = Vote & { pair: Pair };

function formatDate(date: Date | string) {
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function VoteCard({
  vote,
  scoring,
  campaignName,
  onEdit,
}: {
  vote: VoteWithPair;
  scoring?: CampaignConfig["scoring"];
  campaignName?: string;
  onEdit: (vote: VoteWithPair) => void;
}) {
  const isLoinc = vote.pair.targetDataset?.toUpperCase() === "LOINC";

  return (
    <Card
      className={`border-card-border ${vote.isActive ? "" : "opacity-60"}`}
      data-testid={`card-vote-${vote.id}`}
    >
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              {vote.scoringMode === "binary" ? (
                vote.scoreBinary === "match" ? (
                  <Badge className="bg-success-bg text-success border-success-border">
                    <ThumbsUp className="w-3 h-3 mr-1" />
                    {binaryVoteLabel(scoring, "match")}
                  </Badge>
                ) : vote.scoreBinary === "unsure" ? (
                  <Badge className="bg-warning-bg text-warning border-warning-border">
                    <HelpCircle className="w-3 h-3 mr-1" />
                    {binaryVoteLabel(scoring, "unsure")}
                  </Badge>
                ) : (
                  <Badge className="bg-danger-bg text-danger border-danger-border">
                    <ThumbsDown className="w-3 h-3 mr-1" />
                    {binaryVoteLabel(scoring, "no_match")}
                  </Badge>
                )
              ) : vote.scoringMode === "partition" ? (
                <Badge variant="secondary">
                  {partitionVoteLabel(vote.scorePartition?.groups).replace(/\u2014/g, "-")}
                </Badge>
              ) : vote.scoringMode === "exclusion" ? (
                <Badge variant="secondary">
                  {exclusionVoteLabel(vote.scoreExclusion?.excluded).replace(/\u2014/g, "-")}
                </Badge>
              ) : vote.scoringMode === "numeric" ? (
                <Badge variant="secondary">
                  Score: {vote.scoreNumeric != null ? numericVoteLabel(scoring, vote.scoreNumeric) : "-"}
                </Badge>
              ) : (
                <Badge variant="secondary">{formatVotePayloadSummary(scoring, vote)}</Badge>
              )}
              {campaignName && (
                <Badge variant="outline" className="text-xs font-normal">
                  {campaignName}
                </Badge>
              )}
              <span className="text-xs text-muted-foreground">
                {formatDate(vote.createdAt)}
              </span>
              {!vote.isActive && (
                <Badge variant="outline" className="text-xs text-muted-foreground">
                  Superseded
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Source</p>
                <p className="text-sm line-clamp-2">{vote.pair.sourceText}</p>
                <p className="text-xs font-mono text-muted-foreground mt-1">
                  {vote.pair.sourceId}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Target</p>
                <p className="text-sm line-clamp-2">{vote.pair.targetText || "Unmapped (no target)"}</p>
                <p className="text-xs font-mono text-muted-foreground mt-1">
                  {vote.pair.targetId ? (
                    isLoinc ? (
                      <a
                        href={`https://loinc.org/${vote.pair.targetId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        {vote.pair.targetId}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      vote.pair.targetId
                    )
                  ) : (
                    "No target ID"
                  )}
                </p>
              </div>
            </div>
            {Array.isArray(vote.reasonCodes) && vote.reasonCodes.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {vote.reasonCodes.map((rc) => (
                  <Badge key={rc} variant="outline" className="text-xs font-mono">
                    {rc}
                  </Badge>
                ))}
              </div>
            )}
            {vote.expertSelectedCode && (
              <div className="mt-2">
                <Badge variant="outline" className="text-xs">
                  Expert suggestion: {vote.expertSelectedCode}
                </Badge>
              </div>
            )}
            {vote.reviewerNotes && (
              <p className="text-xs text-muted-foreground mt-2 italic">
                Note: {vote.reviewerNotes}
              </p>
            )}
          </div>
          {vote.isActive && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Edit vote"
              onClick={() => onEdit(vote)}
              data-testid={`button-edit-vote-${vote.id}`}
            >
              <Edit className="w-4 h-4" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function EditVoteDialog({
  vote,
  scoring,
  campaignConfig,
  open,
  onClose,
}: {
  vote: VoteWithPair | null;
  scoring?: CampaignConfig["scoring"];
  campaignConfig?: CampaignConfig | null;
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const resolvedConfig = campaignConfig ? resolveCampaignConfig(campaignConfig) : null;
  const [scoringMode, setScoringMode] = useState<ScoringMode>(
    vote?.scoringMode || "binary"
  );
  const [scoreBinary, setScoreBinary] = useState<"match" | "no_match" | "unsure" | null>(
    vote?.scoreBinary ?? null
  );
  const [scoreNumeric, setScoreNumeric] = useState<number | null>(
    vote?.scoreNumeric ?? null
  );
  const [scoreCandidate, setScoreCandidate] = useState<CandidateVotePayload | null>(
    vote?.scoreCandidate ?? null
  );
  const [scoreSssom, setScoreSssom] = useState<SssomVoteValue | null>(
    vote?.scoreSssom ?? null
  );
  const [scoreCertificate, setScoreCertificate] = useState<CertificateVotePayload | null>(
    vote?.scoreCertificate ?? null
  );
  const [reasonCodes, setReasonCodes] = useState<string[]>(
    vote?.reasonCodes ?? []
  );
  const [reasonValidationError, setReasonValidationError] = useState(false);
  const [reviewerNotes, setReviewerNotes] = useState(vote?.reviewerNotes || "");
  // Shared pair members for both exclusion and partition editing.
  const pairMembers = useMemo(() => parseMembers(vote?.pair.sourceMetadata), [vote?.pair.sourceMetadata]);
  const [excluded, setExcluded] = useState<string[]>(vote?.scoreExclusion?.excluded ?? []);
  // Only ids that are still members of the pair are shown and submitted.
  const excludedIds = pairMembers.filter((m) => excluded.includes(m.id)).map((m) => m.id);
  const toggleExcluded = (id: string) =>
    setExcluded((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const [partitionAssign, setPartitionAssign] = useState<Map<string, number>>(() =>
    groupsToAssignment(pairMembers, vote?.scorePartition?.groups),
  );
  const editedPartitionGroups = useMemo(
    () => assignmentToGroups(pairMembers, partitionAssign),
    [pairMembers, partitionAssign],
  );
  const partitionMaxGroups = scoring?.mode === "partition" ? scoring.partition.maxGroups : 8;
  const partitionHighestGroup = pairMembers.reduce(
    (max, m) => Math.max(max, partitionAssign.get(m.id) ?? 0),
    0,
  );
  const partitionGroupCount = Math.min(partitionMaxGroups, partitionHighestGroup + 2);

  // Sync state when the vote prop changes (e.g. user opens a different vote for editing)
  useEffect(() => {
    if (vote) {
      setScoringMode(vote.scoringMode || "binary");
      setScoreBinary(vote.scoreBinary ?? null);
      setScoreNumeric(vote.scoreNumeric ?? null);
      setScoreCandidate(vote.scoreCandidate ?? null);
      setScoreSssom(vote.scoreSssom ?? null);
      setScoreCertificate(vote.scoreCertificate ?? null);
      setReasonCodes(vote.reasonCodes ?? []);
      setReasonValidationError(false);
      setReviewerNotes(vote.reviewerNotes || "");
      setExcluded(vote.scoreExclusion?.excluded ?? []);
      setPartitionAssign(
        groupsToAssignment(parseMembers(vote.pair.sourceMetadata), vote.scorePartition?.groups),
      );
    }
  }, [vote?.id]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!vote) return;
      return apiRequest("PATCH", `/api/pairs/${vote.pairId}/vote`, {
        scoringMode,
        scoreBinary: scoringMode === "binary" ? scoreBinary : null,
        scoreNumeric: scoringMode === "numeric" ? scoreNumeric : null,
        scorePartition: scoringMode === "partition" ? { groups: editedPartitionGroups } : null,
        scoreExclusion: scoringMode === "exclusion" ? { excluded: excludedIds } : null,
        scoreCandidate: scoringMode === "candidate_selection" ? scoreCandidate : null,
        scoreSssom: scoringMode === "sssom_relation" ? scoreSssom : null,
        scoreCertificate:
          scoringMode === "certificate_review" && scoreCertificate
            ? {
                verdict: scoreCertificate.verdict,
                ...(scoreCertificate.suggestedId?.trim()
                  ? { suggestedId: scoreCertificate.suggestedId.trim() }
                  : {}),
              }
            : null,
        reasonCodes: reasonCodes.length > 0 ? reasonCodes : null,
        reviewerNotes: reviewerNotes || null,
      });
    },
    onSuccess: () => {
      toast({
        title: "Vote updated",
        description: "Your previous vote was superseded with this correction.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/votes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/stats"] });
      // Editing a vote re-tiers the pair - refresh the results browser, home
      // progress, and campaign report/adjudications/stats caches.
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
      if (vote?.pair?.campaignId) {
        const cid = vote.pair.campaignId;
        queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${cid}/report`] });
        queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${cid}/adjudications`] });
        queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${cid}/stats`] });
      }
      onClose();
    },
    onError: (error: unknown) => {
      // Surface the server message (e.g. 403 archived campaign, 400 mode mismatch).
      toast({
        title: "Error",
        description: formatApiError(error, "Failed to update vote. Please try again."),
        variant: "destructive",
      });
    },
  });

  if (!vote) return null;

  const currentDraft: DraftVote | null = (() => {
    switch (scoringMode) {
      case "binary":
        return scoreBinary ? { type: "binary", value: scoreBinary } : null;
      case "numeric":
        return scoreNumeric != null ? { type: "numeric", value: scoreNumeric } : null;
      case "partition":
        return { type: "partition", value: editedPartitionGroups };
      case "exclusion":
        return { type: "exclusion", value: excludedIds };
      case "candidate_selection":
        return scoreCandidate ? { type: "candidate_selection", value: scoreCandidate } : null;
      case "sssom_relation":
        return scoreSssom ? { type: "sssom_relation", value: scoreSssom } : null;
      case "certificate_review":
        return scoreCertificate ? { type: "certificate_review", value: scoreCertificate } : null;
      default:
        return null;
    }
  })();

  const requiresReasonOnEdit = Boolean(
    resolvedConfig?.reasonTaxonomy.enabled &&
      resolvedConfig.reasonTaxonomy.requireReasonOnReject &&
      resolvedConfig.reasonTaxonomy.codes.length > 0 &&
      isClientRejectionVote(scoringMode, currentDraft, resolvedConfig),
  );

  const handleSave = () => {
    if (requiresReasonOnEdit && reasonCodes.length === 0) {
      setReasonValidationError(true);
      toast({
        title: "Reason code required",
        description: "Select at least one reason code before saving a rejection or override.",
        variant: "destructive",
      });
      return;
    }
    setReasonValidationError(false);
    updateMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>Edit Vote</DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-4 py-4">
          <div className="p-3 rounded-md bg-muted/50">
            <p className="text-sm font-medium mb-1">Source</p>
            <p className="text-sm text-muted-foreground line-clamp-2">
              {vote.pair.sourceText}
            </p>
          </div>
          <div className="p-3 rounded-md bg-muted/50">
            <p className="text-sm font-medium mb-1">Target</p>
            <p className="text-sm text-muted-foreground line-clamp-2">
              {vote.pair.targetText || "(No match)"}
            </p>
          </div>

          {/* Scoring mode is fixed by the campaign — edits keep the original mode. */}
          {scoringMode === "binary" ? (
            <div className="space-y-2">
              <Label>Your Vote</Label>
              <div className="flex gap-2">
                <Button
                  variant={scoreBinary === "no_match" ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setScoreBinary("no_match")}
                  data-testid="button-edit-no-match"
                >
                  <ThumbsDown className="w-4 h-4 mr-2" />
                  {binaryVoteLabel(scoring, "no_match")}
                </Button>
                <Button
                  variant={scoreBinary === "unsure" ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setScoreBinary("unsure")}
                  data-testid="button-edit-unsure"
                >
                  <HelpCircle className="w-4 h-4 mr-2" />
                  {binaryVoteLabel(scoring, "unsure")}
                </Button>
                <Button
                  variant={scoreBinary === "match" ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setScoreBinary("match")}
                  data-testid="button-edit-yes-match"
                >
                  <ThumbsUp className="w-4 h-4 mr-2" />
                  {binaryVoteLabel(scoring, "match")}
                </Button>
              </div>
            </div>
          ) : scoringMode === "exclusion" ? (
            <div className="space-y-2">
              <Label>Variables that do NOT belong</Label>
              {pairMembers.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid="edit-exclusion-no-members">
                  This pair has no member variables to review.
                </p>
              ) : (
                <div className="space-y-2 overflow-y-auto max-h-[40vh]">
                  {pairMembers.map((m) => {
                    const isFlagged = excludedIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className={`flex items-start gap-3 rounded-md border p-2 cursor-pointer ${
                          isFlagged ? "border-destructive bg-destructive/5" : "border-border"
                        }`}
                        data-testid={`edit-exclusion-member-${m.id}`}
                      >
                        <Checkbox
                          checked={isFlagged}
                          onCheckedChange={() => toggleExcluded(m.id)}
                          className="mt-0.5 shrink-0"
                          data-testid={`edit-exclusion-checkbox-${m.id}`}
                        />
                        <span className={`text-sm leading-snug ${isFlagged ? "line-through text-destructive" : ""}`}>
                          {m.text}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              <p className="text-sm text-muted-foreground" data-testid="edit-exclusion-verdict">
                {exclusionVoteLabel(excludedIds).replace(/\u2014/g, "-")}
              </p>
            </div>
          ) : scoringMode === "partition" ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>Concept Grouping</Label>
                <Badge variant="secondary" data-testid="edit-partition-label">
                  {partitionVoteLabel(editedPartitionGroups).replace(/\u2014/g, "-")}
                </Badge>
              </div>
              {pairMembers.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid="edit-partition-no-members">
                  No member variables to group for this pair.
                </p>
              ) : (
                <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                  {pairMembers.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-start gap-2.5 rounded-md border p-2"
                      data-testid={`edit-partition-member-${m.id}`}
                    >
                      <div className="flex gap-1 flex-wrap pt-0.5 shrink-0">
                        {Array.from({ length: partitionGroupCount }).map((_, g) => (
                          <Button
                            key={g}
                            type="button"
                            size="sm"
                            variant={(partitionAssign.get(m.id) ?? 0) === g ? "default" : "outline"}
                            className="h-6 w-6 p-0 text-xs font-semibold"
                            onClick={() =>
                              setPartitionAssign((prev) => {
                                const next = new Map(prev);
                                next.set(m.id, g);
                                return next;
                              })
                            }
                            data-testid={`edit-partition-${m.id}-group-${g}`}
                          >
                            {partitionGroupLabel(g)}
                          </Button>
                        ))}
                      </div>
                      <span className="text-sm leading-snug">{m.text}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Keep members in group A if they measure one concept; assign any distinct concept to another group.
              </p>
            </div>
          ) : scoringMode === "candidate_selection" ? (
            <div className="space-y-2">
              <Label>Candidate Selection</Label>
              <ScoringControls
                scoring={scoring?.mode === "candidate_selection" ? scoring : { mode: "candidate_selection" }}
                candidates={vote.pair.candidates}
                candidateValue={scoreCandidate}
                onCandidateSelect={setScoreCandidate}
                onBinarySelect={() => {}}
                onNumericSelect={() => {}}
                onPartitionSelect={() => {}}
              />
            </div>
          ) : scoringMode === "sssom_relation" ? (
            <div className="space-y-2">
              <Label>SSSOM Relation</Label>
              <ScoringControls
                scoring={scoring?.mode === "sssom_relation" ? scoring : { mode: "sssom_relation", sssom: { exactOnly: false } }}
                sssomValue={scoreSssom}
                onSssomSelect={setScoreSssom}
                onBinarySelect={() => {}}
                onNumericSelect={() => {}}
                onPartitionSelect={() => {}}
              />
            </div>
          ) : scoringMode === "certificate_review" ? (
            <div className="space-y-3">
              <Label>Certificate Verdict</Label>
              <ScoringControls
                scoring={scoring?.mode === "certificate_review" ? scoring : { mode: "certificate_review" }}
                resolutionCertificate={vote.pair.resolutionCertificate}
                certificateValue={scoreCertificate}
                onCertificateSelect={(next) =>
                  setScoreCertificate((prev) => {
                    const keepSuggested =
                      next.suggestedId !== undefined
                        ? next.suggestedId
                        : prev?.suggestedId && (next.verdict === "wrong_node" || next.verdict === prev.verdict)
                          ? prev.suggestedId
                          : null;
                    return keepSuggested
                      ? { verdict: next.verdict, suggestedId: keepSuggested }
                      : { verdict: next.verdict };
                  })
                }
                onBinarySelect={() => {}}
                onNumericSelect={() => {}}
                onPartitionSelect={() => {}}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label>Your Score</Label>
              {scoring?.mode === "numeric" ? (
                // Config-driven: real range + per-value labels + slider for large
                // ranges. Replaces the legacy hardcoded 1-5 / "Unrelated…Exact".
                <ScoringControls
                  scoring={scoring}
                  numericValue={scoreNumeric}
                  onNumericSelect={setScoreNumeric}
                  onBinarySelect={() => {}}
                  members={[]}
                  onPartitionSelect={() => {}}
                />
              ) : (
                // Fallback only when the campaign config hasn't loaded.
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Button
                      key={n}
                      variant={scoreNumeric === n ? "default" : "outline"}
                      className="flex-1"
                      onClick={() => setScoreNumeric(n)}
                      data-testid={`button-edit-score-${n}`}
                    >
                      {n}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}

          {resolvedConfig?.reasonTaxonomy.enabled && resolvedConfig.reasonTaxonomy.codes.length > 0 && (
            <div
              className={`space-y-2 rounded-md p-2.5 border ${
                reasonValidationError || (requiresReasonOnEdit && reasonCodes.length === 0)
                  ? "border-[#E21C52] bg-[#E21C52]/5"
                  : "border-transparent p-0"
              }`}
            >
              <Label>
                Reason Codes{resolvedConfig.reasonTaxonomy.requireReasonOnReject ? " (required on reject)" : ""}
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {resolvedConfig.reasonTaxonomy.codes.map((rc) => {
                  const selected = reasonCodes.includes(rc.code);
                  return (
                    <Button
                      key={rc.code}
                      type="button"
                      size="sm"
                      variant={selected ? "default" : "outline"}
                      aria-pressed={selected}
                      onClick={() => {
                        setReasonCodes((prev) =>
                          prev.includes(rc.code) ? prev.filter((c) => c !== rc.code) : [...prev, rc.code],
                        );
                        setReasonValidationError(false);
                      }}
                      data-testid={`button-edit-reason-${rc.code}`}
                    >
                      {rc.label}
                    </Button>
                  );
                })}
              </div>
              {(reasonValidationError || (requiresReasonOnEdit && reasonCodes.length === 0)) && (
                <p className="text-xs text-[#E21C52] font-medium" data-testid="text-edit-reason-error">
                  Select at least one reason code to justify this rejection or override.
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label>Notes (optional)</Label>
            <Textarea
              value={reviewerNotes}
              onChange={(e) => setReviewerNotes(e.target.value)}
              placeholder="Add any notes about your decision..."
              maxLength={500}
              data-testid="input-edit-notes"
            />
          </div>
        </div>
        <DialogFooter className="shrink-0 pt-2 border-t border-border">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={
              updateMutation.isPending ||
              ((scoringMode === "exclusion" || scoringMode === "partition") &&
                pairMembers.length === 0)
            }
            data-testid="button-save-vote"
          >
            {updateMutation.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function VoteHistoryPage() {
  const [, setLocation] = useLocation();
  const [editingVote, setEditingVote] = useState<VoteWithPair | null>(null);
  const [campaignFilter, setCampaignFilter] = useState<string>("all");

  const { data: votes, isLoading, isError } = useQuery<VoteWithPair[]>({
    queryKey: ["/api/users/me/votes"],
  });

  // Vote history spans multiple campaigns; fetch their configs so each vote is
  // labelled with its own campaign's scoring labels (not hardcoded tier words),
  // and its name (for the per-card indicator + the campaign filter).
  const { data: campaigns } = useQuery<{ id: string; name: string; config: CampaignConfig | null }[]>({
    queryKey: ["/api/campaigns"],
  });
  const scoringByCampaign = useMemo(() => {
    const map = new Map<string, CampaignConfig["scoring"]>();
    campaigns?.forEach((c) => {
      if (c.config) map.set(c.id, c.config.scoring);
    });
    return map;
  }, [campaigns]);
  const configByCampaign = useMemo(() => {
    const map = new Map<string, CampaignConfig>();
    campaigns?.forEach((c) => {
      if (c.config) map.set(c.id, c.config);
    });
    return map;
  }, [campaigns]);
  const nameByCampaign = useMemo(() => {
    const map = new Map<string, string>();
    campaigns?.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [campaigns]);

  // Only offer campaigns the user has actually voted in, in first-seen order.
  const votedCampaigns = useMemo(() => {
    const seen = new Map<string, string>();
    votes?.forEach((v) => {
      const id = v.pair.campaignId;
      if (!seen.has(id)) seen.set(id, nameByCampaign.get(id) ?? id);
    });
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }, [votes, nameByCampaign]);

  // Reset a stale filter (e.g. all votes in the selected campaign were superseded
  // away on another device) so the list never silently shows empty.
  useEffect(() => {
    if (campaignFilter !== "all" && !votedCampaigns.some((c) => c.id === campaignFilter)) {
      setCampaignFilter("all");
    }
  }, [campaignFilter, votedCampaigns]);

  const visibleVotes = useMemo(
    () => (campaignFilter === "all" ? votes : votes?.filter((v) => v.pair.campaignId === campaignFilter)),
    [votes, campaignFilter],
  );

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-4xl mx-auto p-6 space-y-6">
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10" />
            <Skeleton className="h-8 w-48" />
          </div>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-card-border">
          <CardContent className="flex flex-col items-center py-12">
            <AlertCircle className="w-12 h-12 text-destructive mb-4" />
            <h2 className="text-lg font-medium text-foreground mb-2">
              Unable to Load Vote History
            </h2>
            <p className="text-sm text-muted-foreground text-center mb-4">
              There was an error loading your vote history. Please try again.
            </p>
            <Button onClick={() => setLocation("/")} data-testid="button-back">
              Back to Home
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-4xl mx-auto p-6 space-y-6">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to home"
            onClick={() => setLocation("/")}
            data-testid="button-back-home"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-foreground">
              Vote History
            </h1>
            <p className="text-sm text-muted-foreground">
              {visibleVotes?.length || 0} vote{(visibleVotes?.length || 0) === 1 ? "" : "s"}
              {campaignFilter === "all" ? " total" : " in this campaign"}
            </p>
          </div>
          {votedCampaigns.length > 1 && (
            <Select value={campaignFilter} onValueChange={setCampaignFilter}>
              <SelectTrigger className="w-56 ml-auto" data-testid="select-campaign-filter">
                <SelectValue placeholder="All campaigns" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All campaigns</SelectItem>
                {votedCampaigns.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {votes && votes.length === 0 ? (
          <Card className="border-card-border">
            <CardContent className="flex flex-col items-center py-12">
              <p className="text-muted-foreground mb-4">
                You haven't voted on any pairs yet.
              </p>
              <Button onClick={() => setLocation("/")} data-testid="button-start-reviewing">
                Start Reviewing
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {visibleVotes?.map((vote) => (
              <VoteCard
                key={vote.id}
                vote={vote}
                scoring={scoringByCampaign.get(vote.pair.campaignId)}
                campaignName={nameByCampaign.get(vote.pair.campaignId)}
                onEdit={setEditingVote}
              />
            ))}
          </div>
        )}
      </div>

      <EditVoteDialog
        vote={editingVote}
        scoring={editingVote ? scoringByCampaign.get(editingVote.pair.campaignId) : undefined}
        campaignConfig={editingVote ? configByCampaign.get(editingVote.pair.campaignId) : undefined}
        open={!!editingVote}
        onClose={() => setEditingVote(null)}
      />
    </div>
  );
}
