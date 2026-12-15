# Offidia for Android

The Capacitor app bundles the Offidia editor. Use **Edit** to edit a document or change a page's favorites status. Open the workspace name in the sidebar, or use **More → Document settings**, to switch documents. Choose **Connect to cloud / file / WebDAV…** for connection and sync actions. **Open file as new document…** opens Android's system file picker and accepts Offidia HTML and JSON.

WebDAV accepts a direct HTTPS URL to an Offidia file. Basic authentication is optional. To connect a document already on the device, select it and use **Connect this document to WebDAV…** with the URL of the same Offidia document. Disconnecting keeps the local copy. Automatic sync checks for updates at startup, on foreground return, and every 30 seconds while the app is visible. Uploads to an existing URL use a strong ETag and conditional PUT. If the server version changes before upload, the app keeps the pending local edits and leaves the server file intact.

The app stores document snapshots in private files and uses Capacitor Preferences for the library, current page, edit mode, and settings. Android Keystore protects the encryption key for WebDAV credentials. Dropbox and Google Drive appear in the shared Offidia menus. Their Android authentication and restart behavior, Android file exports, and background sync have not been verified.

From `mobile/` on Windows, with the Android SDK and Android CLI available:

```powershell
npm.cmd ci
npm.cmd run sync:android
Set-Location android
.\gradlew.bat :app:assembleDebug
android run --apks=app/build/outputs/apk/debug/app-debug.apk --activity=tc.wo.limdh.offidia.MainActivity
```

The debug build accepts unauthenticated HTTP on `127.0.0.1` for an emulator fixture forwarded with `adb reverse`. Use HTTPS for a real WebDAV connection.
