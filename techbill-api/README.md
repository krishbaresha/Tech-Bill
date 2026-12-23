# TechBill Backend API (`techbill-api`)

NestJS 11 REST API and Socket.IO WebSocket server for **TechBill**, a multi-tenant POS, serial/IMEI inventory, and ERP SaaS platform.

---

## Tech Stack
* **Framework**: NestJS 11 (Node.js 22 LTS in production, 20+ supported)
* **ORM & Database**: Prisma 5 + PostgreSQL
* **Real-Time**: Socket.IO (`EventsGateway`)
* **Email / OTP**: Nodemailer (Resend SMTP `smtp.resend.com:465`)
* **Security & Licensing**: `@noble/ed25519`, Helmet, `@nestjs/throttler`, `cookie-parser`, `class-validator`, `bcrypt`
* **AI**: Groq SDK

---

## Prerequisites
* Node.js 20+
* npm 10+
* PostgreSQL 14+

---

## Local Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure `.env`
Copy `../.env.example` or create `.env` in `techbill-api/` with your PostgreSQL `DATABASE_URL` / `DIRECT_URL`, JWT secrets, `LICENSE_SIGNING_PRIVATE_KEY`, and `SMTP_*` credentials.

### 3. Sync Schema & Seed Demo Data
```bash
npx prisma generate
npx prisma db push
npm run db:seed
```

---

## Scripts

```bash
# Development (watch mode)
npm run start:dev

# Debug mode
npm run start:debug

# Production build
npm run build

# Run compiled production server
npm run start:prod
```

---

## Testing

```bash
# Unit tests
npm run test

# End-to-end tests
npm run test:e2e

# Coverage report
npm run test:cov
```

---

## Key Modules
* `auth` — JWT + HttpOnly refresh cookies, OTP verification
* `tenants`, `features`, `license`, `devices` — Multi-tenant isolation, feature gating, Ed25519 desktop licenses
* `inventory`, `suppliers`, `sales`, `returns`, `credit`, `expenses`, `reports` — Serial/IMEI stock, GRN, POS & online orders, accrual/cash reporting
* `restore-point` — `.techbill` Gzip/HMAC snapshots, 6-digit OTP backup email verification (`/restore-point/email/send-code` & `verify-code`), and 24h automated backup cron
* `notifications` — User alerts (`GET /notifications`, `PATCH /notifications/read-all`, `DELETE /notifications/clear`, `DELETE /notifications/:id`)
* `sync` — Offline desktop/PWA push & pull synchronization

---

## Health Check
* **Endpoint**: `GET /health`
* **Sample Response**:
  ```json
  {
    "status": "ok",
    "uptime": 612.4,
    "timestamp": "2026-12-23T12:00:00.000Z"
  }
  ```
