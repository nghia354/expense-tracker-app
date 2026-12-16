import * as SQLite from 'expo-sqlite';

export type TransactionType = 'expense' | 'income';

export interface NewTransaction {
  type: TransactionType;
  amount: number;
  category: string;
  note: string;
  date: string;
}
export const addTransaction = async (
  db: SQLite.SQLiteDatabase,
  tx: NewTransaction
): Promise<number> => {
  const result = await db.runAsync(
    `INSERT INTO transactions (type, amount, category, note, date)
     VALUES (?, ?, ?, ?, ?)`,
    [tx.type, tx.amount, tx.category, tx.note, tx.date]
  );
  return result.lastInsertRowId;
};