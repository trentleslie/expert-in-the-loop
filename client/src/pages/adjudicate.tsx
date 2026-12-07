import { useState } from "react";
import { useParams, Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { ArrowLeft, AlertTriangle, CheckCircle2, XCircle, Archive, GitCompare } from "lucide-react";
import type { AdjudicationStatus } from "@shared/schema";
import type { AdjudicationItem, AdjudicationQueueResponse } from "@shared/statsTypes";

export default function AdjudicatePage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selectedItem, setSelectedItem] = useState<AdjudicationItem | null>(null);
  const [decision, setDecision] = useState<AdjudicationStatus>("adjudicated_confirmed");
  const [reason, setReason] = useState("");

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
      return apiRequest("POST", `/api/campaigns/${campaignId}/adjudicate/${selectedItem.pairId}`, {
        decision,
        reason,
      });
    },
    onSuccess: () => {
      toast({ title: "Adjudication saved" });
      setSelectedItem(null);
      setReason("");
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
      <div className="p-6 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48" />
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
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2">
            <Link href={`/campaigns/${campaignId}/results`}>
              <ArrowLeft className="w-4 h-4" />
              Back to Results
            </Link>
          </Button>
          <h1 className="text-2xl font-semibold text-foreground">Adjudication & Chain Triage</h1>
          <p className="text-sm text-muted-foreground">
            Resolve disputed items and review non-transitive confirmation triangles without altering raw reviewer votes.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={`/campaigns/${campaignId}/report`}>Verification Report</Link>
        </Button>
      </div>

      <Card className="border-card-border">
        <CardHeader>
          <CardTitle className="text-base">
            Disputed Items ({queue.disputedItems.length})
          </CardTitle>
          <CardDescription>Items awaiting final owner resolution</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {queue.disputedItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No unresolved disputed items.</p>
          ) : (
            queue.disputedItems.map((item) => (
              <div
                key={item.pairId}
                className="rounded-lg border border-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                data-testid={`adjudicate-item-${item.pairId}`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline">{item.itemShape}</Badge>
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
                  <p className="text-xs text-muted-foreground">
                    Votes ({item.voteSummary.totalVotes}):{" "}
                    {Object.entries(item.voteSummary.voteCounts)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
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

      <Card className="border-card-border">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <GitCompare className="w-4 h-4" />
            Non-Transitive Chain Flags ({queue.transitiveChains.length})
          </CardTitle>
          <CardDescription>
            Triples where A matches B and B matches C, while A-C is unconfirmed or rejected
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {queue.transitiveChains.length === 0 ? (
            <p className="text-sm text-muted-foreground">No non-transitive triangles detected.</p>
          ) : (
            queue.transitiveChains.map((flag) => (
              <div
                key={`${flag.a}-${flag.b}-${flag.c}`}
                className="rounded-md border border-border p-3 text-sm flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  <strong>{flag.aText || flag.a}</strong> {"<->"} <strong>{flag.bText || flag.b}</strong>{" "}
                  {"<->"} <strong>{flag.cText || flag.c}</strong>
                </span>
                <Badge variant="outline">A-C status: {flag.edgeACStatus}</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {queue.history.length > 0 && (
        <Card className="border-card-border">
          <CardHeader>
            <CardTitle className="text-base">Adjudication History ({queue.history.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {queue.history.map((h) => (
              <div key={h.pairId} className="text-sm border-b border-border pb-2 last:border-b-0">
                <span className="font-medium">{h.sourceText}</span>{" "}
                <Badge variant="secondary">{h.adjudicationStatus}</Badge>
                {h.adjudicationReason && (
                  <p className="text-xs text-muted-foreground mt-1">{h.adjudicationReason}</p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Adjudication Decision</DialogTitle>
            <DialogDescription>
              Decision: <strong>{decision}</strong>. Raw reviewer votes remain unchanged in the audit log.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedItem(null)}>
              Cancel
            </Button>
            <Button
              disabled={reason.trim() === "" || adjudicateMutation.isPending}
              onClick={() => adjudicateMutation.mutate()}
              data-testid="button-submit-adjudication"
            >
              Confirm Decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
