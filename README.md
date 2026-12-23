# TechBill — Enterprise POS, Inventory & ERP SaaS

[![Production Frontend](https://img.shields.io/badge/Frontend-techbill.app-success.svg?style=flat-square)](https://techbill.app)
[![API Health](https://img.shields.io/badge/API-api.techbill.app-brightgreen.svg?style=flat-square)](https://api.techbill.app/health)
[![License](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

A multi-tenant Software-as-a-Service (SaaS) Point-of-Sale (POS), serial/IMEI inventory, and financial management platform built for mobile and electronics retailers. Supports web/PWA (`techbill.app` & `*.techbill.app`), offline queuing, real-time Socket.IO updates, and Tauri 2 desktop builds.

---

## Table of Contents

* [System Components](#system-components)
* [Tech Stack](#tech-stack)
* [Key Features](#key-features)
* [Hosting & Deployment](#hosting--deployment)
* [Getting Started (Local Development)](#getting-started-local-development)
* [Environment Variables](#environment-variables)
* [Database Architecture](#database-architecture)
* [Verification & Health Checks](#verification--health-checks)
* [License](#license)

---

## System Components

* **[`techbill-api`](./techbill-api/)** — NestJS 11 REST & WebSocket API with Prisma 5 ORM and PostgreSQL.
* **[`techbill-pos`](./techbill-pos/)** — React 18 + Vite SPA/PWA + Tauri 2 desktop client.

---

## Tech Stack

### Backend API (`techbill-api`)
* **Framework**: NestJS 11 (Node.js 22 LTS in production, 20+ supported)
* **ORM & Database**: Prisma 5 + PostgreSQL (local PostgreSQL on VM)
* **Real-Time**: Socket.IO WebSockets Gateway (`EventsGateway`)
* **Email / OTP**: Nodemailer (`smtp.resend.com`, SSL port 465)
* **Licensing & Security**: `@noble/ed25519` signed offline licenses, Helmet, `@nestjs/throttler`, `cookie-parser`, `class-validator`, `bcrypt`
* **AI Analytics**: Groq SDK

### Frontend Client (`techbill-pos`)
* **Framework**: React 18 + TypeScript + Vite 5
* **Desktop**: Tauri 2 (`@tauri-apps/api`)
* **State & Forms**: Zustand, React Hook Form + Zod
* **UI & Charts**: Tailwind CSS ("Stitch" dark theme), Lucide Icons, Recharts, Framer Motion, GSAP 3
* **Offline & PWA**: Dexie.js (IndexedDB offline sale queue) + `vite-plugin-pwa`
* **Testing**: Vitest + Testing Library, Playwright

---

## Key Features

### 1. Multi-Tenancy & Subdomain Routing
* Strict `tenantId` isolation enforced across API guards (`TenantGuard`, `TenantActiveGuard`, `FeatureGuard`) and Prisma queries.
* Wildcard tenant subdomains (`*.techbill.app`) and Platform Admin console for managing tenants, plans, feature overrides, and Ed25519 desktop licenses.

### 2. High-Speed Point of Sale (POS)
* Universal search across product names, brands, categories, and serial/IMEI numbers.
* Grouped Cart item cards with single-line serial chips (`+N more` expansion), duplicate-serial protection, and inline `Clear all` confirmation.
* Slide-over Checkout drawer (`F9` shortcut) with Online Order support, quick add-ons, owner invoice date override, and a Cash Received / Change calculator.
* Responsive bottom Cart drawer below `1024px`.

### 3. Inventory, GRN & Returns Fraud Control
* Unit-level serial/IMEI tracking (`in_stock`, `sold`, `return_pending`, `returned`, `damaged`, `reserved`).
* Goods Received Notes (GRN), Purchase Orders, Supplier Khata, and low-stock / dead-stock detection.
* Structured return workflow with configurable repeat-return fraud detection.

### 4. Restore Points & Verified Email Backup
* Encrypted, Gzip-compressed `.techbill` snapshots signed with HMAC-SHA256 (`GET /restore-point/download`, `POST /restore-point/apply`).
* 6-digit OTP email verification (`POST /restore-point/email/send-code` & `verify-code`) to permanently connect a real shopkeeper inbox (e.g. Gmail) for manual and automated 24-hour backups.

### 5. Real-Time Notifications & Offline Sync
* Live Socket.IO notifications with `All` / `Unread` filter tabs, `Mark all read`, individual dismiss (`DELETE /notifications/:id`), and `Clear all` (`DELETE /notifications/clear`).
* Offline sales queue in IndexedDB (`Dexie`) with automatic sync (`/sync/push`, `/sync/pull`).

---

## Hosting & Deployment

* **Frontend**: Vercel (`https://techbill.app` + `*.techbill.app`, auto-deploys from `origin/master`).
* **Backend & Database**: Oracle Cloud Always Free (`ap-hyderabad-1`, Ubuntu 22.04 LTS)
  * **Process Manager**: PM2 (`electrotrack-backend`)
  * **Reverse Proxy & SSL**: Caddy (automatic Let's Encrypt HTTPS for `https://api.techbill.app` and `https://demo-api.techbill.app`)
  * **PostgreSQL**: Local PostgreSQL (`techbill_db` for production, `techbill_demo_db` for isolated demo)
* **Backups & Git Safety**: VM backup directories (`vm_*/`), database dumps (`*.dump`, `*.sql`, `*.bak`, `*.tgz`), and `.techbill` snapshots are ignored in `.gitignore` and must never be committed.

---

## Getting Started (Local Development)

### Prerequisites
* Node.js 20+ (22 LTS recommended)
* PostgreSQL 14+

### 1. Installation
```bash
git clone https://github.com/krishbaresha/Tech-Bill.git
cd Tech-Bill

# Backend dependencies
cd techbill-api && npm install

# Frontend dependencies
cd ../techbill-pos && npm install
```

### 2. Database Setup & Seeding
Configure `techbill-api/.env` (see [Environment Variables](#environment-variables)), then sync the schema and seed demo tenants:
```bash
cd techbill-api
npx prisma db push
npx prisma db seed
```

### 3. Running Locally
```bash
# Terminal 1: Backend API (http://localhost:3000)
cd techbill-api && npm run start:dev

# Terminal 2: Frontend POS (http://localhost:5173)
cd techbill-pos && npm run dev
```

### 4. Production Builds
```bash
cd techbill-api && npm run build
cd ../techbill-pos && npm run build
```

---

## Environment Variables

### Backend (`techbill-api/.env`)
```env
PORT="3000"
NODE_ENV="development"
FRONTEND_URL="http://localhost:5173"
ALLOWED_ORIGINS="http://localhost:5173,https://techbill.app"

DATABASE_URL="postgresql://<user>:<password>@localhost:5432/techbill_db?schema=public"
DIRECT_URL="postgresql://<user>:<password>@localhost:5432/techbill_db?schema=public"

JWT_SECRET="<random-64-char-hex>"
JWT_REFRESH_SECRET="<random-64-char-hex>"
JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"
JWT_OTP_EXPIRES_IN="2m"

OTP_TTL_SECONDS="300"
OTP_LENGTH="6"
BCRYPT_ROUNDS="12"
LICENSE_SIGNING_PRIVATE_KEY="<ed25519-private-key-hex>"

SMTP_HOST="smtp.resend.com"
SMTP_PORT="465"
SMTP_SECURE="true"
SMTP_USER="resend"
SMTP_PASS="<resend-api-key>"
SMTP_FROM="TechBill Vault <noreply@techbill.app>"
```

### Frontend (`techbill-pos/.env`)
```env
VITE_API_URL="https://api.techbill.app"
VITE_WS_URL="https://api.techbill.app"
```

---

## Database Architecture

```
Tenant
  ├── User[] (role-based permissions)
  ├── Product[] (catalog & specs)
  │     └── InventoryUnit[] (IMEI/Serial, condition, cost, selling price)
  │           ├── SaleItem[]
  │           └── Return[]
  ├── Sale[] (online & offline invoices)
  ├── Notification[] (real-time alerts)
  └── ShopSettings (discount thresholds, invoice branding, verified autoBackupEmail)
```

---

## Verification & Health Checks

* **API Health**: `GET https://api.techbill.app/health`
  ```json
  {
    "status": "ok",
    "uptime": 1245.82,
    "timestamp": "2026-12-23T12:00:00.000Z"
  }
  ```
* **Frontend Unit Tests**:
  ```bash
  cd techbill-pos && npm test
  ```
* **Backend Tests**:
  ```bash
  cd techbill-api && npm test
  ```

---

## License

This project is licensed under the MIT License.
