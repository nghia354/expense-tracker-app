import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { COLORS } from '../theme/colors';
import {
  getRealSyncData,
  markAllAsSynced,
  restoreFromCloud,
} from '../database/db';
import {
  checkBackendHealth,
  fetchBackendState,
  syncDataToBackend,
  checkoutPremium,
  SyncUser,
} from '../services/syncService';

interface ProfileScreenProps {
  currentUser: SyncUser;
  onUserUpdated: (user: SyncUser) => void;
  onLogout: () => void;
}

const formatCurrency = (value: number) =>
  `${Math.round(value).toLocaleString('vi-VN')} đ`;

const getServerStatusUI = (serverOnline: boolean | null) => {
  if (serverOnline === true) {
    return {
      dotStyle: styles.dotOnline,
      text: 'Backend cổng 4000: Đã kết nối',
    };
  }
  if (serverOnline === false) {
    return {
      dotStyle: styles.dotOffline,
      text: 'Backend cổng 4000: Chưa kết nối (bấm để thử lại)',
    };
  }
  return {
    dotStyle: styles.dotChecking,
    text: 'Đang kiểm tra kết nối Backend...',
  };
};

interface PremiumCardProps {
  isPremium: boolean;
  selectedGateway: 'VNPAY' | 'MOMO';
  onSelectGateway: (gw: 'VNPAY' | 'MOMO') => void;
  onUpgrade: () => void;
  loadingAction: string | null;
}

function PremiumCard({
  isPremium,
  selectedGateway,
  onSelectGateway,
  onUpgrade,
  loadingAction,
}: Readonly<PremiumCardProps>) {
  return (
    <View style={styles.card}>
      <View style={styles.premiumHeader}>
        <Ionicons name="diamond-outline" size={22} color="#D97706" />
        <Text style={styles.sectionTitle}>Gói Premium (99.000đ)</Text>
      </View>
      <Text style={styles.sectionSub}>
        Mở khóa đồng bộ tự động không giới hạn, xuất báo cáo chi tiết và sao lưu dữ liệu an toàn.
      </Text>

      {isPremium ? (
        <View style={styles.premiumActiveBox}>
          <Ionicons name="checkmark-circle" size={20} color="#16A34A" />
          <Text style={styles.premiumActiveText}>
            Tài khoản của bạn đã kích hoạt gói Premium
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.gatewayRow}>
            {(['VNPAY', 'MOMO'] as const).map((gw) => (
              <TouchableOpacity
                key={gw}
                style={[
                  styles.gatewayChip,
                  selectedGateway === gw && styles.gatewayChipActive,
                ]}
                onPress={() => onSelectGateway(gw)}
              >
                <Text
                  style={[
                    styles.gatewayText,
                    selectedGateway === gw && styles.gatewayTextActive,
                  ]}
                >
                  {gw}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.premiumBtn, loadingAction !== null && styles.btnDisabled]}
            onPress={onUpgrade}
            disabled={loadingAction !== null}
          >
            {loadingAction === 'premium' ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="card-outline" size={20} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  Thanh toán qua {selectedGateway}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

export default function ProfileScreen({
  currentUser,
  onUserUpdated,
  onLogout,
}: Readonly<ProfileScreenProps>) {
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [lastSyncInfo, setLastSyncInfo] = useState<string>('Chưa đồng bộ');
  const [selectedGateway, setSelectedGateway] = useState<'VNPAY' | 'MOMO'>('VNPAY');

  const [localSummary, setLocalSummary] = useState({
    availableBalance: 0,
    totalTransactions: 0,
    unsyncedCount: 0,
  });

  const refreshLocalSummary = useCallback(() => {
    try {
      const data = getRealSyncData();
      setLocalSummary({
        availableBalance: data.availableBalance,
        totalTransactions: data.transactions.length,
        unsyncedCount: data.unsyncedCount,
      });
    } catch (error) {
      console.error('Lỗi đọc SQLite:', error);
    }
  }, []);

  const handleCheckHealth = useCallback(async () => {
    try {
      await checkBackendHealth();
      setServerOnline(true);
    } catch {
      setServerOnline(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshLocalSummary();
      void handleCheckHealth();
    }, [refreshLocalSummary, handleCheckHealth])
  );

  const handleSyncToCloud = async () => {
    setLoadingAction('sync');
    try {
      const localData = getRealSyncData();
      const res = await syncDataToBackend({
        userId: currentUser.id,
        user: currentUser,
        availableBalance: localData.availableBalance,
        categories: localData.categories,
        transactions: localData.transactions,
      });

      markAllAsSynced();
      refreshLocalSummary();
      setServerOnline(true);
      setLastSyncInfo(`Vừa đồng bộ lúc ${new Date().toLocaleTimeString('vi-VN')}`);

      Alert.alert(
        'Đồng bộ thành công',
        res.message ||
          `Đã đẩy ${localData.transactions.length} giao dịch và ${localData.categories.length} danh mục lên Cloud.`
      );
    } catch (error: any) {
      setServerOnline(false);
      Alert.alert(
        'Lỗi đồng bộ',
        error?.message || 'Không kết nối được tới Backend (cổng 4000).'
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleFetchFromCloud = async () => {
    setLoadingAction('fetch');
    try {
      const data = await fetchBackendState(currentUser.id);
      setServerOnline(true);

      if (data?.user) {
        onUserUpdated({
          ...currentUser,
          name: data.user.name || currentUser.name,
          isPremium: Boolean(data.user.isPremium),
        });
      }

      const cloudTxs = Array.isArray(data?.transactions) ? data.transactions : [];
      if (cloudTxs.length === 0) {
        Alert.alert('Cloud đang trống', 'Chưa có giao dịch nào được lưu trên Backend.');
        return;
      }

      Alert.alert(
        'Khôi phục dữ liệu từ Cloud?',
        `Tìm thấy ${cloudTxs.length} giao dịch trên Backend. Bạn có muốn ghi đè về máy không?`,
        [
          { text: 'Hủy', style: 'cancel' },
          {
            text: 'Khôi phục',
            onPress: () => {
              restoreFromCloud(cloudTxs);
              refreshLocalSummary();
              Alert.alert('Hoàn tất', `Đã khôi phục ${cloudTxs.length} giao dịch về máy.`);
            },
          },
        ]
      );
    } catch (error: any) {
      setServerOnline(false);
      Alert.alert('Lỗi tải dữ liệu', error?.message || 'Không thể kết nối Backend.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleUpgradePremium = async () => {
    setLoadingAction('premium');
    try {
      const res = await checkoutPremium(currentUser.id, currentUser, selectedGateway, 99000);
      setServerOnline(true);
      onUserUpdated({ ...currentUser, isPremium: true });
      Alert.alert(
        'Nâng cấp thành công',
        res.message || `Đã kích hoạt gói Premium qua ${selectedGateway}!`
      );
    } catch (error: any) {
      setServerOnline(false);
      Alert.alert('Thanh toán thất bại', error?.message || 'Không thể kết nối tới cổng thanh toán.');
    } finally {
      setLoadingAction(null);
    }
  };

  const confirmLogout = () => {
    Alert.alert('Đăng xuất', 'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản này?', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Đăng xuất', style: 'destructive', onPress: onLogout },
    ]);
  };

  const serverStatus = getServerStatusUI(serverOnline);
  const isBusy = loadingAction !== null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.headerTitle}>Tài khoản & Đồng bộ</Text>

        {/* Thẻ thông tin người dùng */}
        <View style={styles.card}>
          <View style={styles.profileRow}>
            <View style={styles.avatar}>
              <Ionicons name="person" size={28} color="#FFFFFF" />
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.userName}>{currentUser.name}</Text>
              <Text style={styles.userEmail}>{currentUser.email}</Text>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.badge,
                    currentUser.isPremium ? styles.badgePremium : styles.badgeFree,
                  ]}
                >
                  <Ionicons
                    name={currentUser.isPremium ? 'star' : 'person-outline'}
                    size={12}
                    color={currentUser.isPremium ? '#B45309' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.badgeText,
                      currentUser.isPremium ? styles.badgeTextPremium : styles.badgeTextFree,
                    ]}
                  >
                    {currentUser.isPremium ? 'Gói Premium' : 'Gói Miễn phí'}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <TouchableOpacity style={styles.statusBox} onPress={() => void handleCheckHealth()}>
            <View style={[styles.statusDot, serverStatus.dotStyle]} />
            <Text style={styles.statusText}>{serverStatus.text}</Text>
          </TouchableOpacity>
        </View>

        {/* Thẻ Đồng bộ đám mây */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Đồng bộ đám mây (Cloud Sync)</Text>
          <Text style={styles.sectionSub}>{lastSyncInfo}</Text>

          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={styles.statLabel}>Số dư trên máy</Text>
              <Text style={styles.statValue}>{formatCurrency(localSummary.availableBalance)}</Text>
            </View>
            <View style={styles.statItem}>
              <Text style={styles.statLabel}>Giao dịch</Text>
              <Text style={styles.statValue}>{localSummary.totalTransactions}</Text>
            </View>
            <View style={styles.statItem}>
              <Text style={styles.statLabel}>Chưa đồng bộ</Text>
              <Text
                style={[
                  styles.statValue,
                  localSummary.unsyncedCount > 0 && styles.unsyncedHighlight,
                ]}
              >
                {localSummary.unsyncedCount}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, isBusy && styles.btnDisabled]}
            onPress={() => void handleSyncToCloud()}
            disabled={isBusy}
          >
            {loadingAction === 'sync' ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="cloud-upload-outline" size={20} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Đồng bộ lên Backend</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryBtn, isBusy && styles.btnDisabled]}
            onPress={() => void handleFetchFromCloud()}
            disabled={isBusy}
          >
            {loadingAction === 'fetch' ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Ionicons name="cloud-download-outline" size={20} color={COLORS.primary} />
                <Text style={styles.secondaryBtnText}>Tải dữ liệu từ Backend</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Thẻ nâng cấp Premium */}
        <PremiumCard
          isPremium={Boolean(currentUser.isPremium)}
          selectedGateway={selectedGateway}
          onSelectGateway={setSelectedGateway}
          onUpgrade={() => void handleUpgradePremium()}
          loadingAction={loadingAction}
        />

        {/* Nút Đăng xuất */}
        <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout}>
          <Ionicons name="log-out-outline" size={20} color="#DC2626" />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F5F6FA' },
  container: { padding: 16, paddingBottom: 32 },
  headerTitle: { fontSize: 22, fontWeight: '700', color: '#1E293B', marginBottom: 16 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  profileRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  profileInfo: { flex: 1 },
  userName: { fontSize: 18, fontWeight: '700', color: '#1E293B' },
  userEmail: { fontSize: 13, color: '#64748B', marginTop: 2, marginBottom: 6 },
  badgeRow: { flexDirection: 'row' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    gap: 4,
  },
  badgeFree: { backgroundColor: '#F1F5F9' },
  badgePremium: { backgroundColor: '#FEF3C7' },
  badgeText: { fontSize: 12, fontWeight: '600' },
  badgeTextFree: { color: '#475569' },
  badgeTextPremium: { color: '#B45309' },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  dotOnline: { backgroundColor: '#16A34A' },
  dotOffline: { backgroundColor: '#DC2626' },
  dotChecking: { backgroundColor: '#F59E0B' },
  statusText: { fontSize: 13, color: '#475569' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B' },
  sectionSub: { fontSize: 13, color: '#64748B', marginTop: 4, marginBottom: 14, lineHeight: 18 },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    justifyContent: 'space-between',
  },
  statItem: { alignItems: 'center', flex: 1 },
  statLabel: { fontSize: 11, color: '#64748B', marginBottom: 4 },
  statValue: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  unsyncedHighlight: { color: '#D97706' },
  primaryBtn: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  secondaryBtn: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  secondaryBtnText: { color: COLORS.primary, fontSize: 15, fontWeight: '600' },
  premiumHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gatewayRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  gatewayChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  gatewayChipActive: { borderColor: '#D97706', backgroundColor: '#FFFBEB' },
  gatewayText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  gatewayTextActive: { color: '#B45309' },
  premiumBtn: {
    flexDirection: 'row',
    backgroundColor: '#D97706',
    paddingVertical: 13,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  premiumActiveBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    padding: 12,
    borderRadius: 10,
  },
  premiumActiveText: { color: '#15803D', fontWeight: '600', fontSize: 14 },
  logoutBtn: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingVertical: 13,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  logoutText: { color: '#DC2626', fontSize: 15, fontWeight: '600' },
  btnDisabled: { opacity: 0.6 },
});