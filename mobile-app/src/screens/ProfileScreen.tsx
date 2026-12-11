import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export default function ProfileScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Tài khoản & Đồng bộ</Text>
      <Text style={styles.sub}>Đăng nhập, Cloud Sync và gói Premium</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f5f6fa' },
  title: { fontSize: 20, fontWeight: 'bold', color: '#2f3640', marginBottom: 8 },
  sub: { fontSize: 14, color: '#718093' },
});