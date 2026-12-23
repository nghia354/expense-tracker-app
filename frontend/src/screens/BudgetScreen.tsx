import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextStyle,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { COLORS } from '../theme/colors';
import {
  BudgetCategoryItem,
  SavingsGoalItem,
  getMonthlyBudgets,
  getUnbudgetedExpensesForMonth,
  upsertBudgetLimit,
  deleteBudgetLimit,
  addExpenseCategory,
  getSavingsGoals,
  addSavingsGoal,
  contributeSavingsGoal,
  deleteSavingsGoal,
} from '../database/db';
import { syncCurrentUserInBackground } from '../services/syncService';

type IoniconName = Extract<keyof typeof Ionicons.glyphMap, string>;

const CATEGORY_ICONS = [
  'fast-food',
  'car',
  'cart',
  'receipt',
  'home',
  'medkit',
  'school',
  'game-controller',
  'cafe',
  'airplane',
  'shirt',
  'pricetag',
] as const;

type CategoryIconName = (typeof CATEGORY_ICONS)[number];

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const formatCurrency = (value: number) =>
  `${Math.round(value).toLocaleString('vi-VN')} đ`;

const formatNumberInput = (raw: string) => {
  const digits = raw.replaceAll(/\D/g, '');
  if (!digits) return '';
  let result = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) {
      result += '.';
    }
    result += digits[i];
  }
  return result;
};

const parseNumberInput = (formatted: string) =>
  Number(formatted.replaceAll(/\D/g, '')) || 0;

const getMonthKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

const formatMonthLabel = (date: Date) =>
  `Tháng ${date.getMonth() + 1}/${date.getFullYear()}`;

const formatDateDisplay = (date: Date) => {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const getProgressColor = (percent: number) => {
  if (percent > 100) return '#DC2626';
  if (percent >= 80) return '#D97706';
  return '#16A34A';
};

interface CalendarCell {
  id: string;
  day: number | null;
}

const buildCalendarCells = (cursor: Date): CalendarCell[] => {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadingBlanks = (firstDay.getDay() + 6) % 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({ id: `${year}-${month}-blank-${i}`, day: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ id: `${year}-${month}-day-${d}`, day: d });
  }
  return cells;
};

function BudgetItemCard({
  item,
  onEdit,
  onDelete,
}: Readonly<{
  item: BudgetCategoryItem;
  onEdit: (item: BudgetCategoryItem) => void;
  onDelete: (item: BudgetCategoryItem) => void;
}>) {
  const percent = (item.spent_amount / item.limit_amount) * 100;
  const barColor = getProgressColor(percent);
  const isOver = item.spent_amount > item.limit_amount;
  const isWarn = !isOver && percent >= 80;

  let statusText = `An toàn (${Math.round(percent)}%) — Còn ${formatCurrency(item.limit_amount - item.spent_amount)}`;
  let statusStyle: TextStyle = styles.statusSafeText;
  if (isOver) {
    statusText = `Vượt mức ${formatCurrency(item.spent_amount - item.limit_amount)} (${Math.round(percent)}%)`;
    statusStyle = styles.statusOverText;
  } else if (isWarn) {
    statusText = `Sắp chạm hạn mức (${Math.round(percent)}%) — Còn ${formatCurrency(item.limit_amount - item.spent_amount)}`;
    statusStyle = styles.statusWarnText;
  }

  return (
    <View style={styles.itemCard}>
      <View style={styles.itemHeader}>
        <View style={styles.itemLeft}>
          <View style={styles.iconCircle}>
            <Ionicons
              name={(item.icon as IoniconName) || 'pricetag-outline'}
              size={20}
              color={COLORS.primary}
            />
          </View>
          <View style={styles.flexOne}>
            <Text style={styles.itemName}>{item.name}</Text>
            <Text style={styles.itemSub}>
              {formatCurrency(item.spent_amount)} / {formatCurrency(item.limit_amount)}
            </Text>
          </View>
        </View>
        <View style={styles.itemActionRow}>
          <TouchableOpacity style={styles.editPill} onPress={() => onEdit(item)}>
            <Text style={styles.editPillText}>Sửa</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.deleteIconBtn} onPress={() => onDelete(item)}>
            <Ionicons name="trash-outline" size={16} color="#DC2626" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.progressTrackSmall}>
        <View
          style={[
            styles.progressFill,
            { width: `${Math.min(percent, 100)}%`, backgroundColor: barColor },
          ]}
        />
      </View>

      <Text style={statusStyle}>{statusText}</Text>
    </View>
  );
}

function UnbudgetedExpenseSection({
  items,
  onSetLimit,
}: Readonly<{
  items: BudgetCategoryItem[];
  onSetLimit: (item: BudgetCategoryItem) => void;
}>) {
  if (items.length === 0) return null;

  const totalUnbudgeted = items.reduce((sum, item) => sum + item.spent_amount, 0);

  return (
    <View style={styles.unbudgetedSection}>
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Chi phát sinh ngoài ngân sách</Text>
        <Text style={styles.unbudgetedTotal}>{formatCurrency(totalUnbudgeted)}</Text>
      </View>

      {items.map((item) => (
        <View key={item.category_id} style={styles.unbudgetedCard}>
          <View style={styles.itemHeader}>
            <View style={styles.itemLeft}>
              <View style={styles.unbudgetedIconCircle}>
                <Ionicons
                  name={(item.icon as IoniconName) || 'sparkles-outline'}
                  size={20}
                  color="#B45309"
                />
              </View>
              <View style={styles.flexOne}>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.unbudgetedAmount}>
                  Đã chi: {formatCurrency(item.spent_amount)}
                </Text>
              </View>
            </View>
            <TouchableOpacity style={styles.setLimitPill} onPress={() => onSetLimit(item)}>
              <Text style={styles.setLimitText}>Đặt hạn mức</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );
}

function BudgetTabContent({
  selectedDate,
  budgets,
  unbudgeted,
  onChangeMonth,
  onOpenAddCategory,
  onEditBudget,
  onDeleteBudget,
}: Readonly<{
  selectedDate: Date;
  budgets: BudgetCategoryItem[];
  unbudgeted: BudgetCategoryItem[];
  onChangeMonth: (delta: number) => void;
  onOpenAddCategory: () => void;
  onEditBudget: (item: BudgetCategoryItem) => void;
  onDeleteBudget: (item: BudgetCategoryItem) => void;
}>) {
  const totalLimit = budgets.reduce((sum, item) => sum + item.limit_amount, 0);
  const totalSpentBudgeted = budgets.reduce((sum, item) => sum + item.spent_amount, 0);
  const totalUnbudgeted = unbudgeted.reduce((sum, item) => sum + item.spent_amount, 0);
  const totalSpentAll = totalSpentBudgeted + totalUnbudgeted;
  const totalRemaining = totalLimit - totalSpentBudgeted;
  const overallPercent = totalLimit > 0 ? (totalSpentBudgeted / totalLimit) * 100 : 0;

  const exceededItems = budgets.filter((b) => b.spent_amount > b.limit_amount);
  const warningItems = budgets.filter(
    (b) => b.spent_amount <= b.limit_amount && b.spent_amount / b.limit_amount >= 0.8
  );

  return (
    <>
      <View style={styles.monthSelector}>
        <TouchableOpacity style={styles.monthArrow} onPress={() => onChangeMonth(-1)}>
          <Ionicons name="chevron-back" size={20} color="#334155" />
        </TouchableOpacity>
        <Text style={styles.monthText}>{formatMonthLabel(selectedDate)}</Text>
        <TouchableOpacity style={styles.monthArrow} onPress={() => onChangeMonth(1)}>
          <Ionicons name="chevron-forward" size={20} color="#334155" />
        </TouchableOpacity>
      </View>

      <View style={styles.summaryCard}>
        <View style={styles.summaryTopRow}>
          <View>
            <Text style={styles.summaryLabel}>Tổng hạn mức tháng</Text>
            <Text style={styles.summaryBig}>{formatCurrency(totalLimit)}</Text>
          </View>
          <View style={styles.alignRight}>
            <Text style={styles.summaryLabel}>Đã chi trong NS</Text>
            <Text
              style={[
                styles.summarySpent,
                totalLimit > 0 && totalSpentBudgeted > totalLimit && styles.textDanger,
              ]}
            >
              {formatCurrency(totalSpentBudgeted)}
            </Text>
          </View>
        </View>

        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${Math.min(overallPercent, 100)}%`,
                backgroundColor: getProgressColor(overallPercent),
              },
            ]}
          />
        </View>

        <View style={styles.summaryBottomRow}>
          <Text style={styles.summarySub}>
            {totalLimit > 0
              ? `Đã dùng ${Math.round(overallPercent)}% ngân sách`
              : 'Chưa thiết lập hạn mức tháng này'}
          </Text>
          <Text
            style={[
              styles.summaryRemain,
              totalRemaining < 0 ? styles.textDanger : styles.textSuccess,
            ]}
          >
            {totalRemaining < 0
              ? `Vượt ${formatCurrency(Math.abs(totalRemaining))}`
              : `Còn ${formatCurrency(totalRemaining)}`}
          </Text>
        </View>

        {totalUnbudgeted > 0 && (
          <View style={styles.unbudgetedSummaryRow}>
            <Text style={styles.unbudgetedSummaryLabel}>
              Phát sinh ngoài NS: {formatCurrency(totalUnbudgeted)}
            </Text>
            <Text style={styles.unbudgetedSummaryTotal}>
              Tổng chi tháng: {formatCurrency(totalSpentAll)}
            </Text>
          </View>
        )}
      </View>

      {exceededItems.length > 0 && (
        <View style={styles.alertDangerBox}>
          <Ionicons name="warning" size={20} color="#DC2626" />
          <Text style={styles.alertDangerText}>
            Cảnh báo: {exceededItems.map((i) => i.name).join(', ')} đã vượt hạn mức chi tiêu!
          </Text>
        </View>
      )}

      {exceededItems.length === 0 && warningItems.length > 0 && (
        <View style={styles.alertWarningBox}>
          <Ionicons name="alert-circle" size={20} color="#D97706" />
          <Text style={styles.alertWarningText}>
            Lưu ý: {warningItems.map((i) => i.name).join(', ')} đã dùng trên 80% hạn mức.
          </Text>
        </View>
      )}

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Hạn mức chi tiêu</Text>
        <TouchableOpacity style={styles.addCatBtn} onPress={onOpenAddCategory}>
          <Ionicons name="add" size={16} color="#FFFFFF" />
          <Text style={styles.addCatBtnText}>Thêm mục</Text>
        </TouchableOpacity>
      </View>

      {budgets.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="pie-chart-outline" size={40} color="#94A3B8" />
          <Text style={styles.emptyText}>
            Chưa có hạn mức nào. Bấm &quot;+ Thêm mục&quot; để tự tạo.
          </Text>
        </View>
      ) : (
        budgets.map((item) => (
          <BudgetItemCard
            key={item.category_id}
            item={item}
            onEdit={onEditBudget}
            onDelete={onDeleteBudget}
          />
        ))
      )}

      <UnbudgetedExpenseSection items={unbudgeted} onSetLimit={onEditBudget} />
    </>
  );
}

function SavingsGoalCard({
  goal,
  onContribute,
  onDelete,
}: Readonly<{
  goal: SavingsGoalItem;
  onContribute: (goal: SavingsGoalItem) => void;
  onDelete: (goal: SavingsGoalItem) => void;
}>) {
  const percent =
    goal.target_amount > 0
      ? Math.min((goal.current_amount / goal.target_amount) * 100, 100)
      : 0;
  const isDone = goal.current_amount >= goal.target_amount;

  return (
    <View style={styles.itemCard}>
      <View style={styles.itemHeader}>
        <View style={styles.flexOne}>
          <Text style={styles.itemName}>{goal.title}</Text>
          <Text style={styles.itemSub}>
            {formatCurrency(goal.current_amount)} / {formatCurrency(goal.target_amount)}
            {goal.deadline ? ` • Hạn: ${goal.deadline}` : ''}
          </Text>
        </View>
        <Text style={[styles.percentBadge, isDone && styles.textSuccess]}>
          {Math.round(percent)}%
        </Text>
      </View>

      <View style={styles.progressTrackSmall}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${percent}%`,
              backgroundColor: isDone ? '#16A34A' : COLORS.primary,
            },
          ]}
        />
      </View>

      <View style={styles.goalActions}>
        <TouchableOpacity style={styles.contributeBtn} onPress={() => onContribute(goal)}>
          <Ionicons name="add" size={16} color="#FFFFFF" />
          <Text style={styles.contributeBtnText}>Nạp thêm</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.deleteBtn} onPress={() => onDelete(goal)}>
          <Ionicons name="trash-outline" size={16} color="#DC2626" />
          <Text style={styles.deleteBtnText}>Xóa</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SavingsTabContent({
  goals,
  onOpenAddGoal,
  onContribute,
  onDeleteGoal,
}: Readonly<{
  goals: SavingsGoalItem[];
  onOpenAddGoal: () => void;
  onContribute: (goal: SavingsGoalItem) => void;
  onDeleteGoal: (goal: SavingsGoalItem) => void;
}>) {
  const totalSaved = goals.reduce((sum, g) => sum + g.current_amount, 0);
  const totalTarget = goals.reduce((sum, g) => sum + g.target_amount, 0);

  return (
    <>
      <View style={styles.summaryCard}>
        <Text style={styles.summaryLabel}>Tổng tiền đã tích lũy</Text>
        <Text style={styles.summaryBig}>{formatCurrency(totalSaved)}</Text>
        <Text style={styles.summarySub}>
          Mục tiêu tổng: {formatCurrency(totalTarget)} ({goals.length} mục tiêu)
        </Text>
      </View>

      <TouchableOpacity style={styles.addGoalBtn} onPress={onOpenAddGoal}>
        <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
        <Text style={styles.addGoalBtnText}>Thêm mục tiêu tiết kiệm</Text>
      </TouchableOpacity>

      {goals.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="wallet-outline" size={40} color="#94A3B8" />
          <Text style={styles.emptyText}>Chưa có mục tiêu tiết kiệm nào.</Text>
        </View>
      ) : (
        goals.map((goal) => (
          <SavingsGoalCard
            key={goal.id}
            goal={goal}
            onContribute={onContribute}
            onDelete={onDeleteGoal}
          />
        ))
      )}
    </>
  );
}

function CalendarPickerModal({
  visible,
  cursor,
  selectedDateStr,
  onChangeMonth,
  onPickDay,
  onClose,
}: Readonly<{
  visible: boolean;
  cursor: Date;
  selectedDateStr: string;
  onChangeMonth: (delta: number) => void;
  onPickDay: (day: number) => void;
  onClose: () => void;
}>) {
  const cells = buildCalendarCells(cursor);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.calendarHeader}>
            <TouchableOpacity style={styles.monthArrow} onPress={() => onChangeMonth(-1)}>
              <Ionicons name="chevron-back" size={20} color="#334155" />
            </TouchableOpacity>
            <Text style={styles.monthText}>{formatMonthLabel(cursor)}</Text>
            <TouchableOpacity style={styles.monthArrow} onPress={() => onChangeMonth(1)}>
              <Ionicons name="chevron-forward" size={20} color="#334155" />
            </TouchableOpacity>
          </View>

          <View style={styles.weekdayRow}>
            {WEEKDAYS.map((wd) => (
              <Text key={wd} style={styles.weekdayLabel}>
                {wd}
              </Text>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {cells.map((cell) => {
              if (cell.day === null) {
                return <View key={cell.id} style={styles.calendarCell} />;
              }
              const cellDateStr = formatDateDisplay(
                new Date(cursor.getFullYear(), cursor.getMonth(), cell.day)
              );
              const isSelected = selectedDateStr === cellDateStr;
              const dayNum = cell.day;

              return (
                <TouchableOpacity
                  key={cell.id}
                  style={[styles.calendarCell, isSelected && styles.calendarCellSelected]}
                  onPress={() => onPickDay(dayNum)}
                >
                  <Text
                    style={[
                      styles.calendarDayText,
                      isSelected && styles.calendarDayTextSelected,
                    ]}
                  >
                    {dayNum}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[styles.modalCancelBtn, styles.calendarCloseBtn]}
            onPress={onClose}
          >
            <Text style={styles.modalCancelText}>Đóng lịch</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

export default function BudgetScreen() {
  const [activeTab, setActiveTab] = useState<'budget' | 'savings'>('budget');
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());

  const [budgets, setBudgets] = useState<BudgetCategoryItem[]>([]);
  const [unbudgeted, setUnbudgeted] = useState<BudgetCategoryItem[]>([]);
  const [goals, setGoals] = useState<SavingsGoalItem[]>([]);

  const [editingCategory, setEditingCategory] = useState<BudgetCategoryItem | null>(null);
  const [limitInput, setLimitInput] = useState('');

  const [showAddCatModal, setShowAddCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState<CategoryIconName>('pricetag');
  const [newCatLimit, setNewCatLimit] = useState('');

  const [showAddGoalModal, setShowAddGoalModal] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalDeadline, setGoalDeadline] = useState('');

  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [calendarCursor, setCalendarCursor] = useState<Date>(() => new Date());

  const [contributingGoal, setContributingGoal] = useState<SavingsGoalItem | null>(null);
  const [contributeInput, setContributeInput] = useState('');

  const monthKey = getMonthKey(selectedDate);

  const loadData = useCallback(() => {
    try {
      setBudgets(getMonthlyBudgets(monthKey));
      setUnbudgeted(getUnbudgetedExpensesForMonth(monthKey));
      setGoals(getSavingsGoals());
    } catch (error) {
      console.error('Lỗi tải dữ liệu ngân sách:', error);
    }
  }, [monthKey]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const changeMonth = (delta: number) => {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const openBudgetModal = (item: BudgetCategoryItem) => {
    setEditingCategory(item);
    setLimitInput(
      item.limit_amount > 0 ? formatNumberInput(String(Math.round(item.limit_amount))) : ''
    );
  };

  const handleSaveBudget = () => {
    if (!editingCategory) return;
    upsertBudgetLimit(editingCategory.category_id, monthKey, parseNumberInput(limitInput));
    setEditingCategory(null);
    loadData();
    void syncCurrentUserInBackground();
  };

  const handleDeleteBudget = (item: BudgetCategoryItem) => {
    Alert.alert('Xóa hạn mức', `Xóa hạn mức "${item.name}" từ ${formatMonthLabel(selectedDate)}?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => {
          deleteBudgetLimit(item.category_id, monthKey);
          loadData();
          void syncCurrentUserInBackground();
        },
      },
    ]);
  };

  const handleAddCategory = () => {
    const trimmed = newCatName.trim();
    const initialLimit = parseNumberInput(newCatLimit);
    if (!trimmed || initialLimit <= 0) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tên mục và số tiền hạn mức lớn hơn 0.');
      return;
    }
    addExpenseCategory(trimmed, newCatIcon, monthKey, initialLimit);
    setNewCatName('');
    setNewCatIcon('pricetag');
    setNewCatLimit('');
    setShowAddCatModal(false);
    loadData();
    void syncCurrentUserInBackground();
  };

  const handleAddGoal = () => {
    const targetNum = parseNumberInput(goalTarget);
    if (!goalTitle.trim() || targetNum <= 0) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tên mục tiêu và số tiền hợp lệ.');
      return;
    }
    addSavingsGoal(goalTitle, targetNum, goalDeadline);
    setGoalTitle('');
    setGoalTarget('');
    setGoalDeadline('');
    setShowAddGoalModal(false);
    loadData();
    void syncCurrentUserInBackground();
  };

  const handleContribute = () => {
    if (!contributingGoal) return;
    const amountNum = parseNumberInput(contributeInput);
    if (amountNum <= 0) {
      Alert.alert('Số tiền không hợp lệ', 'Vui lòng nhập số tiền lớn hơn 0.');
      return;
    }
    contributeSavingsGoal(contributingGoal.id, amountNum);
    setContributingGoal(null);
    setContributeInput('');
    loadData();
    void syncCurrentUserInBackground();
  };

  const handleDeleteGoal = (goal: SavingsGoalItem) => {
    Alert.alert('Xóa mục tiêu', `Bạn có chắc muốn xóa mục tiêu "${goal.title}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => {
          deleteSavingsGoal(goal.id);
          loadData();
          void syncCurrentUserInBackground();
        },
      },
    ]);
  };

  const handlePickDate = (day: number) => {
    const picked = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth(), day);
    setGoalDeadline(formatDateDisplay(picked));
    setShowCalendarModal(false);
  };

  const isSettingNewLimit = (editingCategory?.limit_amount ?? 0) <= 0;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.headerTitle}>Ngân sách & Tiết kiệm</Text>

        <View style={styles.tabSwitch}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'budget' && styles.tabBtnActive]}
            onPress={() => setActiveTab('budget')}
          >
            <Text style={[styles.tabText, activeTab === 'budget' && styles.tabTextActive]}>
              Hạn mức chi tiêu
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'savings' && styles.tabBtnActive]}
            onPress={() => setActiveTab('savings')}
          >
            <Text style={[styles.tabText, activeTab === 'savings' && styles.tabTextActive]}>
              Mục tiêu tiết kiệm
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'budget' ? (
          <BudgetTabContent
            selectedDate={selectedDate}
            budgets={budgets}
            unbudgeted={unbudgeted}
            onChangeMonth={changeMonth}
            onOpenAddCategory={() => setShowAddCatModal(true)}
            onEditBudget={openBudgetModal}
            onDeleteBudget={handleDeleteBudget}
          />
        ) : (
          <SavingsTabContent
            goals={goals}
            onOpenAddGoal={() => setShowAddGoalModal(true)}
            onContribute={(g) => {
              setContributingGoal(g);
              setContributeInput('');
            }}
            onDeleteGoal={handleDeleteGoal}
          />
        )}
      </ScrollView>

      {/* Modal Đặt / Sửa hạn mức danh mục */}
      <Modal
        visible={editingCategory !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingCategory(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {isSettingNewLimit ? 'Đặt hạn mức' : 'Sửa hạn mức'}: {editingCategory?.name} (
              {formatMonthLabel(selectedDate)})
            </Text>
            <Text style={styles.modalHint}>
              {isSettingNewLimit
                ? 'Nhập hạn mức tháng để bắt đầu theo dõi & cảnh báo vượt mức'
                : 'Nhập 0 để tắt hạn mức của mục này'}
            </Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ví dụ: 3.000.000"
              keyboardType="numeric"
              value={limitInput}
              onChangeText={(text) => setLimitInput(formatNumberInput(text))}
              autoFocus
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setEditingCategory(null)}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleSaveBudget}>
                <Text style={styles.modalSaveText}>Lưu hạn mức</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Tự thêm mục chi tiêu & hạn mức */}
      <Modal
        visible={showAddCatModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddCatModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Thêm mục hạn mức chi tiêu</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Tên mục (VD: Ăn uống, Tiền nhà, Cà phê)"
              value={newCatName}
              onChangeText={setNewCatName}
              autoFocus
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Hạn mức tháng này (VD: 1.500.000)"
              keyboardType="numeric"
              value={newCatLimit}
              onChangeText={(text) => setNewCatLimit(formatNumberInput(text))}
            />
            <Text style={styles.modalHint}>Chọn biểu tượng:</Text>
            <View style={styles.iconGrid}>
              {CATEGORY_ICONS.map((iconName) => (
                <TouchableOpacity
                  key={iconName}
                  style={[
                    styles.iconOption,
                    newCatIcon === iconName && styles.iconOptionActive,
                  ]}
                  onPress={() => setNewCatIcon(iconName)}
                >
                  <Ionicons
                    name={iconName}
                    size={20}
                    color={newCatIcon === iconName ? '#FFFFFF' : COLORS.primary}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setShowAddCatModal(false)}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleAddCategory}>
                <Text style={styles.modalSaveText}>Thêm mục</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Thêm mục tiêu tiết kiệm */}
      <Modal
        visible={showAddGoalModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddGoalModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Mục tiêu tiết kiệm mới</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Tên mục tiêu (VD: Ăn tết, Mua laptop)"
              value={goalTitle}
              onChangeText={setGoalTitle}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Số tiền mục tiêu (VD: 5.000.000)"
              keyboardType="numeric"
              value={goalTarget}
              onChangeText={(text) => setGoalTarget(formatNumberInput(text))}
            />
            <TouchableOpacity
              style={styles.datePickerBtn}
              onPress={() => {
                setCalendarCursor(new Date());
                setShowCalendarModal(true);
              }}
            >
              <Ionicons name="calendar-outline" size={20} color={COLORS.primary} />
              <Text
                style={[
                  styles.datePickerText,
                  !goalDeadline && styles.datePickerPlaceholder,
                ]}
              >
                {goalDeadline ? `Hạn hoàn thành: ${goalDeadline}` : 'Chọn ngày hoàn thành trên lịch'}
              </Text>
              {goalDeadline ? (
                <TouchableOpacity onPress={() => setGoalDeadline('')}>
                  <Ionicons name="close-circle" size={18} color="#94A3B8" />
                </TouchableOpacity>
              ) : null}
            </TouchableOpacity>
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setShowAddGoalModal(false)}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleAddGoal}>
                <Text style={styles.modalSaveText}>Tạo mục tiêu</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Bảng lịch chọn ngày */}
      <CalendarPickerModal
        visible={showCalendarModal}
        cursor={calendarCursor}
        selectedDateStr={goalDeadline}
        onChangeMonth={(delta) =>
          setCalendarCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1))
        }
        onPickDay={handlePickDate}
        onClose={() => setShowCalendarModal(false)}
      />

      {/* Modal Nạp thêm vào mục tiêu tiết kiệm */}
      <Modal
        visible={contributingGoal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setContributingGoal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Nạp thêm: {contributingGoal?.title}</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ví dụ: 500.000"
              keyboardType="numeric"
              value={contributeInput}
              onChangeText={(text) => setContributeInput(formatNumberInput(text))}
              autoFocus
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setContributingGoal(null)}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleContribute}>
                <Text style={styles.modalSaveText}>Xác nhận</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F5F6FA' },
  container: { padding: 16, paddingBottom: 32 },
  headerTitle: { fontSize: 22, fontWeight: '700', color: '#1E293B', marginBottom: 14 },
  tabSwitch: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#FFFFFF', elevation: 2 },
  tabText: { fontSize: 14, fontWeight: '600', color: '#64748B' },
  tabTextActive: { color: COLORS.primary },
  monthSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  monthArrow: { padding: 4 },
  monthText: { fontSize: 15, fontWeight: '700', color: '#1E293B' },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  summaryTopRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  alignRight: { alignItems: 'flex-end' },
  summaryLabel: { fontSize: 12, color: '#64748B', marginBottom: 4 },
  summaryBig: { fontSize: 20, fontWeight: '700', color: '#1E293B' },
  summarySpent: { fontSize: 18, fontWeight: '700', color: '#1E293B' },
  progressTrack: {
    height: 10,
    backgroundColor: '#E2E8F0',
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressTrackSmall: {
    height: 8,
    backgroundColor: '#E2E8F0',
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 10,
    marginBottom: 8,
  },
  progressFill: { height: '100%', borderRadius: 999 },
  summaryBottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summarySub: { fontSize: 12.5, color: '#64748B', marginTop: 2 },
  summaryRemain: { fontSize: 13, fontWeight: '700' },
  unbudgetedSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  unbudgetedSummaryLabel: { fontSize: 12, color: '#B45309', fontWeight: '600' },
  unbudgetedSummaryTotal: { fontSize: 12, color: '#334155', fontWeight: '700' },
  textDanger: { color: '#DC2626' },
  textSuccess: { color: '#16A34A' },
  alertDangerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  alertDangerText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#B91C1C' },
  alertWarningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  alertWarningText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#B45309' },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B' },
  addCatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addCatBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 },
  itemActionRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flexOne: { flex: 1 },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F0FDFA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemName: { fontSize: 15, fontWeight: '700', color: '#1E293B' },
  itemSub: { fontSize: 12.5, color: '#64748B', marginTop: 2 },
  editPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  editPillText: { fontSize: 12, fontWeight: '600', color: COLORS.primary },
  deleteIconBtn: {
    backgroundColor: '#FEF2F2',
    padding: 6,
    borderRadius: 8,
  },
  statusOverText: { fontSize: 12, fontWeight: '600', color: '#DC2626' },
  statusWarnText: { fontSize: 12, fontWeight: '600', color: '#D97706' },
  statusSafeText: { fontSize: 12, color: '#16A34A', fontWeight: '500' },
  unbudgetedSection: { marginTop: 8 },
  unbudgetedTotal: { fontSize: 14, fontWeight: '700', color: '#B45309' },
  unbudgetedCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  unbudgetedIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  unbudgetedAmount: { fontSize: 12.5, color: '#92400E', fontWeight: '600', marginTop: 2 },
  setLimitPill: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  setLimitText: { fontSize: 12, fontWeight: '700', color: '#B45309' },
  addGoalBtn: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 13,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  addGoalBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  emptyBox: { alignItems: 'center', paddingVertical: 36, gap: 8 },
  emptyText: { fontSize: 14, color: '#64748B', textAlign: 'center' },
  percentBadge: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  goalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  contributeBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  contributeBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  deleteBtn: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  deleteBtnText: { color: '#DC2626', fontSize: 13, fontWeight: '600' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 20 },
  modalTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B', marginBottom: 10 },
  modalHint: { fontSize: 12.5, color: '#64748B', marginBottom: 10 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#1E293B',
    backgroundColor: '#F8FAFC',
    marginBottom: 12,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  iconOption: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#F0FDFA',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#CCFBF1',
  },
  iconOptionActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: '#F8FAFC',
    marginBottom: 12,
  },
  datePickerText: { flex: 1, fontSize: 14.5, color: '#1E293B', fontWeight: '500' },
  datePickerPlaceholder: { color: '#94A3B8', fontWeight: '400' },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  weekdayRow: { flexDirection: 'row', marginBottom: 6 },
  weekdayLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 999,
  },
  calendarCellSelected: { backgroundColor: COLORS.primary },
  calendarDayText: { fontSize: 14, color: '#1E293B', fontWeight: '500' },
  calendarDayTextSelected: { color: '#FFFFFF', fontWeight: '700' },
  calendarCloseBtn: { flex: 0, marginTop: 12 },
  modalBtnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  modalCancelText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  modalSaveBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  modalSaveText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
});