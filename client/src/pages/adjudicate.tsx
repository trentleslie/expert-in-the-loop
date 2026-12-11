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
import { humanizeIdentifier } from "@/lib/competitionHelpers";
import { EvidenceStatusBadge } from "@/lib/evidenceTiers";
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Archive,
  GitCompare,
  FileBarChart2,
} from "lucide-react";
import type { AdjudicationStatus } from "@shared/schema";
import type { AdjudicationItem, AdjudicationQueueResponse } from "@shared/statsTypes";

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
        return apiRequest(
          "POST",
          `/api/campaigns/${campaignId}/deprecate/${selectedItem.pairId}`,
          {
            reason: reason.trim(),
            replacedByPairId: replacedByPairId.trim() || undefined,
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
        title: decision === "deprecated" ? "Pair deprecated" : "Adjudication saved",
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
        title: "Adjudication failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 max-w-6xl mx-auto space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
    <div className="min-h-screen bg-[#FAFBFD]">
      <div className="p-6 max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2 h-7">
              <Link href={`/campaigns/${campaignId}/results`}>
                <ArrowLeft className="w-4 h-4" />
                Back to Results
              </Link>
            </Button>
            <h1 className="text-2xl font-semibold text-[#0B152D]">
              Adjudication &amp; Chain Triage Workbench
            </h1>
            <p className="text-sm text-muted-foreground">
              Resolve disputed items, deprecate superseded pairs, and inspect A-B / B-C / A-C
              non-transitive confirmation triangles without altering raw reviewer votes.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="gap-1.5 bg-white">
            <Link href={`/campaigns/${campaignId}/report`}>
              <FileBarChart2 className="w-4 h-4" />
              Verification Report
            </Link>
          </Button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <Card className="border-card-border bg-white">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Pending Disputed Items</p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-[#E21C52] mt-0.5">
                {queue.disputedItems.length}
              </p>
            </CardContent>
          </Card>
          <Card className="border-card-border bg-white">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Non-Transitive Triangles</p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-amber-700 mt-0.5">
                {queue.transitiveChains.length}
              </p>
            </CardContent>
          </Card>
          <Card className="border-card-border bg-white">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Resolved / Deprecated</p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-[#005B33] mt-0.5">
                {queue.history.length}
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Disputed Queue */}
          <Card className="lg:col-span-7 border-card-border bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Pending Disputed Items ({queue.disputedItems.length})
              </CardTitle>
              <CardDescription>Items awaiting final owner resolution</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {queue.disputedItems.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  No unresolved disputed items.
                </p>
              ) : (
                queue.disputedItems.map((item) => (
                  <div
                    key={item.pairId}
                    className="rounded-lg border border-amber-500/30 bg-[#FAFBFD] p-3.5 flex flex-col gap-3"
                    data-testid={`adjudicate-item-${item.pairId}`}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <EvidenceStatusBadge status={item.evidenceStatus} />
                        <Badge variant="outline" className="text-[11px] bg-white">
                          {humanizeIdentifier(item.itemShape)}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {item.sourceId}
                          {item.targetId ? ` -> ${item.targetId}` : " (Unmapped)"}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#0B152D]">
                        {item.sourceText}
                        {item.targetText ? ` -> ${item.targetText}` : ""}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>Votes ({item.voteSummary.totalVotes}):</span>
                        {Object.entries(item.voteSummary.voteCounts).map(([k, v]) => (
                          <Badge key={k} variant="secondary" className="text-[11px] font-mono">
                            {k}: {v}
                          </Badge>
                        ))}
                      </div>
                      {item.voteSummary.reasonCodes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="text-[11px] text-muted-foreground">Reasons:</span>
                          {item.voteSummary.reasonCodes.map((code) => (
                            <Badge key={code} variant="outline" className="text-[10px] bg-white">
                              {humanizeIdentifier(code)}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-border/70">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 bg-white"
                        onClick={() => openModal(item, "adjudicated_confirmed")}
                        data-testid={`button-adj-confirm-${item.pairId}`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#005B33]" />
                        Confirm
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 bg-white"
                        onClick={() => openModal(item, "adjudicated_rejected")}
                        data-testid={`button-adj-reject-${item.pairId}`}
                      >
                        <XCircle className="w-3.5 h-3.5 text-[#E21C52]" />
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 gap-1.5 text-muted-foreground"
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

          {/* Right Column: Transitive Chains + Resolved History */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="border-card-border bg-white">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <GitCompare className="w-4 h-4 text-[#113682]" />
                  Non-Transitive Chain Flags ({queue.transitiveChains.length})
                </CardTitle>
                <CardDescription>
                  Triples where A matches B and B matches C, while A-C is unconfirmed or rejected
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {queue.transitiveChains.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No non-transitive triangles detected.
                  </p>
                ) : (
                  queue.transitiveChains.map((flag) => (
                    <div
                      key={`${flag.a}-${flag.b}-${flag.c}`}
                      className="rounded-md border border-amber-500/35 bg-amber-50/40 p-3 text-xs space-y-1.5"
                      data-testid={`chain-flag-${flag.a}-${flag.c}`}
                    >
                      <div className="font-medium text-[#0B152D] leading-snug">
                        <span>{flag.aText || flag.a}</span>
                        <span className="text-muted-foreground mx-1.5">&lt;-&gt;</span>
                        <span>{flag.bText || flag.b}</span>
                        <span className="text-muted-foreground mx-1.5">&lt;-&gt;</span>
                        <span>{flag.cText || flag.c}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {flag.a} / {flag.b} / {flag.c}
                        </span>
                        <Badge variant="outline" className="text-[10px] bg-white">
                          A-C status: {flag.edgeACStatus}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="border-card-border bg-white">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Resolved &amp; Deprecated History ({queue.history.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {queue.history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No adjudication decisions yet.</p>
                ) : (
                  queue.history.map((h) => (
                    <div
                      key={h.pairId}
                      className="rounded-md border border-border p-3 text-xs space-y-1"
                      data-testid={`history-item-${h.pairId}`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-medium text-foreground">
                          {h.sourceText}
                          {h.targetText ? ` -> ${h.targetText}` : ""}
                        </span>
                        <EvidenceStatusBadge status={h.evidenceStatus} />
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {h.adjudicationStatus && (
                          <Badge variant="secondary" className="text-[10px]">
                            {humanizeIdentifier(h.adjudicationStatus)}
                          </Badge>
                        )}
                        {h.replacedByPairId && (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            Replaced by: {h.replacedByPairId}
                          </span>
                        )}
                      </div>
                      {(h.adjudicationReason || h.deprecatedReason) && (
                        <p className="text-muted-foreground">
                          {h.deprecatedReason || h.adjudicationReason}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {decision === "deprecated" ? "Deprecate Pair" : "Record Adjudication Decision"}
              </DialogTitle>
              <DialogDescription>
                Decision: <strong>{humanizeIdentifier(decision)}</strong>. Raw reviewer votes
                remain unchanged in the audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="adjudication-reason">Justification</Label>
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
                  <Label htmlFor="deprecation-replacement-id">
                    Replacement Pair ID (optional)
                  </Label>
                  <Input
                    id="deprecation-replacement-id"
                    value={replacedByPairId}
                    onChange={(e) => setReplacedByPairId(e.target.value)}
                    placeholder="Optional UUID of replacement pair in this campaign"
                    className="font-mono text-xs"
                    data-testid="input-replacement-pair-id"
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
