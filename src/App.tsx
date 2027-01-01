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
  getUserProfileFromFirestore,
  getUserAccessRequestsFromFirestore,
  addManagerToStoreInFirestore,
} from './services/firestoreService';
import { AccessRequest, Store } from './types';

function isUserAuthorizedForStore(store: Store, kakaoId: string, authorizedStoreIds: string[]): boolean {
  const cleanId = normalizeKakaoId(kakaoId);
  if (!cleanId) return false;
  if (isSuperAdmin(cleanId)) return true;
  const ownerId = normalizeKakaoId(store.ownerKakaoId);
  const managerIds = Array.isArray(store.managerKakaoIds)
    ? store.managerKakaoIds.map((id) => normalizeKakaoId(id)).filter(Boolean)
    : [];
  return ownerId === cleanId || managerIds.includes(cleanId) || authorizedStoreIds.includes(store.id);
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
  const [pendingStore, setPendingStore] = useState<Store | null>(null);
  const [existingRequest, setExistingRequest] = useState<AccessRequest | null>(null);

  const verifyAuthorizationFromServer = useCallback(
    async (user: KakaoUser, preferredStoreId?: string) => {
      const cleanUserId = normalizeKakaoId(user.id);
      if (!cleanUserId || cleanUserId.startsWith('kakao_')) {
        return { authorized: false as const, remoteStores: stores, matchedRequest: null as AccessRequest | null };
      }

      const [remoteStores, userProfile, userRequests] = await Promise.all([
        getAllStoresFromFirestore(),
        getUserProfileFromFirestore(cleanUserId),
        getUserAccessRequestsFromFirestore(cleanUserId),
      ]);

      saveUserProfileToFirestore({ ...user, id: cleanUserId }).catch(console.error);

      const mergedStores = remoteStores.length > 0 ? remoteStores : stores;
      const remoteStoreIds = Array.isArray(userProfile?.storeIds)
        ? userProfile!.storeIds!.map((id) => String(id).trim()).filter(Boolean)
        : [];

      const storeToCheck =
        (preferredStoreId ? mergedStores.find((s) => s.id === preferredStoreId) : undefined) ||
        (currentStore?.id ? mergedStores.find((s) => s.id === currentStore.id) : undefined) ||
        currentStore ||
        mergedStores[0];

      // Super admin (5080914486) is always authorized
      if (isSuperAdmin(cleanUserId)) {
        return {
          authorized: true as const,
          targetStore: storeToCheck || null,
          remoteStores: mergedStores,
          matchedRequest: null,
        };
      }

      const authorizedInCurrent =
        storeToCheck && isUserAuthorizedForStore(storeToCheck, cleanUserId, remoteStoreIds);
      const anyAuthorizedStore = mergedStores.find((s) =>
        isUserAuthorizedForStore(s, cleanUserId, remoteStoreIds)
      );

      if (authorizedInCurrent && storeToCheck) {
        const managerList = Array.isArray(storeToCheck.managerKakaoIds)
          ? storeToCheck.managerKakaoIds.map((id) => normalizeKakaoId(id))
          : [];
        if (!managerList.includes(cleanUserId) || !remoteStoreIds.includes(storeToCheck.id)) {
          addManagerToStoreInFirestore(storeToCheck.id, cleanUserId, user.nickname).catch(console.error);
        }
        return {
          authorized: true as const,
          targetStore: storeToCheck,
          remoteStores: mergedStores,
          matchedRequest: null,
        };
      }

      if (anyAuthorizedStore) {
        const managerList = Array.isArray(anyAuthorizedStore.managerKakaoIds)
          ? anyAuthorizedStore.managerKakaoIds.map((id) => normalizeKakaoId(id))
          : [];
        if (!managerList.includes(cleanUserId) || !remoteStoreIds.includes(anyAuthorizedStore.id)) {
          addManagerToStoreInFirestore(anyAuthorizedStore.id, cleanUserId, user.nickname).catch(console.error);
        }
        return {
          authorized: true as const,
          targetStore: anyAuthorizedStore,
          remoteStores: mergedStores,
          matchedRequest: null,
        };
      }

      const matchedRequest =
        (storeToCheck ? userRequests.find((r) => r.storeId === storeToCheck.id) : undefined) ||
        userRequests[0] ||
        null;

      return {
        authorized: false as const,
        targetStore: storeToCheck || null,
        remoteStores: mergedStores,
        matchedRequest,
      };
    },
    [currentStore, stores]
  );

  // Re-verify persisted session against Firestore on mount (catches revoked accounts immediately)
  useEffect(() => {
    if (!isBossAuthenticated || !kakaoUser) return;
    let cancelled = false;
    verifyAuthorizationFromServer(kakaoUser, currentStore?.id)
      .then((res) => {
        if (cancelled) return;
        if (!res.authorized && !isSuperAdmin(kakaoUser.id)) {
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

    const res = await verifyAuthorizationFromServer(normalizedUser, currentStore?.id);

    if (res.authorized) {
      if (res.targetStore) {
        setCurrentStoreId(res.targetStore.id);
      }
      setExistingRequest(null);
      setIsAccessModalOpen(false);
      setIsBossAuthenticated(true);
      localStorage.setItem('boss_auth_session', 'true');
    } else {
      setIsBossAuthenticated(false);
      localStorage.removeItem('boss_auth_session');
      setPendingStore(res.targetStore || null);
      setExistingRequest(res.matchedRequest);
      setIsAccessModalOpen(true);
    }
  };

  const handleRefreshApprovalStatus = async () => {
    if (!kakaoUser) return;
    const res = await verifyAuthorizationFromServer(kakaoUser, pendingStore?.id || currentStore?.id);
    if (res.authorized) {
      if (res.targetStore) {
        setCurrentStoreId(res.targetStore.id);
      }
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
    localStorage.removeItem('boss_auth_session');
    localStorage.removeItem('boss_kakao_user');
    localStorage.removeItem('jangter_orders_v3');
    setActiveView('boss');
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
      window.history.replaceState({}, '', '/');
    }
  };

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
          />
        ) : (
          <BossDashboardView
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
        stores={stores}
        defaultStore={pendingStore || currentStore}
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
