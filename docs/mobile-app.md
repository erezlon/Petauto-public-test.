# Android test app

`mobile/` is a small Android app for **pet owners**, built with Capacitor and
React. It talks to the PetAuto API; by default that's the free test server at
`https://petauto-demo-khpu.onrender.com` (see [free-test-deploy.md](free-test-deploy.md)).

**What it does:**

- Log in and create an account.
- **My pets:** list your pets and add new ones.
- **Pet details:** a pet's profile and its vet visits, including diagnosis, treatment, weight and vaccinations. The records are decrypted by the API and shown read-only.
- **Clinics:** clinics near you (using the phone's location) or near Jerusalem, Tel Aviv-Yafo or Haifa, with distance, open-now status and a call button.
- **Account:** your details, language and log out.
- **Languages:** Hebrew, English and Arabic, with right-to-left layout for Hebrew and Arabic.
- Logins survive app restarts, and expired sessions renew automatically.

Not in this first version:

- vet and clinic-staff screens;
- lost-pet reports and rewards;
- memberships and sponsorship;
- the social feed;
- photo uploads.

The API already supports all of these.

## Install on a phone

1. Get the APK. Either:
   - download the **PetAuto-test-apk** artifact from the latest successful **Android app** run on GitHub (Actions tab), and unzip it; or
   - use one sent to you directly.
2. Copy it to the phone and open it. Android asks you to allow installing apps from
   that source (your browser or file manager); allow it once.
3. Open **PetAuto**. The free server sleeps when idle, so the first login can take
   up to a minute.

This is a **debug-signed test build**: fine for sideloading, not for Google Play.
Every build machine, including each GitHub Actions run, signs with its own
debug key. Android won't update an app with a differently signed one, so
uninstall the old PetAuto before installing a newer APK (you'll need to log in
again).

## Pointing the app at another server

On the login screen, tap **Server: …** at the bottom, enter the API address, and
save. It must be **https**: Android blocks plain `http` by default, and this app
doesn't turn that off.

## Building it yourself

You need Node 22, JDK 21 and the Android SDK (platform 36).

```sh
cd mobile
npm ci
npm run android:apk        # typecheck, build, sync into android/, then gradle assembleDebug
# → mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

`npm run dev` runs the same app in a desktop browser. The browser enforces CORS,
so start the API with `CORS_ORIGINS=http://localhost:5173`. Inside the Android app,
requests go through Capacitor's native HTTP layer, so the API needs no CORS entry
for the app.

## Release builds (later)

For Google Play you need:

1. A release keystore, kept out of the repository (for example as a CI secret).
2. A `signingConfigs.release` block in `mobile/android/app/build.gradle`.
3. Build with `./gradlew bundleRelease` to produce an `.aab`.
4. Raise `versionCode` and `versionName` in `mobile/android/app/build.gradle` for every release.
