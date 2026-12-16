import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../database/db';
import { COLORS } from '../theme/colors';

interface TransactionItem {
  id: number;
  category_name: string;
  category_icon: string;
  amount: number;
  type: 'INCOME' | 'EXPENSE';
  note: string;
  transaction_date: string;
}

const formatVND = (amount: number) => amount.toLocaleString('vi-VN') + '₫';

const getTodayVietnamese = () => {
  const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const now = new Date();
  return `${days[now.getDay()]}, ${now.getDate()} tháng ${now.getMonth() + 1}`;
};

export default function HomeScreen() {
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [totalIncome, setTotalIncome] = useState(0);
  const [totalExpense, setTotalExpense] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(() => {
    try {
      const txs = db.getAllSync<TransactionItem>(`
        SELECT t.id, c.name as category_name, c.icon as category_icon,
               t.amount, t.type, t.note, t.transaction_date
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        ORDER BY t.id DESC
      `);
      setTransactions(txs);

      let inc = 0;
      let exp = 0;
      txs.forEach((item) => {
        if (item.type === 'INCOME') inc += item.amount;
        else exp += item.amount;
      });
      setTotalIncome(inc);
      setTotalExpense(exp);
    } catch (error) {
      console.error('Lỗi tải dữ liệu:', error);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
    setRefreshing(false);
  };

  const handleDelete = (item: TransactionItem) => {
    Alert.alert(
      'Xóa giao dịch',
      `Bạn có chắc muốn xóa "${item.note || item.category_name}" (${formatVND(item.amount)})?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: () => {
            try {
              db.runSync('DELETE FROM transactions WHERE id = ?', [item.id]);
              loadData();
            } catch (error) {
              console.error('Lỗi xóa giao dịch:', error);
              Alert.alert('Lỗi', 'Không thể xóa giao dịch.');
            }
          },
        },
      ]
    );
  };

  const balance = totalIncome - totalExpense;
  const visibleTransactions = showAll ? transactions : transactions.slice(0, 6);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 30 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />
        }
      >
        {/* Header: Xin chào + Avatar */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.greeting}>Xin chào, Nghĩa</Text>
            <Text style={styles.dateText}>{getTodayVietnamese()}</Text>
          </View>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>N</Text>
          </View>
        </View>

        {/* Thẻ Tổng số dư màu xanh ngọc */}
        <View style={styles.balanceCard}>
          <View style={styles.decorCircle} />
          <Text style={styles.balanceLabel}>Tổng số dư</Text>
          <Text style={styles.balanceAmount}>{formatVND(balance)}</Text>
          <Text style={styles.balanceSub}>{transactions.length} giao dịch đã ghi nhận</Text>
        </View>

        {/* 2 Thẻ Thu nhập & Chi tiêu tách đôi */}
        <View style={styles.twoColRow}>
          <View style={styles.miniCard}>
            <Text style={styles.miniLabel}>Thu nhập</Text>
            <Text style={[styles.miniAmount, { color: COLORS.income }]}>
              {formatVND(totalIncome)}
            </Text>
          </View>
          <View style={styles.miniCard}>
            <Text style={styles.miniLabel}>Chi tiêu</Text>
            <Text style={[styles.miniAmount, { color: COLORS.expense }]}>
              {formatVND(totalExpense)}
            </Text>
          </View>
        </View>

        {/* Mục Giao dịch gần đây */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Giao dịch gần đây</Text>
          {transactions.length > 6 && (
            <TouchableOpacity onPress={() => setShowAll((prev) => !prev)}>
              <Text style={styles.seeAll}>{showAll ? 'Thu gọn' : 'Xem tất cả'}</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.listCard}>
          {visibleTransactions.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="receipt-outline" size={36} color="#CBD5E1" />
              <Text style={styles.emptyText}>Chưa có giao dịch nào</Text>
            </View>
          ) : (
            visibleTransactions.map((item, index) => (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.7}
                onLongPress={() => handleDelete(item)}
                style={[
                  styles.txRow,
                  index !== visibleTransactions.length - 1 && styles.txDivider,
                ]}
              >
                <View
                  style={[
                    styles.txIcon,
                    { backgroundColor: item.type === 'INCOME' ? '#E6F5F3' : '#FEF2F2' },
                  ]}
                >
                  <Ionicons
                    name={(item.category_icon as keyof typeof Ionicons.glyphMap) || 'pricetag'}
                    size={20}
                    color={item.type === 'INCOME' ? COLORS.primary : COLORS.expense}
                  />
                </View>

                <View style={styles.txInfo}>
                  <Text style={styles.txTitle}>{item.note || item.category_name}</Text>
                  <Text style={styles.txSub}>
                    {item.category_name} • {item.transaction_date}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.txAmount,
                    { color: item.type === 'INCOME' ? COLORS.income : COLORS.expense },
                  ]}
                >
                  {item.type === 'INCOME' ? '+' : '-'}
                  {formatVND(item.amount)}
                </Text>
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, paddingHorizontal: 18, paddingTop: 12 },

  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  greeting: { fontSize: 22, fontWeight: 'bold', color: COLORS.text },
  dateText: { fontSize: 13, color: COLORS.textSub, marginTop: 2 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: 'bold', color: COLORS.primary },

  balanceCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 20,
    padding: 20,
    overflow: 'hidden',
    marginBottom: 14,
  },
  decorCircle: {
    position: 'absolute',
    right: -25,
    top: -25,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  balanceLabel: { color: '#D1FAE5', fontSize: 13, fontWeight: '500' },
  balanceAmount: { color: '#FFFFFF', fontSize: 30, fontWeight: 'bold', marginVertical: 6 },
  balanceSub: { color: '#A7F3D0', fontSize: 12 },

  twoColRow: { flexDirection: 'row', gap: 12, marginBottom: 22 },
  miniCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  miniLabel: { fontSize: 13, color: COLORS.textSub, marginBottom: 6 },
  miniAmount: { fontSize: 17, fontWeight: 'bold' },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: 'bold', color: COLORS.text },
  seeAll: { fontSize: 13, fontWeight: '600', color: COLORS.primary },

  listCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  txRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  txDivider: { borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  txIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  txInfo: { flex: 1 },
  txTitle: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  txSub: { fontSize: 12, color: COLORS.textSub, marginTop: 2 },
  txAmount: { fontSize: 14, fontWeight: 'bold' },

  emptyBox: { alignItems: 'center', paddingVertical: 28 },
  emptyText: { fontSize: 14, color: COLORS.textSub, marginTop: 8 },
});