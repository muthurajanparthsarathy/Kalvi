# Kalvi Placement — student app

The students' side of Kalvi Placement on their phones, talking to the same Kalvi server as the web app.

- **Home**: your journey (Interested → Registered → DPC verified → PC confirmed → Placed), what needs you, what's
  coming up, your drives and your registration.
- **Drives**: To answer · Ongoing · Closed · Others, each with its round tracker. The drive page shows where you
  stand, the rounds with their schedule, who can apply and the job description, and lets you **Accept / Decline**.
- **Inbox**: your notifications, Today / Earlier; tap one to open its drive.
- **Me**: who you are, your placement decision, registration progress and academics.
- **Registration**: the same four-section form as the web (Basic details · Education · Professional ·
  Certifications & resume). Drafts save by themselves; Submit checks everything and jumps to anything that needs
  fixing. After submitting it's read-only until Edit (while the placement cell keeps the window open). Documents
  upload from the camera, photos or files (PDF, JPG or PNG · max 2 MB; resume PDF only) and show their review status.

Expo SDK 57 · Expo Router · Reanimated · react-native-svg (illustrations drawn in code) · expo-image (sign-in
photos from Unsplash, free to use) · expo-document-picker / expo-image-picker (uploads) · TanStack Query ·
Instrument Sans.

## Run it

1. Start the Kalvi server from the repo root (`npm run dev`); it listens on port 4000.
2. Start the app:

   ```bash
   cd mobile-app
   npm install
   npx expo start
   ```

3. Scan the QR code with **Expo Go** on a phone on the same Wi-Fi as this computer.

The app finds the server on the same computer that serves the app (port 4000). If the phone can't connect:

- allow Node.js / port 4000 through the Windows firewall (private networks), or
- point it somewhere else: `EXPO_PUBLIC_API_URL=http://<ip>:4000/api npx expo start`.

**Me** shows the address the app is using at the bottom.

## Signing in

Students sign in with the email and password from their placement cell. On a dev server with the persona switcher
on (`ENABLE_PERSONA_SWITCHER=1`), **Try the demo student** signs in as the seeded demo student.

Accept / Decline are real: they record the answer and notify the placement cell, just like on the web.

## In a browser

```bash
npm run web
```

Then open http://localhost:8090. The server only accepts browser calls from the web app's origin, so this runs a
small proxy in front of Metro (see `scripts/web-preview.mjs`); its sign-in never replaces your Kalvi web login.

## Checks

```bash
npm run typecheck
npm run lint
npx expo-doctor
```
