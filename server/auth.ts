import { clerkMiddleware, getAuth } from "@clerk/express";
import type { Express, Request, RequestHandler } from "express";
import { storage } from "./storage";

export type RequestAuthState = {
  userId: string | null;
  sessionClaims: Record<string, unknown>;
};

export const LOCAL_TEST_AUTH_COOKIE = "eitl_test_user";

export function isLocalTestAuthEnabled(): boolean {
  if (process.env.EITL_LOCAL_TEST_AUTH === "1" && process.env.NODE_ENV === "production") {
    throw new Error("EITL_LOCAL_TEST_AUTH is strictly forbidden in production");
  }
  return process.env.NODE_ENV !== "production" && process.env.EITL_LOCAL_TEST_AUTH === "1";
}

function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const parts = header.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const rawVal = part.slice(idx + 1).trim();
    if (!rawVal) return null;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return null;
}

export function getRequestAuth(req: Request): RequestAuthState {
  const localAuth = (req as Request & { __localAuth?: RequestAuthState }).__localAuth;
  if (localAuth !== undefined) {
    return localAuth;
  }
  const clerkAuth = getAuth(req);
  return {
    userId: clerkAuth?.userId ?? null,
    sessionClaims: (clerkAuth?.sessionClaims as Record<string, unknown>) ?? {},
  };
}

export function setupAuth(app: Express) {
  if (isLocalTestAuthEnabled()) {
    app.use(async (req, _res, next) => {
      try {
        const fromCookie = parseCookieHeader(req.headers.cookie, LOCAL_TEST_AUTH_COOKIE);
        const fromHeader = req.header("x-test-user-id");
        const fromEnv = process.env.EITL_TEST_USER_ID;
        const userId = (fromCookie || fromHeader || fromEnv || "").trim() || null;

        if (!userId) {
          (req as Request & { __localAuth?: RequestAuthState }).__localAuth = {
            userId: null,
            sessionClaims: {},
          };
          return next();
        }

        const user = await storage.getUser(userId);
        (req as Request & { __localAuth?: RequestAuthState }).__localAuth = {
          userId,
          sessionClaims: { role: user?.role ?? "reviewer" },
        };
        next();
      } catch (err) {
        next(err);
      }
    });
    return;
  }

  // Production uses Clerk in custom-domain (CNAME) mode, so the client talks to
  // the FAPI directly with no server-side FAPI proxy.
  app.use(clerkMiddleware());
}

export const requireAuth: RequestHandler = (req, res, next) => {
  const auth = getRequestAuth(req);
  if (!auth?.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
};

export const requireAdmin: RequestHandler = (req, res, next) => {
  const auth = getRequestAuth(req);
  if (!auth?.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const role = (auth.sessionClaims as Record<string, unknown>)?.role;
  if (role !== "admin") {
    return res
      .status(403)
      .json({ message: "Forbidden: Admin access required" });
  }

  next();
};
