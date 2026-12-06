# Collied Launcher

Personal Android home-screen launcher. UI is HTML/CSS/JS in a Capacitor WebView; a small Java layer
(`LauncherPlugin`, `MainActivity`) lists apps, caches icons, launches apps, opens App info, uninstalls and
listens for package changes. appId: `com.collied.launcher` (do not change).

## Build (GitHub Actions only)
Push to `main` or a tag `v*`. The workflow generates the Android project, writes the Java/resources via heredocs,
patches the manifest (HOME + LAUNCHER, permissions) and builds a debug APK. Tags `v*` also create a GitHub Release.
Download the APK from the run's Artifacts or from the Release.

## Test the web UI
    pip install playwright && python3 -m playwright install chromium
    python3 tests/ui_test.py
The native bridge is faked by `tests/mock-bridge.js`.

## Try it safely (without making it default)
1. Install the APK. Open "Collied Launcher" from your current launcher's app list. It runs as a normal app.
2. Press Home: Android may ask "Always / Just once". Choose **Just once** to try it.
3. To switch back: Settings > Apps > Default apps > Home app > pick your old launcher
   (or press Home and choose the old launcher when asked again).
4. To remove it as default: Settings > Apps > Collied Launcher > Clear defaults (or just pick the old launcher as above).

## Vivo battery settings (so the launcher is not killed)
- Settings > Battery > Background power consumption management > Collied Launcher > **Allow high background power consumption**
- Settings > Apps > Autostart > enable **Collied Launcher**
- Settings > Battery > Background power management: do not restrict it
- Recents screen: lock the app card (pull card down / tap lock) so "clear all" skips it
