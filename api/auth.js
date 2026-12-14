import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL;
const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-key-change-me';

async function callAppsScript(payload) {
  const res = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { action, phone, password, shopName, fullName } = req.body;
  if (!phone || !password) return res.status(400).json({ error: 'Vui lòng nhập đầy đủ SĐT và mật khẩu.' });

  try {
    const authData = await callAppsScript({ action: 'GET_AUTH_DATA' });
    if (authData.error) throw new Error(authData.error);

    const users = authData.users || [];
    const tenants = authData.tenants || [];

    // ĐĂNG NHẬP
    if (action === 'login') {
      const userRow = users.find(row => String(row[2]) === String(phone));
      if (!userRow) return res.status(401).json({ error: 'Số điện thoại chưa được đăng ký.' });

      const isMatch = await bcrypt.compare(password, userRow[3]);
      if (!isMatch) return res.status(401).json({ error: 'Mật khẩu không chính xác.' });

      const shopRow = tenants.find(row => row[0] === userRow[1]);
      if (!shopRow) return res.status(404).json({ error: 'Không tìm thấy dữ liệu cửa hàng.' });
      if (shopRow[6] !== 'Active') return res.status(403).json({ error: 'Tài khoản cửa hàng đang tạm khóa.' });
      if (new Date(shopRow[4]) < new Date()) return res.status(403).json({ error: `Gói sử dụng đã hết hạn (${shopRow[4]}).` });

      const token = jwt.sign(
        { userId: userRow[0], shopId: shopRow[0], name: userRow[4], role: userRow[5], sheetFileId: shopRow[5] },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.status(200).json({
        token,
        shopInfo: { shopName: shopRow[1], plan: shopRow[3], expireDate: shopRow[4], userName: userRow[4] }
      });
    }

    // ĐĂNG KÝ SHOP MỚI
    if (action === 'register') {
      if (!shopName || !fullName) return res.status(400).json({ error: 'Vui lòng nhập tên cửa hàng và tên chủ shop.' });
      if (users.find(row => String(row[2]) === String(phone))) {
        return res.status(400).json({ error: 'Số điện thoại này đã được đăng ký.' });
      }

      const shopId = 'SHOP_' + Date.now();
      const expireDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const passwordHash = await bcrypt.hash(password, 10);

      const regRes = await callAppsScript({
        action: 'REGISTER_SHOP',
        shopId, shopName, phone: "'" + phone, passwordHash, fullName, expireDate
      });
      if (regRes.error) throw new Error(regRes.error);

      const token = jwt.sign(
        { userId: 'USR_' + Date.now(), shopId, name: fullName, role: 'Owner', sheetFileId: regRes.sheetFileId },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.status(200).json({
        token,
        shopInfo: { shopName, plan: 'Trial_14_Days', expireDate, userName: fullName }
      });
    }

    return res.status(400).json({ error: 'Hành động không hợp lệ.' });
  } catch (err) {
    return res.status(500).json({ error: 'Lỗi kết nối máy chủ: ' + err.message });
  }
}
