# Android test app

`mobile/` is the Android app for **pet owners**, built with Capacitor and React and
laid out like a health-fund (kupat holim) app. It talks to the PetAuto API; by
default that's the free test server at `https://petauto-demo-khpu.onrender.com`
(see [free-test-deploy.md](free-test-deploy.md)).

**Tabs:**

- **Home:**
  - a greeting, with message and notification icons;
  - a switcher between your pets, like switching family members;
  - a digital member card (photo, member number, chip, plan);
  - a grid of services;
  - reminders for vaccines that are due or overdue;
  - the latest posts from the community.
- **Medical file** (per pet):
  - **Visits**, as a timeline: diagnosis, treatment, weight and vaccines.
  - **Vaccinations**, with due and overdue status.
  - **Privacy & sharing:** turn emergency access on or off, give a clinic access or revoke it, and see who viewed the file.
- **Community:**
  - **Feed:** post (optionally tagging a pet), comment, report a post, or delete your own.
  - **Messages:** private one-to-one chat with other owners. Start one from a post or a lost-pet report; you can block the other person.
- **Lost pets:**
  - **Nearby:** lost pets near you, with "I found this pet" and "Message the owner".
  - **My reports:** your reports, finders' reports on them (accept or reject), and closing a report.
  - **Report lost:** a form for reporting a missing pet.
- **More:**
  - your profile and pets;
  - plans and coverage, with a price quote for your pet, and joining a plan;
  - sponsoring a shelter pet;
  - notifications;
  - clinics, and an emergency list of clinics open now;
  - e-mail verification, a copy of your data, language, and log out.

**Also:**

- **Pet profile photos:** pick one from the gallery or camera when adding a pet, or later from the medical file. The app shrinks it to at most 800 px on the longest side before uploading.
- **Languages:** Hebrew, English and Arabic, with right-to-left layout for Hebrew and Arabic.
- **Phone back button:** it moves back through the app's screens.
- **Logins:** they survive app restarts.

**Not in this version:**

- vet and clinic-staff screens;
- rewards for lost pets (they need real payments);
- push notifications: the app checks for new messages and notifications while it is open.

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
