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
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { COLORS } from '../theme/colors';
import { getRealSyncData } from '../database/db';
import {
  cancelVietQrOrder,
  checkBackendHealth,
  checkVietQrOrderStatus,
  confirmVietQrTransfer,
  createVietQrOrder,
  fetchLatestVietQrOrder,
  fetchPremiumPackages,
  fetchUserSupportTickets,
  getSyncStatus,
  PremiumPackageItem,
  submitSupportTicket,
  subscribeSyncStatus,
  SupportTicketItem,
  syncTwoWayOnResume,
  SyncUser,
  VietQrOrderResponse,
} from '../services/syncService';

interface ProfileScreenProps {
  currentUser: SyncUser;
  onUserUpdated: (user: SyncUser) => void;
  onLogout: () => void;
}

type PaymentStep = 'QR' | 'WAITING_APPROVAL' | 'SUCCESS' | 'REJECTED' | 'EXPIRED';

interface PaymentReceipt {
  transactionId: string;
  paidAt: string;
  adminNote: string;
}

const DEFAULT_PACKAGE: PremiumPackageItem = {
  id: 0,
  name: 'Premium Tháng',
  price: 99000,
  duration_days: 30,
  description:
    'Mở khóa đồng bộ tự động không giới hạn, xuất báo cáo chi tiết và sao lưu dữ liệu an toàn.',
  is_active: 1,
};

const formatCurrency = (value: number) =>
  `${Math.round(value).toLocaleString('vi-VN')} đ`;

const formatCountdown = (totalSeconds: number) => {
  const safe = Math.max(0, totalSeconds);
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
};

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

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
    return {
      label: 'Đã xử lý',
      boxStyle: styles.ticketResolved,
      textStyle: styles.ticketResolvedText,
    };
  }
  if (status === 'IN_PROGRESS') {
    return {
      label: 'Đang xử lý',
      boxStyle: styles.ticketProgress,
      textStyle: styles.ticketProgressText,
    };
  }
  return {
    label: 'Mới tiếp nhận',
    boxStyle: styles.ticketOpen,
    textStyle: styles.ticketOpenText,
  };
};

interface PremiumCardProps {
  isPremium: boolean;
  packages: PremiumPackageItem[];
  selectedPackageId: number;
  activeOrder: VietQrOrderResponse | null;
  onSelectPackage: (id: number) => void;
  onCreateOrder: () => void;
  onResumeOrder: () => void;
  isCreating: boolean;
  disabled: boolean;
}

function PremiumCard({
  isPremium,
  packages,
  selectedPackageId,
  activeOrder,
  onSelectPackage,
  onCreateOrder,
  onResumeOrder,
  isCreating,
  disabled,
}: Readonly<PremiumCardProps>) {
  const list = packages.length > 0 ? packages : [DEFAULT_PACKAGE];
  const activePkg = list.find((p) => p.id === selectedPackageId) || list[0];
  const hasWaitingOrder = activeOrder?.status === 'WAITING_APPROVAL';
  const hasPendingOrder = activeOrder?.status === 'PENDING';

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
          {(hasWaitingOrder || hasPendingOrder) && activeOrder && (
            <View style={styles.pendingOrderBanner}>
              <Text style={styles.pendingOrderTitle}>
                {hasWaitingOrder
                  ? `Đơn #${activeOrder.orderCode} đang chờ Admin duyệt`
                  : `Đơn #${activeOrder.orderCode} chưa xác nhận chuyển khoản`}
              </Text>
              <Text style={styles.pendingOrderSub}>
                {activeOrder.packageName} • {formatCurrency(activeOrder.amount)} • CK:{' '}
                {activeOrder.description}
              </Text>
              <TouchableOpacity style={styles.pendingOrderBtn} onPress={onResumeOrder}>
                <Text style={styles.pendingOrderBtnText}>
                  {hasWaitingOrder ? 'Xem trạng thái duyệt' : 'Mở lại mã VietQR'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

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

          <View style={styles.vietqrBadgeBox}>
            <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.primary} />
            <Text style={styles.vietqrBadgeText}>
              Quét mã VietQR động để chuyển khoản trực tiếp. Bấm xác nhận sau khi chuyển để Admin duyệt nâng cấp Premium.
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.premiumBtn, disabled && styles.btnDisabled]}
            onPress={hasWaitingOrder ? onResumeOrder : onCreateOrder}
            disabled={disabled}
          >
            {isCreating ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="qr-code-outline" size={20} color="#FFFFFF" />
            )}
            <Text style={styles.primaryBtnText}>
              {hasWaitingOrder
                ? 'Xem đơn đang chờ duyệt'
                : isCreating
                  ? 'Đang tạo mã VietQR...'
                  : `Tạo mã VietQR • ${formatCurrency(activePkg.price)}`}
            </Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

interface VietQrImageStepProps {
  order: VietQrOrderResponse;
  secondsLeft: number;
  qrLoadFailed: boolean;
  isSubmitting: boolean;
  errorText: string;
  onQrLoadError: () => void;
  onConfirmTransfer: () => void;
  onCancel: () => void;
}

function VietQrImageStep({
  order,
  secondsLeft,
  qrLoadFailed,
  isSubmitting,
  errorText,
  onQrLoadError,
  onConfirmTransfer,
  onCancel,
}: Readonly<VietQrImageStepProps>) {
  return (
    <>
      <View style={styles.timerRow}>
        <Ionicons name="time-outline" size={16} color="#0F766E" />
        <Text style={styles.timerText}>Hết hạn sau {formatCountdown(secondsLeft)}</Text>
      </View>

      {order.qrImageUrl && !qrLoadFailed ? (
        <View style={styles.qrFrame}>
          <Image
            source={{ uri: order.qrImageUrl }}
            style={styles.qrImage}
            resizeMode="contain"
            onError={onQrLoadError}
          />
        </View>
      ) : (
        <View style={styles.qrFallbackBox}>
          <Ionicons name="card-outline" size={26} color={COLORS.primary} />
          <Text style={styles.qrFallbackText}>
            Không tải được ảnh VietQR. Bạn vẫn có thể chuyển khoản theo đúng thông tin ngân hàng bên dưới.
          </Text>
        </View>
      )}

      <Text style={styles.paymentAmount}>{formatCurrency(order.amount)}</Text>
      <Text style={styles.paymentPkgDesc}>
        {order.packageName} ({order.durationDays} ngày)
      </Text>

      <View style={styles.orderDetailBox}>
        <View style={styles.orderDetailRow}>
          <Text style={styles.orderKey}>Ngân hàng</Text>
          <Text style={styles.orderVal} selectable>
            {order.bankId}
          </Text>
        </View>
        <View style={styles.orderDetailRow}>
          <Text style={styles.orderKey}>Chủ tài khoản</Text>
          <Text style={styles.orderVal} selectable>
            {order.accountName}
          </Text>
        </View>
        <View style={styles.orderDetailRow}>
          <Text style={styles.orderKey}>Số tài khoản</Text>
          <Text style={styles.orderVal} selectable>
            {order.accountNumber}
          </Text>
        </View>
        <View style={styles.orderDetailRow}>
          <Text style={styles.orderKey}>Nội dung CK</Text>
          <Text style={styles.orderValHighlight} selectable>
            {order.description}
          </Text>
        </View>
      </View>

      {errorText !== '' && <Text style={styles.modalErrorText}>{errorText}</Text>}

      <TouchableOpacity
        style={[styles.verifyBtn, isSubmitting && styles.btnDisabled]}
        onPress={onConfirmTransfer}
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Ionicons name="checkmark-done-outline" size={19} color="#FFFFFF" />
        )}
        <Text style={styles.verifyBtnText}>
          {isSubmitting ? 'Đang gửi xác nhận...' : 'Tôi đã chuyển khoản (Gửi Admin duyệt)'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.cancelPaymentBtn} onPress={onCancel}>
        <Text style={styles.cancelPaymentText}>Hủy giao dịch</Text>
      </TouchableOpacity>
    </>
  );
}

interface VietQrModalProps {
  visible: boolean;
  order: VietQrOrderResponse | null;
  step: PaymentStep;
  secondsLeft: number;
  isSubmitting: boolean;
  isChecking: boolean;
  errorText: string;
  receipt: PaymentReceipt;
  onConfirmTransfer: () => void;
  onManualCheck: () => void;
  onCancel: () => void;
  onClose: () => void;
  onRetry: () => void;
  onFinish: () => void;
}

function VietQrModal({
  visible,
  order,
  step,
  secondsLeft,
  isSubmitting,
  isChecking,
  errorText,
  receipt,
  onConfirmTransfer,
  onManualCheck,
  onCancel,
  onClose,
  onRetry,
  onFinish,
}: Readonly<VietQrModalProps>) {
  const [qrLoadFailed, setQrLoadFailed] = useState(false);

  useEffect(() => {
    setQrLoadFailed(false);
  }, [order?.qrImageUrl]);

  if (!visible || !order) return null;

  const handleHeaderClose = () => {
    if (step === 'SUCCESS') onFinish();
    else onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleHeaderClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.paymentCard}>
          <View style={styles.paymentBanner}>
            <View>
              <Text style={styles.paymentGatewayTitle}>Thanh toán VietQR Ngân Hàng</Text>
              <Text style={styles.paymentOrderCode}>Mã đơn: {order.orderCode}</Text>
            </View>
            <TouchableOpacity onPress={handleHeaderClose}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.paymentBody}>
            {step === 'QR' && (
              <VietQrImageStep
                order={order}
                secondsLeft={secondsLeft}
                qrLoadFailed={qrLoadFailed}
                isSubmitting={isSubmitting}
                errorText={errorText}
                onQrLoadError={() => setQrLoadFailed(true)}
                onConfirmTransfer={onConfirmTransfer}
                onCancel={onCancel}
              />
            )}

            {step === 'WAITING_APPROVAL' && (
              <View style={styles.centerStateBox}>
                <View style={styles.waitingCircle}>
                  <Ionicons name="hourglass-outline" size={30} color="#B45309" />
                </View>
                <Text style={styles.stateTitle}>Đang chờ Admin duyệt</Text>
                <Text style={styles.stateSub}>
                  Hệ thống đã ghi nhận xác nhận chuyển khoản của bạn. Sau khi Admin kiểm tra biến động số dư và bấm duyệt, tài khoản sẽ tự động lên Premium.
                </Text>

                <View style={styles.orderDetailBox}>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Gói đăng ký</Text>
                    <Text style={styles.orderVal}>{order.packageName}</Text>
                  </View>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Số tiền</Text>
                    <Text style={styles.orderValHighlight}>{formatCurrency(order.amount)}</Text>
                  </View>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Nội dung CK</Text>
                    <Text style={styles.orderVal} selectable>
                      {order.description}
                    </Text>
                  </View>
                </View>

                <View style={styles.pollingHintRow}>
                  <ActivityIndicator size="small" color={COLORS.primary} />
                  <Text style={styles.pollingHintText}>
                    Tự động kiểm tra kết quả duyệt mỗi 3 giây...
                  </Text>
                </View>

                {errorText !== '' && <Text style={styles.modalErrorText}>{errorText}</Text>}

                <TouchableOpacity
                  style={[styles.verifyBtn, isChecking && styles.btnDisabled]}
                  onPress={onManualCheck}
                  disabled={isChecking}
                >
                  <Ionicons name="refresh-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.verifyBtnText}>
                    {isChecking ? 'Đang kiểm tra...' : 'Kiểm tra trạng thái ngay'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.secondaryCloseBtn} onPress={onClose}>
                  <Text style={styles.secondaryCloseText}>Đóng (theo dõi ở màn Cá nhân)</Text>
                </TouchableOpacity>
              </View>
            )}

            {step === 'SUCCESS' && (
              <View style={styles.centerStateBox}>
                <View style={styles.successCircle}>
                  <Ionicons name="checkmark" size={34} color="#16A34A" />
                </View>
                <Text style={styles.stateTitle}>Đã duyệt thanh toán!</Text>
                <Text style={styles.stateSub}>
                  Admin đã xác nhận giao dịch. Tài khoản của bạn đã được nâng cấp lên gói {order.packageName}.
                </Text>

                <View style={styles.receiptBox}>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Mã giao dịch</Text>
                    <Text style={styles.orderVal} selectable>
                      {receipt.transactionId}
                    </Text>
                  </View>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Cổng thanh toán</Text>
                    <Text style={styles.orderVal}>VietQR</Text>
                  </View>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Số tiền</Text>
                    <Text style={styles.orderValHighlight}>{formatCurrency(order.amount)}</Text>
                  </View>
                  <View style={styles.orderDetailRow}>
                    <Text style={styles.orderKey}>Thời gian duyệt</Text>
                    <Text style={styles.orderVal}>{receipt.paidAt}</Text>
                  </View>
                </View>

                <TouchableOpacity style={styles.finishBtn} onPress={onFinish}>
                  <Text style={styles.verifyBtnText}>Hoàn tất</Text>
                </TouchableOpacity>
              </View>
            )}

            {(step === 'REJECTED' || step === 'EXPIRED') && (
              <View style={styles.centerStateBox}>
                <View style={styles.expiredCircle}>
                  <Ionicons name="alert-outline" size={32} color="#DC2626" />
                </View>
                <Text style={styles.stateTitle}>
                  {step === 'REJECTED' ? 'Đơn hàng bị từ chối' : 'Mã QR đã hết hạn'}
                </Text>
                <Text style={styles.stateSub}>
                  {step === 'REJECTED'
                    ? receipt.adminNote ||
                      'Admin chưa tìm thấy khoản chuyển tiền khớp mã đơn. Vui lòng kiểm tra lại hoặc gửi hỗ trợ.'
                    : `Phiên quét mã cho đơn ${order.orderCode} đã hết hạn. Bạn có thể tạo mã VietQR mới.`}
                </Text>
                <TouchableOpacity style={styles.verifyBtn} onPress={onRetry}>
                  <Text style={styles.verifyBtnText}>Tạo mã VietQR mới</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.cancelPaymentBtn} onPress={onClose}>
                  <Text style={styles.cancelPaymentText}>Đóng</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

interface SupportCardProps {
  tickets: SupportTicketItem[];
  onOpenModal: () => void;
}

function SupportCard({ tickets, onOpenModal }: Readonly<SupportCardProps>) {
  return (
    <View style={styles.card}>
      <View style={styles.supportHeaderRow}>
        <View style={styles.premiumHeader}>
          <Ionicons name="headset-outline" size={21} color={COLORS.primary} />
          <Text style={styles.sectionTitle}>Hỗ trợ sự cố</Text>
        </View>
        <TouchableOpacity style={styles.supportAddBtn} onPress={onOpenModal}>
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

  const [packages, setPackages] = useState<PremiumPackageItem[]>([DEFAULT_PACKAGE]);
  const [selectedPackageId, setSelectedPackageId] = useState<number>(DEFAULT_PACKAGE.id);

  // Phiên thanh toán VietQR + Admin duyệt
  const [activeOrder, setActiveOrder] = useState<VietQrOrderResponse | null>(null);
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [paymentStep, setPaymentStep] = useState<PaymentStep>('QR');
  const [secondsLeft, setSecondsLeft] = useState(900);
  const [isConfirmingTransfer, setIsConfirmingTransfer] = useState(false);
  const [isCheckingOrder, setIsCheckingOrder] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [receipt, setReceipt] = useState<PaymentReceipt>({
    transactionId: '',
    paidAt: '',
    adminNote: '',
  });
  const isPollingRef = useRef(false);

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
      const userId = currentUserRef.current.id;
      const [remotePkgs, remoteTickets, latestOrder] = await Promise.all([
        fetchPremiumPackages().catch(() => []),
        fetchUserSupportTickets(userId).catch(() => []),
        currentUserRef.current.isPremium
          ? Promise.resolve(null)
          : fetchLatestVietQrOrder(userId).catch(() => null),
      ]);

      if (remotePkgs.length > 0) {
        setPackages(remotePkgs);
        setSelectedPackageId((prev) =>
          remotePkgs.some((p) => p.id === prev) ? prev : remotePkgs[0].id
        );
      }
      setTickets(remoteTickets);

      if (latestOrder && !currentUserRef.current.isPremium) {
        setActiveOrder((prev) => {
          if (prev?.orderCode === latestOrder.orderCode && prev.status === latestOrder.status) {
            return prev;
          }
          setPaymentStep(
            latestOrder.status === 'WAITING_APPROVAL' ? 'WAITING_APPROVAL' : 'QR'
          );
          setSecondsLeft(latestOrder.expiresInSeconds || 900);
          return latestOrder;
        });
      }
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

  const checkOrderStatus = useCallback(
    async (orderCode: number, isManual: boolean) => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;
      if (isManual) {
        setIsCheckingOrder(true);
        setPaymentError('');
      }

      try {
        const res = await checkVietQrOrderStatus(orderCode, currentUserRef.current.id);
        setServerOnline(true);

        if (res.status === 'PAID') {
          setReceipt({
            transactionId: res.transactionId || `VQR_${orderCode}`,
            paidAt: res.paidAt || new Date().toLocaleString('vi-VN'),
            adminNote: res.adminNote || '',
          });
          setActiveOrder((prev) => (prev ? { ...prev, status: 'PAID' } : prev));
          setPaymentStep('SUCCESS');
          onUserUpdated({ ...currentUserRef.current, isPremium: true });
          return;
        }

        if (res.status === 'REJECTED') {
          setReceipt({
            transactionId: '',
            paidAt: '',
            adminNote: res.adminNote || '',
          });
          setActiveOrder((prev) => (prev ? { ...prev, status: 'REJECTED' } : prev));
          setPaymentStep('REJECTED');
          return;
        }

        if (res.status === 'CANCELLED' || res.status === 'EXPIRED') {
          setActiveOrder((prev) => (prev ? { ...prev, status: res.status } : prev));
          setPaymentStep('EXPIRED');
          return;
        }

        if (isManual) {
          setPaymentError('Admin chưa duyệt đơn hàng này. Vui lòng thử lại sau ít phút.');
        }
      } catch (error) {
        if (isManual) {
          setPaymentError(getErrorMessage(error, 'Không kiểm tra được trạng thái đơn hàng.'));
        }
      } finally {
        isPollingRef.current = false;
        if (isManual) setIsCheckingOrder(false);
      }
    },
    [onUserUpdated]
  );

  const activeOrderCode = activeOrder?.orderCode ?? null;
  const activeOrderStatus = activeOrder?.status ?? null;

  // Đếm ngược thời hạn hiển thị QR
  useEffect(() => {
    if (!paymentModalVisible || !activeOrderCode || paymentStep !== 'QR') return;

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setPaymentStep('EXPIRED');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [paymentModalVisible, activeOrderCode, paymentStep]);

  // Tự động kiểm tra kết quả duyệt từ Admin mỗi 3 giây khi đơn đang WAITING_APPROVAL
  useEffect(() => {
    if (!activeOrderCode || activeOrderStatus !== 'WAITING_APPROVAL') return;

    const poller = setInterval(() => {
      void checkOrderStatus(activeOrderCode, false);
    }, 3000);

    return () => clearInterval(poller);
  }, [activeOrderCode, activeOrderStatus, checkOrderStatus]);

  const handleCreateOrder = async () => {
    const activePkg =
      packages.find((p) => p.id === selectedPackageId) || packages[0] || DEFAULT_PACKAGE;
    if (!activePkg.id) {
      Alert.alert(
        'Chưa tải được gói Premium',
        'Vui lòng kiểm tra kết nối Backend cổng 4000 rồi thử lại.'
      );
      return;
    }

    setLoadingAction('vietqr');
    setPaymentError('');
    try {
      const created = await createVietQrOrder(currentUser.id, activePkg.id);
      setServerOnline(true);
      setActiveOrder(created);
      setSecondsLeft(created.expiresInSeconds || 900);
      setReceipt({ transactionId: '', paidAt: '', adminNote: '' });
      setPaymentStep(
        created.status === 'WAITING_APPROVAL' ? 'WAITING_APPROVAL' : 'QR'
      );
      setPaymentModalVisible(true);
    } catch (error) {
      Alert.alert(
        'Không tạo được mã VietQR',
        getErrorMessage(error, 'Vui lòng kiểm tra cấu hình backend/.env và kết nối mạng.')
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleConfirmTransfer = async () => {
    if (!activeOrder) return;
    setIsConfirmingTransfer(true);
    setPaymentError('');
    try {
      const updated = await confirmVietQrTransfer(activeOrder.orderCode, currentUser.id);
      setActiveOrder(updated);
      setPaymentStep('WAITING_APPROVAL');
    } catch (error) {
      setPaymentError(
        getErrorMessage(error, 'Không gửi được xác nhận chuyển khoản tới Backend.')
      );
    } finally {
      setIsConfirmingTransfer(false);
    }
  };

  const handleResumeOrder = () => {
    if (!activeOrder) return;
    setPaymentError('');
    setPaymentStep(
      activeOrder.status === 'WAITING_APPROVAL' ? 'WAITING_APPROVAL' : 'QR'
    );
    setPaymentModalVisible(true);
  };

  const handleCancelOrder = () => {
    if (activeOrderCode && activeOrderStatus === 'PENDING') {
      void cancelVietQrOrder(activeOrderCode, currentUser.id);
    }
    setPaymentModalVisible(false);
    setActiveOrder(null);
    setPaymentStep('QR');
    setPaymentError('');
  };

  const handleCloseModal = () => {
    setPaymentModalVisible(false);
    setPaymentError('');
    if (paymentStep === 'SUCCESS' || paymentStep === 'REJECTED' || paymentStep === 'EXPIRED') {
      setActiveOrder(null);
      setPaymentStep('QR');
    }
  };

  const handleFinishPayment = () => {
    setPaymentModalVisible(false);
    setActiveOrder(null);
    setPaymentStep('QR');
    setPaymentError('');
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
    } catch (error) {
      setSupportError(getErrorMessage(error, 'Không thể gửi yêu cầu tới Backend (cổng 4000).'));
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

        {/* Thẻ nâng cấp Premium qua VietQR */}
        <PremiumCard
          isPremium={Boolean(currentUser.isPremium)}
          packages={packages}
          selectedPackageId={selectedPackageId}
          activeOrder={activeOrder}
          onSelectPackage={setSelectedPackageId}
          onCreateOrder={() => void handleCreateOrder()}
          onResumeOrder={handleResumeOrder}
          isCreating={loadingAction === 'vietqr'}
          disabled={loadingAction !== null}
        />

        {/* Thẻ Hỗ trợ sự cố & Phản hồi từ Admin (UC_16) */}
        <SupportCard
          tickets={tickets}
          onOpenModal={() => {
            setSupportError('');
            setSupportModalVisible(true);
          }}
        />

        {/* Nút Đăng xuất */}
        <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout}>
          <Ionicons name="log-out-outline" size={20} color="#DC2626" />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Modal Thanh toán VietQR động + chờ Admin duyệt */}
      <VietQrModal
        visible={paymentModalVisible}
        order={activeOrder}
        step={paymentStep}
        secondsLeft={secondsLeft}
        isSubmitting={isConfirmingTransfer}
        isChecking={isCheckingOrder}
        errorText={paymentError}
        receipt={receipt}
        onConfirmTransfer={() => void handleConfirmTransfer()}
        onManualCheck={() => {
          if (activeOrderCode) void checkOrderStatus(activeOrderCode, true);
        }}
        onCancel={handleCancelOrder}
        onClose={handleCloseModal}
        onRetry={() => {
          setActiveOrder(null);
          void handleCreateOrder();
        }}
        onFinish={handleFinishPayment}
      />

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
  pendingOrderBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    gap: 6,
  },
  pendingOrderTitle: { fontSize: 13.5, fontWeight: '700', color: '#92400E' },
  pendingOrderSub: { fontSize: 12, color: '#B45309' },
  pendingOrderBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#D97706',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginTop: 2,
  },
  pendingOrderBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  packageList: { gap: 8, marginBottom: 12 },
  packageChip: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#F8FAFC',
  },
  packageChipActive: { borderColor: '#D97706', backgroundColor: '#FFFBEB' },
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
  vietqrBadgeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  vietqrBadgeText: { flex: 1, fontSize: 12, color: '#0F766E', lineHeight: 17 },
  premiumBtn: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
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
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  paymentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    maxHeight: '90%',
  },
  paymentBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: '#0F766E',
  },
  paymentGatewayTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  paymentOrderCode: { color: 'rgba(255,255,255,0.9)', fontSize: 12, marginTop: 2 },
  paymentBody: { padding: 18, alignItems: 'center' },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 12,
  },
  timerText: { fontSize: 13, fontWeight: '700', color: '#0F766E' },
  qrFrame: {
    padding: 6,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#0F766E',
    backgroundColor: '#FFFFFF',
    marginBottom: 10,
  },
  qrImage: { width: 220, height: 260 },
  qrFallbackBox: {
    width: '100%',
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#F0FDFA',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  qrFallbackText: { fontSize: 13, color: '#0F766E', textAlign: 'center', lineHeight: 19 },
  paymentAmount: { fontSize: 22, fontWeight: '800', color: '#0F172A' },
  paymentPkgDesc: { fontSize: 13, color: '#64748B', marginTop: 2, marginBottom: 12 },
  orderDetailBox: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
    marginBottom: 10,
  },
  orderDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  orderKey: { fontSize: 12, color: '#64748B' },
  orderVal: { fontSize: 12, fontWeight: '600', color: '#1E293B', flexShrink: 1, textAlign: 'right' },
  orderValHighlight: {
    fontSize: 13,
    fontWeight: '700',
    color: '#15803D',
    flexShrink: 1,
    textAlign: 'right',
  },
  pollingHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  pollingHintText: { fontSize: 12, color: '#0F766E', fontWeight: '500' },
  verifyBtn: {
    width: '100%',
    flexDirection: 'row',
    backgroundColor: '#0F766E',
    paddingVertical: 13,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  verifyBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  cancelPaymentBtn: { marginTop: 10, paddingVertical: 8 },
  cancelPaymentText: { fontSize: 13, fontWeight: '600', color: '#64748B' },
  secondaryCloseBtn: { marginTop: 10, paddingVertical: 8 },
  secondaryCloseText: { fontSize: 13, fontWeight: '600', color: '#0F766E' },
  centerStateBox: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 10,
  },
  waitingCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#FEF3C7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  successCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#DCFCE7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  expiredCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#FEE2E2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stateTitle: { fontSize: 18, fontWeight: '700', color: '#0F172A', textAlign: 'center' },
  stateSub: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 6,
  },
  receiptBox: {
    width: '100%',
    backgroundColor: '#F0FDF4',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    gap: 7,
    marginBottom: 8,
  },
  finishBtn: {
    width: '100%',
    backgroundColor: '#16A34A',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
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
    textAlign: 'center',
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