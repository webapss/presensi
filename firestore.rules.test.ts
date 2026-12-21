// Verification spec for the Dirty Dozen security payloads against firestore.rules
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Self-Assigned Superadmin', path: '/users/u1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Role Escalation Update', path: '/users/u1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Unverified Email Admin Spoof', path: '/settings/school', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow Field Injection (Employee)', path: '/employees/198001012005011001', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Path ID Poisoning', path: '/employees/' + 'a'.repeat(200), operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'PII Scraping (Unauthenticated)', path: '/employees', operation: 'list', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Attendance Impersonation', path: '/attendance/2026-12-20_198001012005011001', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Client Timestamp Forgery', path: '/attendance/2026-12-20_198001012005011001', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized Media Payload (DoW)', path: '/attendance_media/2026-12-20_198001012005011001_masuk', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Tukin Invalid Percentage', path: '/tukin/2026-12_198001012005011001', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Forged WA Log Sender', path: '/wa_logs/log1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'License Creation by Non-Superadmin', path: '/licenses/AAAA-BBBB-CCCC-DDDD', operation: 'create', expected: 'PERMISSION_DENIED' },
] as const;
