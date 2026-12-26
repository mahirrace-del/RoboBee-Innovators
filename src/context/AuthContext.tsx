"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { onAuthStateChanged, User, signOut as firebaseSignOut } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { hasPermission, PermissionKey } from "@/lib/permissions";

const MASTER_ADMIN_EMAILS = [
  "mahir.race@gmail.com",
  "race.mahir@gmail.com",
  "rest.mahir@gmail.com",
];

const MASTER_ADMIN_UIDS = [
  "C2OOIbUqumPNFx6GS42eD40380V2",
  "LFfKFwMtLlOME2g39Foevsiq4c93",
];

const FOUNDER_ONLY_EMAILS = [
  "mahir.race@gmail.com",
  "race.mahir@gmail.com",
  "rest.mahir@gmail.com",
];

const FOUNDER_ONLY_UIDS = [
  "GthIHbqOqvbDpvmEwQVkAq5T6fA2",
  "C2OOIbUqumPNFx6GS42eD40380V2",
];

export const isMasterAdmin = (email?: string | null, uid?: string | null) => {
  const normEmail = (email || "").toLowerCase().trim();
  return (
    MASTER_ADMIN_EMAILS.includes(normEmail) ||
    (Boolean(uid) && MASTER_ADMIN_UIDS.includes(uid!))
  );
};

/**
 * Strictly matches ONLY Founder Mostakim Rahman Mahir's personal identity.
 * Explicitly excludes service/agent accounts, delegated staff, and any other admins.
 */
export const isFounderOnly = (email?: string | null, uid?: string | null) => {
  const normEmail = (email || "").toLowerCase().trim();
  if (normEmail === "robobee.agent@robobeeinnovators.org") return false;
  if (uid === "LFfKFwMtLlOME2g39Foevsiq4c93") return false;
  return (
    FOUNDER_ONLY_EMAILS.includes(normEmail) ||
    (Boolean(uid) && FOUNDER_ONLY_UIDS.includes(uid!))
  );
};

interface AuthContextType {
  user: User | null;
  loading: boolean;
  role: "admin" | "member" | "pending" | "declined" | null;
  signOut: () => Promise<void>;
  userData: any;
  canManage: (permission: PermissionKey | string) => boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  role: null,
  signOut: async () => {},
  userData: null,
  canManage: () => false,
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<"admin" | "member" | "pending" | "declined" | null>(null);
  const [userData, setUserData] = useState<any>(null);

  useEffect(() => {
    let unsubscribeFirestore: () => void;
    let profileLoadTimeout: number | undefined;
    let hasReceivedAuthState = false;

    const authLoadTimeout = window.setTimeout(() => {
      if (!hasReceivedAuthState) {
        console.warn("Timed out while restoring the Firebase session. Showing sign-in instead.");
        setUser(null);
        setRole(null);
        setUserData(null);
        setLoading(false);
      }
    }, 8000);

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      hasReceivedAuthState = true;
      window.clearTimeout(authLoadTimeout);
      setUser(currentUser);

      if (currentUser) {
        const isFounderAdmin = isMasterAdmin(currentUser.email, currentUser.uid);

        // If Team Leader Mahir, IMMEDIATELY grant unconditional Admin power
        if (isFounderAdmin) {
          setRole("admin");
          setUserData({
            id: currentUser.uid,
            email: currentUser.email,
            role: "admin",
            name: "Mostakim Rahman Mahir",
            roleTitle: "Team Leader & Founder",
            isSuperAdmin: true,
          });
          setLoading(false);

          // Auto-repair Firestore user document in background so database is always in sync
          setDoc(
            doc(db, "users", currentUser.uid),
            {
              email: currentUser.email,
              role: "admin",
              name: "Mostakim Rahman Mahir",
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch((e) => console.warn("Background admin document sync notice:", e));
        } else {
          profileLoadTimeout = window.setTimeout(() => {
            console.warn("Timed out while loading the member profile. Continuing with limited access.");
            setRole("pending");
            setUserData(null);
            setLoading(false);
          }, 8000);
        }

        // Fetch user role dynamically from Firestore
        unsubscribeFirestore = onSnapshot(
          doc(db, "users", currentUser.uid),
          (userDoc) => {
            if (profileLoadTimeout) window.clearTimeout(profileLoadTimeout);
            if (userDoc.exists()) {
              const data = userDoc.data();
              const authEmailLower = (currentUser.email || "").toLowerCase().trim();
              const docEmailLower = String(data.email || "").toLowerCase().trim();
              const docAuthEmailLower = String(data.authEmail || "").toLowerCase().trim();

              // Keep authEmail synced once user completes an email verification link
              if (
                authEmailLower &&
                docEmailLower &&
                authEmailLower === docEmailLower &&
                (docAuthEmailLower !== authEmailLower || data.emailVerificationPending)
              ) {
                setDoc(
                  doc(db, "users", currentUser.uid),
                  {
                    authEmail: authEmailLower,
                    emailVerificationPending: false,
                    updatedAt: new Date().toISOString(),
                  },
                  { merge: true }
                ).catch(() => {});
              }

              if (isFounderAdmin) {
                // Mahir is ALWAYS Admin, merge Firestore extra fields if any
                setRole("admin");
                setUserData({ id: currentUser.uid, ...data, role: "admin", isSuperAdmin: true });
              } else {
                const resolvedRole: "admin" | "member" | "pending" | "declined" =
                  data.role === "admin" ||
                  data.role === "member" ||
                  data.role === "pending" ||
                  data.role === "declined"
                    ? data.role
                    : "pending";
                setRole(resolvedRole);
                setUserData({ id: currentUser.uid, ...data, role: resolvedRole });
              }
            } else {
              if (isFounderAdmin) {
                setRole("admin");
                setUserData({
                  id: currentUser.uid,
                  email: currentUser.email,
                  role: "admin",
                  name: "Mostakim Rahman Mahir",
                  isSuperAdmin: true,
                });
              } else {
                setRole("pending");
                setUserData(null);
              }
            }
            setLoading(false);
          },
          (error) => {
            if (profileLoadTimeout) window.clearTimeout(profileLoadTimeout);
            console.error("Error fetching user role:", error);
            if (isFounderAdmin) {
              setRole("admin");
              setUserData({
                id: currentUser.uid,
                email: currentUser.email,
                role: "admin",
                isSuperAdmin: true,
              });
            } else {
              setRole("pending");
            }
            setLoading(false);
          }
        );
      } else {
        if (profileLoadTimeout) window.clearTimeout(profileLoadTimeout);
        setRole(null);
        setUserData(null);
        setLoading(false);
        if (unsubscribeFirestore) unsubscribeFirestore();
      }
    });

    return () => {
      window.clearTimeout(authLoadTimeout);
      if (profileLoadTimeout) window.clearTimeout(profileLoadTimeout);
      unsubscribeAuth();
      if (unsubscribeFirestore) unsubscribeFirestore();
    };
  }, []);

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  const canManage = (permission: PermissionKey | string) => {
    if (role === "admin" || isMasterAdmin(user?.email, user?.uid)) return true;
    return hasPermission(userData, permission);
  };

  return (
    <AuthContext.Provider value={{ user, loading, role, signOut, userData, canManage }}>
      {children}
    </AuthContext.Provider>
  );
};
