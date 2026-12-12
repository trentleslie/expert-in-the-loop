import { useState } from "react";
import { useParams, Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { formatApiError } from "@/lib/competitionHelpers";
import { EvidenceStatusBadge } from "@/lib/evidenceTiers";
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Archive,
  GitCompare,
  FileBarChart2,
  Loader2,
} from "lucide-react";
import type { AdjudicationStatus } from "@shared/schema";
import type { AdjudicationItem, AdjudicationQueueResponse } from "@shared/statsTypes";

function formatDecisionLabel(decision: AdjudicationStatus | string | null): string {
  switch (decision) {
    case "adjudicated_confirmed":
      return "Confirmed (Adjudicated)";
    case "adjudicated_rejected":
      return "Rejected (Adjudicated)";
    case "deprecated":
      return "Deprecated";
    default:
      return decision ? decision.replace(/_/g, " ") : "Pending";
  }
}

export default function AdjudicatePage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selectedItem, setSelectedItem] = useState<AdjudicationItem | null>(null);
  const [decision, setDecision] = useState<AdjudicationStatus>("adjudicated_confirmed");
  const [reason, setReason] = useState("");
  const [replacedByPairId, setReplacedByPairId] = useState("");

  const {
    data: queue,
    isLoading,
    error,
  } = useQuery<AdjudicationQueueResponse>({
    queryKey: [`/api/campaigns/${campaignId}/adjudications`],
    enabled: !!campaignId,
  });

  const adjudicateMutation = useMutation({
    mutationFn: async () => {
      if (!selectedItem || !campaignId) return;
      const trimmedReplacement = replacedByPairId.trim();
      if (decision === "deprecated") {
        return apiRequest(
          "POST",
          `/api/campaigns/${campaignId}/deprecate/${selectedItem.pairId}`,
          {
            reason: reason.trim(),
            ...(trimmedReplacement ? { replacedByPairId: trimmedReplacement } : {}),
          },
        );
      }
      return apiRequest(
        "POST",
        `/api/campaigns/${campaignId}/adjudicate/${selectedItem.pairId}`,
        {
          decision,
          reason: reason.trim(),
        },
      );
    },
    onSuccess: () => {
      toast({
        title: decision === "deprecated" ? "Item deprecated" : "Adjudication saved",
        description: "Raw reviewer votes remain preserved in the audit log.",
      });
      setSelectedItem(null);
      setReason("");
      setReplacedByPairId("");
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/adjudications`] });
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/report`] });
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/next-pair`] });
      qc.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (err: unknown) => {
      toast({
        title: "Action failed",
        description: formatApiError(err, "Could not save adjudication decision."),
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FAFBFD] p-6">
        <div className="max-w-5xl mx-auto space-y-4">
          <Skeleton className="h-8 w-64" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
          <Skeleton className="h-48" />
        </div>
      </div>
    );
  }

  if (error || !queue) {
    return (
      <div className="min-h-screen bg-[#FAFBFD] p-6 flex items-center justify-center">
        <Card className="max-w-md w-full border-border bg-white">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-[#E21C52] mx-auto" />
            <h2 className="text-lg font-semibold text-[#0B152D]">Adjudication Queue Unavailable</h2>
            <p className="text-sm text-muted-foreground">
              {formatApiError(
                error,
                "Only campaign owners or administrators can adjudicate disputed items.",
              )}
            </p>
            <Button asChild variant="outline">
              <Link href="/">Return Home</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const openModal = (item: AdjudicationItem, initialDecision: AdjudicationStatus) => {
    setSelectedItem(item);
    setDecision(initialDecision);
    setReason("");
    setReplacedByPairId("");
  };

  return (
    <div className="min-h-screen bg-[#FAFBFD]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2 h-7 text-xs">
              <Link href={`/campaigns/${campaignId}/results`}>
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Results
              </Link>
            </Button>
            <h1 className="text-2xl font-semibold text-[#0B152D]">
              Adjudication &amp; Chain Triage
            </h1>
            <p className="text-sm text-muted-foreground">
              Resolve disputed items, review non-transitive triangles, and deprecate outdated pairs while preserving raw reviewer votes immutably.
            </p>
          </div>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="gap-1.5 border-[#113682]/30 text-[#113682]"
          >
            <Link href={`/campaigns/${campaignId}/report`}>
              <FileBarChart2 className="w-4 h-4" />
              Verification Report
            </Link>
          </Button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="border-border bg-white border-t-2 border-t-[#E21C52]">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Pending Disputed
              </p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-[#0B152D] mt-1">
                {queue.disputedItems.length}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border bg-white border-t-2 border-t-[#3AC2CB]">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Non-Transitive Triangles
              </p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-[#0B152D] mt-1">
                {queue.transitiveChains.length}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border bg-white border-t-2 border-t-[#005B33]">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Resolved / Deprecated
              </p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-[#0B152D] mt-1">
                {queue.history.length}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Pending Disputed Queue */}
        <Card className="border-border bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold text-[#0B152D]">
              Pending Disputed Items ({queue.disputedItems.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Items awaiting owner confirmation, rejection, or deprecation
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {queue.disputedItems.length === 0 ? (
              <div className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No unresolved disputed items in this campaign.
              </div>
            ) : (
              queue.disputedItems.map((item) => (
                <div
                  key={item.pairId}
                  className="rounded-lg border border-border border-l-4 border-l-[#E21C52] bg-[#FAFBFD] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  data-testid={`adjudicate-item-${item.pairId}`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <EvidenceStatusBadge status={item.evidenceStatus} />
                      <Badge variant="outline" className="font-mono text-[11px] bg-white">
                        {item.itemShape}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {item.sourceId}
                      </span>
                      {item.targetId && (
                        <span className="font-mono text-xs text-muted-foreground">
                          to {item.targetId}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[#0B152D]">
                      {item.sourceText}
                      {item.targetText ? ` -> ${item.targetText}` : " (Unmapped item)"}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                      <span className="font-mono">
                        {Object.keys(item.voteSummary.voteCounts).length > 0
                          ? `Votes (${item.voteSummary.totalVotes}): ${Object.entries(item.voteSummary.voteCounts)
                              .map(([k, v]) => `${k}=${v}`)
                              .join(", ")}`
                          : `Votes (${item.voteSummary.totalVotes})`}
                      </span>
                      {item.voteSummary.reasonCodes.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.voteSummary.reasonCodes.map((rc) => (
                            <Badge key={rc} variant="secondary" className="text-[10px] bg-white border border-border">
                              {rc}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 bg-white border-[#005B33]/40 text-[#005B33] hover:bg-[#005B33]/5"
                      onClick={() => openModal(item, "adjudicated_confirmed")}
                      data-testid={`button-adj-confirm-${item.pairId}`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 bg-white border-[#E21C52]/40 text-[#E21C52] hover:bg-[#E21C52]/5"
                      onClick={() => openModal(item, "adjudicated_rejected")}
                      data-testid={`button-adj-reject-${item.pairId}`}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 bg-white text-muted-foreground"
                      onClick={() => openModal(item, "deprecated")}
                      data-testid={`button-adj-deprecate-${item.pairId}`}
                    >
                      <Archive className="w-3.5 h-3.5" />
                      Deprecate
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Non-Transitive Chain Flags */}
        <Card className="border-border bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold text-[#0B152D] flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-[#113682]" />
              Non-Transitive Confirmation Triangles ({queue.transitiveChains.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Triples where A confirmed B and B confirmed C, while edge A-C is absent, unreviewed, disputed, or rejected
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {queue.transitiveChains.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No non-transitive confirmation triangles detected.
              </p>
            ) : (
              queue.transitiveChains.map((flag) => (
                <div
                  key={`${flag.a}-${flag.b}-${flag.c}`}
                  className="rounded-md border border-[#3AC2CB]/50 bg-[#FAFBFD] p-3.5 flex flex-wrap items-center justify-between gap-3"
                  data-testid={`triangle-flag-${flag.a}-${flag.b}-${flag.c}`}
                >
                  <div className="space-y-1 text-sm text-[#0B152D]">
                    <div>
                      <strong>{flag.aText || flag.a}</strong>{" "}
                      <span className="text-[#005B33] font-mono text-xs px-1">confirmed</span>{" "}
                      <strong>{flag.bText || flag.b}</strong>{" "}
                      <span className="text-[#005B33] font-mono text-xs px-1">confirmed</span>{" "}
                      <strong>{flag.cText || flag.c}</strong>
                    </div>
                    <div className="text-xs font-mono text-muted-foreground">
                      IDs: {flag.a} | {flag.b} | {flag.c}
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="bg-white border-[#E21C52]/40 text-[#E21C52] font-mono text-xs"
                  >
                    A-C edge: {flag.edgeACStatus}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Resolved & Deprecated History */}
        {queue.history.length > 0 && (
          <Card className="border-border bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-[#0B152D]">
                Resolved &amp; Deprecated History ({queue.history.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {queue.history.map((h) => (
                <div
                  key={h.pairId}
                  className="rounded-md border border-border bg-[#FAFBFD] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  data-testid={`adjudicate-history-${h.pairId}`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <EvidenceStatusBadge status={h.evidenceStatus} />
                      <Badge variant="outline" className="bg-white text-xs">
                        {formatDecisionLabel(h.adjudicationStatus)}
                      </Badge>
                      <span className="text-sm font-medium text-[#0B152D]">
                        {h.sourceText}
                        {h.targetText ? ` -> ${h.targetText}` : ""}
                      </span>
                    </div>
                    {(h.adjudicationReason || h.deprecatedReason) && (
                      <p className="text-xs text-muted-foreground">
                        Justification: {h.deprecatedReason || h.adjudicationReason}
                      </p>
                    )}
                    {h.replacedByPairId && (
                      <p className="text-xs font-mono text-[#113682]">
                        Replaced by pair: {h.replacedByPairId}
                      </p>
                    )}
                  </div>
                  {h.adjudicatedAt && (
                    <span className="text-xs text-muted-foreground shrink-0">
                      {new Date(h.adjudicatedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Adjudication / Deprecation Dialog */}
        <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
          <DialogContent className="bg-white">
            <DialogHeader>
              <DialogTitle className="text-[#0B152D]">
                {decision === "deprecated"
                  ? "Deprecate Pair"
                  : "Record Adjudication Decision"}
              </DialogTitle>
              <DialogDescription>
                Decision: <strong>{formatDecisionLabel(decision)}</strong>. Raw reviewer votes remain unchanged in the audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="adjudication-reason">Justification *</Label>
                <Textarea
                  id="adjudication-reason"
                  placeholder={
                    decision === "deprecated"
                      ? "Explain why this pair is deprecated and excluded from future review..."
                      : "Explain why this adjudication override applies..."
                  }
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  data-testid="input-adjudication-reason"
                />
              </div>
              {decision === "deprecated" && (
                <div className="space-y-1.5">
                  <Label htmlFor="deprecate-replacement-id">
                    Replacement Pair ID (optional)
                  </Label>
                  <Input
                    id="deprecate-replacement-id"
                    value={replacedByPairId}
                    onChange={(e) => setReplacedByPairId(e.target.value)}
                    placeholder="Optional UUID of replacement pair in this campaign"
                    className="font-mono text-xs"
                    data-testid="input-deprecate-replacement-id"
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedItem(null)}>
                Cancel
              </Button>
              <Button
                disabled={reason.trim() === "" || adjudicateMutation.isPending}
                onClick={() => adjudicateMutation.mutate()}
                className={
                  decision === "deprecated"
                    ? "bg-[#E21C52] hover:bg-[#c81848] text-white"
                    : "bg-[#113682] hover:bg-[#0d2b69] text-white"
                }
                data-testid="button-submit-adjudication"
              >
                {adjudicateMutation.isPending && (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                )}
                {decision === "deprecated" ? "Deprecate Pair" : "Confirm Decision"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
