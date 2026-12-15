# Our Private Vault

A private, multi-user couple sanctuary for saving, organizing, viewing, and downloading full-resolution **photos** and **videos** across **Desktop, Laptop, Tablet, and Mobile** (with PWA "Add to Home Screen" support).

Built on the Cloudflare full-stack platform:
- **Cloudflare Workers + Static Assets** (Vite + React + Tailwind CSS + Hono)
- **Cloudflare D1** (SQLite database for users, vault config, media metadata, albums, and rate limiting)
- **Cloudflare R2** (Object storage for full-resolution photos, large multipart videos, and fast thumbnails)

---

## Features

- **Username + Password Authentication & Admin Controls**
  - **Admin ID**: `vasanth` (initial default password: `vasanth@2008` — seeded automatically on first launch in D1; recommended to change after first sign-in!).
  - **Admin Love ID Manager**: Create unlimited Love IDs (`username`, `displayName`, `password`), pause/enable or delete any Love ID (preserving uploaded photos/videos), and change passwords for **every ID** (including `vasanth` and all Love IDs).
  - PBKDF2-SHA256 password hashing (100,000 iterations) + HMAC-SHA256 `HttpOnly` session cookies via Web Crypto API, D1 brute-force rate limiting, and optional **Discreet Login Screen**.
- **Photos & Videos Saving (Any Size)**
  - Drag-and-drop on desktop/laptop or native multi-file gallery picker on mobile/tablet.
  - Automatic browser-side preview thumbnail generation so the gallery loads rapidly while originals stay untouched.
  - Automatic **R2 Chunked Multipart Uploads** (8 MiB chunks) for large HD/4K videos.
  - HTTP `206 Partial Content` Range streaming for smooth video seeking on iOS Safari, Android Chrome, and desktop browsers.
- **Full-Quality Download Options**
  - One-tap original file download from gallery cards and the fullscreen Lightbox (`Content-Disposition: attachment`).
  - Multi-select bulk **Download ZIP** (client-side zero-recompression packaging) and **Download Album**.
- **Cross-Platform Responsive Design**
  - Balanced chronological Masonry or Square Grid layouts adapting across 2, 3, 4, and 5 columns.
  - Mobile bottom navigation bar, swipe gestures in Lightbox, desktop keyboard shortcuts (`←` / `→` / `Esc` / `D` download / `F` favorite / `I` details), Dark (*Velvet Dusk*) & Light (*Champagne Light*) modes, and installable PWA manifest.

---

## Local Development

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Apply D1 migrations locally**
   ```bash
   npm run db:migrate:local
   ```

3. **Start local dev server (Vite + local Cloudflare Workers + local D1 & R2)**
   ```bash
   npm run dev
   ```

---

## Deploying to Cloudflare

1. **Authenticate Wrangler**
   ```bash
   npx wrangler login
   ```

2. **Create (or Auto-Provision) your D1 Database & R2 Bucket**
   `wrangler.jsonc` omits `database_id` so Wrangler 4 automatically connects to an existing `vault-db` / `vault-media` by name (or auto-provisions them when running `npx wrangler deploy` with create permissions). To create them manually beforehand:
   ```bash
   npx wrangler d1 create vault-db
   npx wrangler r2 bucket create vault-media
   ```

4. **Apply D1 Migrations to Production**
   ```bash
   npm run db:migrate:remote
   ```

5. *(Optional)* Set a fixed session signing secret:
   ```bash
   npx wrangler secret put SESSION_SECRET
   ```
   *(If omitted, a cryptographically random 256-bit secret is automatically generated and stored in D1 during initial bootstrap.)*

6. **Build & Deploy**
   ```bash
   npm run deploy
   ```

7. **Sign in to your live site** as `vasanth` / `vasanth@2008`, open **Manage Love IDs** to create private Love IDs or update passwords, and install the site to your phone/tablet home screen via "Add to Home Screen".
