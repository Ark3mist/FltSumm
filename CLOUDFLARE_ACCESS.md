# Cloudflare Pages + Zero Trust Access Setup (User Tracking & Blocking)

This guide sets up **FltSumm** behind **Cloudflare Pages** and **Cloudflare Zero Trust Access** (Free plan, up to 50 users) so you can:
- Require pilots to sign in with an **Email One-Time PIN (OTP)**.
- **See who is using the app** (exact email, timestamp, IP, device) in Cloudflare Access Logs.
- **Block or revoke** any unwanted user immediately.
- Allow **7 days (1 week) of offline EFB operation** in Airplane Mode between online sign-ins.

---

## Step 1: Make the GitHub Repo Private & Disable GitHub Pages

1. Open `https://github.com/Ark3mist/FltSumm/settings`.
2. Go to **Pages** (left sidebar) → **Build and deployment** → click the `...` menu or **Unpublish site** so the old public GitHub Pages URL is shut down.
3. Go to **General** → scroll to **Danger Zone** → **Change repository visibility** → **Make private**.

---

## Step 2: Deploy on Cloudflare Pages (Free)

1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Go to **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Authorize GitHub and select your private repository **`Ark3mist/FltSumm`**.
4. Configure the build settings:
   - **Production branch:** `main`
   - **Framework preset:** `None`
   - **Build command:** *(leave blank)*
   - **Build output directory:** `/`
5. Click **Save and Deploy**.
6. Once deployed, note your URL (e.g., `https://fltsumm.pages.dev`). Every future `git push` to `main` deploys automatically.

---

## Step 3: Enable Cloudflare Zero Trust Access (Free up to 50 Users)

1. In the Cloudflare Dashboard, open **Zero Trust** (left sidebar) and choose a team name (free plan).
2. Go to **Settings → Authentication → Login methods** and confirm **One-time PIN** is enabled (enabled by default — no external IdP needed).
3. Go to **Access → Applications → Add an application → Self-hosted**:
   - **Application name:** `FltSumm EFB`
   - **Session Duration:** **`1 week (168h)`** *(matches FltSumm's 7-day offline EFB window)*
   - **Application domain:** `fltsumm.pages.dev` *(your exact Pages domain)*
4. Add your **Access Policies**:
   - **Policy 1 — Allow Approved Pilots:**
     - **Policy name:** `Approved Pilots`
     - **Action:** `Allow`
     - **Include:** `Emails` (list approved pilot emails) *or* `Emails ending in` (e.g. `@malaysiaairlines.com`)
   - **Policy 2 — Block Unwanted Users** *(evaluated above Allow, or whenever you want to ban someone)*:
     - **Policy name:** `Blocked Users`
     - **Action:** `Block`
     - **Include:** `Emails` → add any email you want to block.
5. Click **Save application**.

---

## Step 4: How to See Who Is Using the App & Block Someone

- **See who is using FltSumm:**
  - Go to **Zero Trust → Logs → Access**. You will see every sign-in attempt, user email, timestamp, IP address, country, and allow/block status.
- **Block an unwanted user immediately:**
  1. Open **Zero Trust → Access → Applications → FltSumm EFB → Policies**.
  2. Add their email to your **Block** policy (or remove them from the **Allow** policy) and save.
  3. Click **Revoke active sessions** on the application (or under **Zero Trust → My Team → Users**) so their `CF_Authorization` cookie is invalidated immediately. The next time their EFB goes online, FltSumm's Service Worker and `/cdn-cgi/access/get-identity` check will immediately lock them out.

---

## How the 7-Day Offline EFB Window Works

- When a pilot signs in while online, FltSumm verifies `/cdn-cgi/access/get-identity` and records their email + timestamp locally (`fltsumm_auth_session_v1`).
- In Airplane Mode / offline cockpits, FltSumm remains **100% functional for 7 days**.
- You can view your signed-in email, remaining offline days, **Re-verify Now**, or **Sign Out** anytime under **Tab 5 (Settings) → Access & Session**.
- After 7 days without an online check, FltSumm shows the **Weekly Re-Authentication Required** screen until the iPad reconnects and verifies with Cloudflare Access (all saved flight logs and history remain intact).
