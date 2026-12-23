import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';

import { db, deleteTransactionById } from '../database/db';
import { COLORS } from '../theme/colors';
import { getSavedSessionUser } from '../services/syncService';

interface TransactionRow {
  id: number;
  category_id: number;
  category_name: string;
  category_icon: string;
  amount: number;
  type: 'INCOME' | 'EXPENSE';
  note: string;
  transaction_date: string;
}

interface CategoryStat {
  name: string;
  icon: string;
  total: number;
  percent: number;
  color: string;
}

type FilterType = 'ALL' | 'EXPENSE' | 'INCOME';

const CHART_PALETTE = [
  '#0D9488',
  '#F59E0B',
  '#EF4444',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#6366F1',
];

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const formatVND = (value: number) => `${Math.round(value).toLocaleString('vi-VN')}₫`;

const getCurrentMonthKey = () => {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${mm}`;
};

const shiftMonthKey = (monthKey: string, delta: number) => {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${mm}`;
};

const formatMonthLabel = (monthKey: string) => {
  const [y, m] = monthKey.split('-');
  return `Tháng ${Number(m)}/${y}`;
};

const formatDateVN = (isoDate: string) => {
  const parts = String(isoDate || '').split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate || '-';
};

const escapeXml = (value: string | number) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const base64ToBytes = (base64: string): Uint8Array => {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = Math.floor((len * 3) / 4) - padding;
  const bytes = new Uint8Array(byteLength);

  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const e1 = BASE64_CHARS.indexOf(clean[i]);
    const e2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const e3 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const e4 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);

    const n = (e1 << 18) | (e2 << 12) | (e3 << 6) | e4;
    if (p < byteLength) bytes[p++] = (n >> 16) & 255;
    if (p < byteLength) bytes[p++] = (n >> 8) & 255;
    if (p < byteLength) bytes[p++] = n & 255;
  }
  return bytes;
};

async function writeCacheFile(
  fileName: string,
  content: string,
  isBase64: boolean
): Promise<string> {
  const fsAny = FileSystem as any;

  if (fsAny.File && fsAny.Paths) {
    const targetFile = new fsAny.File(fsAny.Paths.cache, fileName);
    if (typeof targetFile.create === 'function') {
      try {
        targetFile.create({ overwrite: true });
      } catch {
        // Ghi đè ở bước tiếp theo
      }
    }
    const payload = isBase64 ? base64ToBytes(content) : content;
    await Promise.resolve(targetFile.write(payload));
    return targetFile.uri;
  }

  const baseDir = fsAny.cacheDirectory || fsAny.documentDirectory || '';
  const fileUri = `${baseDir}${fileName}`;
  await fsAny.writeAsStringAsync(fileUri, content, {
    encoding: isBase64 ? 'base64' : 'utf8',
  });
  return fileUri;
}

export default function StatsScreen({ navigation }: any) {
  const [monthKey, setMonthKey] = useState(getCurrentMonthKey());
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [filterType, setFilterType] = useState<FilterType>('ALL');
  const [searchText, setSearchText] = useState('');
  const [isPremium, setIsPremium] = useState(false);
  const [userName, setUserName] = useState('Người dùng');
  const [refreshing, setRefreshing] = useState(false);

  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [exportingType, setExportingType] = useState<'PDF' | 'EXCEL' | null>(null);

  const loadMonthData = useCallback(() => {
    try {
      const rows = db.getAllSync<TransactionRow>(
        `
        SELECT
          t.id,
          t.category_id,
          COALESCE(c.name, 'Chi khác') as category_name,
          COALESCE(c.icon, 'pricetag') as category_icon,
          t.amount,
          t.type,
          COALESCE(t.note, '') as note,
          t.transaction_date
        FROM transactions t
        LEFT JOIN categories c ON t.category_id = c.id
        WHERE t.transaction_date LIKE ?
        ORDER BY t.transaction_date DESC, t.id DESC
        `,
        [`${monthKey}%`]
      );
      setTransactions(rows);
    } catch (error) {
      console.error('Lỗi tải thống kê:', error);
      setTransactions([]);
    }
  }, [monthKey]);

  const loadUserStatus = useCallback(async () => {
    const user = await getSavedSessionUser();
    setIsPremium(Boolean(user?.isPremium));
    if (user?.name) setUserName(user.name);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadMonthData();
      void loadUserStatus();
    }, [loadMonthData, loadUserStatus])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadMonthData();
    void loadUserStatus();
    setRefreshing(false);
  };

  const { totalIncome, totalExpense, netBalance, expenseStats } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    const catMap = new Map<string, { icon: string; total: number }>();

    for (const tx of transactions) {
      if (tx.type === 'INCOME') {
        inc += tx.amount;
      } else {
        exp += tx.amount;
        const prev = catMap.get(tx.category_name);
        catMap.set(tx.category_name, {
          icon: tx.category_icon,
          total: (prev?.total ?? 0) + tx.amount,
        });
      }
    }

    const sortedCats: CategoryStat[] = Array.from(catMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .map(([name, info], idx) => ({
        name,
        icon: info.icon,
        total: info.total,
        percent: exp > 0 ? Math.round((info.total / exp) * 100) : 0,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      }));

    return {
      totalIncome: inc,
      totalExpense: exp,
      netBalance: inc - exp,
      expenseStats: sortedCats,
    };
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (filterType !== 'ALL' && tx.type !== filterType) return false;
      if (!keyword) return true;
      return (
        tx.category_name.toLowerCase().includes(keyword) ||
        tx.note.toLowerCase().includes(keyword) ||
        tx.transaction_date.includes(keyword)
      );
    });
  }, [transactions, filterType, searchText]);

  const buildPdfHtml = () => {
    const exportedAt = new Date().toLocaleString('vi-VN');
    const netColor = netBalance >= 0 ? '#059669' : '#DC2626';
    const netSign = netBalance >= 0 ? '+' : '';

    const categoryRows =
      expenseStats.length === 0
        ? '<tr><td colspan="4" class="empty">Chưa có khoản chi tiêu nào trong tháng này.</td></tr>'
        : expenseStats
            .map(
              (cat) => `
              <tr>
                <td>
                  <span class="dot" style="background:${cat.color}"></span>
                  ${escapeXml(cat.name)}
                </td>
                <td style="width:36%;">
                  <div class="bar-bg">
                    <div class="bar-fg" style="width:${Math.max(cat.percent, 3)}%; background:${cat.color};"></div>
                  </div>
                </td>
                <td class="num">${escapeXml(formatVND(cat.total))}</td>
                <td class="num">${cat.percent}%</td>
              </tr>
            `
            )
            .join('');

    const txRows = transactions
      .map((tx, idx) => {
        const isInc = tx.type === 'INCOME';
        const badgeClass = isInc ? 'badge-inc' : 'badge-exp';
        const badgeLabel = isInc ? 'Thu nhập' : 'Chi tiêu';
        const amountClass = isInc ? 'inc' : 'exp';
        const sign = isInc ? '+' : '-';

        return `
          <tr>
            <td class="center">${idx + 1}</td>
            <td class="center">${escapeXml(formatDateVN(tx.transaction_date))}</td>
            <td class="center"><span class="badge ${badgeClass}">${badgeLabel}</span></td>
            <td><strong>${escapeXml(tx.category_name)}</strong></td>
            <td>${escapeXml(tx.note || '-')}</td>
            <td class="num ${amountClass}">${sign}${escapeXml(formatVND(tx.amount))}</td>
          </tr>
        `;
      })
      .join('');

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1E293B;
      padding: 28px;
      margin: 0;
      background: #FFFFFF;
    }
    .header {
      background: linear-gradient(135deg, #0D9488, #0F766E);
      color: #FFFFFF;
      padding: 22px 24px;
      border-radius: 14px;
      margin-bottom: 20px;
    }
    .header h1 { margin: 0 0 6px 0; font-size: 20px; letter-spacing: 0.3px; }
    .header-meta { font-size: 12px; opacity: 0.92; display: flex; justify-content: space-between; }
    .summary-grid { display: flex; gap: 12px; margin-bottom: 22px; }
    .summary-box {
      flex: 1; background: #F8FAFC; border: 1px solid #E2E8F0;
      border-radius: 12px; padding: 14px;
    }
    .summary-label { font-size: 11px; color: #64748B; text-transform: uppercase; margin-bottom: 6px; }
    .summary-val { font-size: 17px; font-weight: 700; }
    h2 {
      font-size: 14px; color: #0F172A; margin: 20px 0 10px 0;
      padding-left: 10px; border-left: 4px solid #0D9488;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 12px; }
    th {
      background: #0F172A; color: #FFFFFF; text-align: left;
      padding: 9px 10px; font-weight: 700;
    }
    td { padding: 9px 10px; border-bottom: 1px solid #E2E8F0; vertical-align: middle; }
    tr:nth-child(even) td { background: #F8FAFC; }
    .num { text-align: right; font-weight: 600; white-space: nowrap; }
    .center { text-align: center; color: #475569; }
    .inc { color: #059669; }
    .exp { color: #DC2626; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; }
    .badge-inc { background: #DCFCE7; color: #15803D; }
    .badge-exp { background: #FEE2E2; color: #B91C1C; }
    .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; }
    .bar-bg { height: 8px; background: #E2E8F0; border-radius: 999px; overflow: hidden; }
    .bar-fg { height: 100%; border-radius: 999px; }
    .empty { text-align: center; color: #64748B; padding: 16px; }
    .footer {
      margin-top: 24px; padding-top: 10px; border-top: 1px solid #E2E8F0;
      font-size: 11px; color: #94A3B8; text-align: center;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>BÁO CÁO CHI TIÊU ${escapeXml(formatMonthLabel(monthKey).toUpperCase())}</h1>
    <div class="header-meta">
      <span>Tài khoản: <strong>${escapeXml(userName)}</strong></span>
      <span>Xuất lúc: ${escapeXml(exportedAt)}</span>
    </div>
  </div>

  <div class="summary-grid">
    <div class="summary-box">
      <div class="summary-label">Tổng thu nhập</div>
      <div class="summary-val inc">+${escapeXml(formatVND(totalIncome))}</div>
    </div>
    <div class="summary-box">
      <div class="summary-label">Tổng chi tiêu</div>
      <div class="summary-val exp">-${escapeXml(formatVND(totalExpense))}</div>
    </div>
    <div class="summary-box">
      <div class="summary-label">Chênh lệch (${transactions.length} GD)</div>
      <div class="summary-val" style="color:${netColor};">${netSign}${escapeXml(formatVND(netBalance))}</div>
    </div>
  </div>

  <h2>Cơ cấu chi tiêu theo danh mục</h2>
  <table>
    <thead>
      <tr>
        <th>Danh mục</th>
        <th>Phân bổ</th>
        <th style="text-align:right;">Số tiền</th>
        <th style="text-align:right;">Tỷ lệ</th>
      </tr>
    </thead>
    <tbody>${categoryRows}</tbody>
  </table>

  <h2>Bảng kê chi tiết giao dịch</h2>
  <table>
    <thead>
      <tr>
        <th style="text-align:center;width:36px;">STT</th>
        <th style="text-align:center;width:82px;">Ngày</th>
        <th style="text-align:center;width:76px;">Loại</th>
        <th>Danh mục</th>
        <th>Ghi chú</th>
        <th style="text-align:right;">Số tiền</th>
      </tr>
    </thead>
    <tbody>${txRows}</tbody>
  </table>

  <div class="footer">
    Báo cáo được xuất tự động từ Ứng dụng Quản lý Chi tiêu Cá nhân (Gói Premium)
  </div>
</body>
</html>`;
  };

  const buildStyledExcelXml = () => {
    const exportedAt = new Date().toLocaleString('vi-VN');
    const netStyle = netBalance >= 0 ? 'sIncome' : 'sExpense';

    const catXmlRows =
      expenseStats.length === 0
        ? `<Row ss:Height="22"><Cell ss:MergeAcross="5" ss:StyleID="sCellCenter"><Data ss:Type="String">Chưa có khoản chi tiêu nào trong tháng này</Data></Cell></Row>`
        : expenseStats
            .map(
              (cat, i) => `
      <Row ss:Height="22">
        <Cell ss:StyleID="sCellCenter"><Data ss:Type="Number">${i + 1}</Data></Cell>
        <Cell ss:MergeAcross="2" ss:StyleID="sCellLeft"><Data ss:Type="String">${escapeXml(cat.name)}</Data></Cell>
        <Cell ss:StyleID="sExpense"><Data ss:Type="Number">${Math.round(cat.total)}</Data></Cell>
        <Cell ss:StyleID="sCellCenter"><Data ss:Type="String">${cat.percent}%</Data></Cell>
      </Row>`
            )
            .join('');

    const txXmlRows = transactions
      .map((tx, idx) => {
        const isInc = tx.type === 'INCOME';
        const rowStyleCenter = idx % 2 === 1 ? 'sCellCenterAlt' : 'sCellCenter';
        const rowStyleLeft = idx % 2 === 1 ? 'sCellLeftAlt' : 'sCellLeft';
        const amountStyle = isInc ? 'sIncome' : 'sExpense';
        const signedAmount = isInc ? Math.round(tx.amount) : -Math.round(tx.amount);

        return `
      <Row ss:Height="22">
        <Cell ss:StyleID="${rowStyleCenter}"><Data ss:Type="Number">${idx + 1}</Data></Cell>
        <Cell ss:StyleID="${rowStyleCenter}"><Data ss:Type="String">${escapeXml(formatDateVN(tx.transaction_date))}</Data></Cell>
        <Cell ss:StyleID="${isInc ? 'sTypeInc' : 'sTypeExp'}"><Data ss:Type="String">${isInc ? 'Thu nhập' : 'Chi tiêu'}</Data></Cell>
        <Cell ss:StyleID="${rowStyleLeft}"><Data ss:Type="String">${escapeXml(tx.category_name)}</Data></Cell>
        <Cell ss:StyleID="${amountStyle}"><Data ss:Type="Number">${signedAmount}</Data></Cell>
        <Cell ss:StyleID="${rowStyleLeft}"><Data ss:Type="String">${escapeXml(tx.note || '-')}</Data></Cell>
      </Row>`;
      })
      .join('');

    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:x="urn:schemas-microsoft-com:office:excel">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Font ss:Color="#1E293B" ss:FontName="Calibri" ss:Size="11"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="sTitle">
      <Font ss:Bold="1" ss:Color="#FFFFFF" ss:FontName="Calibri" ss:Size="15"/>
      <Interior ss:Color="#0D9488" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="sSub">
      <Font ss:Color="#334155" ss:FontName="Calibri" ss:Italic="1" ss:Size="10"/>
      <Interior ss:Color="#F0FDFA" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="sSection">
      <Font ss:Bold="1" ss:Color="#0F766E" ss:FontName="Calibri" ss:Size="11"/>
      <Interior ss:Color="#CCFBF1" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#0D9488" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sHeader">
      <Font ss:Bold="1" ss:Color="#FFFFFF" ss:FontName="Calibri" ss:Size="11"/>
      <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sCellCenter">
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sCellCenterAlt">
      <Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sCellLeft">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sCellLeftAlt">
      <Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sTypeInc">
      <Font ss:Bold="1" ss:Color="#15803D" ss:FontName="Calibri" ss:Size="10"/>
      <Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sTypeExp">
      <Font ss:Bold="1" ss:Color="#B91C1C" ss:FontName="Calibri" ss:Size="10"/>
      <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sIncome">
      <Font ss:Bold="1" ss:Color="#059669" ss:FontName="Calibri" ss:Size="11"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0 &quot;₫&quot;"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sExpense">
      <Font ss:Bold="1" ss:Color="#DC2626" ss:FontName="Calibri" ss:Size="11"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0 &quot;₫&quot;"/>
      <Borders>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#E2E8F0" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sSummaryLabel">
      <Font ss:Bold="1" ss:Color="#334155" ss:FontName="Calibri" ss:Size="11"/>
      <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Left" ss:Weight="1"/>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Right" ss:Weight="1"/>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Top" ss:Weight="1"/>
        <Border ss:Color="#CBD5E1" ss:LineStyle="Continuous" ss:Position="Bottom" ss:Weight="1"/>
      </Borders>
    </Style>
  </Styles>
  <Worksheet ss:Name="BaoCao_${escapeXml(monthKey)}">
    <Table>
      <Column ss:Width="46"/>
      <Column ss:Width="96"/>
      <Column ss:Width="88"/>
      <Column ss:Width="140"/>
      <Column ss:Width="130"/>
      <Column ss:Width="220"/>

      <Row ss:Height="34">
        <Cell ss:MergeAcross="5" ss:StyleID="sTitle"><Data ss:Type="String">BÁO CÁO CHI TIÊU ${escapeXml(formatMonthLabel(monthKey).toUpperCase())}</Data></Cell>
      </Row>
      <Row ss:Height="22">
        <Cell ss:MergeAcross="5" ss:StyleID="sSub"><Data ss:Type="String">Tài khoản: ${escapeXml(userName)}   |   Xuất lúc: ${escapeXml(exportedAt)}</Data></Cell>
      </Row>
      <Row ss:Height="10"/>

      <Row ss:Height="24">
        <Cell ss:MergeAcross="5" ss:StyleID="sSection"><Data ss:Type="String">1. TỔNG QUAN DÒNG TIỀN</Data></Cell>
      </Row>
      <Row ss:Height="24">
        <Cell ss:MergeAcross="3" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Tổng thu nhập</Data></Cell>
        <Cell ss:StyleID="sIncome"><Data ss:Type="Number">${Math.round(totalIncome)}</Data></Cell>
        <Cell ss:StyleID="sCellCenter"><Data ss:Type="String">${transactions.length} giao dịch</Data></Cell>
      </Row>
      <Row ss:Height="24">
        <Cell ss:MergeAcross="3" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Tổng chi tiêu</Data></Cell>
        <Cell ss:StyleID="sExpense"><Data ss:Type="Number">${Math.round(totalExpense)}</Data></Cell>
        <Cell ss:StyleID="sCellCenter"><Data ss:Type="String">${expenseStats.length} danh mục chi</Data></Cell>
      </Row>
      <Row ss:Height="24">
        <Cell ss:MergeAcross="3" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Chênh lệch tháng</Data></Cell>
        <Cell ss:StyleID="${netStyle}"><Data ss:Type="Number">${Math.round(netBalance)}</Data></Cell>
        <Cell ss:StyleID="sCellCenter"><Data ss:Type="String">${netBalance >= 0 ? 'Dương ngân sách' : 'Âm ngân sách'}</Data></Cell>
      </Row>
      <Row ss:Height="12"/>

      <Row ss:Height="24">
        <Cell ss:MergeAcross="5" ss:StyleID="sSection"><Data ss:Type="String">2. CƠ CẤU CHI TIÊU THEO DANH MỤC</Data></Cell>
      </Row>
      <Row ss:Height="24">
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">STT</Data></Cell>
        <Cell ss:MergeAcross="2" ss:StyleID="sHeader"><Data ss:Type="String">Danh mục</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Số tiền</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Tỷ lệ</Data></Cell>
      </Row>
      ${catXmlRows}
      <Row ss:Height="12"/>

      <Row ss:Height="24">
        <Cell ss:MergeAcross="5" ss:StyleID="sSection"><Data ss:Type="String">3. BẢNG KÊ CHI TIẾT GIAO DỊCH</Data></Cell>
      </Row>
      <Row ss:Height="26">
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">STT</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Ngày</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Loại</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Danh mục</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Số tiền (VNĐ)</Data></Cell>
        <Cell ss:StyleID="sHeader"><Data ss:Type="String">Ghi chú</Data></Cell>
      </Row>
      ${txXmlRows}
    </Table>
  </Worksheet>
</Workbook>`;
  };

  const handleOpenExport = () => {
    if (!isPremium) {
      Alert.alert(
        'Tính năng dành cho Premium',
        'Xuất báo cáo PDF / Excel là quyền lợi của gói Premium. Hãy vào tab Cá nhân để kích hoạt gói Premium trước nhé.'
      );
      return;
    }
    if (transactions.length === 0) {
      Alert.alert(
        'Chưa có dữ liệu',
        `Không có giao dịch nào trong ${formatMonthLabel(monthKey)} để xuất báo cáo.`
      );
      return;
    }
    setReportModalVisible(true);
  };

  const handleExportPdf = async () => {
    setExportingType('PDF');
    try {
      const html = buildPdfHtml();

      if (Platform.OS === 'web') {
        await Print.printAsync({ html });
        setReportModalVisible(false);
        return;
      }

      const printed = await Print.printToFileAsync({ html, base64: true });
      const fileName = `Bao_cao_chi_tieu_${monthKey}.pdf`;

      let shareUri = printed.uri;
      if (printed.base64) {
        shareUri = await writeCacheFile(fileName, printed.base64, true);
      }

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert('Đã tạo file PDF', `File đã được lưu tại: ${shareUri}`);
        return;
      }

      setReportModalVisible(false);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await Sharing.shareAsync(shareUri, {
        mimeType: 'application/pdf',
        dialogTitle: `Chia sẻ báo cáo PDF ${formatMonthLabel(monthKey)}`,
        UTI: 'com.adobe.pdf',
      });
    } catch (error: any) {
      console.error('Lỗi xuất PDF:', error);
      Alert.alert('Lỗi xuất PDF', error?.message || 'Không thể tạo file PDF lúc này.');
    } finally {
      setExportingType(null);
    }
  };

  const handleExportExcel = async () => {
    setExportingType('EXCEL');
    try {
      const excelXml = buildStyledExcelXml();
      const fileName = `Bao_cao_chi_tieu_${monthKey}.xls`;

      if (Platform.OS === 'web') {
        const g = globalThis as any;
        const blob = new g.Blob([excelXml], {
          type: 'application/vnd.ms-excel;charset=utf-8;',
        });
        const url = g.URL.createObjectURL(blob);
        const link = g.document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        g.URL.revokeObjectURL(url);
        setReportModalVisible(false);
        return;
      }

      const fileUri = await writeCacheFile(fileName, excelXml, false);
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert('Đã tạo file Excel', `File đã được lưu tại: ${fileUri}`);
        return;
      }

      setReportModalVisible(false);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await Sharing.shareAsync(fileUri, {
        mimeType: 'application/vnd.ms-excel',
        dialogTitle: `Chia sẻ báo cáo Excel ${formatMonthLabel(monthKey)}`,
        UTI: 'com.microsoft.excel.xls',
      });
    } catch (error: any) {
      console.error('Lỗi xuất Excel:', error);
      Alert.alert('Lỗi xuất Excel', error?.message || 'Không thể tạo file Excel lúc này.');
    } finally {
      setExportingType(null);
    }
  };

  const handleEditTransaction = (item: TransactionRow) => {
    navigation.navigate('Thêm', { editTransaction: item });
  };

  const handleDeleteTransaction = (item: TransactionRow) => {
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
              deleteTransactionById(item.id);
              loadMonthData();
            } catch (error) {
              console.error('Lỗi xóa giao dịch:', error);
              Alert.alert('Lỗi', 'Không thể xóa giao dịch.');
            }
          },
        },
      ]
    );
  };

  const maxFlow = Math.max(totalIncome, totalExpense, 1);
  const incomeBarWidth = Math.round((totalIncome / maxFlow) * 100);
  const expenseBarWidth = Math.round((totalExpense / maxFlow) * 100);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />
        }
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.headerTitle}>Giao dịch & Thống kê</Text>
            <Text style={styles.headerSub}>Theo dõi dòng tiền và xuất báo cáo</Text>
          </View>
          <TouchableOpacity
            style={[styles.exportBtn, !isPremium && styles.exportBtnLocked]}
            onPress={handleOpenExport}
          >
            <Ionicons
              name={isPremium ? 'document-text-outline' : 'lock-closed-outline'}
              size={16}
              color="#FFFFFF"
            />
            <Text style={styles.exportBtnText}>Xuất báo cáo</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.monthBar}>
          <TouchableOpacity
            style={styles.monthArrow}
            onPress={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
          >
            <Ionicons name="chevron-back" size={20} color={COLORS.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMonthKey(getCurrentMonthKey())}>
            <Text style={styles.monthText}>{formatMonthLabel(monthKey)}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.monthArrow}
            onPress={() => setMonthKey((prev) => shiftMonthKey(prev, 1))}
          >
            <Ionicons name="chevron-forward" size={20} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <View style={styles.summaryRow}>
            <View style={styles.summaryCol}>
              <Text style={styles.summaryLabel}>Thu nhập</Text>
              <Text style={[styles.summaryValue, { color: COLORS.income }]}>
                +{formatVND(totalIncome)}
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCol}>
              <Text style={styles.summaryLabel}>Chi tiêu</Text>
              <Text style={[styles.summaryValue, { color: COLORS.expense }]}>
                -{formatVND(totalExpense)}
              </Text>
            </View>
          </View>

          <View style={styles.netRow}>
            <Text style={styles.netLabel}>Chênh lệch tháng</Text>
            <Text
              style={[
                styles.netValue,
                { color: netBalance >= 0 ? COLORS.income : COLORS.expense },
              ]}
            >
              {netBalance >= 0 ? '+' : ''}
              {formatVND(netBalance)}
            </Text>
          </View>

          <View style={styles.compareWrap}>
            <View style={styles.compareRow}>
              <Text style={styles.compareLabel}>Thu</Text>
              <View style={styles.compareTrack}>
                <View
                  style={[
                    styles.compareFill,
                    {
                      width: `${totalIncome > 0 ? Math.max(incomeBarWidth, 6) : 0}%`,
                      backgroundColor: COLORS.income,
                    },
                  ]}
                />
              </View>
            </View>
            <View style={styles.compareRow}>
              <Text style={styles.compareLabel}>Chi</Text>
              <View style={styles.compareTrack}>
                <View
                  style={[
                    styles.compareFill,
                    {
                      width: `${totalExpense > 0 ? Math.max(expenseBarWidth, 6) : 0}%`,
                      backgroundColor: COLORS.expense,
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Cơ cấu chi tiêu theo danh mục</Text>

          {expenseStats.length === 0 ? (
            <Text style={styles.emptyChartText}>
              Chưa có khoản chi tiêu nào trong {formatMonthLabel(monthKey)}.
            </Text>
          ) : (
            <>
              <View style={styles.stackedBar}>
                {expenseStats.map((cat) => (
                  <View
                    key={cat.name}
                    style={{
                      flex: Math.max(cat.total, 1),
                      backgroundColor: cat.color,
                    }}
                  />
                ))}
              </View>

              <View style={styles.catList}>
                {expenseStats.map((cat) => (
                  <View key={cat.name} style={styles.catRow}>
                    <View style={styles.catLeft}>
                      <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                      <Text style={styles.catName} numberOfLines={1}>
                        {cat.name}
                      </Text>
                    </View>
                    <View style={styles.catRight}>
                      <Text style={styles.catAmount}>{formatVND(cat.total)}</Text>
                      <Text style={styles.catPercent}>{cat.percent}%</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>

        <View style={styles.filterHeader}>
          <Text style={styles.sectionTitle}>
            Lịch sử giao dịch ({filteredTransactions.length})
          </Text>
          <Text style={styles.hintText}>Chạm để sửa • Giữ để xóa</Text>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={COLORS.textSub} />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm theo danh mục, ghi chú, ngày..."
            placeholderTextColor="#94A3B8"
            value={searchText}
            onChangeText={setSearchText}
          />
          {searchText !== '' && (
            <TouchableOpacity onPress={() => setSearchText('')}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.filterRow}>
          {(
            [
              { key: 'ALL', label: 'Tất cả' },
              { key: 'EXPENSE', label: 'Chi tiêu' },
              { key: 'INCOME', label: 'Thu nhập' },
            ] as const
          ).map((item) => {
            const active = filterType === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilterType(item.key)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.listCard}>
          {filteredTransactions.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="document-text-outline" size={34} color="#CBD5E1" />
              <Text style={styles.emptyText}>Không có giao dịch phù hợp</Text>
            </View>
          ) : (
            filteredTransactions.map((item, idx) => (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.7}
                onPress={() => handleEditTransaction(item)}
                onLongPress={() => handleDeleteTransaction(item)}
                style={[
                  styles.txRow,
                  idx !== filteredTransactions.length - 1 && styles.txDivider,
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

      <Modal
        visible={reportModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setReportModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Xuất báo cáo {formatMonthLabel(monthKey)}
              </Text>
              <TouchableOpacity
                onPress={() => setReportModalVisible(false)}
                disabled={exportingType !== null}
              >
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalSummaryBox}>
              <Text style={styles.modalSummaryLine}>
                Số giao dịch: <Text style={styles.bold}>{transactions.length}</Text>
              </Text>
              <Text style={styles.modalSummaryLine}>
                Thu nhập:{' '}
                <Text style={[styles.bold, { color: COLORS.income }]}>
                  +{formatVND(totalIncome)}
                </Text>
              </Text>
              <Text style={styles.modalSummaryLine}>
                Chi tiêu:{' '}
                <Text style={[styles.bold, { color: COLORS.expense }]}>
                  -{formatVND(totalExpense)}
                </Text>
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.exportOptionCard, exportingType !== null && styles.btnDisabled]}
              onPress={() => void handleExportPdf()}
              disabled={exportingType !== null}
            >
              <View style={[styles.exportOptionIcon, { backgroundColor: '#FEE2E2' }]}>
                {exportingType === 'PDF' ? (
                  <ActivityIndicator size="small" color="#DC2626" />
                ) : (
                  <Ionicons name="document-text" size={24} color="#DC2626" />
                )}
              </View>
              <View style={styles.exportOptionInfo}>
                <Text style={styles.exportOptionTitle}>Xuất file PDF (.pdf)</Text>
                <Text style={styles.exportOptionSub}>
                  Báo cáo đẹp có màu sắc, bảng cơ cấu & chi tiết giao dịch
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.exportOptionCard, exportingType !== null && styles.btnDisabled]}
              onPress={() => void handleExportExcel()}
              disabled={exportingType !== null}
            >
              <View style={[styles.exportOptionIcon, { backgroundColor: '#DCFCE7' }]}>
                {exportingType === 'EXCEL' ? (
                  <ActivityIndicator size="small" color="#15803D" />
                ) : (
                  <Ionicons name="grid" size={24} color="#15803D" />
                )}
              </View>
              <View style={styles.exportOptionInfo}>
                <Text style={styles.exportOptionTitle}>Xuất file Excel (.xls)</Text>
                <Text style={styles.exportOptionSub}>
                  Bảng tính có khung viền, màu sắc, cột rộng & định dạng VNĐ
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setReportModalVisible(false)}
              disabled={exportingType !== null}
            >
              <Text style={styles.modalCloseText}>Đóng</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1 },
  contentContainer: { padding: 16, paddingBottom: 32 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  headerTitle: { fontSize: 21, fontWeight: '700', color: COLORS.text },
  headerSub: { fontSize: 12, color: COLORS.textSub, marginTop: 2 },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  exportBtnLocked: {
    backgroundColor: '#D97706',
  },
  exportBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },

  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  monthArrow: { padding: 4 },
  monthText: { fontSize: 15, fontWeight: '700', color: COLORS.text },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  summaryCol: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, height: 34, backgroundColor: '#E2E8F0' },
  summaryLabel: { fontSize: 12, color: COLORS.textSub, marginBottom: 4 },
  summaryValue: { fontSize: 16, fontWeight: '700' },
  netRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  netLabel: { fontSize: 13, fontWeight: '600', color: COLORS.textSub },
  netValue: { fontSize: 15, fontWeight: '700' },

  compareWrap: { gap: 8 },
  compareRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compareLabel: { width: 30, fontSize: 12, fontWeight: '600', color: COLORS.textSub },
  compareTrack: {
    flex: 1,
    height: 10,
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    overflow: 'hidden',
  },
  compareFill: { height: '100%', borderRadius: 999 },

  sectionTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text, marginBottom: 10 },
  emptyChartText: { fontSize: 13, color: COLORS.textSub, textAlign: 'center', paddingVertical: 14 },
  stackedBar: {
    flexDirection: 'row',
    height: 12,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#E2E8F0',
    marginBottom: 14,
  },
  catList: { gap: 10 },
  catRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  catLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 },
  catDot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  catName: { fontSize: 13, fontWeight: '600', color: COLORS.text, flex: 1 },
  catRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  catAmount: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  catPercent: {
    width: 38,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSub,
  },

  filterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  hintText: { fontSize: 11, color: '#94A3B8', marginBottom: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: COLORS.text },
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  filterChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  filterChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterChipText: { fontSize: 13, fontWeight: '600', color: COLORS.textSub },
  filterChipTextActive: { color: '#FFFFFF' },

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
  txAmount: { fontSize: 14, fontWeight: '700' },
  emptyBox: { alignItems: 'center', paddingVertical: 28 },
  emptyText: { fontSize: 13, color: COLORS.textSub, marginTop: 8 },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#1E293B' },
  modalSummaryBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  modalSummaryLine: { fontSize: 13, color: '#475569' },
  bold: { fontWeight: '700', color: '#1E293B' },
  exportOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    gap: 12,
  },
  exportOptionIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  exportOptionInfo: { flex: 1 },
  exportOptionTitle: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
  exportOptionSub: { fontSize: 12, color: '#64748B', marginTop: 2, lineHeight: 17 },
  modalCloseBtn: {
    marginTop: 4,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  modalCloseText: { fontSize: 14, fontWeight: '600', color: '#475569' },
  btnDisabled: { opacity: 0.6 },
});