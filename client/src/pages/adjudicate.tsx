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
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Archive,
  GitCompare,
  Scale,
  History,
} from "lucide-react";
import type { AdjudicationStatus } from "@shared/schema";
import type { AdjudicationItem, AdjudicationQueueResponse } from "@shared/statsTypes";
import { formatTokenLabel, getItemShapeLabel } from "@/lib/competitionCedar";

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
          replacedByPairId: replacedByPairId.trim() || undefined,
        });
      }
      return apiRequest("POST", `/api/campaigns/${campaignId}/adjudicate/${selectedItem.pairId}`, {
        decision,
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      toast({
        title: decision === "deprecated" ? "Item deprecated" : "Adjudication recorded",
        description: "Raw reviewer votes remain preserved in the audit log.",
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
      <div className="p-6 max-w-6xl mx-auto space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (error || !queue) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <Card className="border-card-border">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
            <h2 className="text-lg font-semibold">Adjudication Queue Unavailable</h2>
            <p className="text-sm text-muted-foreground">
              {(error as Error)?.message || "Only campaign owners or administrators can adjudicate disputed items."}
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
    <div className="min-h-screen bg-background">
      <div className="p-5 sm:p-6 max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-1">
            <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2 h-7">
              <Link href={`/campaigns/${campaignId}/results`}>
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Results
              </Link>
            </Button>
            <h1 className="text-2xl font-semibold text-foreground">Adjudication &amp; Chain Workbench</h1>
            <p className="text-sm text-muted-foreground">
              Resolve disputed items, inspect non-transitive triangles, and deprecate superseded items without modifying raw votes.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href={`/campaigns/${campaignId}/report`}>Verification Report</Link>
          </Button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="border-card-border">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Pending Disputed</p>
                <p className="text-2xl font-semibold font-mono tabular-nums" data-testid="count-pending-disputed">
                  {queue.disputedItems.length}
                </p>
              </div>
              <Scale className="w-5 h-5 text-primary" />
            </CardContent>
          </Card>
          <Card className="border-card-border">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Non-Transitive Chains</p>
                <p className="text-2xl font-semibold font-mono tabular-nums" data-testid="count-transitive-chains">
                  {queue.transitiveChains.length}
                </p>
              </div>
              <GitCompare className="w-5 h-5 text-destructive" />
            </CardContent>
          </Card>
          <Card className="border-card-border">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Resolved / Deprecated</p>
                <p className="text-2xl font-semibold font-mono tabular-nums" data-testid="count-adjudication-history">
                  {queue.history.length}
                </p>
              </div>
              <History className="w-5 h-5 text-success" />
            </CardContent>
          </Card>
        </div>

        {/* Pending Disputed Queue */}
        <Card className="border-card-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Pending Disputed Items ({queue.disputedItems.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Items awaiting owner adjudication or deprecation
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {queue.disputedItems.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">No unresolved disputed items.</p>
            ) : (
              queue.disputedItems.map((item) => (
                <div
                  key={item.pairId}
                  className="rounded-lg border border-warning-border bg-warning-bg/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  data-testid={`adjudicate-item-${item.pairId}`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">
                        {getItemShapeLabel(item.itemShape)}
                      </Badge>
                      <Badge variant="secondary" className="text-xs">
                        Pending Dispute
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">{item.sourceId}</span>
                      {item.targetId && (
                        <span className="font-mono text-xs text-muted-foreground">
                          to {item.targetId}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-foreground">
                      {item.sourceText}
                      {item.targetText ? ` -> ${item.targetText}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground font-mono">
                      Votes ({item.voteSummary.totalVotes}):{" "}
                      {Object.entries(item.voteSummary.voteCounts)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(", ")}
                    </p>
                    {item.voteSummary.reasonCodes.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {item.voteSummary.reasonCodes.map((code) => (
                          <Badge key={code} variant="outline" className="text-[11px] font-normal">
                            {formatTokenLabel(code)}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      onClick={() => openModal(item, "adjudicated_confirmed")}
                      data-testid={`button-adj-confirm-${item.pairId}`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      onClick={() => openModal(item, "adjudicated_rejected")}
                      data-testid={`button-adj-reject-${item.pairId}`}
                    >
                      <XCircle className="w-3.5 h-3.5 text-destructive" />
                      Reject
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="gap-1"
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
              Non-Transitive Chain Flags ({queue.transitiveChains.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Open triangles where A matches B and B matches C, while A-C is unconfirmed, absent, or rejected
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {queue.transitiveChains.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">No non-transitive triangles detected.</p>
            ) : (
              queue.transitiveChains.map((flag) => (
                <div
                  key={`${flag.a}-${flag.b}-${flag.c}`}
                  className="rounded-md border border-border bg-muted/20 p-3 text-sm flex flex-wrap items-center justify-between gap-2"
                  data-testid={`chain-flag-${flag.a}-${flag.b}-${flag.c}`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div>
                      <strong>{flag.aText || flag.a}</strong>{" "}
                      <span className="text-muted-foreground">{"<->"}</span>{" "}
                      <strong>{flag.bText || flag.b}</strong>{" "}
                      <span className="text-muted-foreground">{"<->"}</span>{" "}
                      <strong>{flag.cText || flag.c}</strong>
                    </div>
                    <p className="text-xs font-mono text-muted-foreground">
                      {flag.a} / {flag.b} / {flag.c}
                    </p>
                  </div>
                  <Badge variant="destructive" className="text-xs font-mono">
                    A-C: {flag.edgeACStatus}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Resolved & Deprecated History */}
        <Card className="border-card-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Resolved &amp; Deprecated History ({queue.history.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Audit-preserving record of completed adjudications and deprecations
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {queue.history.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">No adjudicated or deprecated items yet.</p>
            ) : (
              queue.history.map((h) => (
                <div
                  key={h.pairId}
                  className="rounded-md border border-border p-3 text-sm space-y-1"
                  data-testid={`history-item-${h.pairId}`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-foreground">
                      {h.sourceText}
                      {h.targetText ? ` -> ${h.targetText}` : ""}
                    </span>
                    <Badge
                      variant={
                        h.adjudicationStatus === "adjudicated_confirmed"
                          ? "default"
                          : h.adjudicationStatus === "deprecated"
                            ? "outline"
                            : "destructive"
                      }
                    >
                      {formatTokenLabel(h.adjudicationStatus || h.evidenceStatus)}
                    </Badge>
                  </div>
                  {(h.adjudicationReason || h.deprecatedReason) && (
                    <p className="text-xs text-muted-foreground">
                      Reason: {h.adjudicationReason || h.deprecatedReason}
                    </p>
                  )}
                  {h.replacedByPairId && (
                    <p className="text-xs font-mono text-muted-foreground">
                      Replaced by pair: {h.replacedByPairId}
                    </p>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Adjudication / Deprecation Modal */}
        <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {decision === "deprecated" ? "Deprecate Item" : "Record Adjudication Decision"}
              </DialogTitle>
              <DialogDescription>
                Decision: <strong>{formatTokenLabel(decision)}</strong>. Raw reviewer votes remain immutable in the audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="adjudication-reason">Justification (Required)</Label>
                <Textarea
                  id="adjudication-reason"
                  placeholder="Explain why this consensus resolution or deprecation applies..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  data-testid="input-adjudication-reason"
                />
              </div>
              {decision === "deprecated" && (
                <div className="space-y-1.5">
                  <Label htmlFor="deprecate-replacement-id">
                    Replacement Pair ID (Optional)
                  </Label>
                  <Input
                    id="deprecate-replacement-id"
                    value={replacedByPairId}
                    onChange={(e) => setReplacedByPairId(e.target.value)}
                    placeholder="UUID of superseding pair in this campaign"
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
                data-testid="button-submit-adjudication"
              >
                {decision === "deprecated" ? "Confirm Deprecation" : "Confirm Decision"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
