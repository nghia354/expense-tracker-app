import React, { useCallback, useEffect, useState } from 'react';
import { AppState, TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';

import {
  hasUnsyncedData,
  initDatabase,
  markAllAsSynced,
  registerDbChangeListener,
  restoreFromCloud,
} from './src/database/db';
import { COLORS } from './src/theme/colors';
import {
  fetchBackendState,
  syncCurrentUserInBackground,
  SyncUser,
  triggerAutoSync,
  USER_STORAGE_KEY,
} from './src/services/syncService';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import AddTransactionScreen from './src/screens/AddTransactionScreen';
import BudgetScreen from './src/screens/BudgetScreen';
import StatsScreen from './src/screens/StatsScreen';
import ProfileScreen from './src/screens/ProfileScreen';

type RootTabParamList = {
  'Trang chủ': undefined;
  'Giao dịch': undefined;
  'Thêm': undefined;
  'Ngân sách': undefined;
  'Cá nhân': undefined;
};

initDatabase();

const Tab = createBottomTabNavigator<RootTabParamList>();

const getTabIconName = (
  routeName: keyof RootTabParamList,
  focused: boolean
): keyof typeof Ionicons.glyphMap => {
  if (routeName === 'Trang chủ') return focused ? 'home' : 'home-outline';
  if (routeName === 'Giao dịch') return focused ? 'swap-horizontal' : 'swap-horizontal-outline';
  if (routeName === 'Ngân sách') return focused ? 'pie-chart' : 'pie-chart-outline';
  if (routeName === 'Cá nhân') return focused ? 'person' : 'person-outline';
  return 'ellipse';
};

const renderTabBarIcon =
  (routeName: keyof RootTabParamList) =>
  ({ focused, color, size }: { focused: boolean; color: string; size: number }) => (
    <Ionicons name={getTabIconName(routeName, focused)} size={size} color={color} />
  );

function CenterAddButton({ onPress }: Readonly<{ onPress?: (e: any) => void }>) {
  return (
    <TouchableOpacity style={styles.centerBtnWrapper} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.centerBtn}>
        <Ionicons name="add" size={28} color="#FFFFFF" />
      </View>
    </TouchableOpacity>
  );
}

const renderCenterAddButton = (props: any) => <CenterAddButton onPress={props.onPress} />;
const renderEmptyLabel = () => null;

export default function App() {
  const [currentUser, setCurrentUser] = useState<SyncUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const handleLogout = useCallback(async () => {
    registerDbChangeListener(null);
    try {
      // Đẩy nốt dữ liệu chưa đồng bộ lên Backend trước khi xóa phiên cục bộ
      if (hasUnsyncedData()) {
        await syncCurrentUserInBackground();
      }
    } catch {
      // Bỏ qua nếu mất mạng lúc đăng xuất
    }
    await AsyncStorage.removeItem(USER_STORAGE_KEY);
    restoreFromCloud([]);
    markAllAsSynced();
    setCurrentUser(null);
  }, []);

  // 1. Mỗi lần mở mới / reload app đều xóa phiên cũ để ép đăng nhập lại
  useEffect(() => {
    const forceLoginOnLaunch = async () => {
      try {
        registerDbChangeListener(null);
        await AsyncStorage.removeItem(USER_STORAGE_KEY);
        restoreFromCloud([]);
        markAllAsSynced();
        setCurrentUser(null);
      } finally {
        setCheckingSession(false);
      }
    };
    void forceLoginOnLaunch();
  }, []);

  // 2. Sau khi đăng nhập: bật tự đồng bộ ngầm và tự đăng xuất khi thoát app ra nền
  useEffect(() => {
    if (!currentUser?.id) {
      registerDbChangeListener(null);
      return;
    }

    registerDbChangeListener(triggerAutoSync);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        void handleLogout();
      }
    });

    const interval = setInterval(() => {
      if (hasUnsyncedData()) {
        void syncCurrentUserInBackground();
      }
    }, 10000);

    return () => {
      registerDbChangeListener(null);
      appStateSub.remove();
      clearInterval(interval);
    };
  }, [currentUser?.id, handleLogout]);

  // Đăng nhập thành công: lưu phiên tạm trong lúc dùng và tải dữ liệu từ Backend về máy
  const handleAuthSuccess = async (user: SyncUser) => {
    setCheckingSession(true);
    try {
      let resolvedUser = user;
      await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));

      try {
        const state = await fetchBackendState(user.id);
        if (state?.user) {
          resolvedUser = state.user;
          await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(state.user));
        }
        const cloudTxs = Array.isArray(state?.transactions) ? state.transactions : [];
        restoreFromCloud(cloudTxs);
        markAllAsSynced();
      } catch (err) {
        console.warn('Chưa tải được dữ liệu từ Backend khi đăng nhập:', err);
      }

      setCurrentUser(resolvedUser);
    } finally {
      setCheckingSession(false);
    }
  };

  const handleUserUpdated = async (updatedUser: SyncUser) => {
    setCurrentUser(updatedUser);
    await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(updatedUser));
  };

  if (checkingSession) {
    return (
      <SafeAreaProvider>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaProvider>
    );
  }

  if (!currentUser) {
    return (
      <SafeAreaProvider>
        <LoginScreen onAuthSuccess={(user) => void handleAuthSuccess(user)} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Tab.Navigator
          backBehavior="history"
          screenOptions={({ route }) => ({
            headerShown: false,
            tabBarIcon: renderTabBarIcon(route.name),
            tabBarActiveTintColor: COLORS.primary,
            tabBarInactiveTintColor: '#94A3B8',
            tabBarStyle: styles.tabBar,
            tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
          })}
        >
          <Tab.Screen name="Trang chủ" component={HomeScreen} />
          <Tab.Screen name="Giao dịch" component={StatsScreen} />
          <Tab.Screen
            name="Thêm"
            component={AddTransactionScreen}
            options={{
              tabBarLabel: renderEmptyLabel,
              tabBarButton: renderCenterAddButton,
              tabBarStyle: { display: 'none' },
            }}
          />
          <Tab.Screen name="Ngân sách" component={BudgetScreen} />
          <Tab.Screen name="Cá nhân">
            {() => (
              <ProfileScreen
                currentUser={currentUser}
                onUserUpdated={(u) => void handleUserUpdated(u)}
                onLogout={() => void handleLogout()}
              />
            )}
          </Tab.Screen>
        </Tab.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F6FA',
  },
  tabBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    height: 68,
    paddingBottom: 10,
    paddingTop: 6,
    elevation: 8,
  },
  centerBtnWrapper: {
    top: -14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primary,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 6,
  },
});