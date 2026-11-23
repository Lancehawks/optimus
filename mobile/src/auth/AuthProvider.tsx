import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, onSignedOut, restoreSession, signInWithPassword, signOutOfServer, type User } from "@/lib/api";
import { registerForPush, unregisterForPush } from "@/push/push";

type AuthState =
  | { status: "loading"; user: null }
  | { status: "signedOut"; user: null }
  // `user` is null when the app starts offline with a saved session.
  | { status: "signedIn"; user: User | null };

type AuthContextValue = AuthState & {
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading", user: null });

  useEffect(() => {
    onSignedOut(() => setState({ status: "signedOut", user: null }));
    (async () => {
      const session = await restoreSession();
      if (!session) {
        setState({ status: "signedOut", user: null });
        return;
      }
      try {
        const { user } = await api<{ user: User }>("/auth/me");
        setState({ status: "signedIn", user });
        // Keeps the server's registration tied to this session. Never prompts.
        registerForPush({ prompt: false }).catch(() => {});
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) setState({ status: "signedOut", user: null });
        else setState({ status: "signedIn", user: null });
      }
    })();
    return () => onSignedOut(null);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const user = await signInWithPassword(email.trim(), password);
    setState({ status: "signedIn", user });
    registerForPush({ prompt: true }).catch(() => {});
  }, []);

  const signOut = useCallback(async () => {
    // Signing out deletes the session and, with it, this phone's push
    // registration; removing it first also covers an offline sign-out.
    await unregisterForPush().catch(() => {});
    await signOutOfServer();
  }, []);

  const value = useMemo(() => ({ ...state, signIn, signOut }), [state, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
