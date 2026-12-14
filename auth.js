import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { sheets, drive } from './_lib/google.js';

const MASTER_SHEET_ID = process.env.MASTER_SHEET_ID;
const TEMPLATE_SHEET_ID = process.env.TEMPLATE_SHEET_ID;
const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-key-change-me';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { action, phone, password, shopName, fullName } = req.body;

  if (!phone || !password) {
    return res.status(400).json({ error: 'Vui lòng nhập đầy đủ SĐT và mật khẩu.' });
  }

  try {
    // Kéo danh sách Users và Tenants từ Master Sheet
    const [usersRes, tenantsRes] = await Promise.all([
      sheets.spreadsheets.values.get({ spreadsheetId: MASTER_SHEET_ID, range: 'Users!A2:F' }),
      sheets.spreadsheets.values.get({ spreadsheetId: MASTER_SHEET_ID, range: 'Tenants!A2:G' })
    ]);

    const users = usersRes.data.values || [];
    const tenants = tenantsRes.data.values || [];

    // ==========================================
    // LUỒNG 1: ĐĂNG NHẬP (LOGIN)
    // ==========================================
    if (action === 'login') {
      // Cột Users: [0:User_ID, 1:Shop_ID, 2:Phone, 3:Password_Hash, 4:Full_Name, 5:Role]
      const userRow = users.find(row => row[2] === phone);
      if (!userRow) {
        return res.status(401).json({ error: 'Số điện thoại chưa được đăng ký.' });
      }

      const isMatch = await bcrypt.compare(password, userRow[3]);
      if (!isMatch) {
        return res.status(401).json({ error: 'Mật khẩu không chính xác.' });
      }

      // Tìm thông tin Shop tương ứng trong tab Tenants
      // Cột Tenants: [0:Shop_ID, 1:Shop_Name, 2:Owner_Phone, 3:Plan, 4:Expire_Date, 5:Sheet_File_ID, 6:Status]
      const shopRow = tenants.find(row => row[0] === userRow[1]);
      if (!shopRow) {
        return res.status(404).json({ error: 'Không tìm thấy dữ liệu cửa hàng.' });
      }

      // Kiểm tra trạng thái & Ngày hết hạn gói cước
      if (shopRow[6] !== 'Active') {
        return res.status(403).json({ error: 'Tài khoản cửa hàng đang tạm khóa. Vui lòng liên hệ hỗ trợ.' });
      }
      if (new Date(shopRow[4]) < new Date()) {
        return res.status(403).json({ error: `Gói sử dụng đã hết hạn vào ngày ${shopRow[4]}. Vui lòng gia hạn để tiếp tục.` });
      }

      // Tạo JWT Token chứa sẵn Sheet_File_ID của riêng shop này
      const token = jwt.sign(
        {
          userId: userRow[0],
          shopId: shopRow[0],
          name: userRow[4],
          role: userRow[5],
          sheetFileId: shopRow[5]
        },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.status(200).json({
        token,
        shopInfo: {
          shopName: shopRow[1],
          plan: shopRow[3],
          expireDate: shopRow[4],
          userName: userRow[4]
        }
      });
    }

    // ==========================================
    // LUỒNG 2: ĐĂNG KÝ SHOP MỚI (REGISTER)
    // ==========================================
    if (action === 'register') {
      if (!shopName || !fullName) {
        return res.status(400).json({ error: 'Vui lòng nhập tên cửa hàng và tên chủ shop.' });
      }

      // Kiểm tra trùng SĐT
      const existingUser = users.find(row => row[2] === phone);
      if (existingUser) {
        return res.status(400).json({ error: 'Số điện thoại này đã được đăng ký.' });
      }

      // 1. Nhân bản file Template_Shop_Sheet thành database riêng cho Shop mới
      const copyRes = await drive.files.copy({
        fileId: TEMPLATE_SHEET_ID,
        requestBody: {
          name: `CRM_Data_${phone}_${shopName}`
        }
      });
      const newSheetFileId = copyRes.data.id;

      // 2. Tạo thông tin Shop (Tặng 14 ngày dùng thử miễn phí)
      const shopId = 'SHOP_' + Date.now();
      const userId = 'USR_' + Date.now();
      const expireDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const passwordHash = await bcrypt.hash(password, 10);

      // 3. Ghi đồng thời vào 2 tab Tenants và Users của Master_System_Sheet
      await Promise.all([
        sheets.spreadsheets.values.append({
          spreadsheetId: MASTER_SHEET_ID,
          range: 'Tenants!A:G',
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [[shopId, shopName, phone, 'Trial_14_Days', expireDate, newSheetFileId, 'Active']]
          }
        }),
        sheets.spreadsheets.values.append({
          spreadsheetId: MASTER_SHEET_ID,
          range: 'Users!A:F',
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [[userId, shopId, phone, passwordHash, fullName, 'Owner']]
          }
        })
      ]);

      // 4. Cấp luôn JWT Token để vào thẳng trang chủ dùng ngay
      const token = jwt.sign(
        {
          userId,
          shopId,
          name: fullName,
          role: 'Owner',
          sheetFileId: newSheetFileId
        },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return res.status(200).json({
        token,
        shopInfo: {
          shopName,
          plan: 'Trial_14_Days',
          expireDate,
          userName: fullName
        }
      });
    }

    return res.status(400).json({ error: 'Hành động không hợp lệ.' });
  } catch (err) {
    console.error('Auth Error:', err);
    return res.status(500).json({ error: 'Lỗi kết nối máy chủ: ' + err.message });
  }
}
