import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export default function StatsScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Biểu đồ Thống kê</Text>
      <Text style={styles.sub}>Phân tích chi tiêu và xuất báo cáo PDF / Excel</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f5f6fa' },
  title: { fontSize: 20, fontWeight: 'bold', color: '#2f3640', marginBottom: 8 },
  sub: { fontSize: 14, color: '#718093' },
});