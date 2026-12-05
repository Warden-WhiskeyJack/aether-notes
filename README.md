# Aether Notes

Premium offline-first notes app. Rich text, folders, dictation, voice notes, proper PWA install, and automatic Google Drive backup.

## Features
- Rich text (bold, italic, bullets, numbered lists, headings)
- Folders + pin + search
- Live dictation (Chrome)
- Voice note recording & playback
- Automatic Google Drive backup (once connected)
- Full PWA — installable on Android home screen (standalone, offline)

## Install on Android
1. Make the repo public temporarily (or use a hosting method that serves the files over HTTPS).
2. Enable GitHub Pages: Settings → Pages → Deploy from `main` / root.
3. Open the Pages URL in Chrome.
4. Tap the Install banner (or menu → Install app / Add to Home screen).
5. Make the repo private again if desired. The installed app continues to work offline from its local cache.

## Google Drive auto-backup
1. Go to [Google Cloud Console](https://console.cloud.google.com/) → APIs & Services → Credentials.
2. Create an **OAuth client ID** of type **Web application**.
3. Add your Pages origin (e.g. `https://yourusername.github.io`) under Authorized JavaScript origins.
4. Enable the Google Drive API.
5. In the app, tap the cloud icon, paste the Client ID, and Connect.
6. After that, every change auto-syncs to a single file `aether-notes-backup.json` in your Drive.

Notes themselves never leave your device until you connect Drive. Even then only you (via your Google account) can see the backup file.
