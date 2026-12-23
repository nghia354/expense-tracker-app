import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Modal,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import {
  addTransactionWithBudgetCheck,
  BudgetAlertInfo,
  db,
  deleteTransactionById,
  getAllExpenseCategoriesForMonth,
  quickAddCategory,
  updateTransactionWithBudgetCheck,
} from '../database/db';
import { COLORS } from '../theme/colors';

type TransactionType = 'EXPENSE' | 'INCOME';
type IoniconName = Extract<keyof typeof Ionicons.glyphMap, string>;

interface CategoryRow {
  id: number;
  name: string;
  icon: string;
  limitAmount?: number;
  spentAmount?: number;
}

export interface EditableTransactionParam {
  id: number;
  category_id: number;
  amount: number;
  type: TransactionType;
  note: string;
  transaction_date: string;
}

const QUICK_ICONS: IoniconName[] = [
  'pricetag',
  'medkit',
  'construct',
  'gift',
  'cafe',
  'game-controller',
  'school',
  'home',
];

const getTodayDate = () => {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${yyyy}-${mm}-${dd}`;
};

const getMonthKeyFromDate = (dateStr: string) => {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 7);
  }
  return getTodayDate().slice(0, 7);
};

const formatInputVND = (raw: string) => {
  const digits = raw.replaceAll(/\D/g, '');
  if (!digits) return '';

  let formatted = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) {
      formatted += '.';
    }
    formatted += digits[i];
  }
  return formatted;
};

const formatMoney = (value: number) =>
  `${Math.round(value).toLocaleString('vi-VN')}đ`;

function BudgetHintBanner({
  type,
  date,
  selectedCategory,
}: Readonly<{
  type: TransactionType;
  date: string;
  selectedCategory?: CategoryRow;
}>) {
  if (type !== 'EXPENSE' || !selectedCategory) return null;

  const limit = selectedCategory.limitAmount ?? 0;
  const spent = selectedCategory.spentAmount ?? 0;

  if (limit <= 0) {
    return (
      <View style={styles.unbudgetedHintBox}>
        <Ionicons name="sparkles-outline" size={18} color="#B45309" />
        <Text style={styles.unbudgetedHintText}>
          Khoản chi phát sinh ngoài ngân sách tháng — vẫn trừ vào tổng số dư và hiển thị đầy đủ trong Thống kê & Báo cáo.
        </Text>
      </View>
    );
  }

  const remaining = limit - spent;
  const exceeded = remaining < 0;
  const monthKey = getMonthKeyFromDate(date);

  return (
    <View style={[styles.budgetHintBox, exceeded && styles.budgetHintExceeded]}>
      <Ionicons
        name={exceeded ? 'warning-outline' : 'information-circle-outline'}
        size={18}
        color={exceeded ? '#DC2626' : '#0284C7'}
      />
      <Text style={[styles.budgetHintText, exceeded && styles.budgetHintTextExceeded]}>
        {exceeded
          ? `Đã vượt hạn mức ${monthKey}: ${formatMoney(spent)} / ${formatMoney(limit)}`
          : `Hạn mức ${monthKey}: đã chi ${formatMoney(spent)} / ${formatMoney(limit)} (còn ${formatMoney(remaining)})`}
      </Text>
    </View>
  );
}

function QuickCategoryModal({
  visible,
  type,
  activeColor,
  name,
  icon,
  onChangeName,
  onChangeIcon,
  onCancel,
  onConfirm,
}: Readonly<{
  visible: boolean;
  type: TransactionType;
  activeColor: string;
  name: string;
  icon: IoniconName;
  onChangeName: (v: string) => void;
  onChangeIcon: (v: IoniconName) => void;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.quickModalCard}>
          <Text style={styles.quickModalTitle}>
            Thêm danh mục {type === 'INCOME' ? 'thu nhập' : 'chi tiêu'} mới
          </Text>
          <TextInput
            style={styles.quickModalInput}
            placeholder={
              type === 'INCOME'
                ? 'VD: Làm thêm, Bán đồ...'
                : 'VD: Sửa xe, Khám bệnh, Đám cưới...'
            }
            placeholderTextColor="#94A3B8"
            value={name}
            onChangeText={onChangeName}
            autoFocus
          />

          <Text style={styles.quickIconLabel}>Chọn biểu tượng</Text>
          <View style={styles.quickIconGrid}>
            {QUICK_ICONS.map((iconName) => {
              const active = icon === iconName;
              return (
                <TouchableOpacity
                  key={iconName}
                  style={[
                    styles.quickIconChip,
                    active && { borderColor: activeColor, backgroundColor: '#F0FDFA' },
                  ]}
                  onPress={() => onChangeIcon(iconName)}
                >
                  <Ionicons
                    name={iconName}
                    size={20}
                    color={active ? activeColor : COLORS.textSub}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.quickModalActions}>
            <TouchableOpacity style={styles.quickCancelBtn} onPress={onCancel}>
              <Text style={styles.quickCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.quickConfirmBtn} onPress={onConfirm}>
              <Text style={styles.quickConfirmText}>Thêm & Chọn</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function BudgetAlertModal({
  alertInfo,
  onClose,
}: Readonly<{
  alertInfo: BudgetAlertInfo | null;
  onClose: () => void;
}>) {
  const isExceeded = alertInfo?.level === 'EXCEEDED';

  return (
    <Modal visible={alertInfo !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View
            style={[
              styles.modalIconCircle,
              isExceeded ? styles.modalIconDanger : styles.modalIconWarn,
            ]}
          >
            <Ionicons
              name={isExceeded ? 'warning' : 'alert-circle'}
              size={34}
              color={isExceeded ? '#DC2626' : '#D97706'}
            />
          </View>

          <Text style={styles.modalTitle}>
            {isExceeded ? 'Cảnh báo vượt hạn mức!' : 'Sắp chạm hạn mức ngân sách'}
          </Text>

          <Text style={styles.modalMessage}>{alertInfo?.message}</Text>

          {alertInfo && (
            <View style={styles.progressWrap}>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(alertInfo.percent, 100)}%`,
                      backgroundColor: isExceeded ? '#DC2626' : '#F59E0B',
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.progressPercent,
                  { color: isExceeded ? '#DC2626' : '#D97706' },
                ]}
              >
                Đã dùng {alertInfo.percent}% hạn mức
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.modalBtn,
              { backgroundColor: isExceeded ? '#DC2626' : '#D97706' },
            ]}
            onPress={onClose}
          >
            <Text style={styles.modalBtnText}>Đã hiểu</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

export default function AddTransactionScreen({ navigation, route }: any) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [amountText, setAmountText] = useState('');
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [date, setDate] = useState(getTodayDate());
  const [budgetAlertModal, setBudgetAlertModal] = useState<BudgetAlertInfo | null>(null);

  const [quickCatModalVisible, setQuickCatModalVisible] = useState(false);
  const [quickCatName, setQuickCatName] = useState('');
  const [quickCatIcon, setQuickCatIcon] = useState<IoniconName>('pricetag');

  const loadCategories = useCallback(
    (txType: TransactionType, txDate: string, preferredCategoryId?: number | null) => {
      try {
        const list: CategoryRow[] =
          txType === 'EXPENSE'
            ? getAllExpenseCategoriesForMonth(getMonthKeyFromDate(txDate)).map((item) => ({
                id: item.category_id,
                name: item.name,
                icon: item.icon,
                limitAmount: item.limit_amount,
                spentAmount: item.spent_amount,
              }))
            : db.getAllSync<CategoryRow>(
                'SELECT id, name, icon FROM categories WHERE type = ? ORDER BY id ASC',
                ['INCOME']
              );

        setCategories(list);
        setSelectedCategoryId((prev) => {
          const target = preferredCategoryId === undefined ? prev : preferredCategoryId;
          return list.some((c) => c.id === target) ? (target ?? null) : (list[0]?.id ?? null);
        });
      } catch (error) {
        console.error('Lỗi tải danh mục:', error);
        setCategories([]);
        setSelectedCategoryId(null);
      }
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      const editTx = route?.params?.editTransaction as EditableTransactionParam | undefined;
      if (editTx) {
        const txDate = editTx.transaction_date || getTodayDate();
        setEditingId(editTx.id);
        setType(editTx.type);
        setAmountText(formatInputVND(String(Math.round(editTx.amount))));
        setNote(editTx.note || '');
        setDate(txDate);
        loadCategories(editTx.type, txDate, editTx.category_id);
      } else {
        const today = getTodayDate();
        setEditingId(null);
        setType('EXPENSE');
        setAmountText('');
        setNote('');
        setDate(today);
        loadCategories('EXPENSE', today, null);
      }

      return () => {
        navigation.setParams({ editTransaction: undefined });
      };
    }, [route?.params?.editTransaction, loadCategories, navigation])
  );

  const exitScreen = () => {
    navigation.setParams({ editTransaction: undefined });
    navigation.goBack();
  };

  const handleSwitchType = (nextType: TransactionType) => {
    setType(nextType);
    loadCategories(nextType, date, null);
  };

  const handleChangeDate = (nextDate: string) => {
    setDate(nextDate);
    if (/^\d{4}-\d{2}/.test(nextDate.trim())) {
      loadCategories(type, nextDate, selectedCategoryId);
    }
  };

  const handleCreateQuickCategory = () => {
    const trimmed = quickCatName.trim();
    if (!trimmed) {
      Alert.alert('Thiếu tên danh mục', 'Vui lòng nhập tên danh mục muốn thêm.');
      return;
    }

    try {
      const newCatId = quickAddCategory(trimmed, type, quickCatIcon);
      setQuickCatName('');
      setQuickCatModalVisible(false);
      loadCategories(type, date, newCatId);
    } catch (error) {
      console.error('Lỗi thêm nhanh danh mục:', error);
      Alert.alert('Lỗi', 'Không thể thêm danh mục mới.');
    }
  };

  const handleDeleteCurrent = () => {
    if (!editingId) return;
    Alert.alert('Xóa giao dịch', 'Bạn có chắc chắn muốn xóa giao dịch này?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => {
          try {
            deleteTransactionById(editingId);
            exitScreen();
          } catch (error) {
            console.error('Lỗi xóa giao dịch:', error);
            Alert.alert('Lỗi', 'Không thể xóa giao dịch.');
          }
        },
      },
    ]);
  };

  const handleSave = () => {
    const amount = Number(amountText.replaceAll(/\D/g, ''));

    if (!amount || amount <= 0) {
      Alert.alert('Thiếu số tiền', 'Vui lòng nhập số tiền lớn hơn 0.');
      return;
    }
    if (!selectedCategoryId) {
      Alert.alert('Thiếu danh mục', 'Vui lòng chọn hoặc thêm nhanh một danh mục.');
      return;
    }

    try {
      Keyboard.dismiss();
      const txDate = date.trim() || getTodayDate();
      const budgetAlert = editingId
        ? updateTransactionWithBudgetCheck(editingId, selectedCategoryId, amount, type, note, txDate)
        : addTransactionWithBudgetCheck(selectedCategoryId, amount, type, note, txDate);

      setAmountText('');
      setNote('');
      setDate(getTodayDate());

      if (budgetAlert) {
        setBudgetAlertModal(budgetAlert);
        return;
      }

      exitScreen();
    } catch (error) {
      console.error('Lỗi lưu giao dịch:', error);
      Alert.alert('Lỗi', 'Không thể lưu giao dịch xuống SQLite.');
    }
  };

  const isEditMode = editingId !== null;
  const activeColor = type === 'INCOME' ? COLORS.income : COLORS.expense;
  const selectedCategory = categories.find((c) => c.id === selectedCategoryId);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={exitScreen} style={styles.iconBtn}>
            <Ionicons name="close" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            {isEditMode ? 'Sửa giao dịch' : 'Thêm giao dịch'}
          </Text>
          {isEditMode ? (
            <TouchableOpacity onPress={handleDeleteCurrent} style={styles.iconBtn}>
              <Ionicons name="trash-outline" size={22} color="#DC2626" />
            </TouchableOpacity>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.segmentWrap}>
            <TouchableOpacity
              style={[styles.segmentBtn, type === 'EXPENSE' && { backgroundColor: COLORS.expense }]}
              onPress={() => handleSwitchType('EXPENSE')}
            >
              <Text style={[styles.segmentText, type === 'EXPENSE' && styles.segmentTextActive]}>
                Chi tiêu
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.segmentBtn, type === 'INCOME' && { backgroundColor: COLORS.income }]}
              onPress={() => handleSwitchType('INCOME')}
            >
              <Text style={[styles.segmentText, type === 'INCOME' && styles.segmentTextActive]}>
                Thu nhập
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.amountCard}>
            <Text style={styles.label}>Số tiền</Text>
            <View style={styles.amountRow}>
              <TextInput
                style={[styles.amountInput, { color: activeColor }]}
                placeholder="0"
                placeholderTextColor="#CBD5E1"
                keyboardType="numeric"
                value={amountText}
                onChangeText={(text) => setAmountText(formatInputVND(text))}
                autoFocus={!isEditMode}
              />
              <Text style={styles.currency}>₫</Text>
            </View>
          </View>

          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Danh mục</Text>
            <TouchableOpacity
              style={styles.quickAddBtn}
              onPress={() => {
                setQuickCatName('');
                setQuickCatIcon('pricetag');
                setQuickCatModalVisible(true);
              }}
            >
              <Ionicons name="add-circle-outline" size={16} color={COLORS.primary} />
              <Text style={styles.quickAddText}>Thêm nhanh</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.categoryGrid}>
            {categories.map((cat) => {
              const selected = cat.id === selectedCategoryId;
              const isUnbudgetedExpense = type === 'EXPENSE' && (cat.limitAmount ?? 0) <= 0;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.catItem,
                    selected && {
                      borderColor: activeColor,
                      backgroundColor: type === 'INCOME' ? '#E6F5F3' : '#FEF2F2',
                    },
                  ]}
                  onPress={() => setSelectedCategoryId(cat.id)}
                >
                  <Ionicons
                    name={(cat.icon as IoniconName) || 'pricetag'}
                    size={22}
                    color={selected ? activeColor : COLORS.textSub}
                  />
                  <Text
                    numberOfLines={1}
                    style={[styles.catName, selected && { color: activeColor, fontWeight: '700' }]}
                  >
                    {cat.name}
                  </Text>
                  {isUnbudgetedExpense && <Text style={styles.unbudgetedTag}>Ngoài NS</Text>}
                </TouchableOpacity>
              );
            })}
          </View>

          <BudgetHintBanner type={type} date={date} selectedCategory={selectedCategory} />

          <Text style={styles.sectionTitle}>Ngày giao dịch</Text>
          <View style={styles.inputBox}>
            <Ionicons name="calendar-outline" size={20} color={COLORS.textSub} />
            <TextInput
              style={styles.textInput}
              value={date}
              onChangeText={handleChangeDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor="#94A3B8"
            />
          </View>

          <Text style={styles.sectionTitle}>Ghi chú</Text>
          <View style={styles.inputBox}>
            <Ionicons name="create-outline" size={20} color={COLORS.textSub} />
            <TextInput
              style={styles.textInput}
              value={note}
              onChangeText={setNote}
              placeholder="VD: Sửa xe, khám bệnh, ăn trưa, lương..."
              placeholderTextColor="#94A3B8"
            />
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
            <Text style={styles.saveBtnText}>
              {isEditMode ? 'Cập nhật giao dịch' : 'Lưu giao dịch'}
            </Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <QuickCategoryModal
        visible={quickCatModalVisible}
        type={type}
        activeColor={activeColor}
        name={quickCatName}
        icon={quickCatIcon}
        onChangeName={setQuickCatName}
        onChangeIcon={setQuickCatIcon}
        onCancel={() => setQuickCatModalVisible(false)}
        onConfirm={handleCreateQuickCategory}
      />

      <BudgetAlertModal
        alertInfo={budgetAlertModal}
        onClose={() => {
          setBudgetAlertModal(null);
          exitScreen();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  iconBtn: { width: 32, alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: 'bold', color: COLORS.text },
  content: { padding: 18, paddingBottom: 32 },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  segmentText: { fontSize: 15, fontWeight: '600', color: COLORS.textSub },
  segmentTextActive: { color: '#FFFFFF' },
  amountCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  label: { fontSize: 13, color: COLORS.textSub, marginBottom: 4 },
  amountRow: { flexDirection: 'row', alignItems: 'baseline' },
  amountInput: { flex: 1, fontSize: 32, fontWeight: 'bold', paddingVertical: 4 },
  currency: { fontSize: 22, fontWeight: '700', color: COLORS.textSub, marginLeft: 6 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 8,
  },
  quickAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#E6F5F3',
    marginBottom: 8,
  },
  quickAddText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  catItem: {
    width: '31%',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#F1F5F9',
    gap: 4,
  },
  catName: { fontSize: 12, color: COLORS.textSub, textAlign: 'center' },
  unbudgetedTag: {
    fontSize: 9,
    fontWeight: '700',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  budgetHintBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  budgetHintExceeded: { backgroundColor: '#FEF2F2' },
  budgetHintText: { flex: 1, fontSize: 12, color: '#0369A1', fontWeight: '500' },
  budgetHintTextExceeded: { color: '#DC2626' },
  unbudgetedHintBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  unbudgetedHintText: { flex: 1, fontSize: 12, color: '#92400E', lineHeight: 17 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
    gap: 10,
  },
  textInput: { flex: 1, fontSize: 15, color: COLORS.text },
  footer: {
    padding: 16,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  quickModalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
  },
  quickModalTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B', marginBottom: 12 },
  quickModalInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#1E293B',
    backgroundColor: '#F8FAFC',
    marginBottom: 14,
  },
  quickIconLabel: { fontSize: 13, fontWeight: '600', color: '#475569', marginBottom: 8 },
  quickIconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  quickIconChip: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickModalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  quickCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  quickCancelText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  quickConfirmBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },
  quickConfirmText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    alignItems: 'center',
  },
  modalIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalIconDanger: { backgroundColor: '#FEE2E2' },
  modalIconWarn: { backgroundColor: '#FEF3C7' },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
    textAlign: 'center',
    marginBottom: 8,
  },
  modalMessage: {
    fontSize: 14,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
  },
  progressWrap: { width: '100%', marginBottom: 18 },
  progressTrack: {
    width: '100%',
    height: 10,
    backgroundColor: '#E2E8F0',
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressFill: { height: '100%', borderRadius: 999 },
  progressPercent: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
  modalBtn: { width: '100%', paddingVertical: 13, borderRadius: 12, alignItems: 'center' },
  modalBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});