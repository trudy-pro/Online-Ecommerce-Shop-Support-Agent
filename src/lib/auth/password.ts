/**
 * Minimum password length: 12 (agreed with the owner, 2026-12-19). Supabase
 * Auth enforces the same value (minimum_password_length in
 * supabase/config.jsonc), and the screen texts are built from this constant.
 * password.test.ts fails if any of them drifts, or if the value drops below 12.
 */
export const MIN_PASSWORD_LENGTH = 12;
