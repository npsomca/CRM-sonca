import { verifyToken } from './_lib/verify.js';

const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Phiên đăng nhập hết hạn' });

  const { type, payload } = req.body;

  try {
    if (type === 'ADD_ORDER') {
      const response = await fetch(APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_ORDER',
          sheetFileId: user.sheetFileId,
          staffName: user.name,
          isNewCustomer: payload.isNewCustomer,
          customer: { ...payload.customer, phone: "'" + payload.customer.phone },
          order: payload.order
        })
      });
      const data = await response.json();
      if (data.error) throw new Error(data.error);

      return res.status(200).json({ success: true, rowIndex: data.rowIndex });
    }
    return res.status(400).json({ error: 'Thao tác không hợp lệ' });
  } catch (err) {
    return res.status(500).json({ error: 'Lỗi lưu dữ liệu: ' + err.message });
  }
}
