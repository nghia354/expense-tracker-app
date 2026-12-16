import React, { useEffect, useState } from 'react';
import { TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';

import { initDatabase, restoreFromCloud } from './src/database/db';
import { COLORS } from './src/theme/colors';
import { fetchBackendState, SyncUser } from './src/services/syncService';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import AddTransactionScreen from './src/screens/AddTransactionScreen';
import BudgetScreen from './src/screens/BudgetScreen';
import StatsScreen from './src/screens/StatsScreen';
import ProfileScreen from './src/screens/ProfileScreen';

const USER_STORAGE_KEY = '@expense_tracker_user';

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

  useEffect(() => {
    const loadSavedUser = async () => {
      try {
        const raw = await AsyncStorage.getItem(USER_STORAGE_KEY);
        if (!raw) {
          restoreFromCloud([]);
          setCurrentUser(null);
          return;
        }

        const savedUser: SyncUser = JSON.parse(raw);
        // Xác thực lại với Backend xem tài khoản có hợp lệ không
        const state = await fetchBackendState(savedUser.id);
        if (state?.user) {
          setCurrentUser(state.user);
          await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(state.user));
          const cloudTxs = Array.isArray(state.transactions) ? state.transactions : [];
          restoreFromCloud(cloudTxs);
        } else {
          await AsyncStorage.removeItem(USER_STORAGE_KEY);
          restoreFromCloud([]);
          setCurrentUser(null);
        }
      } catch {
        // Không xác thực được tài khoản -> xóa phiên cũ và ép về màn hình Đăng nhập
        await AsyncStorage.removeItem(USER_STORAGE_KEY);
        restoreFromCloud([]);
        setCurrentUser(null);
      } finally {
        setCheckingSession(false);
      }
    };
    void loadSavedUser();
  }, []);

  const handleAuthSuccess = async (user: SyncUser) => {
    setCurrentUser(user);
    await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  };

  const handleUserUpdated = async (updatedUser: SyncUser) => {
    setCurrentUser(updatedUser);
    await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(updatedUser));
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem(USER_STORAGE_KEY);
    restoreFromCloud([]);
    setCurrentUser(null);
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