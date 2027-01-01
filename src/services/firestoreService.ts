import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  query,
  where,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Store, Order, PreviousOrderProfile, UserProfile, AccessRequest, AccessRequestType } from '../types';
import { DEFAULT_MAX_MANAGERS, isSuperAdmin, normalizeKakaoId } from '../constants/admin';

/**
 * Reliable classifier distinguishing a brand-new paying farm request from joining an existing farm.
 */
export function isNewStoreRequest(req: Pick<AccessRequest, 'requestType' | 'role' | 'storeId'>): boolean {
  return req.requestType === 'new_store' || req.role === 'owner' || req.storeId === 'new';
}

const INVITE_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a readable 6-character uppercase invite code (no 0/O/1/I confusion)
 */
export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    const idx = Math.floor(Math.random() * INVITE_CODE_CHARS.length);
    code += INVITE_CODE_CHARS[idx];
  }
  return code;
}

export function normalizeInviteCode(raw?: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

/**
 * Ensures a store has a persistent 6-char inviteCode and returns it.
 */
export async function ensureStoreInviteCodeInFirestore(
  storeId: string,
  existingCode?: string
): Promise<string> {
  const cleanExisting = normalizeInviteCode(existingCode);
  if (cleanExisting.length >= 6) {
    return cleanExisting;
  }
  const newCode = generateInviteCode();
  await updateDoc(doc(db, 'stores', storeId), {
    inviteCode: newCode,
  });
  return newCode;
}

/**
 * Regenerates a fresh 6-char invite code for a store (invalidates old invite links).
 */
export async function regenerateStoreInviteCodeInFirestore(storeId: string): Promise<string> {
  const newCode = generateInviteCode();
  await updateDoc(doc(db, 'stores', storeId), {
    inviteCode: newCode,
  });
  return newCode;
}

/**
 * Looks up matching store(s) by exact 6-char invite code or exact owner phone number.
 * Never returns the full list of unrelated stores.
 */
export async function findStoresByInviteCodeOrPhoneInFirestore(rawInput: string): Promise<Store[]> {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return [];

  const filterValid = (list: Store[]) =>
    list.filter(
      (s) =>
        s.id !== 'store-jeju-carrot' &&
        s.shortName !== '구좌당근' &&
        !(s.name && s.name.includes('구좌'))
    );

  const storesCol = collection(db, 'stores');
  const digits = trimmed.replace(/[^0-9]/g, '');
  const looksLikePhone = digits.length >= 10 && digits.length <= 11 && /^[0-9\-\s()]+$/.test(trimmed);

  try {
    if (looksLikePhone) {
      let formatted = digits;
      if (digits.length === 11) {
        formatted = `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
      } else if (digits.length === 10) {
        formatted = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
      }
      const candidates = Array.from(new Set([digits, formatted, trimmed]));
      const q = query(storesCol, where('ownerPhone', 'in', candidates));
      const snap = await getDocs(q);
      const matches: Store[] = [];
      snap.forEach((d) => matches.push(d.data() as Store));
      return filterValid(matches);
    }

    const code = normalizeInviteCode(trimmed);
    if (code.length < 4) return [];

    const q = query(storesCol, where('inviteCode', '==', code));
    const snap = await getDocs(q);
    const matches: Store[] = [];
    snap.forEach((d) => matches.push(d.data() as Store));
    return filterValid(matches);
  } catch (error) {
    console.error('[Firestore] Error looking up store by invite code or phone:', error);
    throw error;
  }
}

function buildIsolatedStoreDoc(params: {
  storeName: string;
  ownerName: string;
  ownerPhone: string;
  ownerKakaoId?: string;
  ownerKakaoNickname?: string;
  maxManagers?: number;
}): Store {
  const cleanName = params.storeName.trim() || `${params.ownerName.trim() || '신규'} 농장`;
  const slugBase = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]/g, '')
    .slice(0, 10);
  const randomSuffix = Math.random().toString(36).substring(2, 6);
  const storeId = `store-${Date.now()}-${randomSuffix}`;
  const cleanOwnerId = normalizeKakaoId(params.ownerKakaoId);

  return {
    id: storeId,
    slug: slugBase ? `${slugBase}-${randomSuffix}` : `store-${Date.now().toString().slice(-6)}`,
    name: cleanName,
    shortName: cleanName.slice(0, 12),
    category: 'farm',
    intro: '산지에서 바로 수확해 신선하게 보내드립니다.',
    notice: '',
    emoji: '',
    isOrderActive: true,
    orderDeadline: '매일 오후 5:00 마감 (익일 순차발송)',
    bankName: '농협',
    bankAccount: '',
    bankHolder: params.ownerName.trim() || '',
    ownerPhone: params.ownerPhone.trim(),
    ownerKakaoId: cleanOwnerId || '',
    ownerKakaoNickname: params.ownerKakaoNickname || params.ownerName.trim() || '',
    managerKakaoIds: cleanOwnerId ? [cleanOwnerId] : [],
    maxManagers: params.maxManagers ?? DEFAULT_MAX_MANAGERS,
    inviteCode: generateInviteCode(),
    products: [],
  };
}

/**
 * Operator helper to create a brand-new completely isolated farm directly from /admin
 */
export async function createStoreForOwnerInFirestore(params: {
  storeName: string;
  ownerName: string;
  ownerPhone: string;
  ownerKakaoId?: string;
  maxManagers?: number;
}): Promise<Store> {
  const newStore = buildIsolatedStoreDoc(params);
  await saveStoreToFirestore(newStore);

  const cleanOwnerId = normalizeKakaoId(params.ownerKakaoId);
  if (cleanOwnerId && !cleanOwnerId.startsWith('kakao_')) {
    await setDoc(
      doc(db, 'users', cleanOwnerId),
      {
        id: cleanOwnerId,
        nickname: params.ownerName.trim() || '사장님',
        storeIds: arrayUnion(newStore.id),
        lastLoginAt: new Date().toISOString(),
      },
      { merge: true }
    );
  }
  return newStore;
}

/**
 * Normalizes phone numbers (removes hyphens, spaces) for consistent lookups
 */
export function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9]/g, '');
}

/**
 * Saves or updates a store document in Firestore
 */
export async function saveStoreToFirestore(store: Store): Promise<void> {
  if (
    store.id === 'store-jeju-carrot' ||
    store.shortName === '구좌당근' ||
    (store.name && store.name.includes('구좌'))
  ) {
    return;
  }
  try {
    const storeRef = doc(db, 'stores', store.id);
    await setDoc(storeRef, store, { merge: true });
    console.log(`[Firestore] Store ${store.id} saved successfully`);
  } catch (error) {
    console.error(`[Firestore] Error saving store ${store.id}:`, error);
    throw error;
  }
}

/**
 * Patches only specific fields on a store document so unrelated fields (like managerKakaoIds)
 * are never overwritten by stale local snapshots.
 */
export async function patchStoreInFirestore(storeId: string, updates: Partial<Store>): Promise<void> {
  if (!storeId || storeId === 'store-jeju-carrot') return;
  try {
    const storeRef = doc(db, 'stores', storeId);
    await updateDoc(storeRef, updates);
    console.log(`[Firestore] Store ${storeId} patched successfully`);
  } catch (error) {
    console.error(`[Firestore] Error patching store ${storeId}:`, error);
    throw error;
  }
}

/**
 * Fetches all valid stores directly from Firestore (used for authoritative login checks)
 */
export async function getAllStoresFromFirestore(): Promise<Store[]> {
  try {
    const snapshot = await getDocs(collection(db, 'stores'));
    const stores: Store[] = [];
    snapshot.forEach((d) => {
      const s = d.data() as Store;
      if (
        s.id !== 'store-jeju-carrot' &&
        s.shortName !== '구좌당근' &&
        !(s.name && s.name.includes('구좌'))
      ) {
        stores.push(s);
      }
    });
    return stores;
  } catch (error) {
    console.error('[Firestore] Error fetching all stores:', error);
    return [];
  }
}

/**
 * Fetches a single store by ID or slug from Firestore
 */
export async function getStoreFromFirestore(storeIdOrSlug: string): Promise<Store | null> {
  try {
    // First try direct document lookup by ID
    const directDoc = await getDoc(doc(db, 'stores', storeIdOrSlug));
    if (directDoc.exists()) {
      return directDoc.data() as Store;
    }

    // Next query by slug
    const q = query(collection(db, 'stores'), where('slug', '==', storeIdOrSlug));
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      return snapshot.docs[0].data() as Store;
    }

    return null;
  } catch (error) {
    console.error(`[Firestore] Error fetching store ${storeIdOrSlug}:`, error);
    return null;
  }
}

/**
 * Subscribes to real-time updates for all stores
 */
export function subscribeToStores(
  onUpdate: (stores: Store[]) => void,
  onError?: (error: Error) => void
): () => void {
  const storesCol = collection(db, 'stores');
  return onSnapshot(
    storesCol,
    (snapshot) => {
      const stores: Store[] = [];
      snapshot.forEach((d) => {
        const s = d.data() as Store;
        if (
          s.id !== 'store-jeju-carrot' &&
          s.shortName !== '구좌당근' &&
          !(s.name && s.name.includes('구좌'))
        ) {
          stores.push(s);
        }
      });
      onUpdate(stores);
    },
    (err) => {
      console.error('[Firestore] Stores listener error:', err);
      onError?.(err);
    }
  );
}

/**
 * Saves a new order into Firestore
 */
export async function createOrderInFirestore(order: Order): Promise<void> {
  try {
    const orderRef = doc(db, 'orders', order.id);
    await setDoc(orderRef, order);
    console.log(`[Firestore] Order ${order.id} created successfully`);

    // Also update customer profile cache for phone lookup
    if (order.phone) {
      const cleanPhone = normalizePhone(order.phone);
      const profileRef = doc(db, 'customerProfiles', cleanPhone);
      const profile: PreviousOrderProfile = {
        customerName: order.customerName,
        phone: order.phone,
        address: order.address,
        detailAddress: order.detailAddress,
        deliveryRequest: order.deliveryRequest,
        items: order.items,
        storeId: order.storeId,
        orderedAt: order.createdAt,
      };
      await setDoc(profileRef, profile, { merge: true });
    }
  } catch (error) {
    console.error(`[Firestore] Error creating order ${order.id}:`, error);
    throw error;
  }
}

/**
 * Subscribes to real-time orders for a specific store
 */
export function subscribeToStoreOrders(
  storeId: string,
  onUpdate: (orders: Order[]) => void,
  onError?: (error: Error) => void
): () => void {
  const ordersCol = collection(db, 'orders');
  const q = query(ordersCol, where('storeId', '==', storeId));

  return onSnapshot(
    q,
    (snapshot) => {
      const orders: Order[] = [];
      snapshot.forEach((d) => {
        orders.push(d.data() as Order);
      });
      // Sort in descending order of createdAt
      orders.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      onUpdate(orders);
    },
    (err) => {
      console.error(`[Firestore] Orders listener error for store ${storeId}:`, err);
      onError?.(err);
    }
  );
}

/**
 * Updates an order status or notes in Firestore
 */
export async function updateOrderInFirestore(
  orderId: string,
  updates: Partial<Order>
): Promise<void> {
  try {
    const orderRef = doc(db, 'orders', orderId);
    await updateDoc(orderRef, updates);
    console.log(`[Firestore] Order ${orderId} updated successfully`);
  } catch (error) {
    console.error(`[Firestore] Error updating order ${orderId}:`, error);
    throw error;
  }
}

/**
 * Looks up previous customer shipping profile by phone number
 */
export async function lookupCustomerProfileInFirestore(
  phone: string
): Promise<PreviousOrderProfile | null> {
  try {
    const clean = normalizePhone(phone);
    if (!clean) return null;

    const profileDoc = await getDoc(doc(db, 'customerProfiles', clean));
    if (profileDoc.exists()) {
      return profileDoc.data() as PreviousOrderProfile;
    }
    return null;
  } catch (error) {
    console.error('[Firestore] Customer profile lookup error:', error);
    return null;
  }
}

/**
 * Fetches a Kakao user profile from Firestore (including authorized storeIds)
 */
export async function getUserProfileFromFirestore(kakaoUserId: string): Promise<UserProfile | null> {
  const cleanId = String(kakaoUserId || '').trim();
  if (!cleanId) return null;
  try {
    const userDoc = await getDoc(doc(db, 'users', cleanId));
    if (userDoc.exists()) {
      return userDoc.data() as UserProfile;
    }
    return null;
  } catch (error) {
    console.error(`[Firestore] Error fetching user profile ${cleanId}:`, error);
    return null;
  }
}

/**
 * Saves or updates Kakao authenticated user in Firestore (preserving existing storeIds)
 */
export async function saveUserProfileToFirestore(user: {
  id: string;
  nickname: string;
  email?: string;
  profileImage?: string;
}): Promise<void> {
  const cleanId = String(user.id || '').trim();
  if (!cleanId || cleanId.startsWith('kakao_')) return;
  try {
    const userRef = doc(db, 'users', cleanId);
    const existingDoc = await getDoc(userRef);
    const now = new Date().toISOString();

    const userData: Partial<UserProfile> = {
      id: cleanId,
      nickname: user.nickname || '사장님',
      email: user.email || '',
      profileImage: user.profileImage || '',
      createdAt: existingDoc.exists() ? (existingDoc.data()?.createdAt || now) : now,
      lastLoginAt: now,
    };

    await setDoc(userRef, userData, { merge: true });
    console.log(`[Firestore] User ${cleanId} (${user.nickname}) profile saved successfully`);
  } catch (error) {
    console.error(`[Firestore] Error saving user profile ${cleanId}:`, error);
  }
}

/**
 * Saves multiple orders to Firestore in batch
 */
export async function createOrdersBatchInFirestore(orders: Order[]): Promise<void> {
  if (!orders || orders.length === 0) return;
  try {
    const batch = writeBatch(db);
    orders.forEach((order) => {
      const orderRef = doc(db, 'orders', order.id);
      batch.set(orderRef, order);
      if (order.phone) {
        const cleanPhone = normalizePhone(order.phone);
        if (cleanPhone) {
          const profileRef = doc(db, 'customerProfiles', cleanPhone);
          const profile: PreviousOrderProfile = {
            customerName: order.customerName,
            phone: order.phone,
            address: order.address,
            detailAddress: order.detailAddress,
            deliveryRequest: order.deliveryRequest,
            items: order.items,
            storeId: order.storeId,
            orderedAt: order.createdAt,
          };
          batch.set(profileRef, profile, { merge: true });
        }
      }
    });
    await batch.commit();
    console.log(`[Firestore] Batch saved ${orders.length} orders successfully`);
  } catch (error) {
    console.error('[Firestore] Error saving orders batch:', error);
    throw error;
  }
}

/**
 * Deletes an order from Firestore
 */
export async function deleteOrderFromFirestore(orderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'orders', orderId));
    console.log(`[Firestore] Order ${orderId} deleted successfully`);
  } catch (error) {
    console.error(`[Firestore] Error deleting order ${orderId}:`, error);
  }
}

/**
 * Deletes a store and all its orders from Firestore
 */
export async function deleteStoreFromFirestore(storeId: string): Promise<void> {
  try {
    // Delete store doc
    await deleteDoc(doc(db, 'stores', storeId));
    // Query & delete all store orders
    const q = query(collection(db, 'orders'), where('storeId', '==', storeId));
    const snapshot = await getDocs(q);
    const batch = writeBatch(db);
    snapshot.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    console.log(`[Firestore] Store ${storeId} and ${snapshot.size} orders deleted from Firestore`);
  } catch (error) {
    console.error(`[Firestore] Error deleting store ${storeId}:`, error);
  }
}

/**
 * Atomically registers a Kakao user ID as an authorized manager for a store in Firestore
 * (both stores/{storeId}.managerKakaoIds and users/{kakaoUserId}.storeIds).
 */
export async function addManagerToStoreInFirestore(storeId: string, kakaoUserId: string, nickname?: string): Promise<void> {
  const cleanId = String(kakaoUserId || '').trim();
  if (!storeId || !cleanId || cleanId.startsWith('kakao_')) {
    throw new Error('유효한 상점 또는 카카오 계정 정보가 없습니다.');
  }

  try {
    const storeRef = doc(db, 'stores', storeId);
    const storeDoc = await getDoc(storeRef);
    if (!storeDoc.exists()) {
      throw new Error('상점 정보를 서버에서 찾을 수 없습니다.');
    }

    const data = storeDoc.data() as Store;
    const ownerId = normalizeKakaoId(data.ownerKakaoId);
    const existingIds = getStoreManagerIds(data);
    if (!existingIds.includes(cleanId)) {
      existingIds.push(cleanId);
    }

    await updateDoc(storeRef, {
      managerKakaoIds: existingIds,
      ...(ownerId ? {} : { ownerKakaoId: cleanId }),
      ...(nickname && !data.ownerKakaoNickname ? { ownerKakaoNickname: nickname } : {}),
    });

    // Mirror authorized store ID on the user's own document (for reference only; stores doc is authoritative)
    const userRef = doc(db, 'users', cleanId);
    await setDoc(
      userRef,
      {
        id: cleanId,
        ...(nickname ? { nickname } : {}),
        storeIds: arrayUnion(storeId),
        lastLoginAt: new Date().toISOString(),
      },
      { merge: true }
    );

    console.log(`[Firestore] Manager ${cleanId} registered to store ${storeId}`);
  } catch (error) {
    console.error(`[Firestore] Error adding manager to store ${storeId}:`, error);
    throw error;
  }
}

/**
 * Syncs users/{kakaoUserId}.storeIds strictly to match authoritative stores/{id} docs.
 * Never grants access or mutates stores/{id}.managerKakaoIds.
 */
export async function syncUserStoreIdsMirrorInFirestore(
  kakaoUserId: string,
  authorizedStoreIds: string[]
): Promise<void> {
  const cleanId = normalizeKakaoId(kakaoUserId);
  if (!cleanId || cleanId.startsWith('kakao_')) return;
  try {
    const userRef = doc(db, 'users', cleanId);
    await setDoc(
      userRef,
      {
        id: cleanId,
        storeIds: Array.from(new Set(authorizedStoreIds.map((id) => String(id).trim()).filter(Boolean))),
        lastLoginAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    console.error(`[Firestore] Error syncing user storeIds mirror for ${cleanId}:`, error);
  }
}

/**
 * Computes deduplicated count of authorized accounts for a store
 */
export function getStoreManagerIds(store: Store): string[] {
  const ids = new Set<string>();
  const ownerId = normalizeKakaoId(store.ownerKakaoId);
  if (ownerId) ids.add(ownerId);
  if (Array.isArray(store.managerKakaoIds)) {
    store.managerKakaoIds.forEach((id) => {
      const clean = normalizeKakaoId(id);
      if (clean) ids.add(clean);
    });
  }
  return Array.from(ids);
}

/**
 * Submits or resubmits a phone-based approval request.
 * - 'new_store': requests creating a brand-new isolated store (storeId = 'new', doc ID = new_${kakaoUserId})
 * - 'join_store': requests joining an existing store as family/staff (doc ID = ${storeId}_${kakaoUserId})
 */
export async function submitAccessRequestInFirestore(params: {
  requestType?: AccessRequestType;
  storeId: string;
  storeName: string;
  kakaoUserId: string;
  kakaoNickname: string;
  kakaoProfileImage?: string;
  requesterName: string;
  requesterPhone: string;
  role?: 'owner' | 'staff';
}): Promise<AccessRequest> {
  const cleanId = normalizeKakaoId(params.kakaoUserId);
  if (!cleanId || cleanId.startsWith('kakao_')) {
    throw new Error('유효한 카카오 계정 정보가 없습니다.');
  }

  const resolvedType: AccessRequestType =
    params.requestType || (params.role === 'owner' || params.storeId === 'new' ? 'new_store' : 'join_store');

  if (resolvedType === 'join_store' && (!params.storeId || params.storeId === 'new')) {
    throw new Error('합류할 기존 농장을 선택해주세요.');
  }

  const targetStoreId = resolvedType === 'new_store' ? 'new' : params.storeId;
  const targetRole: 'owner' | 'staff' = resolvedType === 'new_store' ? 'owner' : 'staff';
  const reqId = `${targetStoreId}_${cleanId}`;
  const now = new Date().toISOString();
  const reqRef = doc(db, 'accessRequests', reqId);

  const requestData: AccessRequest = {
    id: reqId,
    requestType: resolvedType,
    storeId: targetStoreId,
    storeName: params.storeName.trim(),
    kakaoUserId: cleanId,
    kakaoNickname: params.kakaoNickname || '사용자',
    kakaoProfileImage: params.kakaoProfileImage || '',
    requesterName: params.requesterName.trim(),
    requesterPhone: params.requesterPhone.trim(),
    role: targetRole,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(reqRef, requestData);
  return requestData;
}

/**
 * Fetches a single user's access requests across all stores
 */
export async function getUserAccessRequestsFromFirestore(kakaoUserId: string): Promise<AccessRequest[]> {
  const cleanId = normalizeKakaoId(kakaoUserId);
  if (!cleanId) return [];
  try {
    const q = query(collection(db, 'accessRequests'), where('kakaoUserId', '==', cleanId));
    const snapshot = await getDocs(q);
    const list: AccessRequest[] = [];
    snapshot.forEach((d) => list.push(d.data() as AccessRequest));
    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return list;
  } catch (error) {
    console.error('[Firestore] Error fetching user access requests:', error);
    return [];
  }
}

/**
 * Real-time subscription to access requests (all stores for /admin, or single store for store owner)
 */
export function subscribeToAccessRequests(
  onUpdate: (requests: AccessRequest[]) => void,
  storeId?: string,
  onError?: (error: Error) => void
): () => void {
  const col = collection(db, 'accessRequests');
  const target = storeId ? query(col, where('storeId', '==', storeId)) : col;

  return onSnapshot(
    target,
    (snapshot) => {
      const list: AccessRequest[] = [];
      snapshot.forEach((d) => list.push(d.data() as AccessRequest));
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onUpdate(list);
    },
    (err) => {
      console.error('[Firestore] Access requests listener error:', err);
      onError?.(err);
    }
  );
}

/**
 * Approves an access request:
 * - 'new_store': creates a brand-new completely isolated store owned solely by the requester
 * - 'join_store': adds requester to the existing store's managerKakaoIds while enforcing seat limit
 */
export async function approveAccessRequestInFirestore(
  request: AccessRequest,
  approverKakaoId: string
): Promise<{ createdStoreId?: string }> {
  const cleanApprover = normalizeKakaoId(approverKakaoId);
  const cleanTarget = normalizeKakaoId(request.kakaoUserId);
  if (!cleanApprover || !cleanTarget) {
    throw new Error('승인 처리할 계정 정보가 올바르지 않습니다.');
  }

  const now = new Date().toISOString();

  // Case 1: Brand-new independent farm request (MUST be super-admin in UI)
  if (isNewStoreRequest(request)) {
    if (!isSuperAdmin(cleanApprover)) {
      throw new Error('신규 농장 개설 승인은 서비스 운영자만 처리할 수 있습니다.');
    }

    const newStore = buildIsolatedStoreDoc({
      storeName: request.storeName || `${request.requesterName} 농장`,
      ownerName: request.requesterName,
      ownerPhone: request.requesterPhone,
      ownerKakaoId: cleanTarget,
      ownerKakaoNickname: request.kakaoNickname || request.requesterName,
      maxManagers: DEFAULT_MAX_MANAGERS,
    });

    await saveStoreToFirestore(newStore);

    await setDoc(
      doc(db, 'users', cleanTarget),
      {
        id: cleanTarget,
        nickname: request.kakaoNickname || request.requesterName,
        storeIds: arrayUnion(newStore.id),
        lastLoginAt: now,
      },
      { merge: true }
    );

    await updateDoc(doc(db, 'accessRequests', request.id), {
      status: 'approved',
      createdStoreId: newStore.id,
      resolvedByKakaoId: cleanApprover,
      resolvedAt: now,
      updatedAt: now,
    });

    return { createdStoreId: newStore.id };
  }

  // Case 2: Joining an existing farm as family/staff
  const storeRef = doc(db, 'stores', request.storeId);
  const storeDoc = await getDoc(storeRef);
  if (!storeDoc.exists()) {
    throw new Error('해당 상점을 찾을 수 없습니다.');
  }

  const store = storeDoc.data() as Store;
  const maxManagers = store.maxManagers ?? DEFAULT_MAX_MANAGERS;
  const currentIds = getStoreManagerIds(store);

  if (!currentIds.includes(cleanTarget) && currentIds.length >= maxManagers) {
    throw new Error(`관리자 허용 인원(${maxManagers}명)이 모두 찼습니다. 먼저 기존 계정을 해제하거나 허용 인원을 늘려주세요.`);
  }

  await addManagerToStoreInFirestore(request.storeId, cleanTarget, request.kakaoNickname);

  await updateDoc(doc(db, 'accessRequests', request.id), {
    status: 'approved',
    resolvedByKakaoId: cleanApprover,
    resolvedAt: now,
    updatedAt: now,
  });

  return {};
}

/**
 * Rejects a pending access request
 */
export async function rejectAccessRequestInFirestore(
  requestId: string,
  approverKakaoId: string
): Promise<void> {
  const cleanApprover = normalizeKakaoId(approverKakaoId);
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'accessRequests', requestId), {
    status: 'rejected',
    resolvedByKakaoId: cleanApprover,
    resolvedAt: now,
    updatedAt: now,
  });
}

/**
 * Revokes an authorized manager's access from a store (updates both store & user docs).
 * Non-super-admins cannot revoke the store owner.
 */
export async function revokeManagerFromStoreInFirestore(
  storeId: string,
  targetKakaoId: string,
  revokerKakaoId: string
): Promise<void> {
  const cleanTarget = normalizeKakaoId(targetKakaoId);
  const cleanRevoker = normalizeKakaoId(revokerKakaoId);
  if (!storeId || !cleanTarget) {
    throw new Error('해제할 계정 정보가 올바르지 않습니다.');
  }

  const storeRef = doc(db, 'stores', storeId);
  const storeDoc = await getDoc(storeRef);
  if (!storeDoc.exists()) {
    throw new Error('해당 상점을 찾을 수 없습니다.');
  }

  const store = storeDoc.data() as Store;
  const ownerId = normalizeKakaoId(store.ownerKakaoId);

  if (ownerId && ownerId === cleanTarget && !isSuperAdmin(cleanRevoker)) {
    throw new Error('대표 사장님 계정은 운영자만 해제할 수 있습니다.');
  }

  // Rewrite normalized array so both string and numeric duplicates of targetId are guaranteed removed
  const remainingManagerIds = getStoreManagerIds(store).filter((id) => id !== cleanTarget);
  const storeUpdates: Record<string, any> = {
    managerKakaoIds: remainingManagerIds,
  };
  if (ownerId === cleanTarget) {
    storeUpdates.ownerKakaoId = '';
  }
  await updateDoc(storeRef, storeUpdates);

  // Remove storeId from user profile (handle cleanly by rewriting filtered array)
  const userRef = doc(db, 'users', cleanTarget);
  const userDoc = await getDoc(userRef);
  if (userDoc.exists()) {
    const existingStoreIds = Array.isArray(userDoc.data()?.storeIds)
      ? userDoc.data()!.storeIds.map((id: any) => String(id).trim()).filter((id: string) => id && id !== storeId)
      : [];
    await updateDoc(userRef, {
      storeIds: existingStoreIds,
    });
  }

  // Mark matching access request as revoked if present (both join_store and new_store owner requests)
  const now = new Date().toISOString();
  const joinReqRef = doc(db, 'accessRequests', `${storeId}_${cleanTarget}`);
  const joinReqDoc = await getDoc(joinReqRef);
  if (joinReqDoc.exists()) {
    await updateDoc(joinReqRef, {
      status: 'revoked',
      resolvedByKakaoId: cleanRevoker,
      resolvedAt: now,
      updatedAt: now,
    });
  }

  const newReqRef = doc(db, 'accessRequests', `new_${cleanTarget}`);
  const newReqDoc = await getDoc(newReqRef);
  if (newReqDoc.exists() && newReqDoc.data()?.createdStoreId === storeId) {
    await updateDoc(newReqRef, {
      status: 'revoked',
      resolvedByKakaoId: cleanRevoker,
      resolvedAt: now,
      updatedAt: now,
    });
  }
}

/**
 * Updates the maximum authorized admin count for a store (super-admin only in UI)
 */
export async function updateStoreMaxManagersInFirestore(
  storeId: string,
  maxManagers: number
): Promise<void> {
  const clamped = Math.max(1, Math.min(20, Math.round(maxManagers)));
  await updateDoc(doc(db, 'stores', storeId), {
    maxManagers: clamped,
  });
}



