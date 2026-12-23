# BlueMoon Playwright E2E Suite

Bộ kiểm thử End-to-End tự động bằng Playwright (Chromium Desktop `1440×900` + Mobile `390×844`) cho toàn bộ 13 module và 5 vai trò RBAC.

> **Quan trọng:** Chỉ chạy trên **database kiểm thử riêng** (ví dụ `bluemoon_e2e`), không chạy trên DB dữ liệu thật vì `seed-data.js` tạo tài khoản, hóa đơn, thanh toán và phản ánh giả lập.

## 1. Cài đặt

```bash
cd e2e
cp -n .env.example .env.e2e
# Điền mật khẩu test (>= 12 ký tự) khớp BOOTSTRAP_ADMIN_PASSWORD của backend test
npm install
npx playwright install chromium
```

## 2. Chạy ứng dụng test (Backend + Frontend + PostgreSQL 16)

- Backend lắng nghe `http://localhost:8088` (đã chạy Flyway `V1`–`V14`, có `PDF_FONT_PATH`, `VIETQR_SIMULATION_ENABLED=true`).
- Frontend lắng nghe `http://localhost:5173` (proxy `/api` → `http://localhost:8088`).
- Kiểm tra: `curl http://localhost:8088/api/health` trả `{"status":"UP","database":"UP"}`.

## 3. Lệnh chạy test

```bash
# Seed dữ liệu kiểm thử (tự chạy trong auth.setup.js khi npm test)
npm run seed

# Chạy toàn bộ suite (setup + desktop + mobile)
npm test

# Chỉ smoke tests (@smoke)
npm run test:smoke

# Chỉ desktop hoặc mobile
npm run test:desktop
npm run test:mobile

# Chế độ debug UI / headed
npm run test:ui
npm run test:headed

# Mở báo cáo HTML
npm run report
```

## 4. Lưu ý thiết kế

- **`fullyParallel: false`, `workers: 1`**: Khớp cơ chế `business_lock` tuần tự hóa mọi thao tác ghi của backend.
- **Storage states**: `auth.setup.js` lưu token đăng nhập từng vai trò tại `e2e/.auth/<role>.json` (được `.gitignore`).
- **Run ID**: Mọi dữ liệu tạo mới trong test đều gắn suffix `runId` để chạy lặp lại nhiều lần không đụng unique constraint.
