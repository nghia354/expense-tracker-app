import React from 'react';
import { TouchableOpacity, View, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';

import { initDatabase } from './src/database/db';
import { COLORS } from './src/theme/colors';
import HomeScreen from './src/screens/HomeScreen';
import AddTransactionScreen from './src/screens/AddTransactionScreen';
import BudgetScreen from './src/screens/BudgetScreen';
import StatsScreen from './src/screens/StatsScreen';
import ProfileScreen from './src/screens/ProfileScreen';

initDatabase();

const Tab = createBottomTabNavigator();

const getTabIconName = (routeName: string, focused: boolean): keyof typeof Ionicons.glyphMap => {
  if (routeName === 'Trang chủ') return focused ? 'home' : 'home-outline';
  if (routeName === 'Giao dịch') return focused ? 'swap-horizontal' : 'swap-horizontal-outline';
  if (routeName === 'Ngân sách') return focused ? 'pie-chart' : 'pie-chart-outline';
  if (routeName === 'Cá nhân') return focused ? 'person' : 'person-outline';
  return 'ellipse';
};

const renderTabBarIcon =
  (routeName: string) =>
  ({ focused, color, size }: { focused: boolean; color: string; size: number }) => (
    <Ionicons name={getTabIconName(routeName, focused)} size={size} color={color} />
  );

// Nút (+) xanh ngọc nổi bật ở giữa thanh Tab
function CenterAddButton({ onPress }: { onPress?: (e: any) => void }) {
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
          <Tab.Screen name="Cá nhân" component={ProfileScreen} />
        </Tab.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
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