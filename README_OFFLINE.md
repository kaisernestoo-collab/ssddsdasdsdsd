# Qais Private Web - Offline Shell Update

This update makes the website installable as a PWA and caches the application shell after its first successful visit while online.


## What works offline
- Cached website shell / interface can open after a first visit online.
- A small offline indicator appears when the device has no connection.
- Static same-origin assets are cached as they are requested.

## What still requires internet
- Register/login and server authentication
- Sending/receiving chat messages, contacts, groups, admin actions
- Instagram authentication/profile sync
- Multi-device sync, photo uploads to remote storage, notifications, and calls

Offline mode cannot deliver messages to another device without a network. This is offline shell caching, not a fully local chat database.

Deploy to HTTPS (Vercel), open once while online, then use the browser's install option if available. Service worker/PWA caching requires HTTPS or localhost.
