import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AppAuthProvider,
  ClerkSignInPage,
  ClerkSignUpPage,
  ProtectedRoute,
  PublicRoute,
} from "@/lib/auth";
import { AppShell } from "@/components/AppShell";

import HomePage from "@/pages/home";
import JoinPage from "@/pages/join";
import ReviewPage from "@/pages/review";
import StatsPage from "@/pages/stats";
import VoteHistoryPage from "@/pages/vote-history";
import ReportPage from "@/pages/report";
import AdjudicatePage from "@/pages/adjudicate";
import AdminDashboard from "@/pages/admin/dashboard";
import AdminCampaigns from "@/pages/admin/campaigns";
import AdminResults from "@/pages/admin/results";
import AdminDatabase from "@/pages/admin/database";
import AdminUsers from "@/pages/admin/users";
import AdminSettings from "@/pages/admin/settings";
import AdminAnalytics from "@/pages/admin/analytics";
import AdminUpload from "@/pages/admin/upload";
import NotFound from "@/pages/not-found";

function AppProtectedRoute({
  children,
  requireAdmin = false,
}: {
  children: React.ReactNode;
  requireAdmin?: boolean;
}) {
  return (
    <ProtectedRoute
      requireAdmin={requireAdmin}
      renderShell={(content) => <AppShell>{content}</AppShell>}
    >
      {children}
    </ProtectedRoute>
  );
}

function Router() {
  return (
    <Switch>
      {/* Public routes — Clerk uses subpaths like /login/sso-callback */}
      <Route path="/login/:rest*">
        <PublicRoute>
          <ClerkSignInPage />
        </PublicRoute>
      </Route>
      <Route path="/login">
        <PublicRoute>
          <ClerkSignInPage />
        </PublicRoute>
      </Route>

      <Route path="/sign-up/:rest*">
        <PublicRoute>
          <ClerkSignUpPage />
        </PublicRoute>
      </Route>
      <Route path="/sign-up">
        <PublicRoute>
          <ClerkSignUpPage />
        </PublicRoute>
      </Route>

      {/* Protected reviewer & campaign-owner routes */}
      <Route path="/">
        <AppProtectedRoute>
          <HomePage />
        </AppProtectedRoute>
      </Route>

      <Route path="/campaigns/:id/join">
        <AppProtectedRoute>
          <JoinPage />
        </AppProtectedRoute>
      </Route>

      <Route path="/campaigns/:id/results">
        <AppProtectedRoute>
          <AdminResults />
        </AppProtectedRoute>
      </Route>

      <Route path="/campaigns/:id/report">
        <AppProtectedRoute>
          <ReportPage />
        </AppProtectedRoute>
      </Route>

      <Route path="/campaigns/:id/adjudicate">
        <AppProtectedRoute>
          <AdjudicatePage />
        </AppProtectedRoute>
      </Route>

      <Route path="/campaigns/:id/review">
        <AppProtectedRoute>
          <ReviewPage />
        </AppProtectedRoute>
      </Route>

      <Route path="/review/:id">
        <AppProtectedRoute>
          <ReviewPage />
        </AppProtectedRoute>
      </Route>

      <Route path="/stats">
        <AppProtectedRoute>
          <StatsPage />
        </AppProtectedRoute>
      </Route>

      <Route path="/vote-history">
        <AppProtectedRoute>
          <VoteHistoryPage />
        </AppProtectedRoute>
      </Route>

      <Route path="/history">
        <AppProtectedRoute>
          <VoteHistoryPage />
        </AppProtectedRoute>
      </Route>

      {/* Protected admin routes */}
      <Route path="/admin">
        <AppProtectedRoute requireAdmin>
          <AdminDashboard />
        </AppProtectedRoute>
      </Route>

      <Route path="/admin/campaigns">
        <AppProtectedRoute requireAdmin>
          <AdminCampaigns />
        </AppProtectedRoute>
      </Route>

      <Route path="/admin/campaigns/:id/results">
        <AppProtectedRoute requireAdmin>
          <AdminResults />
        </AppProtectedRoute>
      </Route>

      <Route path="/admin/campaigns/:id/upload">
        <AppProtectedRoute requireAdmin>
          <AdminUpload />
        </AppProtectedRoute>
      </Route>

      <Route path="/admin/database">
        <AppProtectedRoute requireAdmin>
          <AdminDatabase />
        </AppProtectedRoute>
      </Route>

      <Route path="/admin/users">
        <AppProtectedRoute requireAdmin>
          <AdminUsers />
        </AppProtectedRoute>
      </Route>

      <Route path="/admin/settings">
        <AppProtectedRoute requireAdmin>
          <AdminSettings />
        </AppProtectedRoute>
      </Route>

      <Route path="/analytics">
        <AppProtectedRoute>
          <AdminAnalytics />
        </AppProtectedRoute>
      </Route>

      {/* 404 */}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppAuthProvider>
        <TooltipProvider>
          <Router />
          <Toaster />
        </TooltipProvider>
      </AppAuthProvider>
    </QueryClientProvider>
  );
}

export default App;
