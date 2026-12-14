import { verifyToken } from './_lib/verify.js';

const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL;

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Phiên đăng nhập hết hạn' });

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'SYNC_SHOP', sheetFileId: user.sheetFileId })
    });
    const data = await response.json();
    if (data.error) throw new Error(data.error);

    const customers = (data.customers || []).map((row, idx) => ({
      rowIndex: idx + 2,
      phone: String(row[0] || ''),
      name: row[1] || '',
      tier: row[2] || 'Mới',
      points: Number(row[3]) || 0,
      totalSpent: Number(row[4]) || 0,
      lastOrder: row[5] ? String(row[5]).split('T')[0] : '',
      notes: row[6] || ''
    }));

    const orders = (data.orders || []).map(row => ({
      id: row[0] || '',
      date: row[1] ? String(row[1]).split('T')[0] : '',
      phone: String(row[2] || ''),
      items: row[3] || '',
      amount: Number(row[4]) || 0,
      pointsEarned: Number(row[5]) || 0,
      pointsUsed: Number(row[6]) || 0,
      staff: row[7] || ''
    })).reverse();

    return res.status(200).json({ customers, orders });
  } catch (err) {
    return res.status(500).json({ error: 'Lỗi đồng bộ: ' + err.message });
  }
}
