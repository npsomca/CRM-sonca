import { sheets } from './_lib/google.js';
import { verifyToken } from './_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = verifyToken(req);
  if (!user) {
    return res.status(401).json({ error: 'Phiên đăng nhập hết hạn' });
  }

  const { type, payload } = req.body;
  const spreadsheetId = user.sheetFileId;

  try {
    if (type === 'ADD_ORDER') {
      const { isNewCustomer, customer, order } = payload;

      // 1. Luôn ghi thêm 1 dòng đơn hàng mới vào tab Orders
      const appendOrderPromise = sheets.spreadsheets.values.append({
        spreadsheetId,
        range: 'Orders!A:H',
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [[
            order.id,
            order.date,
            customer.phone,
            order.items,
            order.amount,
            order.pointsEarned,
            order.pointsUsed,
            user.name
          ]]
        }
      });

      // 2. Xử lý tab Customers (Thêm dòng mới hoặc Cập nhật dòng cũ)
      let customerPromise;
      if (isNewCustomer) {
        customerPromise = sheets.spreadsheets.values.append({
          spreadsheetId,
          range: 'Customers!A:G',
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [[
              customer.phone,
              customer.name,
              customer.tier,
              customer.points,
              customer.totalSpent,
              customer.lastOrder,
              customer.notes
            ]]
          }
        });
      } else {
        customerPromise = sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `Customers!B${customer.rowIndex}:G${customer.rowIndex}`,
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [[
              customer.name,
              customer.tier,
              customer.points,
              customer.totalSpent,
              customer.lastOrder,
              customer.notes
            ]]
          }
        });
      }

      const [, custRes] = await Promise.all([appendOrderPromise, customerPromise]);

      // Nếu là khách mới, trích xuất chính xác số dòng (rowIndex) vừa được Google Sheet tạo ra
      let assignedRowIndex = customer.rowIndex;
      if (isNewCustomer && custRes.data?.updates?.updatedRange) {
        const match = custRes.data.updates.updatedRange.match(/!A(\d+):/);
        if (match) assignedRowIndex = Number(match[1]);
      }

      return res.status(200).json({
        success: true,
        rowIndex: assignedRowIndex
      });
    }

    return res.status(400).json({ error: 'Loại thao tác không hợp lệ' });
  } catch (err) {
    console.error('Action Error:', err);
    return res.status(500).json({ error: 'Lỗi lưu dữ liệu: ' + err.message });
  }
}
