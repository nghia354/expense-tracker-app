import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { COLORS } from '../theme/colors';
import { getRealSyncData } from '../database/db';
import {
  checkBackendHealth,
  checkoutPremium,
  fetchPremiumPackages,
  fetchUserSupportTickets,
  getSyncStatus,
  PremiumPackageItem,
  submitSupportTicket,
  subscribeSyncStatus,
  SupportTicketItem,
  syncTwoWayOnResume,
  SyncUser,
} from '../services/syncService';

interface ProfileScreenProps {
  currentUser: SyncUser;
  onUserUpdated: (user: SyncUser) => void;
  onLogout: () => void;
}

const DEFAULT_PACKAGE: PremiumPackageItem = {
  id: 0,
  name: 'Premium Tháng',
  price: 99000,
  duration_days: 30,
  description: 'Mở khóa đồng bộ tự động không giới hạn, xuất báo cáo chi tiết và sao lưu dữ liệu an toàn.',
  is_active: 1,
};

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
      text: 'Backend cổng 4000: Chưa kết nối (tự thử lại khi có mạng)',
    };
  }
  return {
    dotStyle: styles.dotChecking,
    text: 'Đang kiểm tra kết nối Backend...',
  };
};

const getTicketStatusUI = (status: SupportTicketItem['status']) => {
  if (status === 'RESOLVED') {
    return { label: 'Đã xử lý', boxStyle: styles.ticketResolved, textStyle: styles.ticketResolvedText };
  }
  if (status === 'IN_PROGRESS') {
    return { label: 'Đang xử lý', boxStyle: styles.ticketProgress, textStyle: styles.ticketProgressText };
  }
  return { label: 'Mới tiếp nhận', boxStyle: styles.ticketOpen, textStyle: styles.ticketOpenText };
};

interface PremiumCardProps {
  isPremium: boolean;
  packages: PremiumPackageItem[];
  selectedPackageId: number;
  onSelectPackage: (id: number) => void;
  selectedGateway: 'VNPAY' | 'MOMO';
  onSelectGateway: (gw: 'VNPAY' | 'MOMO') => void;
  onUpgrade: () => void;
  loadingAction: string | null;
}

function PremiumCard({
  isPremium,
  packages,
  selectedPackageId,
  onSelectPackage,
  selectedGateway,
  onSelectGateway,
  onUpgrade,
  loadingAction,
}: Readonly<PremiumCardProps>) {
  const list = packages.length > 0 ? packages : [DEFAULT_PACKAGE];
  const activePkg = list.find((p) => p.id === selectedPackageId) || list[0];

  return (
    <View style={styles.card}>
      <View style={styles.premiumHeader}>
        <Ionicons name="diamond-outline" size={22} color="#D97706" />
        <Text style={styles.sectionTitle}>Nâng cấp gói Premium</Text>
      </View>
      <Text style={styles.sectionSub}>
        {activePkg.description ||
          'Mở khóa đồng bộ tự động không giới hạn, xuất báo cáo chi tiết và sao lưu dữ liệu an toàn.'}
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
          <View style={styles.packageList}>
            {list.map((pkg) => {
              const selected = pkg.id === activePkg.id;
              return (
                <TouchableOpacity
                  key={pkg.id}
                  style={[styles.packageChip, selected && styles.packageChipActive]}
                  onPress={() => onSelectPackage(pkg.id)}
                >
                  <View style={styles.packageTopRow}>
                    <Text style={[styles.packageName, selected && styles.packageNameActive]}>
                      {pkg.name}
                    </Text>
                    <Text style={[styles.packagePrice, selected && styles.packagePriceActive]}>
                      {formatCurrency(pkg.price)}
                    </Text>
                  </View>
                  <Text style={styles.packageDuration}>Thời hạn {pkg.duration_days} ngày</Text>
                </TouchableOpacity>
              );
            })}
          </View>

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
                  Thanh toán {formatCurrency(activePkg.price)} ({selectedGateway})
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
  const [syncStatus, setSyncStatus] = useState(() => getSyncStatus());
  const [selectedGateway, setSelectedGateway] = useState<'VNPAY' | 'MOMO'>('VNPAY');

  const [packages, setPackages] = useState<PremiumPackageItem[]>([DEFAULT_PACKAGE]);
  const [selectedPackageId, setSelectedPackageId] = useState<number>(DEFAULT_PACKAGE.id);

  // State hỗ trợ sự cố (UC_16)
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [supportModalVisible, setSupportModalVisible] = useState(false);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportError, setSupportError] = useState('');

  const [localSummary, setLocalSummary] = useState({
    availableBalance: 0,
    totalTransactions: 0,
    unsyncedCount: 0,
  });

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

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

  const syncUserIfChanged = useCallback(
    (syncedUser: SyncUser) => {
      const cur = currentUserRef.current;
      const nextName = syncedUser.name || cur.name;
      const nextPremium = Boolean(syncedUser.isPremium);
      if (nextName !== cur.name || nextPremium !== Boolean(cur.isPremium)) {
        onUserUpdated({
          ...cur,
          name: nextName,
          isPremium: nextPremium,
        });
      }
    },
    [onUserUpdated]
  );

  const loadRemoteExtras = useCallback(async () => {
    try {
      const [remotePkgs, remoteTickets] = await Promise.all([
        fetchPremiumPackages().catch(() => []),
        fetchUserSupportTickets(currentUserRef.current.id).catch(() => []),
      ]);

      if (remotePkgs.length > 0) {
        setPackages(remotePkgs);
        setSelectedPackageId((prev) =>
          remotePkgs.some((p) => p.id === prev) ? prev : remotePkgs[0].id
        );
      }
      setTickets(remoteTickets);
    } catch {
      // Giữ nguyên dữ liệu hiện có nếu mất kết nối
    }
  }, []);

  const handleCheckAndAutoSync = useCallback(async () => {
    try {
      await checkBackendHealth();
      setServerOnline(true);
      await syncTwoWayOnResume(syncUserIfChanged);
      await loadRemoteExtras();
      refreshLocalSummary();
    } catch {
      setServerOnline(false);
    }
  }, [loadRemoteExtras, refreshLocalSummary, syncUserIfChanged]);

  // Lắng nghe tiến trình đồng bộ ngầm để tự cập nhật giao diện
  useEffect(() => {
    return subscribeSyncStatus(() => {
      setSyncStatus(getSyncStatus());
      refreshLocalSummary();
    });
  }, [refreshLocalSummary]);

  useFocusEffect(
    useCallback(() => {
      refreshLocalSummary();
      void handleCheckAndAutoSync();
    }, [refreshLocalSummary, handleCheckAndAutoSync])
  );

  const handleUpgradePremium = async () => {
    const activePkg = packages.find((p) => p.id === selectedPackageId) || packages[0] || DEFAULT_PACKAGE;
    setLoadingAction('premium');
    try {
      const res = await checkoutPremium(
        currentUser.id,
        currentUser,
        selectedGateway,
        activePkg.price
      );
      setServerOnline(true);
      onUserUpdated({ ...currentUser, isPremium: true });
      Alert.alert(
        'Nâng cấp thành công',
        res.message || `Đã kích hoạt ${activePkg.name} qua ${selectedGateway}!`
      );
    } catch (error: any) {
      setServerOnline(false);
      Alert.alert('Thanh toán thất bại', error?.message || 'Không thể kết nối tới cổng thanh toán.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleSendSupport = async () => {
    const trimmedSubject = supportSubject.trim();
    const trimmedMessage = supportMessage.trim();
    setSupportError('');

    if (!trimmedSubject) {
      setSupportError('Vui lòng nhập tiêu đề sự cố.');
      return;
    }
    if (!trimmedMessage) {
      setSupportError('Vui lòng mô tả chi tiết vấn đề bạn gặp phải.');
      return;
    }

    setLoadingAction('support');
    try {
      await submitSupportTicket(currentUser, trimmedSubject, trimmedMessage);
      setSupportSubject('');
      setSupportMessage('');
      setSupportModalVisible(false);
      setServerOnline(true);
      await loadRemoteExtras();
      Alert.alert(
        'Đã gửi hỗ trợ',
        'Yêu cầu của bạn đã được chuyển đến Quản trị viên. Phản hồi sẽ hiển thị ngay tại mục Hỗ trợ sự cố.'
      );
    } catch (error: any) {
      setSupportError(error?.message || 'Không thể gửi yêu cầu tới Backend (cổng 4000).');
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
let lastSyncText = 'Hệ thống sẽ tự động đồng bộ khi có thay đổi dữ liệu';
if (syncStatus.isSyncing) {
  lastSyncText = 'Đang tự động đồng bộ dữ liệu...';
} else if (syncStatus.lastSyncedAt) {
  lastSyncText = `Tự động đồng bộ gần nhất lúc ${syncStatus.lastSyncedAt}`;
}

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

          <TouchableOpacity
            style={styles.statusBox}
            onPress={() => void handleCheckAndAutoSync()}
          >
            <View style={[styles.statusDot, serverStatus.dotStyle]} />
            <Text style={styles.statusText}>{serverStatus.text}</Text>
          </TouchableOpacity>
        </View>

        {/* Thẻ Đồng bộ đám mây tự động */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Đồng bộ đám mây (Cloud Sync)</Text>
          <Text style={styles.sectionSub}>{lastSyncText}</Text>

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

          <View style={styles.autoSyncBox}>
            {syncStatus.isSyncing ? (
              <ActivityIndicator size="small" color="#16A34A" />
            ) : (
              <Ionicons name="cloud-done-outline" size={20} color="#16A34A" />
            )}
            <Text style={styles.autoSyncText}>
              {syncStatus.isSyncing
                ? 'Đang đồng bộ 2 chiều với máy chủ...'
                : 'Tự động đồng bộ 2 chiều đang hoạt động'}
            </Text>
          </View>
        </View>

        {/* Thẻ nâng cấp Premium (đồng bộ động từ UC_14) */}
        <PremiumCard
          isPremium={Boolean(currentUser.isPremium)}
          packages={packages}
          selectedPackageId={selectedPackageId}
          onSelectPackage={setSelectedPackageId}
          selectedGateway={selectedGateway}
          onSelectGateway={setSelectedGateway}
          onUpgrade={() => void handleUpgradePremium()}
          loadingAction={loadingAction}
        />

        {/* Thẻ Hỗ trợ sự cố & Phản hồi từ Admin (UC_16) */}
        <View style={styles.card}>
          <View style={styles.supportHeaderRow}>
            <View style={styles.premiumHeader}>
              <Ionicons name="headset-outline" size={21} color={COLORS.primary} />
              <Text style={styles.sectionTitle}>Hỗ trợ sự cố</Text>
            </View>
            <TouchableOpacity
              style={styles.supportAddBtn}
              onPress={() => {
                setSupportError('');
                setSupportModalVisible(true);
              }}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.supportAddText}>Gửi yêu cầu</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.sectionSub}>
            Gặp lỗi đồng bộ, thanh toán hoặc dữ liệu? Gửi báo cáo để Quản trị viên hỗ trợ trực tiếp.
          </Text>

          {tickets.length === 0 ? (
            <View style={styles.emptyTicketBox}>
              <Text style={styles.emptyTicketText}>Chưa có yêu cầu hỗ trợ nào được gửi.</Text>
            </View>
          ) : (
            <View style={styles.ticketList}>
              {tickets.slice(0, 5).map((ticket) => {
                const st = getTicketStatusUI(ticket.status);
                return (
                  <View key={ticket.id} style={styles.ticketItem}>
                    <View style={styles.ticketTopRow}>
                      <Text style={styles.ticketSubject} numberOfLines={1}>
                        {ticket.subject}
                      </Text>
                      <View style={[styles.ticketBadge, st.boxStyle]}>
                        <Text style={[styles.ticketBadgeText, st.textStyle]}>{st.label}</Text>
                      </View>
                    </View>
                    <Text style={styles.ticketMessage}>{ticket.message}</Text>
                    <Text style={styles.ticketDate}>Gửi lúc {ticket.created_at}</Text>

                    {Boolean(ticket.admin_reply) && (
                      <View style={styles.adminReplyBox}>
                        <Text style={styles.adminReplyLabel}>Phản hồi từ Quản trị viên:</Text>
                        <Text style={styles.adminReplyText}>{ticket.admin_reply}</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Nút Đăng xuất */}
        <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout}>
          <Ionicons name="log-out-outline" size={20} color="#DC2626" />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Modal gửi yêu cầu hỗ trợ sự cố (UC_16) */}
      <Modal
        visible={supportModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSupportModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Gửi yêu cầu hỗ trợ</Text>
              <TouchableOpacity onPress={() => setSupportModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Tiêu đề sự cố</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="VD: Lỗi thanh toán Premium, không đồng bộ..."
              placeholderTextColor="#94A3B8"
              value={supportSubject}
              onChangeText={(text) => {
                setSupportSubject(text);
                if (supportError) setSupportError('');
              }}
            />

            <Text style={styles.inputLabel}>Mô tả chi tiết</Text>
            <TextInput
              style={[styles.modalInput, styles.modalTextArea]}
              placeholder="Mô tả rõ tình huống để Admin kiểm tra và hỗ trợ nhanh hơn..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              value={supportMessage}
              onChangeText={(text) => {
                setSupportMessage(text);
                if (supportError) setSupportError('');
              }}
            />

            {supportError !== '' && (
              <Text style={styles.modalErrorText}>{supportError}</Text>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setSupportModalVisible(false)}
                disabled={loadingAction === 'support'}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, loadingAction === 'support' && styles.btnDisabled]}
                onPress={() => void handleSendSupport()}
                disabled={loadingAction === 'support'}
              >
                {loadingAction === 'support' ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.modalSubmitText}>Gửi hỗ trợ</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
    marginBottom: 12,
    justifyContent: 'space-between',
  },
  statItem: { alignItems: 'center', flex: 1 },
  statLabel: { fontSize: 11, color: '#64748B', marginBottom: 4 },
  statValue: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  unsyncedHighlight: { color: '#D97706' },
  autoSyncBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    padding: 12,
    borderRadius: 10,
  },
  autoSyncText: { color: '#15803D', fontWeight: '600', fontSize: 13 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  premiumHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  packageList: { gap: 8, marginBottom: 12 },
  packageChip: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#F8FAFC',
  },
  packageChipActive: {
    borderColor: '#D97706',
    backgroundColor: '#FFFBEB',
  },
  packageTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  packageName: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  packageNameActive: { color: '#B45309' },
  packagePrice: { fontSize: 14, fontWeight: '700', color: '#334155' },
  packagePriceActive: { color: '#D97706' },
  packageDuration: { fontSize: 12, color: '#64748B', marginTop: 3 },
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
  supportHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  supportAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  supportAddText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  emptyTicketBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
  emptyTicketText: { fontSize: 13, color: '#64748B' },
  ticketList: { gap: 10 },
  ticketItem: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  ticketTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  ticketSubject: { flex: 1, fontSize: 14, fontWeight: '700', color: '#1E293B' },
  ticketBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  ticketBadgeText: { fontSize: 11, fontWeight: '700' },
  ticketOpen: { backgroundColor: '#FEF3C7' },
  ticketOpenText: { color: '#B45309' },
  ticketProgress: { backgroundColor: '#DBEAFE' },
  ticketProgressText: { color: '#1D4ED8' },
  ticketResolved: { backgroundColor: '#DCFCE7' },
  ticketResolvedText: { color: '#15803D' },
  ticketMessage: { fontSize: 13, color: '#475569', lineHeight: 18 },
  ticketDate: { fontSize: 11, color: '#94A3B8', marginTop: 6 },
  adminReplyBox: {
    marginTop: 8,
    backgroundColor: '#ECFDF5',
    borderLeftWidth: 3,
    borderLeftColor: '#10B981',
    borderRadius: 8,
    padding: 8,
  },
  adminReplyLabel: { fontSize: 11, fontWeight: '700', color: '#047857', marginBottom: 2 },
  adminReplyText: { fontSize: 13, color: '#065F46', lineHeight: 18 },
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#1E293B' },
  inputLabel: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1E293B',
    backgroundColor: '#F8FAFC',
    marginBottom: 12,
  },
  modalTextArea: {
    minHeight: 96,
  },
  modalErrorText: {
    color: '#DC2626',
    fontSize: 13,
    marginBottom: 10,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  modalCancelText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  modalSubmitBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    minWidth: 110,
    alignItems: 'center',
  },
  modalSubmitText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});