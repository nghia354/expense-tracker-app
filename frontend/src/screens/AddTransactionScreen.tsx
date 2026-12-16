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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { db, getMonthlyBudgets } from '../database/db';
import { syncCurrentUserInBackground } from '../services/syncService';
import { COLORS } from '../theme/colors';

type TransactionType = 'EXPENSE' | 'INCOME';

interface CategoryRow {
  id: number;
  name: string;
  icon: string;
}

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
  const digits = raw.replace(/\D/g, '');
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

export default function AddTransactionScreen({ navigation }: any) {
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [amountText, setAmountText] = useState('');
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [date, setDate] = useState(getTodayDate());

  const loadCategories = useCallback((txType: TransactionType, txDate: string) => {
    try {
      if (txType === 'EXPENSE') {
        const monthKey = getMonthKeyFromDate(txDate);
        const budgetItems = getMonthlyBudgets(monthKey);
        const syncedList: CategoryRow[] = budgetItems.map((item) => ({
          id: item.category_id,
          name: item.name,
          icon: item.icon,
        }));

        setCategories(syncedList);
        setSelectedCategoryId((prev) =>
          syncedList.some((c) => c.id === prev) ? prev : (syncedList[0]?.id ?? null)
        );
        return;
      }

      const incomeCats = db.getAllSync<CategoryRow>(
        'SELECT id, name, icon FROM categories WHERE type = ? ORDER BY id ASC',
        ['INCOME']
      );
      setCategories(incomeCats);
      setSelectedCategoryId((prev) =>
        incomeCats.some((c) => c.id === prev) ? prev : (incomeCats[0]?.id ?? null)
      );
    } catch (error) {
      console.error('Lỗi tải danh mục:', error);
      setCategories([]);
      setSelectedCategoryId(null);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCategories(type, date);
    }, [type, date, loadCategories])
  );

  const handleSave = () => {
    const amount = Number(amountText.replace(/\D/g, ''));

    if (!amount || amount <= 0) {
      Alert.alert('Thiếu số tiền', 'Vui lòng nhập số tiền lớn hơn 0.');
      return;
    }

    if (!selectedCategoryId) {
      Alert.alert(
        'Thiếu danh mục',
        type === 'EXPENSE'
          ? 'Bạn chưa có mục chi tiêu nào. Hãy sang tab Ngân sách để thêm mục trước.'
          : 'Vui lòng chọn một danh mục.'
      );
      return;
    }

    try {
      db.runSync(
        `INSERT INTO transactions (category_id, amount, type, note, transaction_date, sync_status)
         VALUES (?, ?, ?, ?, ?, 0)`,
        [selectedCategoryId, amount, type, note.trim(), date.trim() || getTodayDate()]
      );

      syncCurrentUserInBackground();
      navigation.goBack();
    } catch (error) {
      console.error('Lỗi lưu giao dịch:', error);
      Alert.alert('Lỗi', 'Không thể lưu giao dịch xuống SQLite.');
    }
  };

  const activeColor = type === 'INCOME' ? COLORS.income : COLORS.expense;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
            <Ionicons name="close" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Thêm giao dịch</Text>
          <View style={styles.iconBtn} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.segmentWrap}>
            <TouchableOpacity
              style={[styles.segmentBtn, type === 'EXPENSE' && { backgroundColor: COLORS.expense }]}
              onPress={() => setType('EXPENSE')}
            >
              <Text style={[styles.segmentText, type === 'EXPENSE' && styles.segmentTextActive]}>
                Chi tiêu
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.segmentBtn, type === 'INCOME' && { backgroundColor: COLORS.income }]}
              onPress={() => setType('INCOME')}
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
                autoFocus
              />
              <Text style={styles.currency}>₫</Text>
            </View>
          </View>

          <Text style={styles.sectionTitle}>Danh mục</Text>
          {categories.length === 0 ? (
            <View style={styles.emptyCategoryBox}>
              <Ionicons name="pie-chart-outline" size={24} color={COLORS.textSub} />
              <Text style={styles.emptyCategoryText}>
                Chưa có mục chi tiêu nào trong tháng này. Hãy sang tab Ngân sách bấm &quot;+ Thêm mục&quot;.
              </Text>
            </View>
          ) : (
            <View style={styles.categoryGrid}>
              {categories.map((cat) => {
                const selected = cat.id === selectedCategoryId;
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
                      name={(cat.icon as keyof typeof Ionicons.glyphMap) || 'pricetag'}
                      size={22}
                      color={selected ? activeColor : COLORS.textSub}
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.catName, selected && { color: activeColor, fontWeight: '700' }]}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <Text style={styles.sectionTitle}>Ngày giao dịch</Text>
          <View style={styles.inputBox}>
            <Ionicons name="calendar-outline" size={20} color={COLORS.textSub} />
            <TextInput
              style={styles.textInput}
              value={date}
              onChangeText={setDate}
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
              placeholder="VD: Ăn trưa, tiền cà phê, lương tháng..."
              placeholderTextColor="#94A3B8"
            />
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
            <Text style={styles.saveBtnText}>Lưu giao dịch</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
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
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 10,
  },
  emptyCategoryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 18,
  },
  emptyCategoryText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textSub,
    lineHeight: 18,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 18,
  },
  catItem: {
    width: '31%',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#F1F5F9',
    gap: 6,
  },
  catName: { fontSize: 12, color: COLORS.textSub, textAlign: 'center' },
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
});