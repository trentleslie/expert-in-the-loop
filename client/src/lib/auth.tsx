import { createContext, useContext, type ReactNode } from "react";
import { Redirect, useLocation } from "wouter";
import { ClerkProvider, SignIn, SignUp, useAuth as useClerkAuth, useClerk, useUser } from "@clerk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@shared/schema";
import { PhLogo } from "@/components/ph-logo";
import { Skeleton } from "@/components/ui/skeleton";

const IS_LOCAL_TEST_AUTH =
  !import.meta.env.PROD && import.meta.env.VITE_LOCAL_TEST_AUTH === "1";
const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

export type AuthContextType = {
  // DEGRADED-STATE CONTRACT: `user` may be null even when `isAuthenticated` is
  // true when Clerk reports signed in but `/api/auth/me` fails. Callers MUST
  // null-guard `user` rather than assuming `isAuthenticated` implies non-null `user`.
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  error: string | null;
  logout: () => Promise<void>;
  refetch: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

function LocalTestAuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const {
    data,
    isLoading,
    error: queryError,
    refetch,
  } = useQuery<{ user: User } | null>({
    queryKey: ["/api/auth/me"],
    retry: 1,
    staleTime: 1000 * 60 * 5,
  });

  const user = data?.user ?? null;
  const isAuthenticated = !!user;
  const isAdmin = user?.role === "admin";
  const error = queryError ? "Unable to load local test user." : null;

  const logout = async () => {
    await fetch("/api/__test/logout", { method: "POST", credentials: "include" });
    qc.clear();
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated,
        isAdmin,
        error,
        logout,
        refetch: () => {
          void refetch();
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

function ClerkAuthBridge({ children }: { children: ReactNode }) {
  const { isSignedIn, isLoaded: clerkLoaded } = useClerkAuth();
  const { isLoaded: userLoaded } = useUser();
  const { signOut } = useClerk();

  const {
    data,
    isLoading: queryLoading,
    error: queryError,
    refetch,
  } = useQuery<{ user: User } | null>({
    queryKey: ["/api/auth/me"],
    retry: 2,
    staleTime: 1000 * 60 * 5,
    enabled: !!isSignedIn,
  });

  const isLoading = !clerkLoaded || !userLoaded || (!!isSignedIn && queryLoading);
  const user = data?.user ?? null;
  const isAuthenticated = !!isSignedIn && (!!user || !!queryError);
  const isAdmin = user?.role === "admin";
  const error = queryError
    ? "Unable to load user data. Some features may be unavailable."
    : null;

  const logout = async () => {
    await signOut();
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated,
        isAdmin,
        error,
        logout,
        refetch: () => {
          void refetch();
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

function ClerkAuthProvider({ children }: { children: ReactNode }) {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      routerPush={(to) => setLocation(to)}
      routerReplace={(to) => setLocation(to, { replace: true })}
      signInUrl="/login"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      afterSignOutUrl="/login"
    >
      <ClerkAuthBridge>{children}</ClerkAuthBridge>
    </ClerkProvider>
  );
}

export function AppAuthProvider({ children }: { children: ReactNode }) {
  if (IS_LOCAL_TEST_AUTH) {
    return <LocalTestAuthProvider>{children}</LocalTestAuthProvider>;
  }
  return <ClerkAuthProvider>{children}</ClerkAuthProvider>;
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AppAuthProvider");
  }
  return ctx;
}

export function AuthLoadingScreen() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="space-y-4 w-full max-w-md p-8">
        <Skeleton className="h-12 w-12 rounded-full mx-auto" />
        <Skeleton className="h-4 w-3/4 mx-auto" />
        <Skeleton className="h-4 w-1/2 mx-auto" />
      </div>
    </div>
  );
}

export function ProtectedRoute({
  children,
  requireAdmin = false,
  renderShell,
}: {
  children: ReactNode;
  requireAdmin?: boolean;
  renderShell: (content: ReactNode) => ReactNode;
}) {
  const { isAuthenticated, isLoading, isAdmin } = useAuth();
  const [location] = useLocation();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!isAuthenticated) {
    return <Redirect to={`/login?redirect=${encodeURIComponent(location)}`} />;
  }

  if (requireAdmin && !isAdmin) {
    return <Redirect to="/" />;
  }

  return <>{renderShell(children)}</>;
}

export function PublicRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (isAuthenticated) {
    return <Redirect to="/" />;
  }

  return <>{children}</>;
}

function readPostSignInRedirect(): string {
  const isRelative = (v: string | null): v is string =>
    !!v && v.startsWith("/") && !v.startsWith("//");
  const fromQuery = new URLSearchParams(window.location.search).get("redirect");
  if (isRelative(fromQuery)) {
    sessionStorage.setItem("postSignInRedirect", fromQuery);
  } else if (window.location.pathname === "/login") {
    sessionStorage.removeItem("postSignInRedirect");
  }
  const stored = sessionStorage.getItem("postSignInRedirect");
  return isRelative(stored) ? stored : "/";
}

export function ClerkSignInPage() {
  if (IS_LOCAL_TEST_AUTH) {
    return (
      <div className="min-h-screen bg-neutral-50 flex flex-col items-center justify-center p-4">
        <PhLogo className="h-8 mb-6" />
        <p className="text-sm text-muted-foreground">
          Local test session is unauthenticated. Use test login endpoint to authenticate.
        </p>
      </div>
    );
  }

  const redirectUrl = readPostSignInRedirect();
  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col items-center justify-center p-4">
      <PhLogo className="h-8 mb-6" />
      <SignIn
        routing="path"
        path="/login"
        signUpUrl="/sign-up"
        forceRedirectUrl={redirectUrl}
        signUpForceRedirectUrl={redirectUrl}
      />
    </div>
  );
}

export function ClerkSignUpPage() {
  if (IS_LOCAL_TEST_AUTH) {
    return <Redirect to="/login" />;
  }

  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col items-center justify-center p-4">
      <PhLogo className="h-8 mb-6" />
      <SignUp routing="path" path="/sign-up" signInUrl="/login" />
    </div>
  );
}
