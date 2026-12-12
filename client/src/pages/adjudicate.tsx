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
import { EvidenceStatusBadge } from "@/lib/evidenceTiers";
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Archive,
  GitCompare,
  FileBarChart2,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import type { AdjudicationStatus } from "@shared/schema";
import type { AdjudicationItem, AdjudicationQueueResponse } from "@shared/statsTypes";

function formatDecisionLabel(decision: string | null | undefined): string {
  switch (decision) {
    case "adjudicated_confirmed":
      return "Adjudicated Confirmed";
    case "adjudicated_rejected":
      return "Adjudicated Rejected";
    case "deprecated":
      return "Deprecated";
    default:
      return decision ?? "Resolved";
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
      if (decision === "deprecated") {
        return apiRequest("POST", `/api/campaigns/${campaignId}/deprecate/${selectedItem.pairId}`, {
          reason: reason.trim(),
          ...(replacedByPairId.trim() ? { replacedByPairId: replacedByPairId.trim() } : {}),
        });
      }
      return apiRequest("POST", `/api/campaigns/${campaignId}/adjudicate/${selectedItem.pairId}`, {
        decision,
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      toast({
        title: decision === "deprecated" ? "Item deprecated" : "Adjudication saved",
        description: "Raw reviewer votes remain preserved immutably in the audit log.",
      });
      setSelectedItem(null);
      setReason("");
      setReplacedByPairId("");
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/adjudications`] });
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/report`] });
      qc.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (err: Error) => {
      toast({
        title: "Action failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (error || !queue) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <Card className="border-card-border">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
            <h2 className="text-lg font-semibold">Adjudication Queue Unavailable</h2>
            <p className="text-sm text-muted-foreground">
              {(error as Error)?.message ||
                "Only campaign owners or administrators can adjudicate disputed items."}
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2">
              <Link href={`/campaigns/${campaignId}/results`}>
                <ArrowLeft className="w-4 h-4" />
                Back to Results
              </Link>
            </Button>
          </div>
          <h1 className="text-2xl font-semibold text-foreground">Adjudication & Chain Triage</h1>
          <p className="text-sm text-muted-foreground">
            Resolve disputed consensus items, inspect non-transitive confirmation triangles, or deprecate obsolete pairs without altering raw reviewer votes.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href={`/campaigns/${campaignId}/report`}>
            <FileBarChart2 className="w-4 h-4" />
            Verification Report
          </Link>
        </Button>
      </div>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-card-border">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Pending Disputes</p>
              <p className="text-2xl font-semibold tabular-nums mt-0.5" data-testid="stat-pending-disputes">
                {queue.disputedItems.length}
              </p>
            </div>
            <Badge
              variant="outline"
              className={
                queue.disputedItems.length > 0
                  ? "bg-warning-bg text-warning border-warning-border"
                  : "bg-success-bg text-success border-success-border"
              }
            >
              {queue.disputedItems.length > 0 ? "Action needed" : "Clear"}
            </Badge>
          </CardContent>
        </Card>
        <Card className="border-card-border">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Non-Transitive Triangles</p>
              <p className="text-2xl font-semibold tabular-nums mt-0.5" data-testid="stat-transitive-chains">
                {queue.transitiveChains.length}
              </p>
            </div>
            <GitCompare className="w-5 h-5 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card className="border-card-border">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Resolved / Deprecated</p>
              <p className="text-2xl font-semibold tabular-nums mt-0.5" data-testid="stat-adjudication-history">
                {queue.history.length}
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-success" />
          </CardContent>
        </Card>
      </div>

      {/* Disputed Items Queue */}
      <Card className="border-card-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Disputed Items Queue ({queue.disputedItems.length})
          </CardTitle>
          <CardDescription>
            Items where reviewers disagreed below consensus thresholds, awaiting final owner resolution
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
                className="rounded-lg border border-warning-border/60 bg-warning-bg/20 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                data-testid={`adjudicate-item-${item.pairId}`}
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <EvidenceStatusBadge status={item.evidenceStatus} />
                    <Badge variant="outline" className="text-xs font-normal">
                      {item.itemShape}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">{item.sourceId}</span>
                    {item.targetId && (
                      <span className="font-mono text-xs text-muted-foreground">
                        -&gt; {item.targetId}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-foreground break-words">
                    {item.sourceText}
                    {item.targetText ? ` -> ${item.targetText}` : " (Unmapped / one-sided)"}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                    <span className="font-medium text-foreground tabular-nums">
                      {item.voteSummary.totalVotes} votes:
                    </span>
                    {Object.entries(item.voteSummary.voteCounts).map(([k, v]) => (
                      <Badge key={k} variant="secondary" className="text-[11px] font-mono">
                        {k}: {v}
                      </Badge>
                    ))}
                  </div>
                  {item.voteSummary.reasonCodes.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      <span className="text-xs text-muted-foreground">Reasons raised:</span>
                      {item.voteSummary.reasonCodes.map((rc) => (
                        <Badge key={rc} variant="outline" className="text-[11px] font-mono">
                          {rc}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 border-success-border hover:bg-success-bg"
                    onClick={() => openModal(item, "adjudicated_confirmed")}
                    data-testid={`button-adj-confirm-${item.pairId}`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 border-danger-border hover:bg-danger-bg"
                    onClick={() => openModal(item, "adjudicated_rejected")}
                    data-testid={`button-adj-reject-${item.pairId}`}
                  >
                    <XCircle className="w-3.5 h-3.5 text-destructive" />
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5 text-muted-foreground"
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
      <Card className="border-card-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-primary" />
            Non-Transitive Confirmation Chains ({queue.transitiveChains.length})
          </CardTitle>
          <CardDescription>
            Open triangles where A-B and B-C are confirmed, while A-C is absent, unreviewed, disputed, or rejected
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {queue.transitiveChains.length === 0 ? (
            <p className="text-sm text-muted-foreground">No non-transitive triangles detected.</p>
          ) : (
            queue.transitiveChains.map((flag) => (
              <div
                key={`${flag.a}-${flag.b}-${flag.c}`}
                className="rounded-md border border-border bg-muted/20 p-3.5 text-sm flex flex-wrap items-center justify-between gap-3"
                data-testid={`transitive-chain-${flag.a}-${flag.b}-${flag.c}`}
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-medium text-foreground">
                    <span>{flag.aText || flag.a}</span>{" "}
                    <span className="text-muted-foreground font-mono text-xs">&lt;-&gt;</span>{" "}
                    <span>{flag.bText || flag.b}</span>{" "}
                    <span className="text-muted-foreground font-mono text-xs">&lt;-&gt;</span>{" "}
                    <span>{flag.cText || flag.c}</span>
                  </p>
                  <p className="text-xs font-mono text-muted-foreground">
                    Nodes: {flag.a} / {flag.b} / {flag.c}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    flag.edgeACStatus === "expert_rejected" || flag.edgeACStatus === "disputed"
                      ? "bg-danger-bg text-danger border-danger-border"
                      : "bg-warning-bg text-warning border-warning-border"
                  }
                >
                  A-C edge: {flag.edgeACStatus}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Adjudication & Deprecation History */}
      <Card className="border-card-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Resolved & Deprecated History ({queue.history.length})
          </CardTitle>
          <CardDescription>
            Audit trail of owner consensus overrides and deprecated pairs
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {queue.history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No resolved or deprecated items yet.</p>
          ) : (
            queue.history.map((h) => (
              <div
                key={h.pairId}
                className="rounded-md border border-border p-3.5 space-y-1.5"
                data-testid={`adjudicate-history-${h.pairId}`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <EvidenceStatusBadge status={h.evidenceStatus} />
                    <Badge variant="secondary" className="text-xs">
                      {formatDecisionLabel(h.adjudicationStatus)}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">{h.sourceId}</span>
                  </div>
                  {h.adjudicatedAt && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {new Date(h.adjudicatedAt).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-sm font-medium text-foreground">
                  {h.sourceText}
                  {h.targetText ? ` -> ${h.targetText}` : ""}
                </p>
                {(h.adjudicationReason || h.deprecatedReason) && (
                  <p className="text-xs text-muted-foreground">
                    <strong className="text-foreground">Justification:</strong>{" "}
                    {h.adjudicationReason || h.deprecatedReason}
                  </p>
                )}
                {h.replacedByPairId && (
                  <p className="text-xs font-mono text-muted-foreground">
                    Replaced by pair ID: {h.replacedByPairId}
                  </p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Decision / Deprecation Dialog */}
      <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {decision === "deprecated" ? "Deprecate Pair" : "Record Adjudication Decision"}
            </DialogTitle>
            <DialogDescription>
              Action: <strong>{formatDecisionLabel(decision)}</strong>. Raw reviewer votes remain
              unchanged in the audit log.
              {decision === "deprecated"
                ? " Deprecated pairs are excluded from future review queues."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {selectedItem && (
              <div className="rounded-md bg-muted/50 p-3 text-xs space-y-1">
                <p className="font-medium text-foreground">
                  {selectedItem.sourceText}
                  {selectedItem.targetText ? ` -> ${selectedItem.targetText}` : ""}
                </p>
                <p className="font-mono text-muted-foreground">Pair ID: {selectedItem.pairId}</p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="adjudication-reason">
                {decision === "deprecated" ? "Deprecation Reason" : "Adjudication Justification"}
              </Label>
              <Textarea
                id="adjudication-reason"
                placeholder="Explain why this consensus override or deprecation applies..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                data-testid="input-adjudication-reason"
              />
            </div>
            {decision === "deprecated" && (
              <div className="space-y-1.5">
                <Label htmlFor="replaced-by-pair-id">Replacement Pair ID (optional)</Label>
                <Input
                  id="replaced-by-pair-id"
                  placeholder="UUID of superseding pair in this campaign (optional)"
                  value={replacedByPairId}
                  onChange={(e) => setReplacedByPairId(e.target.value)}
                  data-testid="input-replaced-by-pair-id"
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
              data-testid="button-submit-adjudication"
            >
              {adjudicateMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {decision === "deprecated" ? "Deprecate Pair" : "Confirm Decision"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
