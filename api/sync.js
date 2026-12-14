import { sheets } from './_lib/google.js';
import { verifyToken } from './_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = verifyToken(req);
  if (!user) {
    return res.status(401).json({ error: 'Phiên đăng nhập hết hạn' });
  }

  const spreadsheetId = user.sheetFileId;

  try {
    // Kéo đồng thời 2 tab Customers và Orders chỉ trong 1 lần gọi API
    const response = await sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: ['Customers!A2:G', 'Orders!A2:H']
    });

    const valueRanges = response.data.valueRanges || [];
    const rawCustomers = valueRanges[0]?.values || [];
    const rawOrders = valueRanges[1]?.values || [];

    // Chuyển đổi mảng dòng thành Object và lưu kèm rowIndex (dòng thực tế trên Sheet, bắt đầu từ 2)
    const customers = rawCustomers.map((row, idx) => ({
      rowIndex: idx + 2,
      phone: row[0] || '',
      name: row[1] || '',
      tier: row[2] || 'Mới',
      points: Number(row[3]) || 0,
      totalSpent: Number(row[4]) || 0,
      lastOrder: row[5] || '',
      notes: row[6] || ''
    }));

    // Đảo ngược mảng orders để đơn mới nhất lên đầu
    const orders = rawOrders.map(row => ({
      id: row[0] || '',
      date: row[1] || '',
      phone: row[2] || '',
      items: row[3] || '',
      amount: Number(row[4]) || 0,
      pointsEarned: Number(row[5]) || 0,
      pointsUsed: Number(row[6]) || 0,
      staff: row[7] || ''
    })).reverse();

    return res.status(200).json({
      customers,
      orders
    });
  } catch (err) {
    console.error('Sync Error:', err);
    return res.status(500).json({ error: 'Lỗi đồng bộ dữ liệu: ' + err.message });
  }
}
