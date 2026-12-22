# Attendance & Payroll: setup guide

An installable phone app for your staff:

- **Check-in that checks location:** employees can only check in within a set distance of the office.
- **Server time:** check-in times come from the server, not the phone's clock.
- **Employees see only their own records:** their attendance, hours and salary.
- **Owner tools:** a daily roll, monthly register, salary sheet and notices.

It runs on two free services:

- **Firebase** (from Google) stores the data and handles sign-in.
- **GitHub Pages** puts the app online at a web address.

The setup takes about 20 minutes.

---

## Step 1: Create the Firebase project

1. Go to <https://console.firebase.google.com> and sign in with a Google account.
2. Click **Create a project**. Name it (for example `staff-attendance`) and click through; Google Analytics is not needed.
3. **Turn on sign-in.**
   1. In the left menu, choose **Build → Authentication → Get started**.
   2. Under **Sign-in method**, choose **Email/Password**, switch on the first toggle and click **Save**.
4. **Create the database.**
   1. In the left menu, choose **Build → Firestore Database → Create database**.
   2. Pick a location near you (for India: `asia-south1 (Mumbai)`). This can't be changed later.
   3. Choose **Start in production mode** and click **Create**.
5. **Add the security rules.**
   1. In Firestore, open the **Rules** tab.
   2. Delete everything in the box and paste in the whole of `firestore.rules` from this project.
   3. Replace `owner@example.com` with the owner's email address, in lowercase.
   4. Click **Publish**.
6. **Register the web app.**
   1. Click the ⚙ gear next to *Project Overview* and choose **Project settings**.
   2. Under *Your apps*, click the **</>** (Web) icon, enter a nickname and click **Register app**. Do not tick Firebase Hosting.
   3. You'll see a block of code containing `const firebaseConfig = { apiKey: ..., ... }`. Copy those values into `config.js`. These values are not secret.
7. In `config.js`, set `OWNER_EMAIL` to the same email you put in the rules, in lowercase.

## Step 2: Put the app online (GitHub Pages)

1. In the GitHub repository, go to **Settings → Pages**.
2. Under *Build and deployment*, set **Source: Deploy from a branch**, **Branch: main**, folder **/ (root)**, and click **Save**.
3. After a minute or two the page shows your address, for example `https://yourname.github.io/staff-attendance/`.
4. **Allow sign-in from that address.**
   1. In Firebase, go to **Authentication → Settings → Authorized domains → Add domain**.
   2. Enter `yourname.github.io` (just the domain, without `https://` or the folder).

GitHub Pages is free only for **public** repositories. The code contains no passwords or secret keys, so it's safe to share. All the data stays in Firebase, protected by the rules.

## Step 3: First use (owner)

1. Open the app's address on your phone or computer.
2. Choose **Create account** and use the owner email.
3. Open the verification email Firebase sends you, click the link, then tap **I've verified** in the app.
4. **Set the office location.** Stand inside your office, open **Settings** and tap **Use my current location**.
   - **Allowed distance:** start with 150 m.
   - **Worst GPS accuracy allowed:** start with 150 m.
   - Tap **Save settings**.
5. Open **Employees** and add your staff with their monthly salary. Each person gets a 6-character link code.

## Step 4: Each employee

1. Send them the app's address and their link code.
2. They open the address on their phone and install it to the home screen:
   - **iPhone:** in Safari, tap **Share → Add to Home Screen**.
   - **Android:** in Chrome, tap **⋮ → Install app**.
3. In the app they tap **Create account** with their own email, enter the link code, and allow location when asked.
4. They're connected the next time you open your owner app (it links them automatically).

---

## How check-in is verified

- **Location:** the phone's GPS position must be within the allowed distance of the office, with good accuracy. The Firebase rules check this on the server too, so editing the app can't get around it.
- **Time:** check-in time is the server's clock, so changing the phone's time has no effect.
- **Check-out:** this works from anywhere, so people who forget can still check out. Check-outs away from the office are flagged in red on your **Today** screen.
- **Hours become marks automatically:** 6 hours or more is present and 3 hours or more is a half day. You can change both in Settings. Any mark you set yourself always wins.

**Limits to know:**

- The app checks location **when they tap Check in or Check out**. A web app can't track phones in the background, so it can't tell if someone leaves mid-day without checking out. That would need a native app from the App Store or Play Store.
- Determined people can fake GPS with special "mock location" apps, mostly on Android. The hour totals and the check-out location flags help you spot anything odd.
- Phones indoors sometimes report rough locations. If staff get "not precise enough" messages inside the office, raise **Worst GPS accuracy allowed** a little (for example to 200 m).

## Costs

Firebase's free plan (Spark) covers a small business easily: 50,000 reads and 20,000 writes a day. You won't be charged unless you upgrade the plan yourself.

## Google sign-in

1. Firebase console → **Build → Authentication → Sign-in method** → **Add new provider** → **Google**.
2. Switch on **Enable**, choose your email as the **support email**, and click **Save**.
3. `soravolt.github.io` must be listed under **Authentication → Settings → Authorized domains** (it already is).

Employees then tap **Continue with Google** and enter their link code, the same as with an email account.

## New web address: rssattendance.web.app (free)

1. Open **https://console.cloud.google.com/?cloudshell=true** with the same Google account
   (Cloud Shell is free and needs no card). Paste these one at a time:
   ```bash
   git clone https://github.com/SoraVolt/staff-attendance.git
   ```
   ```bash
   cd staff-attendance
   ```
   ```bash
   npx firebase-tools@13 login --no-localhost
   ```
   ```bash
   npx firebase-tools@13 hosting:sites:create rssattendance --project staff-attendance-b3af8
   ```
   ```bash
   npx firebase-tools@13 deploy --only hosting,firestore:rules --project staff-attendance-b3af8
   ```
2. Firebase → **Authentication → Settings → Authorized domains** → add `rssattendance.web.app`.

To publish later changes: in Cloud Shell, `cd staff-attendance && git pull`, then run the deploy line again.

## First sign-in on each device

The first time an employee signs in on a phone or computer, the app asks what the device is:
**My phone** (allows location, checks the distance to the office, shows how to add it to the home screen)
or **My office computer** (registers it for your approval). It asks only once per device;
**Set up this device again** at the bottom of their page repeats it.

## Correcting times

On the Today page, **Edit times** next to an office employee lets you change when they came in or left,
add a missing check-out or a whole entry, or delete a wrong one. Changed times are labelled "edited".

## Field staff

When adding or editing an employee, set **Works** to **In the field (marked by you)**. They don't check in;
you mark them on the Today page. **Mark the rest absent** marks everyone not yet marked or checked in.

## Check-in verification (free)

In the app: **Settings → Check-in verification**. Each can be switched on or off any time.

- **Office code:** employees type the 6-digit code shown on a screen at the office (it changes every
  30 seconds). Open it from **Open the office code screen** on your own phone, or put a spare phone or
  tablet at the office: type a spare Gmail address under **Office screen account**, then sign in on
  that device with **Continue with Google**. It only ever shows the code. Keep it plugged in.
- **Computer check-in:** office staff check in on their own office computer. Once, on that computer,
  the employee opens the app, signs in and taps **Register this computer**; you approve it on the
  **Employees** page. Every day at the office they tap **Get code** on their phone (it checks they are at
  the office) and type the code on their computer within 5 minutes.
- **I confirm each check-in:** check-ins wait on the Today page until you tap **Confirm** or **Reject**.

These need the latest `firestore.rules` published (the deploy above does it, or paste them by hand).

## Office internet check (optional)

Only on the paid Blaze plan. Set `NET_CHECK = true` in config.js first.

Only a server can see which internet connection a phone is using, so this part runs on
Firebase's servers (Cloud Functions). That needs the **Blaze (pay as you go)** plan. A small
team stays inside the free allowance, so it normally costs nothing, but a card is required.

1. Firebase console → bottom-left **Spark plan → Upgrade** → choose **Blaze** and add a card.
   Tip: in Google Cloud Billing → Budgets, set a budget of ₹100 to get an email if costs ever start.
2. Open **https://console.cloud.google.com/?cloudshell=true** with the same Google account.
   A terminal opens at the bottom of the page. Paste these one at a time and press Enter:

   ```bash
   git clone https://github.com/SoraVolt/staff-attendance.git
   ```
   ```bash
   cd staff-attendance
   ```
   ```bash
   npx firebase-tools@13 login --no-localhost
   ```
   (Open the link it shows, sign in, copy the code back into the terminal.)
   ```bash
   npx firebase-tools@13 hosting:sites:create rssattendance --project staff-attendance-b3af8
   ```
   (This reserves the web address **rssattendance.web.app**. Only needed once.)
   ```bash
   npx firebase-tools@13 deploy --only hosting,functions,firestore:rules --project staff-attendance-b3af8
   ```
   The first deploy takes 3–5 minutes. Answer **y** if asked to enable anything.
   This publishes the app at **https://rssattendance.web.app**, the office internet check, and
   the latest security rules (so you no longer paste them by hand).
   Then in Firebase → **Authentication → Settings → Authorized domains**, add `rssattendance.web.app`
   so sign-in works at the new address.
3. In the app, go to **Settings → Office internet check**. While connected to the office Wi-Fi,
   tap **Add the internet I'm on now** (once from your phone, once from a computer), then tick
   **Require the office internet for check-in**.

If your internet provider changes your office's address (common unless you have a "static IP"),
check-ins will be refused and the message shows the employee's address. Add the new address the
same way, or ask your provider for a static IP.

To update later after changes: in Cloud Shell, `cd staff-attendance && git pull` and run the deploy line again.
