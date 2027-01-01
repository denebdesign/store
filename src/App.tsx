/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { CustomerOrderView } from './components/CustomerOrderView';
import { BossDashboardView } from './components/BossDashboardView';
import { BossKakaoLoginView } from './components/BossKakaoLoginView';
import { NewStoreOnboardingModal } from './components/NewStoreOnboardingModal';
import { InviteCodeAuthModal } from './components/InviteCodeAuthModal';
import { KakaoUser } from './services/kakaoService';
import {
  saveUserProfileToFirestore,
  getAllStoresFromFirestore,
  getUserProfileFromFirestore,
  addManagerToStoreInFirestore,
} from './services/firestoreService';
import { Store } from './types';

function normalizeKakaoId(id: unknown): string {
  return id != null ? String(id).trim() : '';
}

function getLocalVerifiedStoreIds(kakaoId: string): string[] {
  try {
    const raw = localStorage.getItem(`boss_verified_stores_${kakaoId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((id) => String(id).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function saveLocalVerifiedStoreId(kakaoId: string, storeId: string) {
  try {
    const existing = getLocalVerifiedStoreIds(kakaoId);
    if (!existing.includes(storeId)) {
      localStorage.setItem(`boss_verified_stores_${kakaoId}`, JSON.stringify([...existing, storeId]));
    }
  } catch {
    // ignore storage errors
  }
}

function isUserAuthorizedForStore(store: Store, kakaoId: string, authorizedStoreIds: string[]): boolean {
  const cleanId = normalizeKakaoId(kakaoId);
  if (!cleanId) return false;
  const ownerId = normalizeKakaoId(store.ownerKakaoId);
  const managerIds = Array.isArray(store.managerKakaoIds)
    ? store.managerKakaoIds.map((id) => normalizeKakaoId(id)).filter(Boolean)
    : [];
  return ownerId === cleanId || managerIds.includes(cleanId) || authorizedStoreIds.includes(store.id);
}

function AppContent() {
  const {
    stores,
    currentStore,
    setCurrentStoreId,
    activeView,
    setActiveView,
    registerManagerToStore,
  } = useStore();

  const [isBossAuthenticated, setIsBossAuthenticated] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('boss_auth_session') === 'true';
    }
    return false;
  });
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState<boolean>(false);
  const [isCustomerPreview, setIsCustomerPreview] = useState<boolean>(false);
  const [pendingStore, setPendingStore] = useState<Store | null>(null);
  const [kakaoUser, setKakaoUser] = useState<KakaoUser | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('boss_kakao_user');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed && parsed.id) {
            saveUserProfileToFirestore(parsed).catch(console.error);
          }
          return parsed;
        } catch {
          return null;
        }
      }
    }
    return null;
  });

  const handleLoginSuccess = async (user?: KakaoUser) => {
    if (user) {
      const cleanUserId = normalizeKakaoId(user.id);
      const normalizedUser: KakaoUser = { ...user, id: cleanUserId };

      setKakaoUser(normalizedUser);
      try {
        localStorage.setItem('boss_kakao_user', JSON.stringify(normalizedUser));
      } catch (e) {
        console.error(e);
      }

      // Fetch authoritative store list + user's own authorized store list from Firestore in parallel
      const [remoteStores, userProfile] = await Promise.all([
        getAllStoresFromFirestore(),
        getUserProfileFromFirestore(cleanUserId),
      ]);

      // Save/refresh user profile (preserves existing storeIds)
      saveUserProfileToFirestore(normalizedUser).catch(console.error);

      const mergedStores = remoteStores.length > 0 ? remoteStores : stores;
      const remoteStoreIds = Array.isArray(userProfile?.storeIds)
        ? userProfile!.storeIds!.map((id) => String(id).trim()).filter(Boolean)
        : [];
      const localVerifiedIds = getLocalVerifiedStoreIds(cleanUserId);
      const authorizedStoreIds = Array.from(new Set([...remoteStoreIds, ...localVerifiedIds]));

      const targetId = currentStore?.id;
      const storeToCheck =
        (targetId ? mergedStores.find((s) => s.id === targetId) : undefined) ||
        currentStore ||
        mergedStores[0];

      const isAuthorizedInCurrent =
        storeToCheck && isUserAuthorizedForStore(storeToCheck, cleanUserId, authorizedStoreIds);

      const userOwnedOrManagedStore = mergedStores.find((s) =>
        isUserAuthorizedForStore(s, cleanUserId, authorizedStoreIds)
      );

      if (isAuthorizedInCurrent && storeToCheck) {
        saveLocalVerifiedStoreId(cleanUserId, storeToCheck.id);
        // Self-heal dual persistence if either side was missing
        const managerList = Array.isArray(storeToCheck.managerKakaoIds)
          ? storeToCheck.managerKakaoIds.map((id) => normalizeKakaoId(id))
          : [];
        if (!managerList.includes(cleanUserId) || !remoteStoreIds.includes(storeToCheck.id)) {
          addManagerToStoreInFirestore(storeToCheck.id, cleanUserId, normalizedUser.nickname).catch(console.error);
        }
        setIsBossAuthenticated(true);
        localStorage.setItem('boss_auth_session', 'true');
      } else if (userOwnedOrManagedStore) {
        saveLocalVerifiedStoreId(cleanUserId, userOwnedOrManagedStore.id);
        const managerList = Array.isArray(userOwnedOrManagedStore.managerKakaoIds)
          ? userOwnedOrManagedStore.managerKakaoIds.map((id) => normalizeKakaoId(id))
          : [];
        if (!managerList.includes(cleanUserId) || !remoteStoreIds.includes(userOwnedOrManagedStore.id)) {
          addManagerToStoreInFirestore(userOwnedOrManagedStore.id, cleanUserId, normalizedUser.nickname).catch(console.error);
        }
        setCurrentStoreId(userOwnedOrManagedStore.id);
        setIsBossAuthenticated(true);
        localStorage.setItem('boss_auth_session', 'true');
      } else {
        // Truly not registered yet in any store -> ask for security code once
        setPendingStore(storeToCheck);
        setIsInviteModalOpen(true);
      }
    } else {
      // Demo / test mode login
      setIsBossAuthenticated(true);
      localStorage.setItem('boss_auth_session', 'true');
    }
  };

  // Called when the user enters the correct inviteCode in the modal
  const handleInviteCodeVerified = async () => {
    if (pendingStore && kakaoUser) {
      const cleanUserId = normalizeKakaoId(kakaoUser.id);
      await registerManagerToStore(pendingStore.id, cleanUserId, kakaoUser.nickname);
      saveLocalVerifiedStoreId(cleanUserId, pendingStore.id);
      setCurrentStoreId(pendingStore.id);
    }
    setIsInviteModalOpen(false);
    setIsBossAuthenticated(true);
    localStorage.setItem('boss_auth_session', 'true');
  };

  const handleLogout = () => {
    setIsBossAuthenticated(false);
    setKakaoUser(null);
    setIsInviteModalOpen(false);
    setPendingStore(null);
    localStorage.removeItem('boss_auth_session');
    localStorage.removeItem('boss_kakao_user');
    setActiveView('boss');
  };

  const isLegacyPreviewUrl =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'customer';

  const handleExitCustomerPreview = () => {
    setIsCustomerPreview(false);
    setActiveView('boss');
  };

  const showCustomerView = isCustomerPreview || activeView === 'customer';

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-stone-100/60 flex flex-col font-sans">
      {/* Main View Area */}
      <div className="flex-1 w-full max-w-full flex flex-col items-center justify-center overflow-x-hidden">
        {showCustomerView ? (
          <div className="flex-1 w-full max-w-full flex flex-col items-center justify-start overflow-x-hidden">
            {/* Customer Order Experience */}
            <CustomerOrderView
              onExitPreview={isCustomerPreview || isLegacyPreviewUrl ? handleExitCustomerPreview : undefined}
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
          />
        ) : (
          <BossDashboardView 
            onLogout={handleLogout}
            onOpenCustomerPreview={() => setIsCustomerPreview(true)}
          />
        )}
      </div>

      {/* New Store Quick Onboarding Modal */}
      <NewStoreOnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => {
          setIsOnboardingOpen(false);
          setIsBossAuthenticated(true);
          localStorage.setItem('boss_auth_session', 'true');
        }}
        kakaoUser={kakaoUser}
        onComplete={(newStoreId) => {
          setIsOnboardingOpen(false);
          setIsBossAuthenticated(true);
          localStorage.setItem('boss_auth_session', 'true');
          if (newStoreId) {
            setCurrentStoreId(newStoreId);
          }
        }}
      />

      {/* Invite Code Verification Modal for Customers / Managers */}
      <InviteCodeAuthModal
        isOpen={isInviteModalOpen}
        onClose={() => {
          setIsInviteModalOpen(false);
          setPendingStore(null);
        }}
        kakaoUser={kakaoUser}
        targetStore={pendingStore || currentStore}
        onVerified={handleInviteCodeVerified}
        onGoCustomerView={() => {
          setIsInviteModalOpen(false);
          setActiveView('customer');
        }}
        onOpenNewStoreModal={() => {
          setIsInviteModalOpen(false);
          setIsOnboardingOpen(true);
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
