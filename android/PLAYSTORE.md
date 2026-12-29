# Publishing Digital Keyboard to Google Play Store

This Android companion app (`com.savdevtech.digitalkeyboard`) is built automatically by GitHub Actions (`.github/workflows/build-android.yml`) into both:
- **`DigitalKeyboard.apk`** — direct installable Android app (free download on your website).
- **`DigitalKeyboard-playstore.aab`** — Google Play Store Android App Bundle (`targetSdk = 35`).

## Step 1: Create Your Permanent Play Store Signing Key (Do Once)
Google Play requires every release you upload to be signed with the same upload keystore. Never commit the `.jks` file to Git!

Run this on any PC (or in GitHub Codespaces) once:
```bash
keytool -genkey -v \
  -keystore digital-keyboard-upload.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias upload
```
Convert it to base64:
```bash
base64 -w 0 digital-keyboard-upload.jks > keystore.b64
```
Save `digital-keyboard-upload.jks` safely (e.g., Google Drive / password manager), then add these 4 secrets in **GitHub → Repo Settings → Secrets and variables → Actions**:
1. `ANDROID_KEYSTORE_BASE64` — contents of `keystore.b64`
2. `ANDROID_KEYSTORE_PASSWORD` — keystore password you chose
3. `ANDROID_KEY_ALIAS` — `upload`
4. `ANDROID_KEY_PASSWORD` — key password you chose

Once those 4 secrets are set, every `v*` release automatically builds a permanently Play Store–signed `DigitalKeyboard-playstore.aab`!

## Step 2: Google Play Console Checklist
- **Privacy Policy URL:** `https://savdev-tech.github.io/digital-keyboard/privacy.html`
- **Data Safety Form:** Select **No** ("Does your app collect or share any of the required user data types? → No").
- **App Category:** Tools
- **Closed Testing (Personal Accounts):** Add at least 12 testers for 14 days, then apply for Production access.
- **Reviewer Instructions:** Note that the app is a local Wi-Fi companion for the free open-source Windows app (`https://savdev-tech.github.io/digital-keyboard/`); reviewers can inspect the home screen, setup guide, saved laptops manager, and QR scanner without needing a paired PC.
