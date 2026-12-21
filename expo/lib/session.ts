// Who is signed in on this phone. The phone uses the dashboard's own accounts.
export type SessionStatus = "loading" | "signedOut" | "signedIn";

export interface Session {
  status: SessionStatus;
  email: string | null;
}

// Sign-in with the dashboard's accounts is not connected on the phone yet, so nobody is signed in.
export function useSession(): Session {
  return { status: "signedOut", email: null };
}
