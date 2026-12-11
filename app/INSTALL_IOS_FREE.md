# Install SANA on iPhone with a FREE Apple ID

Builds the app locally with Xcode and your free Apple ID — no $99 Developer
account. Tradeoff: the app's signing certificate **expires after 7 days**, so you
re-run the build to reinstall. (Free Apple IDs also allow max 3 sideloaded apps.)

Remember: the app is the face; SANA's brain is on the Mac. The backend
(`run_mac.sh`) and tunnel (`run_tunnel.sh`) must be running for the app to work.

## One-time prerequisites

1. **Xcode** — install from the Mac App Store (large download). Open it once,
   accept the license, let it install components. Then:
   ```bash
   sudo xcodebuild -license accept
   ```
2. **CocoaPods**:
   ```bash
   brew install cocoapods
   ```
3. **Add your free Apple ID to Xcode**: Xcode → Settings → Accounts → "+" → Apple ID.
4. **Enable Developer Mode on the iPhone**: Settings → Privacy & Security →
   Developer Mode → toggle on → restart the phone.
5. **Config present**: make sure `app/src/config.js` exists with your ngrok URL +
   API key (same file you made for Expo Go).

## Build & install

```bash
cd ~/Downloads/sana-repo/app
npm install
npx expo prebuild -p ios          # generates the native ios/ project (gitignored)
open ios/*.xcworkspace             # opens Xcode
```

In Xcode (one-time signing setup):
- Select the project in the left sidebar → the app **target** → **Signing & Capabilities**.
- Check **Automatically manage signing**.
- **Team** → pick your Apple ID (Personal Team).
- **Bundle Identifier** → `com.krishnar.sana` (must be globally unique; if Xcode
  complains it's taken, change it, e.g. `com.krishnar.sana1`).
- Set the build to **Release** so it runs without the Metro dev server:
  Product → Scheme → Edit Scheme → Run → Build Configuration → **Release**.

Then:
- Plug in the iPhone (trust the computer if prompted).
- Pick your iPhone in Xcode's device dropdown (top bar).
- Press **Run** (▶).

On the iPhone after it installs:
- Settings → General → **VPN & Device Management** → tap your Apple ID profile → **Trust**.
- Launch SANA. With the backend + tunnel up, it works just like Expo Go did, but
  as a standalone app icon.

## Reinstalling every 7 days

When it stops launching, just rebuild:

```bash
cd ~/Downloads/sana-repo/app
npx expo run:ios --device --configuration Release
```

(`expo run:ios` reuses the signing you set in Xcode, so after the first time this
one command is all you need.)

## Troubleshooting

- **"Untrusted Developer"** on launch → do the Trust step above.
- **"Failed to register bundle identifier"** → the bundle id is taken; change it
  in Xcode signing to something unique.
- **App opens but chat fails** → backend or tunnel is down, or the key in
  `config.js` doesn't match `backend/.env`. Check
  `https://your-domain.ngrok-free.app/health/tools` in a browser.
- **Developer Mode missing on iPhone** → it only appears after you've plugged the
  phone into Xcode at least once; reconnect and look again.
