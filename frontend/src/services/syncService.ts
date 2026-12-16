import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRealSyncData, markAllAsSynced } from '../database/db';

const getApiBaseUrl = () => {
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const ip = hostUri.split(':')[0];
    return `http://${ip}:4000/api`;
  }
  return 'http://10.0.2.2:4000/api';
};

const API_BASE_URL = getApiBaseUrl();
const USER_STORAGE_KEY = '@expense_tracker_user_v1';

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

// Tự động đồng bộ ngầm sau mỗi lần thêm/sửa/xóa dữ liệu trên máy
export async function syncCurrentUserInBackground(): Promise<boolean> {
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
    return true;
  } catch (error) {
    console.warn('Tự động đồng bộ ngầm tạm hoãn:', error);
    return false;
  }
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