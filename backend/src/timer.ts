/**
 * Timer math now lives in `@syncfocus/shared` so the authoritative server and
 * the rendering client derive the same remaining-time value from the same
 * clock. Re-exported here for the backend's existing import paths.
 */
export * from '@syncfocus/shared/timer';
