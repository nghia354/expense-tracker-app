import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getRealSyncData,
  hasUnsyncedData,
  markAllAsSynced,
  restoreFromCloud,
} from '../database/db';

const getApiBaseUrl = () => {
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const ip = hostUri.split(':')[0];
    return `http://${ip}:4000/api`;
  }
return 'http://10.0.2.2:4000/api'; // NOSONAR
};

const API_BASE_URL = getApiBaseUrl();
export const USER_STORAGE_KEY = '@expense_tracker_user';

export interface SyncUser {
  id: number;
  name: string;
  email: string;
  provider?: string | null;
  linked?: boolean;
  isPremium?: boolean;
}

export interface SyncCategory {
  name: string;
  allocated: number;
  spent: number;
}

export interface SyncTransaction {
  kind: string;
  category: string;
  amount: number;
  note?: string;
  tx_date: string;
}

export interface SyncSavingsGoal {
  id?: number;
  title: string;
  target_amount: number;
  current_amount: number;
  deadline?: string | null;
}

export interface SyncPayload {
  userId: number;
  user: SyncUser;
  availableBalance: number;
  categories: SyncCategory[];
  transactions: SyncTransaction[];
  savingsGoals?: SyncSavingsGoal[];
}

export interface SyncStatusSnapshot {
  isSyncing: boolean;
  lastSyncedAt: string | null;
}

export interface PremiumPackageItem {
  id: number;
  name: string;
  price: number;
  duration_days: number;
  description: string;
  is_active: number;
}

export interface SupportTicketItem {
  id: number;
  user_id: number | null;
  user_name: string;
  user_email: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  admin_reply: string;
  created_at: string;
  updated_at: string;
}

let isBackgroundSyncing = false;
let hasPendingSync = false;
let lastSyncedAt: string | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const syncListeners = new Set<() => void>();

const notifySyncListeners = () => {
  syncListeners.forEach((listener) => listener());
};

export function getSyncStatus(): SyncStatusSnapshot {
  return {
    isSyncing: isBackgroundSyncing,
    lastSyncedAt,
  };
}

export function subscribeSyncStatus(listener: () => void): () => void {
  syncListeners.add(listener);
  return () => {
    syncListeners.delete(listener);
  };
}

export async function getSavedSessionUser(): Promise<SyncUser | null> {
  try {
    const raw = await AsyncStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.id) return null;
    return parsed as SyncUser;
  } catch {
    return null;
  }
}

export async function checkBackendHealth() {
  const res = await fetch(`${API_BASE_URL}/health`);
  if (!res.ok) throw new Error('Không thể kết nối Backend');
  return res.json();
}

export async function registerAccount(name: string, email: string, password: string) {
  const res = await fetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Đăng ký thất bại');
  return data as { message: string; user: SyncUser };
}

export async function loginAccount(email: string, password: string) {
  const res = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Đăng nhập thất bại');
  return data as { message: string; user: SyncUser };
}

export async function fetchBackendState(userId: number) {
  const res = await fetch(`${API_BASE_URL}/state?userId=${userId}`);
  if (!res.ok) throw new Error('Lỗi tải dữ liệu từ Backend');
  return res.json();
}

export async function syncDataToBackend(payload: SyncPayload) {
  const res = await fetch(`${API_BASE_URL}/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Đồng bộ dữ liệu thất bại');
  }
  return res.json();
}

// Tự động đẩy dữ liệu thay đổi lên Backend ngầm
export async function syncCurrentUserInBackground(): Promise<boolean> {
  if (isBackgroundSyncing) {
    hasPendingSync = true;
    return false;
  }

  isBackgroundSyncing = true;
  notifySyncListeners();
  try {
    const currentUser = await getSavedSessionUser();
    if (!currentUser?.id) return false;

    const realData = getRealSyncData();
    await syncDataToBackend({
      userId: currentUser.id,
      user: currentUser,
      availableBalance: realData.availableBalance,
      categories: realData.categories,
      transactions: realData.transactions,
      savingsGoals: realData.savingsGoals,
    });
    markAllAsSynced();
    lastSyncedAt = new Date().toLocaleTimeString('vi-VN');
    return true;
  } catch (error) {
    console.warn('Tự động đồng bộ ngầm tạm hoãn:', error);
    return false;
  } finally {
    isBackgroundSyncing = false;
    notifySyncListeners();
    if (hasPendingSync) {
      hasPendingSync = false;
      void syncCurrentUserInBackground();
    }
  }
}

// Gom nhiều thao tác liên tiếp trong 1.2 giây rồi tự đẩy lên 1 lần
export function triggerAutoSync() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    void syncCurrentUserInBackground();
  }, 1200);
}

// Tự động đồng bộ 2 chiều: đẩy dữ liệu chưa đồng bộ lên trước, rồi tải bản mới nhất từ Backend về
export async function syncTwoWayOnResume(
  onUserSynced?: (user: SyncUser) => void
): Promise<boolean> {
  if (isBackgroundSyncing) {
    hasPendingSync = true;
    return false;
  }

  isBackgroundSyncing = true;
  notifySyncListeners();
  try {
    const currentUser = await getSavedSessionUser();
    if (!currentUser?.id) return false;

    if (hasUnsyncedData()) {
      const realData = getRealSyncData();
      await syncDataToBackend({
        userId: currentUser.id,
        user: currentUser,
        availableBalance: realData.availableBalance,
        categories: realData.categories,
        transactions: realData.transactions,
        savingsGoals: realData.savingsGoals,
      });
      markAllAsSynced();
    }

    const state = await fetchBackendState(currentUser.id);
    if (state?.user) {
      await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(state.user));
      onUserSynced?.(state.user);
    }
    if (Array.isArray(state?.transactions)) {
      restoreFromCloud(state.transactions);
    }

    lastSyncedAt = new Date().toLocaleTimeString('vi-VN');
    return true;
  } catch (error) {
    console.warn('Tự động đồng bộ 2 chiều tạm hoãn:', error);
    return false;
  } finally {
    isBackgroundSyncing = false;
    notifySyncListeners();
    if (hasPendingSync) {
      hasPendingSync = false;
      void syncCurrentUserInBackground();
    }
  }
}

// Lấy danh sách gói Premium đang mở bán do Admin cấu hình (UC_14)
export async function fetchPremiumPackages(): Promise<PremiumPackageItem[]> {
  const res = await fetch(`${API_BASE_URL}/premium/packages`);
  if (!res.ok) throw new Error('Không thể tải danh sách gói Premium');
  const data = await res.json();
  return Array.isArray(data?.packages) ? data.packages : [];
}

export async function checkoutPremium(
  userId: number,
  user: SyncUser,
  gateway: string = 'VNPAY',
  amount: number = 99000
) {
  const res = await fetch(`${API_BASE_URL}/premium/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, user, gateway, amount }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Thanh toán Premium thất bại');
  }
  return res.json();
}

// Gửi yêu cầu hỗ trợ sự cố lên Backend (UC_16)
export async function submitSupportTicket(
  user: SyncUser,
  subject: string,
  message: string
) {
  const res = await fetch(`${API_BASE_URL}/support`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      subject: subject.trim(),
      message: message.trim(),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Không thể gửi yêu cầu hỗ trợ');
  return data;
}

// Tải danh sách yêu cầu hỗ trợ và phản hồi của Admin cho người dùng (UC_16)
export async function fetchUserSupportTickets(userId: number): Promise<SupportTicketItem[]> {
  const res = await fetch(`${API_BASE_URL}/support?userId=${userId}`);
  if (!res.ok) throw new Error('Không thể tải danh sách yêu cầu hỗ trợ');
  const data = await res.json();
  return Array.isArray(data?.tickets) ? data.tickets : [];
}