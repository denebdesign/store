/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { CustomerOrderView } from './components/CustomerOrderView';
import { BossDashboardView } from './components/BossDashboardView';
import { BossKakaoLoginView } from './components/BossKakaoLoginView';
import { DemoDashboardView } from './components/DemoDashboardView';
import { SuperAdminView } from './components/SuperAdminView';
import { NewStoreOnboardingModal } from './components/NewStoreOnboardingModal';
import { AccessRequestModal } from './components/AccessRequestModal';
import { KakaoUser } from './services/kakaoService';
import { isSuperAdmin, normalizeKakaoId } from './constants/admin';
import {
  saveUserProfileToFirestore,
  getAllStoresFromFirestore,
  getUserAccessRequestsFromFirestore,
  syncUserStoreIdsMirrorInFirestore,
  normalizeInviteCode,
} from './services/firestoreService';
import { AccessRequest, Store } from './types';

/**
 * Authoritative authorization check.
 * Source of truth is strictly stores/{id}.ownerKakaoId and stores/{id}.managerKakaoIds.
 * Never trusts stale users/{id}.storeIds cache so revoked access can never resurrect.
 */
function isUserAuthorizedForStore(store: Store, kakaoId: string): boolean {
  const cleanId = normalizeKakaoId(kakaoId);
  if (!cleanId) return false;
  if (isSuperAdmin(cleanId)) return true;
  const ownerId = normalizeKakaoId(store.ownerKakaoId);
  const managerIds = Array.isArray(store.managerKakaoIds)
    ? store.managerKakaoIds.map((id) => normalizeKakaoId(id)).filter(Boolean)
    : [];
  return ownerId === cleanId || managerIds.includes(cleanId);
}

function readSavedKakaoUser(): KakaoUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem('boss_kakao_user');
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    const cleanId = normalizeKakaoId(parsed?.id);
    if (!cleanId || cleanId.startsWith('kakao_')) {
      localStorage.removeItem('boss_kakao_user');
      localStorage.removeItem('boss_auth_session');
      return null;
    }
    return { ...parsed, id: cleanId };
  } catch {
    return null;
  }
}

function AppContent() {
  const {
    stores,
    currentStore,
    setCurrentStoreId,
    activeView,
    setActiveView,
  } = useStore();

  const [kakaoUser, setKakaoUser] = useState<KakaoUser | null>(() => readSavedKakaoUser());
  const [isBossAuthenticated, setIsBossAuthenticated] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const savedUser = readSavedKakaoUser();
    // Critical safeguard: clear any legacy demo bypass session that has no real Kakao user
    if (!savedUser) {
      localStorage.removeItem('boss_auth_session');
      return false;
    }
    return localStorage.getItem('boss_auth_session') === 'true';
  });

  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState<boolean>(false);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [isCustomerPreview, setIsCustomerPreview] = useState<boolean>(false);
  const [isSuperAdminOpen, setIsSuperAdminOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname.startsWith('/admin');
  });
  const [isSessionVerified, setIsSessionVerified] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const savedUser = readSavedKakaoUser();
    const hasSession = localStorage.getItem('boss_auth_session') === 'true';
    // Unauthenticated visitors don't need session verification; authenticated sessions must verify with Firestore FIRST
    return !(savedUser && hasSession);
  });
  const [pendingStore, setPendingStore] = useState<Store | null>(null);
  const [existingRequest, setExistingRequest] = useState<AccessRequest | null>(null);
  const [inviteCodeFromUrl, setInviteCodeFromUrl] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return normalizeInviteCode(params.get('invite') || '');
  });

  const verifyAuthorizationFromServer = useCallback(
    async (user: KakaoUser, preferredStoreId?: string) => {
      const cleanUserId = normalizeKakaoId(user.id);
      if (!cleanUserId || cleanUserId.startsWith('kakao_')) {
        return {
          authorized: false as const,
          targetStore: null as Store | null,
          remoteStores: [] as Store[],
          matchedRequest: null as AccessRequest | null,
        };
      }

      const [remoteStores, userRequests] = await Promise.all([
        getAllStoresFromFirestore(),
        getUserAccessRequestsFromFirestore(cleanUserId),
      ]);

      saveUserProfileToFirestore({ ...user, id: cleanUserId }).catch(console.error);

      if (remoteStores.length === 0) {
        return {
          authorized: false as const,
          targetStore: null as Store | null,
          remoteStores: [] as Store[],
          matchedRequest: userRequests[0] || null,
        };
      }

      // Super admin (5080914486) is always authorized
      if (isSuperAdmin(cleanUserId)) {
        const preferred =
          (preferredStoreId ? remoteStores.find((s) => s.id === preferredStoreId) : undefined) ||
          remoteStores[0] ||
          null;
        return {
          authorized: true as const,
          targetStore: preferred,
          remoteStores,
          matchedRequest: null,
        };
      }

      // Authoritative list of stores where THIS Kakao ID is explicitly owner or approved manager
      const authorizedStores = remoteStores.filter((s) => isUserAuthorizedForStore(s, cleanUserId));

      // Keep users/{id}.storeIds mirror strictly aligned (never mutates stores/{id}.managerKakaoIds!)
      syncUserStoreIdsMirrorInFirestore(
        cleanUserId,
        authorizedStores.map((s) => s.id)
      ).catch(console.error);

      if (authorizedStores.length > 0) {
        // Prefer explicitly requested URL/selected store IF authorized; else pick most recently approved store
        const preferredAuth = preferredStoreId
          ? authorizedStores.find((s) => s.id === preferredStoreId)
          : undefined;
        const latestApprovedReq = userRequests.find((r) => {
          const targetId = r.createdStoreId || r.storeId;
          return r.status === 'approved' && authorizedStores.some((s) => s.id === targetId);
        });
        const latestApprovedStore = latestApprovedReq
          ? authorizedStores.find((s) => s.id === (latestApprovedReq.createdStoreId || latestApprovedReq.storeId))
          : undefined;

        const targetStore = preferredAuth || latestApprovedStore || authorizedStores[0];

        return {
          authorized: true as const,
          targetStore,
          remoteStores,
          matchedRequest: null,
        };
      }

      // Not authorized for any store — pick store matching URL or latest request for the approval modal
      const storeToCheck =
        (preferredStoreId ? remoteStores.find((s) => s.id === preferredStoreId) : undefined) ||
        (userRequests[0] ? remoteStores.find((s) => s.id === userRequests[0].storeId) : undefined) ||
        remoteStores[0] ||
        null;

      const matchedRequest =
        (storeToCheck ? userRequests.find((r) => r.storeId === storeToCheck.id) : undefined) ||
        userRequests[0] ||
        null;

      return {
        authorized: false as const,
        targetStore: storeToCheck,
        remoteStores,
        matchedRequest,
      };
    },
    []
  );

  // Re-verify persisted session against Firestore on mount BEFORE showing any dashboard
  useEffect(() => {
    if (!isBossAuthenticated || !kakaoUser) {
      setIsSessionVerified(true);
      return;
    }
    let cancelled = false;
    const urlParams = new URLSearchParams(window.location.search);
    const urlStoreId = urlParams.get('id') || urlParams.get('storeId') || undefined;

    verifyAuthorizationFromServer(kakaoUser, urlStoreId)
      .then((res) => {
        if (cancelled) return;
        if (res.authorized && res.targetStore) {
          // CRITICAL: Always lock currentStoreId to the verified store (never leave stale stores[0]!)
          setCurrentStoreId(res.targetStore.id);
        } else if (!isSuperAdmin(kakaoUser.id)) {
          setIsBossAuthenticated(false);
          localStorage.removeItem('boss_auth_session');
          setPendingStore(res.targetStore || null);
          setExistingRequest(res.matchedRequest);
          setIsAccessModalOpen(true);
        }
      })
      .catch((err) => {
        console.error('[Auth] Session verify error:', err);
        if (!cancelled && !isSuperAdmin(kakaoUser.id)) {
          setIsBossAuthenticated(false);
          localStorage.removeItem('boss_auth_session');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsSessionVerified(true);
        }
      });
    return () => {
      cancelled = true;
    };
    // Run once on initial mount for session integrity check
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoginSuccess = async (user?: KakaoUser) => {
    // Reject missing user / demo bypass attempts
    if (!user) return;

    const cleanUserId = normalizeKakaoId(user.id);
    if (!cleanUserId || cleanUserId.startsWith('kakao_')) return;

    const normalizedUser: KakaoUser = { ...user, id: cleanUserId };
    setKakaoUser(normalizedUser);
    try {
      localStorage.setItem('boss_kakao_user', JSON.stringify(normalizedUser));
    } catch (e) {
      console.error(e);
    }

    const urlParams = new URLSearchParams(window.location.search);
    const urlStoreId = urlParams.get('id') || urlParams.get('storeId') || undefined;
    const res = await verifyAuthorizationFromServer(normalizedUser, urlStoreId);

    if (res.authorized && res.targetStore) {
      setCurrentStoreId(res.targetStore.id);
      setIsSessionVerified(true);
      setExistingRequest(null);
      setIsAccessModalOpen(false);
      setIsBossAuthenticated(true);
      localStorage.setItem('boss_auth_session', 'true');
    } else {
      setIsSessionVerified(true);
      setIsBossAuthenticated(false);
      localStorage.removeItem('boss_auth_session');
      setPendingStore(res.targetStore || null);
      setExistingRequest(res.matchedRequest);
      setIsAccessModalOpen(true);
    }
  };

  const handleRefreshApprovalStatus = async () => {
    if (!kakaoUser) return;
    const res = await verifyAuthorizationFromServer(kakaoUser, pendingStore?.id);
    if (res.authorized && res.targetStore) {
      setCurrentStoreId(res.targetStore.id);
      setIsSessionVerified(true);
      setExistingRequest(null);
      setIsAccessModalOpen(false);
      setIsBossAuthenticated(true);
      localStorage.setItem('boss_auth_session', 'true');
    } else {
      setExistingRequest(res.matchedRequest);
    }
  };

  const handleOpenSuperAdmin = () => {
    setIsSuperAdminOpen(true);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/admin');
    }
  };

  const handleCloseSuperAdmin = () => {
    setIsSuperAdminOpen(false);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
      window.history.replaceState({}, '', '/');
    }
  };

  const handleLogout = () => {
    setIsBossAuthenticated(false);
    setKakaoUser(null);
    setIsAccessModalOpen(false);
    setIsSuperAdminOpen(false);
    setExistingRequest(null);
    setPendingStore(null);
    setInviteCodeFromUrl('');
    localStorage.removeItem('boss_auth_session');
    localStorage.removeItem('boss_kakao_user');
    localStorage.removeItem('jangter_orders_v3');
    setActiveView('boss');
    if (typeof window !== 'undefined') {
      // Clear ?id= and ?invite= too so the next user logging in on this browser never inherits the previous store
      window.history.replaceState({}, '', '/');
    }
  };

  // Real-time guard: if currentStore is ever unauthorized after verification (e.g. live revocation or manual ?id= edit),
  // immediately switch to an authorized store or drop session back to approval modal.
  useEffect(() => {
    if (!isBossAuthenticated || !isSessionVerified || !kakaoUser) return;
    if (isSuperAdmin(kakaoUser.id)) return;
    if (currentStore && isUserAuthorizedForStore(currentStore, kakaoUser.id)) return;

    const fallbackAuthorized = stores.find((s) => isUserAuthorizedForStore(s, kakaoUser.id));
    if (fallbackAuthorized) {
      setCurrentStoreId(fallbackAuthorized.id);
      return;
    }

    let cancelled = false;
    verifyAuthorizationFromServer(kakaoUser)
      .then((res) => {
        if (cancelled) return;
        if (res.authorized && res.targetStore) {
          setCurrentStoreId(res.targetStore.id);
        } else {
          setIsBossAuthenticated(false);
          localStorage.removeItem('boss_auth_session');
          setPendingStore(res.targetStore || null);
          setExistingRequest(res.matchedRequest);
          setIsAccessModalOpen(true);
        }
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [isBossAuthenticated, isSessionVerified, kakaoUser, currentStore, stores, setCurrentStoreId, verifyAuthorizationFromServer]);

  const handleExitCustomerPreview = () => {
    setIsCustomerPreview(false);
    setActiveView('boss');
  };

  // Isolated read/in-memory demo view (zero Firestore reads/writes)
  if (isDemoMode) {
    return <DemoDashboardView onExit={() => setIsDemoMode(false)} />;
  }

  // Operator-only /admin approval screen (strictly locked to Kakao ID 5080914486)
  if (isSuperAdminOpen) {
    return (
      <SuperAdminView
        kakaoUser={kakaoUser}
        stores={stores}
        onBack={handleCloseSuperAdmin}
      />
    );
  }

  const showCustomerView = isCustomerPreview || activeView === 'customer';

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-stone-100/60 flex flex-col font-sans">
      {/* Main View Area */}
      <div className="flex-1 w-full max-w-full flex flex-col items-center justify-center overflow-x-hidden">
        {showCustomerView ? (
          <div className="flex-1 w-full max-w-full flex flex-col items-center justify-start overflow-x-hidden">
            {/* Customer Order Experience: real customer links NEVER receive onExitPreview */}
            <CustomerOrderView
              onExitPreview={isCustomerPreview ? handleExitCustomerPreview : undefined}
              previewLabel={isBossAuthenticated ? '미리보기 닫기' : '샘플 닫기'}
            />
          </div>
        ) : !isBossAuthenticated ? (
          <BossKakaoLoginView
            onSuccess={handleLoginSuccess}
            onOpenNewStoreModal={(user) => {
              if (user) setKakaoUser(user);
              setIsOnboardingOpen(true);
            }}
            onGoCustomerOrder={() => setIsCustomerPreview(true)}
            onOpenDemo={() => setIsDemoMode(true)}
            inviteCode={inviteCodeFromUrl || undefined}
          />
        ) : !isSessionVerified || !kakaoUser || !isUserAuthorizedForStore(currentStore, kakaoUser.id) ? (
          <div className="min-h-screen w-full flex flex-col items-center justify-center bg-stone-100 p-6 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-stone-300 border-t-stone-900 rounded-full animate-spin" />
            <p className="text-sm font-bold text-stone-800">내 농장 권한을 확인하고 있습니다...</p>
            <p className="text-xs text-stone-500">승인된 농장 정보만 안전하게 불러옵니다.</p>
          </div>
        ) : (
          <BossDashboardView
            key={currentStore.id}
            onLogout={handleLogout}
            onOpenCustomerPreview={() => setIsCustomerPreview(true)}
            kakaoUser={kakaoUser}
            onOpenSuperAdmin={isSuperAdmin(kakaoUser?.id) ? handleOpenSuperAdmin : undefined}
          />
        )}
      </div>

      {/* New Store Quick Onboarding Modal */}
      <NewStoreOnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => setIsOnboardingOpen(false)}
        kakaoUser={kakaoUser}
        onComplete={(newStoreId) => {
          setIsOnboardingOpen(false);
          if (kakaoUser && isSuperAdmin(kakaoUser.id)) {
            setIsBossAuthenticated(true);
            localStorage.setItem('boss_auth_session', 'true');
          }
          if (newStoreId) {
            setCurrentStoreId(newStoreId);
          }
        }}
      />

      {/* Phone-based Approval Request Modal (replaces shared security code) */}
      <AccessRequestModal
        isOpen={isAccessModalOpen}
        onClose={() => {
          setIsAccessModalOpen(false);
          setPendingStore(null);
        }}
        kakaoUser={kakaoUser}
        defaultStore={pendingStore}
        initialInviteCode={inviteCodeFromUrl || undefined}
        existingRequest={existingRequest}
        onRequestSubmitted={(req) => {
          setExistingRequest(req);
        }}
        onRefreshStatus={handleRefreshApprovalStatus}
        onGoCustomerView={() => {
          setIsAccessModalOpen(false);
          setIsCustomerPreview(true);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <AppContent />
    </StoreProvider>
  );
}
