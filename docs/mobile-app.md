# Android test apps

There are two apps, built from the same code: **PetAuto** for pet owners (below)
and **PetAuto Clinic** for vets, clinic teams and PetAuto admins (see
[pilot.md](pilot.md)). Gradle builds them as the `owner` and `clinic` flavors
(`./gradlew assembleOwnerDebug assembleClinicDebug`); in a browser, add
`?variant=clinic` to the address to see the clinic app.

`mobile/` is the Android app for **pet owners**, built with Capacitor and React and
laid out like a health-fund (kupat holim) app: white cards on a light background,
one brand colour, large titles, a five-item tab bar, and an accessible focus
style. The clinic app shares the code and gets a side navigation rail and
two-pane screens on desktop-width windows (see [pilot.md](pilot.md)). It talks to the PetAuto API; by
default that's the free test server at `https://petauto-demo-khpu.onrender.com`
(see [free-test-deploy.md](free-test-deploy.md)).

**Tabs:**

- **Home:**
  - a greeting, with message and notification icons;
  - a switcher between your pets, like switching family members;
  - a digital member card (photo, member number, chip, plan) with a QR; tap it for a large QR and the numbers to show at the clinic's desk;
  - a card to ask the AI assistant about the selected pet;
  - a grid of services: medical file, vaccinations, AI assistant, care & weight, find a vet, emergency, lost pets, groups & parks, trainers, shop, plans, sponsoring;
  - **Needs your attention:** an unverified e-mail, an appointment still awaiting the clinic's confirmation, invoices to pay, a pet without a microchip number — each row opens the right screen;
  - reminders: vaccines and care tasks that are due or overdue (care tasks can be marked done right there);
  - the latest posts from the community.
- **Medical file** (per pet):
  - shortcuts to the AI assistant and to care & weight;
  - **Book a visit:** pick a clinic that already knows the pet (or search), a day in the next two weeks and a free slot from the clinic's opening hours; the clinic confirms, the next appointment shows on Home, and a reminder arrives the day before; "Add to calendar" gives an .ics file (on Android, files such as this and the CSV exports open the system share sheet);
  - **Visits**, as a timeline: diagnosis, treatment, weight and vaccines, with the clinic's photos and reports attached; a corrected visit shows both versions and the reason, and older visits load on demand.
  - **Vaccinations**, with due and overdue status, and a printable **vaccination certificate** (the rabies proof for a dog licence).
  - **Privacy & sharing:** turn emergency access on or off, give a clinic access (the first time, the app asks for your consent to the processing of medical data, in plain words) or revoke it, and see who viewed the file, in your language.
- **Shop:**
  - filter by pet (dog, cat, rabbit, bird, rodent, reptile) and by category (food, treats, toys, health, grooming, accessories, beds), or search;
  - a cart with free shipping from ₪199, checkout with a delivery address, and **test payments** (no card is charged on the test server);
  - your orders, with cancelling an unpaid order.
- **Community:**
  - **Feed:** post (optionally tagging a pet), comment, report a post, or delete your own.
  - **Groups:** dog-park chats near you (or in Jerusalem, Tel Aviv-Yafo or Haifa), community groups you can search, join, leave or start.
  - **Lost:** lost pets nearby ("I found this pet", "Message the owner"), your reports and finders' reports, and reporting a missing pet.
  - **Messages:** private one-to-one chat with other owners; you can block the other person.
- **More**, grouped into pets and care, payments and membership, finding help, account and settings, help and legal:
  - your profile and pets (tap a pet to edit its details and photo, or remove it);
  - **Help and support:** short answers to the common questions (the member card, sharing, booking, invoices, emergencies, data);
  - **Privacy:** a copy of your data, the AI consent, and deleting your account (a 30-day grace period during which you can cancel);
  - your shop orders and trainers nearby;
  - plans and coverage, with a price quote for your pet, and joining a plan;
  - sponsoring a shelter pet;
  - notifications;
  - clinics, and an emergency list of clinics open now;
  - **My appointments:** upcoming and past, cancel up to two hours before;
  - **My invoices:** invoices and receipts from your clinics, with online payment where the clinic allows it (test payments on the test server) and a printable copy;
  - privacy: a copy of your data and the AI assistant consent; e-mail verification, language, and log out;
  - **Legal and privacy:** the terms of use, privacy policy, health-file guidelines, community guidelines, the AI notice and **About** (version, server, data sources). The documents are drafts in Hebrew, English and Arabic (`mobile/src/legal/`) until a lawyer has reviewed them; the sign-up form links to them and shows a short "what happens with your data" summary. When the server's `TERMS_VERSION` or `PRIVACY_POLICY_VERSION` changes, users are asked to accept the new version before they can continue.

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

**Demo logins:** with `DEMO_LOGIN_ENABLED=true` on a DEMO_MODE server the welcome screen shows a "Try the demo as…" card that logs in as one of the five demo accounts without a password. Keep it off except while presenting.

**Disclaimers in context:** the health file, the emergency list, the AI assistant, the community composer, the trainers list and lost-pet notices each carry a short notice with a link to the relevant document.

**Not in this version:**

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

## Desktop app (macOS, Windows)

**PetAuto Clinic** also ships as a desktop app: an Electron window (`desktop/`)
around the clinic web app the server serves at `https://<server>/clinic`. It
needs the server to be reachable; nothing runs locally. If the free test server
is asleep, the app shows a "server not reachable" page and retries every 15 s.

**Download.** Open the latest successful **Desktop app** run on GitHub (Actions
tab; it runs on every `v*` tag, or start it by hand with _Run workflow_) and
download the artifact for your platform:

- `PetAuto-Clinic-macos`: a `.dmg` and a `.zip` each for Apple Silicon (`arm64`)
  and Intel (`x64`). Open the dmg and drag the app to Applications.
- `PetAuto-Clinic-windows`: an installer (`PetAuto-Clinic-<version>-win-x64.exe`)
  and a portable exe that runs without installing.

**The builds are unsigned**, so the OS warns the first time:

- macOS: right-click (Control-click) the app → **Open** → **Open**. Or, in a
  terminal: `xattr -dr com.apple.quarantine "/Applications/PetAuto Clinic.app"`.
- Windows SmartScreen: **More info** → **Run anyway**.

**Server address.** The app uses `https://petauto-demo-khpu.onrender.com` unless
told otherwise. Change it under **File → Server address…** (saved to
`settings.json` in the app's user-data folder, then the app reloads), or set the
`PETAUTO_SERVER` environment variable, which wins over the saved setting.

**Building it yourself.** Node 22, then `cd desktop && npm ci && npm start` to
run it; `npx electron-builder --mac` or `--win` on that OS produces the
installers in `desktop/dist/`.

## Web app and PWA

The same app also runs in a browser, served by the API server itself, and can
be installed from there like a desktop or phone app (a PWA):

- **Owners:** `https://<server>/app`
- **Clinics:** `https://<server>/clinic`

On the free test deployment that is `https://petauto-demo-khpu.onrender.com/app`
and `/clinic`; the Render server serves them after the next deploy (the Docker
images build the web app alongside the API and set `WEB_DIR=web`). Served from
the API's own address, the app talks to that server by default (no CORS entry
needed); **Server: …** on the login screen still lets you point it elsewhere.
Reminder notifications are an Android-app feature; the web app has no push.

To install it:

- **Chrome / Edge (desktop and Android):** open the address and click the
  install icon at the right end of the address bar ("Install PetAuto" /
  "Install PetAuto Clinic"); in Edge it is also under the **…** menu → **Apps →
  Install this site as an app**. On Android, Chrome offers "Add to Home screen".
- **Windows:** Edge → **…** → **Apps → Install this site as an app**, or Chrome's
  install icon. The app then appears in the Start menu like any other.
- **macOS, Safari:** **File → Add to Dock**. (Chrome and Edge on macOS: the
  address-bar install icon, as above.)
- **iPhone / iPad:** Safari → **Share** → **Add to Home Screen**.

The installed app opens in its own window, has its own icon (petrol for owners,
navy for clinics), keeps you logged in, and still opens when the network is
down (it then shows the last build and reconnects when it can; data is not
cached offline). It updates itself on the next start after a deploy.

To run it yourself: `npm run build` in `mobile/` produces `mobile/dist`; start
the API with `WEB_DIR=mobile/dist` (or copy the folder to `web/` next to the
server, the default). The API then also redirects `/` to `/app`. Without a web
build, the API behaves as before.

## Release builds

Signed release bundles and APKs come from the `release` job in
`.github/workflows/android.yml` once the signing secrets are set; locally,
`build.gradle` signs the release when `ANDROID_KEYSTORE_FILE` and the password
variables are in the environment. `docs/ship.md` has the keystore, the
`VITE_API_URL` build variable and the Play Store steps. Raise `versionCode`
and `versionName` in `mobile/android/app/build.gradle` (and the version in
`mobile/package.json`) for every release.
