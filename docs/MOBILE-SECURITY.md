# WASL Mobile Session Security

- Mobile session tokens are stored with Expo SecureStore rather than AsyncStorage.
- On supported devices, SecureStore uses the platform keychain/keystore. The token is configured as device-only and available while the device is unlocked.
- Logging out first requests `DELETE /api/sessions/current` to revoke the server-side session, then removes the local token. Local logout still completes if the API is unreachable; in that case the server session remains valid until expiry or manual revocation.
- Existing sessions stored by older app versions in AsyncStorage are not migrated automatically. Users may need to sign in again after upgrading.
