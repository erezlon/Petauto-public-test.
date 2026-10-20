# Android test apps

There are two apps, built from the same code: **PetAuto** for pet owners (below)
and **PetAuto Clinic** for vets, clinic teams and PetAuto admins (see
[pilot.md](pilot.md)). Gradle builds them as the `owner` and `clinic` flavors
(`./gradlew assembleOwnerDebug assembleClinicDebug`); in a browser, add
`?variant=clinic` to the address to see the clinic app.

`mobile/` is the Android app for **pet owners**, built with Capacitor and React and
laid out like a health-fund (kupat holim) app. It talks to the PetAuto API; by
default that's the free test server at `https://petauto-demo-khpu.onrender.com`
(see [free-test-deploy.md](free-test-deploy.md)).

**Tabs:**

- **Home:**
  - a greeting, with message and notification icons;
  - a switcher between your pets, like switching family members;
  - a digital member card (photo, member number, chip, plan);
  - a card to ask the AI assistant about the selected pet;
  - a grid of services: medical file, vaccinations, AI assistant, care & weight, find a vet, emergency, lost pets, groups & parks, trainers, shop, plans, sponsoring;
  - reminders: vaccines and care tasks that are due or overdue (care tasks can be marked done right there);
  - the latest posts from the community.
- **Medical file** (per pet):
  - shortcuts to the AI assistant and to care & weight;
  - **Visits**, as a timeline: diagnosis, treatment, weight and vaccines.
  - **Vaccinations**, with due and overdue status.
  - **Privacy & sharing:** turn emergency access on or off, give a clinic access or revoke it, and see who viewed the file.
- **Shop:**
  - filter by pet (dog, cat, rabbit, bird, rodent, reptile) and by category (food, treats, toys, health, grooming, accessories, beds), or search;
  - a cart with free shipping from ₪199, checkout with a delivery address, and **test payments** (no card is charged on the test server);
  - your orders, with cancelling an unpaid order.
- **Community:**
  - **Feed:** post (optionally tagging a pet), comment, report a post, or delete your own.
  - **Groups:** dog-park chats near you (or in Jerusalem, Tel Aviv-Yafo or Haifa), community groups you can search, join, leave or start.
  - **Lost:** lost pets nearby ("I found this pet", "Message the owner"), your reports and finders' reports, and reporting a missing pet.
  - **Messages:** private one-to-one chat with other owners; you can block the other person.
- **More:**
  - your profile and pets (tap a pet to edit its details and photo, or remove it);
  - your shop orders and trainers nearby;
  - plans and coverage, with a price quote for your pet, and joining a plan;
  - sponsoring a shelter pet;
  - notifications;
  - clinics, and an emergency list of clinics open now;
  - privacy: a copy of your data and the AI assistant consent; e-mail verification, language, and log out.

**AI pet assistant** (per pet, opt-in):

- asks for consent first, because it sends the pet's profile, lifestyle answers and medical record to Anthropic;
- **Things to know:** a summary, breed notes, health points to watch (routine / soon / see a vet), lifestyle tips and next steps;
- **Lifestyle:** activity level, home, diet, walks, hours alone, who the pet lives with;
- a chat for questions about care and lifestyle. Answers are general guidance, not a diagnosis;
- needs `ANTHROPIC_API_KEY` on the server (see [free-test-deploy.md](free-test-deploy.md)); without it the screen says it isn't switched on.

**Care & weight** (per pet): recurring reminders (flea & tick, deworming, medication, grooming, nails, teeth) with "Done" moving them to the next date, and a weight log with a small chart.

**Trainers:** trainers near you, filtered by specialty, with a call button.

**Also:**

- **Pet profile photos:** pick one from the gallery or camera when adding a pet, or later from the medical file. The app shrinks it to at most 800 px on the longest side before uploading.
- **Languages:** 120 languages, chosen under More → Language (or on the login screen); the first launch follows the phone's language when the app has it. Hebrew, English and Arabic are written by hand; the other 117 are machine translations in `mobile/src/locales/<code>.json`, loaded only when chosen, and any missing line falls back to English. Right-to-left layout for Hebrew, Arabic, Persian, Urdu, Pashto, Sindhi, Sorani Kurdish, Uyghur, Yiddish and Dhivehi. The machine-translated languages show a note saying so. To change the English text, edit `src/i18n.ts` / `src/i18nExtra.ts`, run `node scripts/export-strings.mjs`, update the translations, and check them with `node scripts/check-locales.mjs`.
- **Anywhere in the world:** every "near" screen (vets, emergency, dog parks, trainers, lost pets) has **Near me**, the Israeli city chips (for users in Israel), the last city used, and **Other city…**, a search over 34,000 world cities (GeoNames). More → **Country and currency** sets your country and the currency prices are estimated in (charges stay in shekels; the shop delivers within Israel only). Phone numbers from any country are accepted (start with + and the country code).
- **Phone back button:** it moves back through the app's screens.
- **Logins:** they survive app restarts.
- **Reminder notifications:** vaccines a week before and on the due day, and care tasks on the day, at 10:00. They are scheduled on the phone (no push service), so they arrive with the app closed and survive a restart; the app re-syncs them whenever it opens. Switch them off in More. The app asks for notification permission once, after the first login.
- **Sleeping test server:** when the free server is waking up, the app shows "Connecting to PetAuto…" and retries reads and log-ins by itself (up to about two and a half minutes) instead of failing.
- **Older phones:** Android 7 and later (Chrome 64+ WebView); the build includes fallbacks for older WebViews.

**Not in this version:**

- vet and clinic-staff screens;
- rewards for lost pets (they need real payments);
- push notifications for messages: the app checks for new messages and notifications while it is open (reminders do arrive with the app closed).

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
npm run android:apk        # typecheck, build, sync into android/, then build both APKs
# → mobile/android/app/build/outputs/apk/owner/debug/app-owner-debug.apk   (PetAuto)
# → mobile/android/app/build/outputs/apk/clinic/debug/app-clinic-debug.apk (PetAuto Clinic)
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
