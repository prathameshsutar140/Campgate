import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BRANCH_CODE } from '../lib/validation';
import { seedInstitutionalBaseline } from '../services/seedService';
import { recordAuditLog } from '../services/auditService';
import type { AppUser, Invitation } from '../types/campusgate';

const BOOTSTRAP_ADMIN_EMAIL = 'sutardeepa470@gmail.com';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  appUser: AppUser | null;
  pendingInvitation: Invitation | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  createAccountForInvite: (email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  activatePendingInvitation: (invitation: Invitation) => Promise<void>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [pendingInvitation, setPendingInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let unsubUserDoc: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = undefined;
      }

      setFirebaseUser(user);
      setPendingInvitation(null);

      if (!user) {
        setAppUser(null);
        setLoading(false);
        return;
      }

      if (!user.emailVerified) {
        setAppUser(null);
        setPendingInvitation(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      const userRef = doc(db, 'users', user.uid);
      let checkedBaseline = false;

      unsubUserDoc = onSnapshot(
        userRef,
        async (snap) => {
          if (snap.exists()) {
            const loadedUser = snap.data() as AppUser;
            setAppUser(loadedUser);
            setPendingInvitation(null);
            setLoading(false);
            if (loadedUser.role === 'super_admin' && !checkedBaseline) {
              checkedBaseline = true;
              seedInstitutionalBaseline(loadedUser.uid, loadedUser.email).catch((err) => {
                console.warn('Baseline institutional seed check:', err);
              });
            }
            return;
          }

          // Auto-provision bootstrapped Super Admin
          const userEmail = (user.email || '').toLowerCase();
          if (userEmail === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified) {
            try {
              const now = serverTimestamp();
              await setDoc(userRef, {
                uid: user.uid,
                email: userEmail,
                fullName: user.displayName || 'Super Admin',
                phone: user.phoneNumber || '',
                role: 'super_admin',
                branchCode: BRANCH_CODE,
                status: 'active',
                fcmTokens: [],
                createdAt: now,
                updatedAt: now,
              });
              checkedBaseline = true;
              await seedInstitutionalBaseline(user.uid, userEmail);
            } catch (err) {
              setAuthError(
                err instanceof Error ? err.message : 'Failed to initialize Super Admin profile.'
              );
              setLoading(false);
            }
            return;
          }

          // Check for a pending invitation matching this verified email
          if (userEmail && user.emailVerified) {
            try {
              const invSnap = await getDocs(
                query(
                  collection(db, 'invitations'),
                  where('email', '==', userEmail),
                  where('status', '==', 'pending')
                )
              );
              if (!invSnap.empty) {
                setPendingInvitation(invSnap.docs[0].data() as Invitation);
              } else {
                setPendingInvitation(null);
              }
            } catch (err) {
              console.warn('Invitation lookup error:', err);
            }
          }

          setAppUser(null);
          setLoading(false);
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
        }
      );
    });

    return () => {
      if (unsubUserDoc) unsubUserDoc();
      unsubAuth();
    };
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Google sign-in popup was closed before finishing. Please try again.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(msg);
      throw err;
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message.includes('operation-not-allowed')
            ? 'Email/Password sign-in is not yet enabled in Firebase Console -> Authentication -> Sign-in method. Use Google Sign-In or enable Email/Password.'
            : err.message
          : 'Sign-in failed.';
      setAuthError(msg);
      throw err;
    }
  };

  const createAccountForInvite = async (email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await sendEmailVerification(cred.user);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message.includes('operation-not-allowed')
            ? 'Email/Password sign-up is not enabled in Firebase Console. Please sign in with Google using your invited email.'
            : err.message
          : 'Account creation failed.';
      setAuthError(msg);
      throw err;
    }
  };

  const sendResetEmail = async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send reset email.';
      setAuthError(msg);
      throw err;
    }
  };

  const activatePendingInvitation = async (invitation: Invitation) => {
    if (!firebaseUser || !firebaseUser.email) {
      throw new Error('Must be signed in first.');
    }
    const uid = firebaseUser.uid;
    const email = firebaseUser.email.toLowerCase();
    const invRef = doc(db, 'invitations', invitation.id);
    const userRef = doc(db, 'users', uid);

    try {
      await runTransaction(db, async (tx) => {
        const invSnap = await tx.get(invRef);
        if (!invSnap.exists()) throw new Error('Invitation no longer exists.');
        const invData = invSnap.data() as Invitation;
        if (invData.status !== 'pending') {
          throw new Error('This invitation has already been claimed or revoked.');
        }
        if (invData.email.toLowerCase() !== email) {
          throw new Error('Signed-in email does not match the invitation email.');
        }

        const now = serverTimestamp();

        tx.update(invRef, {
          status: 'claimed',
          updatedAt: now,
        });

        tx.set(userRef, {
          uid,
          email,
          fullName: invData.fullName,
          phone: invData.phone || '',
          role: invData.role,
          branchCode: BRANCH_CODE,
          status: 'active',
          invitationId: invData.id,
          fcmTokens: [],
          createdAt: now,
          updatedAt: now,
        });

        if (invData.role === 'student' && invData.studentId) {
          tx.update(doc(db, 'students', invData.studentId), {
            uid,
            activationStatus: 'active',
            updatedAt: now,
          });
        }

        if (invData.role === 'guardian' && invData.guardianId) {
          tx.update(doc(db, 'guardians', invData.guardianId), {
            uid,
            activationStatus: 'active',
            updatedAt: now,
          });
        }
      });

      // Update studentGuardians links with activated uid using rule-compliant queries
      if (invitation.role === 'student' && invitation.studentId) {
        const linkSnap = await getDocs(
          query(collection(db, 'studentGuardians'), where('studentEmail', '==', email))
        );
        if (!linkSnap.empty) {
          for (const d of linkSnap.docs) {
            if (d.data().studentUid !== uid) {
              await setDoc(d.ref, { studentUid: uid }, { merge: true });
            }
          }
        } else {
          const seededLinkRef = doc(db, 'studentGuardians', `link_${invitation.studentId}`);
          const seededSnap = await getDoc(seededLinkRef);
          if (seededSnap.exists() && seededSnap.data().studentUid !== uid) {
            await setDoc(seededLinkRef, { studentUid: uid }, { merge: true });
          }
        }
      } else if (invitation.role === 'guardian' && invitation.guardianId) {
        const linkSnap = await getDocs(
          query(collection(db, 'studentGuardians'), where('guardianEmail', '==', email))
        );
        for (const d of linkSnap.docs) {
          if (d.data().guardianUid !== uid) {
            await setDoc(d.ref, { guardianUid: uid }, { merge: true });
          }
        }
      }

      await recordAuditLog({
        actorUid: uid,
        actorRole: invitation.role,
        actorEmail: email,
        action: 'ACTIVATE_INVITED_ACCOUNT',
        targetCollection: 'users',
        targetId: uid,
        details: `Claimed invitation ${invitation.id} for role ${invitation.role}`,
        severity: 'info',
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
      }
      throw error;
    }
  };

  const logout = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        appUser,
        pendingInvitation,
        loading,
        authError,
        signInWithGoogle,
        signInWithEmail,
        createAccountForInvite,
        sendResetEmail,
        activatePendingInvitation,
        logout,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
