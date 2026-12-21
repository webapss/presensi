import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  BOOTSTRAPPED_SUPERADMIN_EMAIL,
  DEFAULT_SCHEDULES,
  DEFAULT_WA_TEMPLATES,
  Employee,
  EmployeeStatus,
  Holiday,
  InviteRole,
  KioskEmployee,
  KioskLockSettings,
  LicenseRecord,
  LicenseSettings,
  LocationsSettings,
  SchedulesSettings,
  SchoolSettings,
  SignatorySettings,
  TukinRecord,
  UserInvite,
  UserProfile,
  UserRole,
  WaEventType,
  WaGatewayStatus,
  WaLog,
  WaTemplatesSettings,
  AttendanceMedia,
  AttendanceRecord,
  AttendanceStatus,
  ShiftCode,
} from './types';
import {
  normalizePhone,
  normalizeShiftCode,
  sha256Hex,
  sortEmployeesByRank,
  todayIso,
} from './attendanceUtils';

const KIOSK_NIP_SALT = 'epresensi-kiosk-v2';

// ---------- Users & RBAC ----------
export async function ensureUserProfile(): Promise<UserProfile> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Pengguna belum masuk dengan akun Google.');
  }
  const email = user.email.toLowerCase();
  const emailHash = await sha256Hex(email);
  const path = `users/${user.uid}`;

  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      // Refresh display name / photo if changed
      if (
        existing.displayName !== (user.displayName || email.split('@')[0]) ||
        existing.photoURL !== (user.photoURL || '')
      ) {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: (user.displayName || email.split('@')[0]).slice(0, 120),
          photoURL: (user.photoURL || '').slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      }
      return {
        ...existing,
        uid: user.uid,
        displayName: user.displayName || existing.displayName,
        photoURL: user.photoURL || existing.photoURL,
      };
    }

    // Determine initial role from bootstrap email or invite
    let role: UserRole = 'pending';
    if (user.emailVerified && email === BOOTSTRAPPED_SUPERADMIN_EMAIL) {
      role = 'superadmin';
    } else if (user.emailVerified) {
      try {
        const inviteSnap = await getDoc(doc(db, 'user_invites', emailHash));
        if (inviteSnap.exists()) {
          const inv = inviteSnap.data() as Omit<UserInvite, 'id'>;
          if (inv.email.toLowerCase() === email) {
            role = inv.role;
          }
        }
      } catch {
        // No invite found or unauthorized
      }
    }

    const newProfile: UserProfile = {
      uid: user.uid,
      email,
      emailHash,
      displayName: (user.displayName || email.split('@')[0]).slice(0, 120),
      photoURL: (user.photoURL || '').slice(0, 500),
      role,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', user.uid), newProfile);
    return newProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listUsers(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function updateUserRoleOrStatus(
  uid: string,
  updates: { role: UserRole; active: boolean; displayName: string; photoURL: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      role: updates.role,
      active: updates.active,
      displayName: updates.displayName.slice(0, 120),
      photoURL: updates.photoURL.slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function deleteUserProfile(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}

export async function listInvites(): Promise<UserInvite[]> {
  try {
    const q = query(collection(db, 'user_invites'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<UserInvite, 'id'>) }))
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'user_invites');
  }
}

export async function upsertInvite(params: {
  email: string;
  displayName: string;
  role: InviteRole;
  notes: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid || '';
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Format email Google tidak valid.');
  }
  const emailHash = await sha256Hex(email);
  try {
    const ref = doc(db, 'user_invites', emailHash);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        displayName: params.displayName.trim().slice(0, 120),
        role: params.role,
        notes: params.notes.trim().slice(0, 200),
      });
    } else {
      await setDoc(ref, {
        email,
        displayName: params.displayName.trim().slice(0, 120),
        role: params.role,
        notes: params.notes.trim().slice(0, 200),
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `user_invites/${emailHash}`);
  }
}

export async function deleteInvite(emailHash: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'user_invites', emailHash));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `user_invites/${emailHash}`);
  }
}

// ---------- Employees & Split Kiosk Index ----------
export async function listEmployees(): Promise<Employee[]> {
  try {
    const q = query(collection(db, 'employees'), limit(500));
    const snap = await getDocs(q);
    return sortEmployeesByRank(snap.docs.map((d) => d.data() as Employee));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'employees');
  }
}

export async function listKioskEmployees(): Promise<KioskEmployee[]> {
  try {
    const q = query(
      collection(db, 'kiosk_employees'),
      where('active', '==', true),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as KioskEmployee)
      .sort((a, b) => a.no - b.no);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'kiosk_employees');
  }
}

export async function syncKioskIndex(employeesList?: Employee[]): Promise<void> {
  const all = employeesList || (await listEmployees());
  const ranked = sortEmployeesByRank(all);
  const existingSnap = await getDocs(query(collection(db, 'kiosk_employees'), limit(500)));
  const validKeys = new Set<string>();

  // Build ops cleanly in chunks of 400
  const ops: Array<{ type: 'set' | 'del'; key: string; data?: KioskEmployee }> = [];
  for (let i = 0; i < ranked.length; i++) {
    const emp = ranked[i];
    const nipHash = await sha256Hex(`${KIOSK_NIP_SALT}:${emp.nip}`);
    const key = `k_${nipHash.slice(0, 20)}`;
    validKeys.add(key);
    ops.push({
      type: 'set',
      key,
      data: {
        key,
        no: i + 1,
        name: emp.name.slice(0, 120),
        nipLast4: emp.nip.slice(-4),
        nipHash,
        shift: normalizeShiftCode(emp.shift),
        active: emp.active,
        updatedAt: serverTimestamp(),
      },
    });
  }
  existingSnap.docs.forEach((d) => {
    if (!validKeys.has(d.id)) {
      ops.push({ type: 'del', key: d.id });
    }
  });

  try {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        const ref = doc(db, 'kiosk_employees', op.key);
        if (op.type === 'set' && op.data) batch.set(ref, op.data);
        else batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'kiosk_employees');
  }
}

export async function saveEmployee(
  oldNip: string,
  payload: {
    nip: string;
    name: string;
    phone: string;
    jabatan: string;
    status: EmployeeStatus;
    jenisPtk: string;
    golongan: string;
    shift: ShiftCode;
    active?: boolean;
  }
): Promise<Employee[]> {
  const nip = payload.nip.trim();
  const name = payload.name.trim();
  const phone = normalizePhone(payload.phone);

  if (!/^[0-9]{5,20}$/.test(nip)) {
    throw new Error('NIP harus berupa 5–20 digit angka.');
  }
  if (!name) {
    throw new Error('Nama pegawai wajib diisi.');
  }
  if (phone && !/^[0-9]{8,20}$/.test(phone)) {
    throw new Error('Nomor WhatsApp harus berupa 8–20 digit angka (contoh: 081234567890).');
  }

  try {
    const all = await listEmployees();
    if (nip !== oldNip && all.some((e) => e.nip === nip)) {
      throw new Error('NIP tersebut sudah terdaftar.');
    }

    const ref = doc(db, 'employees', nip);
    if (oldNip && oldNip === nip) {
      await updateDoc(ref, {
        name: name.slice(0, 120),
        phone: phone.slice(0, 20),
        jabatan: payload.jabatan.trim().slice(0, 100),
        status: payload.status,
        jenisPtk: payload.jenisPtk.trim().slice(0, 100),
        golongan: payload.golongan.trim().slice(0, 12),
        shift: normalizeShiftCode(payload.shift),
        active: payload.active ?? true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        nip,
        name: name.slice(0, 120),
        phone: phone.slice(0, 20),
        jabatan: payload.jabatan.trim().slice(0, 100),
        status: payload.status,
        jenisPtk: payload.jenisPtk.trim().slice(0, 100),
        golongan: payload.golongan.trim().slice(0, 12),
        shift: normalizeShiftCode(payload.shift),
        active: payload.active ?? true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (oldNip && oldNip !== nip) {
        await deleteDoc(doc(db, 'employees', oldNip));
      }
    }

    const updated = await listEmployees();
    await syncKioskIndex(updated);
    return updated;
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Firestore') && /NIP|Nama|WhatsApp|terdaftar/.test(err.message)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `employees/${nip}`);
  }
}

export async function deleteEmployee(nip: string): Promise<Employee[]> {
  try {
    await deleteDoc(doc(db, 'employees', nip));
    const updated = await listEmployees();
    await syncKioskIndex(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `employees/${nip}`);
  }
}

export async function computeKioskNipHash(nip: string): Promise<string> {
  return sha256Hex(`${KIOSK_NIP_SALT}:${nip.trim()}`);
}

export async function importEmployeesBatch(
  rows: Array<Record<string, unknown>>
): Promise<{ added: number; updated: number; skipped: number; list: Employee[] }> {
  const validStatus = new Set(['', 'PNS', 'PPPK', 'PPPKPW', 'TKS']);
  const current = await listEmployees();
  const byNip = new Map(current.map((e) => [e.nip, e]));
  let added = 0;
  let updated = 0;
  let skipped = 0;

  const toWrite: Array<{ isNew: boolean; emp: Employee }> = [];

  for (const r of rows) {
    const nip = String(r.nip ?? '').trim().replace(/\D/g, '');
    const name = String(r.name ?? '').trim();
    const phone = normalizePhone(String(r.phone ?? ''));
    const jabatan = String(r.jabatan ?? '').trim();
    const statusRaw = String(r.status ?? '').trim().toUpperCase();
    const status = (validStatus.has(statusRaw) ? statusRaw : '') as EmployeeStatus;
    const jenisPtk = String(r.jenisPtk ?? '').trim();
    const golongan = String(r.golongan ?? '')
      .trim()
      .replace('/', '.')
      .toLowerCase()
      .replace(/^[ivx]+/, (m) => m.toUpperCase());
    const shiftRaw = String(r.shift ?? '1').trim();
    const shift = normalizeShiftCode(shiftRaw);

    if (!/^[0-9]{5,20}$/.test(nip) || !name || (phone && !/^[0-9]{8,20}$/.test(phone))) {
      skipped++;
      continue;
    }

    const prev = byNip.get(nip);
    if (prev) {
      toWrite.push({
        isNew: false,
        emp: {
          ...prev,
          name: name.slice(0, 120),
          phone: (phone || prev.phone).slice(0, 20),
          jabatan: (jabatan || prev.jabatan).slice(0, 100),
          status: status || prev.status,
          jenisPtk: (jenisPtk || prev.jenisPtk).slice(0, 100),
          golongan: (golongan || prev.golongan).slice(0, 12),
          shift: shiftRaw ? shift : prev.shift,
          active: true,
        },
      });
      updated++;
    } else {
      toWrite.push({
        isNew: true,
        emp: {
          nip,
          name: name.slice(0, 120),
          phone: phone.slice(0, 20),
          jabatan: jabatan.slice(0, 100),
          status,
          jenisPtk: jenisPtk.slice(0, 100),
          golongan: golongan.slice(0, 12),
          shift,
          active: true,
        },
      });
      added++;
    }
  }

  try {
    for (let i = 0; i < toWrite.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of toWrite.slice(i, i + 400)) {
        const ref = doc(db, 'employees', item.emp.nip);
        if (item.isNew) {
          batch.set(ref, {
            ...item.emp,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(ref, {
            name: item.emp.name,
            phone: item.emp.phone,
            jabatan: item.emp.jabatan,
            status: item.emp.status,
            jenisPtk: item.emp.jenisPtk,
            golongan: item.emp.golongan,
            shift: item.emp.shift,
            active: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    const list = await listEmployees();
    await syncKioskIndex(list);
    return { added, updated, skipped, list };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'employees');
  }
}

// ---------- Attendance & Media ----------
export async function listAttendanceByRange(
  fromDate: string,
  toDate: string
): Promise<AttendanceRecord[]> {
  try {
    const q = query(
      collection(db, 'attendance'),
      where('date', '>=', fromDate),
      where('date', '<=', toDate),
      orderBy('date', 'asc'),
      limit(1500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AttendanceRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'attendance');
  }
}

export async function getAttendanceRecord(
  date: string,
  nip: string
): Promise<AttendanceRecord | null> {
  const id = `${date}_${nip}`;
  try {
    const snap = await getDoc(doc(db, 'attendance', id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<AttendanceRecord, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `attendance/${id}`);
  }
}

export async function recordKioskAttendance(params: {
  date: string;
  nip: string;
  name: string;
  shift: ShiftCode;
  kind: 'Masuk' | 'Pulang';
  status: 'Tepat waktu' | 'Terlambat' | 'Pulang';
  time: string;
  photoDataUrl: string;
  notes?: string;
}): Promise<AttendanceRecord> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi operator/admin diperlukan untuk mencatat presensi.');

  const recordId = `${params.date}_${params.nip}`;
  const mediaKind = params.kind === 'Masuk' ? 'masuk' : 'pulang';
  const mediaId = `${recordId}_${mediaKind}`;

  try {
    const ref = doc(db, 'attendance', recordId);
    const mediaRef = doc(db, 'attendance_media', mediaId);
    const existingSnap = await getDoc(ref);

    if (params.photoDataUrl && params.photoDataUrl.length <= 650000) {
      await setDoc(mediaRef, {
        attendanceId: recordId,
        kind: mediaKind,
        mimeType: 'image/jpeg',
        dataUrl: params.photoDataUrl,
        uploadedBy: uid,
        createdAt: serverTimestamp(),
      });
    }

    if (!existingSnap.exists()) {
      const data = {
        date: params.date,
        nip: params.nip,
        name: params.name.slice(0, 120),
        shift: normalizeShiftCode(params.shift),
        status: (params.kind === 'Masuk' ? params.status : 'Tepat waktu') as AttendanceStatus,
        masukTime: params.kind === 'Masuk' ? params.time : '-',
        pulangTime: params.kind === 'Pulang' ? params.time : '-',
        hasMasukPhoto: params.kind === 'Masuk' && Boolean(params.photoDataUrl),
        hasPulangPhoto: params.kind === 'Pulang' && Boolean(params.photoDataUrl),
        hasSurat: false,
        notes: (params.notes || '').slice(0, 300),
        waNotifiedMasuk: false,
        waNotifiedPulang: false,
        recordedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, data);
      return { id: recordId, ...data };
    }

    const existing = existingSnap.data() as Omit<AttendanceRecord, 'id'>;
    const updates =
      params.kind === 'Masuk'
        ? {
            status: params.status,
            masukTime: params.time,
            hasMasukPhoto: Boolean(params.photoDataUrl) || existing.hasMasukPhoto,
            notes: params.notes !== undefined ? params.notes.slice(0, 300) : existing.notes,
            recordedBy: uid,
            updatedAt: serverTimestamp(),
          }
        : {
            pulangTime: params.time,
            hasPulangPhoto: Boolean(params.photoDataUrl) || existing.hasPulangPhoto,
            recordedBy: uid,
            updatedAt: serverTimestamp(),
          };
    await updateDoc(ref, updates);
    return { id: recordId, ...existing, ...updates } as AttendanceRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `attendance/${recordId}`);
  }
}

export async function upsertManualAttendance(params: {
  date: string;
  nip: string;
  name: string;
  shift: ShiftCode;
  status: AttendanceStatus;
  masukTime: string;
  pulangTime: string;
  notes?: string;
  suratDataUrl?: string;
  suratMimeType?: 'image/jpeg' | 'image/png' | 'application/pdf';
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  const isAbsen = ['Izin', 'Sakit', 'Alpa'].includes(params.status);
  const recordId = `${params.date}_${params.nip}`;
  const fmtTime = (t: string) => {
    if (!t || t === '-') return '-';
    return t.length === 5 ? `${t}:00` : t.slice(0, 8);
  };

  try {
    const ref = doc(db, 'attendance', recordId);
    const existingSnap = await getDoc(ref);
    let hasSurat = existingSnap.exists() ? Boolean(existingSnap.data().hasSurat) : false;

    if (params.suratDataUrl && params.suratMimeType && isAbsen && params.status !== 'Alpa') {
      if (params.suratDataUrl.length > 650000) {
        throw new Error('Ukuran berkas surat setelah kompresi melebihi batas (650 KB).');
      }
      await setDoc(doc(db, 'attendance_media', `${recordId}_surat`), {
        attendanceId: recordId,
        kind: 'surat',
        mimeType: params.suratMimeType,
        dataUrl: params.suratDataUrl,
        uploadedBy: uid,
        createdAt: serverTimestamp(),
      });
      hasSurat = true;
    }

    if (!existingSnap.exists()) {
      await setDoc(ref, {
        date: params.date,
        nip: params.nip,
        name: params.name.slice(0, 120),
        shift: normalizeShiftCode(params.shift),
        status: params.status,
        masukTime: isAbsen ? '-' : fmtTime(params.masukTime),
        pulangTime: isAbsen ? '-' : fmtTime(params.pulangTime),
        hasMasukPhoto: false,
        hasPulangPhoto: false,
        hasSurat: isAbsen && params.status !== 'Alpa' ? hasSurat : false,
        notes: (params.notes || '').slice(0, 300),
        waNotifiedMasuk: false,
        waNotifiedPulang: false,
        recordedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status: params.status,
        masukTime: isAbsen ? '-' : fmtTime(params.masukTime),
        pulangTime: isAbsen ? '-' : fmtTime(params.pulangTime),
        hasSurat: isAbsen && params.status !== 'Alpa' ? hasSurat : false,
        notes: (params.notes || '').slice(0, 300),
        recordedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Ukuran berkas')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `attendance/${recordId}`);
  }
}

export async function resetAttendancePulang(date: string, nip: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  const recordId = `${date}_${nip}`;
  try {
    await updateDoc(doc(db, 'attendance', recordId), {
      pulangTime: '-',
      hasPulangPhoto: false,
      recordedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attendance/${recordId}`);
  }
}

export async function deleteAttendanceRecord(date: string, nip: string): Promise<void> {
  const recordId = `${date}_${nip}`;
  try {
    await deleteDoc(doc(db, 'attendance', recordId));
    for (const kind of ['masuk', 'pulang', 'surat'] as const) {
      await deleteDoc(doc(db, 'attendance_media', `${recordId}_${kind}`)).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `attendance/${recordId}`);
  }
}

export async function getAttendanceMedia(
  recordId: string,
  kind: 'masuk' | 'pulang' | 'surat'
): Promise<AttendanceMedia | null> {
  const id = `${recordId}_${kind}`;
  try {
    const snap = await getDoc(doc(db, 'attendance_media', id));
    return snap.exists() ? (snap.data() as AttendanceMedia) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `attendance_media/${id}`);
  }
}

export async function markAttendanceWaNotified(
  date: string,
  nip: string,
  field: 'waNotifiedMasuk' | 'waNotifiedPulang'
): Promise<void> {
  const recordId = `${date}_${nip}`;
  try {
    await updateDoc(doc(db, 'attendance', recordId), {
      [field]: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit flag
  }
}

// ---------- Holidays ----------
export async function listHolidays(): Promise<Holiday[]> {
  try {
    const q = query(collection(db, 'holidays'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Holiday)
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'holidays');
  }
}

export async function saveHoliday(date: string, description: string): Promise<Holiday[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  try {
    await setDoc(doc(db, 'holidays', date), {
      date,
      description: description.trim().slice(0, 80),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    return listHolidays();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `holidays/${date}`);
  }
}

export async function deleteHoliday(date: string): Promise<Holiday[]> {
  try {
    await deleteDoc(doc(db, 'holidays', date));
    return listHolidays();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `holidays/${date}`);
  }
}

// ---------- Tukin ----------
export async function listTukinByMonth(month: string): Promise<TukinRecord[]> {
  try {
    const q = query(collection(db, 'tukin'), where('month', '==', month), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<TukinRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tukin');
  }
}

export async function saveTukinRecord(params: {
  month: string;
  nip: string;
  total: number;
  pctLate: number;
  pctAlpha: number;
  pctSick: number;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  const id = `${params.month}_${params.nip}`;
  try {
    await setDoc(doc(db, 'tukin', id), {
      month: params.month,
      nip: params.nip,
      total: Number(params.total),
      pctLate: Number(params.pctLate),
      pctAlpha: Number(params.pctAlpha),
      pctSick: Number(params.pctSick),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tukin/${id}`);
  }
}

export async function deleteTukinRecord(month: string, nip: string): Promise<void> {
  const id = `${month}_${nip}`;
  try {
    await deleteDoc(doc(db, 'tukin', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tukin/${id}`);
  }
}

// ---------- Settings ----------
export async function getSchoolSettings(): Promise<SchoolSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'school'));
    if (!snap.exists()) return { schoolName: 'SMP Negeri 2 Krui', logoDataUrl: '' };
    return snap.data() as SchoolSettings;
  } catch {
    return { schoolName: 'e-Presensi Pegawai', logoDataUrl: '' };
  }
}

export async function saveSchoolSettings(schoolName: string, logoDataUrl: string): Promise<SchoolSettings> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  const payload = {
    schoolName: schoolName.trim().slice(0, 120),
    logoDataUrl: logoDataUrl.slice(0, 450000),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'settings', 'school'), payload);
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/school');
  }
}

export async function getSignatorySettings(): Promise<SignatorySettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'signatory'));
    if (!snap.exists()) return { place: '', date: '', name: '', nip: '' };
    return snap.data() as SignatorySettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/signatory');
  }
}

export async function saveSignatorySettings(s: Omit<SignatorySettings, 'updatedBy' | 'updatedAt'>): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  try {
    await setDoc(doc(db, 'settings', 'signatory'), {
      place: s.place.trim().slice(0, 80),
      date: s.date.trim().slice(0, 10),
      name: s.name.trim().slice(0, 120),
      nip: s.nip.trim().slice(0, 30),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/signatory');
  }
}

export async function getLocationsSettings(): Promise<LocationsSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'locations'));
    if (!snap.exists()) return { items: [] };
    return snap.data() as LocationsSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/locations');
  }
}

export async function saveLocationsSettings(items: LocationsSettings['items']): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  const cleaned = items
    .slice(0, 3)
    .filter((d) => d.lat !== '' || d.lng !== '' || d.radius !== '')
    .map((d) => {
      const lat = Number(d.lat);
      const lng = Number(d.lng);
      const radius = Number(d.radius);
      if (!d.lat || !d.lng || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && radius > 0)) {
        throw new Error('Lengkapi lintang, bujur, dan radius dengan benar (gunakan titik untuk desimal).');
      }
      return {
        nama: d.nama.trim().slice(0, 80),
        lat: String(lat),
        lng: String(lng),
        radius: String(radius),
      };
    });
  try {
    await setDoc(doc(db, 'settings', 'locations'), {
      items: cleaned,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/locations');
  }
}

export async function getSchedulesSettings(): Promise<SchedulesSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'schedules'));
    if (!snap.exists()) return DEFAULT_SCHEDULES;
    return snap.data() as SchedulesSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/schedules');
  }
}

export async function saveSchedulesSettings(s: Omit<SchedulesSettings, 'updatedBy' | 'updatedAt'>): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  try {
    await setDoc(doc(db, 'settings', 'schedules'), {
      shift1: s.shift1,
      shift2: s.shift2,
      shift3: s.shift3,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/schedules');
  }
}

export async function getKioskLockSettings(): Promise<KioskLockSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'kiosk_lock'));
    return snap.exists() ? (snap.data() as KioskLockSettings) : null;
  } catch {
    return null;
  }
}

export async function saveKioskLockPassword(password: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  if (password.length < 4) throw new Error('Password layar penuh minimal 4 karakter.');
  const salt = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const hash = await sha256Hex(`${salt}:${password}`);
  try {
    await setDoc(doc(db, 'settings', 'kiosk_lock'), {
      salt,
      hash,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/kiosk_lock');
  }
}

export async function verifyKioskLockPassword(password: string): Promise<boolean> {
  const lock = await getKioskLockSettings();
  if (!lock) throw new Error('Admin belum mengatur password layar penuh (menu Identitas).');
  const hash = await sha256Hex(`${lock.salt}:${password}`);
  return hash === lock.hash;
}

export async function getLicenseSettings(): Promise<LicenseSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'license'));
    if (!snap.exists()) {
      return { enforceLicense: false, activeCode: '', activeName: '', activeStart: '', activeEnd: '' };
    }
    return snap.data() as LicenseSettings;
  } catch {
    return { enforceLicense: false, activeCode: '', activeName: '', activeStart: '', activeEnd: '' };
  }
}

export async function saveLicenseSettings(s: Omit<LicenseSettings, 'updatedBy' | 'updatedAt'>): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  try {
    await setDoc(doc(db, 'settings', 'license'), {
      enforceLicense: s.enforceLicense,
      activeCode: s.activeCode.slice(0, 24),
      activeName: s.activeName.slice(0, 120),
      activeStart: s.activeStart.slice(0, 10),
      activeEnd: s.activeEnd.slice(0, 10),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/license');
  }
}

export async function listLicenses(): Promise<LicenseRecord[]> {
  try {
    const q = query(collection(db, 'licenses'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LicenseRecord)
      .sort((a, b) => b.endDate.localeCompare(a.endDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'licenses');
  }
}

export async function createLicense(data: {
  code: string;
  name: string;
  startDate: string;
  endDate: string;
}): Promise<LicenseRecord[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  try {
    await setDoc(doc(db, 'licenses', data.code), {
      code: data.code,
      name: data.name.trim().slice(0, 120),
      startDate: data.startDate,
      endDate: data.endDate,
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
    return listLicenses();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `licenses/${data.code}`);
  }
}

export async function deleteLicense(code: string): Promise<LicenseRecord[]> {
  try {
    await deleteDoc(doc(db, 'licenses', code));
    return listLicenses();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `licenses/${code}`);
  }
}

// ---------- WhatsApp Templates, Logs & Server Gateway ----------
export async function getWaTemplates(): Promise<WaTemplatesSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'wa_templates'));
    if (!snap.exists()) return DEFAULT_WA_TEMPLATES;
    return snap.data() as WaTemplatesSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/wa_templates');
  }
}

export async function saveWaTemplates(t: Omit<WaTemplatesSettings, 'updatedBy' | 'updatedAt'>): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  try {
    await setDoc(doc(db, 'settings', 'wa_templates'), {
      masuk: t.masuk.slice(0, 1000),
      terlambat: t.terlambat.slice(0, 1000),
      pulang: t.pulang.slice(0, 1000),
      belumAbsen: t.belumAbsen.slice(0, 1000),
      izinSakitAlpa: t.izinSakitAlpa.slice(0, 1000),
      rekapBulanan: t.rekapBulanan.slice(0, 1000),
      autoSend: Boolean(t.autoSend),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/wa_templates');
  }
}

export async function listWaLogs(maxCount = 200): Promise<WaLog[]> {
  try {
    const q = query(
      collection(db, 'wa_logs'),
      orderBy('createdAt', 'desc'),
      limit(maxCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WaLog, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'wa_logs');
  }
}

export async function logWaNotification(params: {
  date: string;
  nip: string;
  employeeName: string;
  phone: string;
  eventType: WaEventType;
  channel: 'gateway_api' | 'wa_me';
  message: string;
  status: 'terkirim' | 'gagal' | 'dibuka_wa';
  errorDetail?: string;
  sentByName: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const logId = `wa_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
  try {
    await setDoc(doc(db, 'wa_logs', logId), {
      date: params.date,
      nip: params.nip.slice(0, 20),
      employeeName: params.employeeName.slice(0, 120),
      phone: normalizePhone(params.phone).slice(0, 20),
      eventType: params.eventType,
      channel: params.channel,
      message: params.message.slice(0, 1200),
      status: params.status,
      errorDetail: (params.errorDetail || '').slice(0, 300),
      sentBy: uid,
      sentByName: params.sentByName.slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `wa_logs/${logId}`);
  }
}

export async function fetchWaGatewayStatus(): Promise<WaGatewayStatus> {
  try {
    const res = await fetch('/api/wa/status');
    if (!res.ok) throw new Error('offline');
    return (await res.json()) as WaGatewayStatus;
  } catch {
    return {
      configured: false,
      provider: 'wa_me',
      modeLabel: 'WhatsApp Web Langsung (wa.me)',
    };
  }
}

export async function sendViaServerWaGateway(
  phone: string,
  message: string
): Promise<{ ok: boolean; error?: string; fallbackWaMe?: boolean; detail?: string }> {
  try {
    const res = await fetch('/api/wa/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: normalizePhone(phone), message }),
    });
    return (await res.json()) as {
      ok: boolean;
      error?: string;
      fallbackWaMe?: boolean;
      detail?: string;
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWaMe: true,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server WhatsApp.',
    };
  }
}

// ---------- Backup & Restore ----------
export interface BackupPayload {
  app: 'presensi-firebase';
  version: number;
  waktu: string;
  employees: Employee[];
  attendance: AttendanceRecord[];
  holidays: Holiday[];
  tukin: TukinRecord[];
  settings: {
    school?: SchoolSettings;
    signatory?: SignatorySettings;
    locations?: LocationsSettings;
    schedules?: SchedulesSettings;
    waTemplates?: WaTemplatesSettings;
  };
}

export async function exportFullBackup(): Promise<BackupPayload> {
  const [employees, attendanceSnap, holidays, tukinSnap, school, signatory, locations, schedules, waTemplates] =
    await Promise.all([
      listEmployees(),
      getDocs(query(collection(db, 'attendance'), limit(5000))),
      listHolidays(),
      getDocs(query(collection(db, 'tukin'), limit(2000))),
      getSchoolSettings(),
      getSignatorySettings(),
      getLocationsSettings(),
      getSchedulesSettings(),
      getWaTemplates(),
    ]);

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const waktu = `${todayIso(now)}_${pad(now.getHours())}${pad(now.getMinutes())}`;

  return {
    app: 'presensi-firebase',
    version: 2,
    waktu,
    employees: employees.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
    attendance: attendanceSnap.docs.map((d) => {
      const { createdAt: _c, updatedAt: _u, ...rest } = d.data() as Omit<AttendanceRecord, 'id'>;
      return { id: d.id, ...rest };
    }),
    holidays: holidays.map(({ updatedAt: _u, ...rest }) => rest),
    tukin: tukinSnap.docs.map((d) => {
      const { updatedAt: _u, ...rest } = d.data() as Omit<TukinRecord, 'id'>;
      return { id: d.id, ...rest };
    }),
    settings: {
      school: { schoolName: school.schoolName, logoDataUrl: school.logoDataUrl },
      signatory: { place: signatory.place, date: signatory.date, name: signatory.name, nip: signatory.nip },
      locations: { items: locations.items || [] },
      schedules: { shift1: schedules.shift1, shift2: schedules.shift2, shift3: schedules.shift3 },
      waTemplates: {
        masuk: waTemplates.masuk,
        terlambat: waTemplates.terlambat,
        pulang: waTemplates.pulang,
        belumAbsen: waTemplates.belumAbsen,
        izinSakitAlpa: waTemplates.izinSakitAlpa,
        rekapBulanan: waTemplates.rekapBulanan,
        autoSend: waTemplates.autoSend,
      },
    },
  };
}

export async function restoreFullBackup(payload: BackupPayload): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sesi belum aktif.');
  if (!payload || !['presensi-firebase', 'presensi'].includes(payload.app)) {
    throw new Error('Berkas backup tidak valid.');
  }

  // Write employees
  if (Array.isArray(payload.employees)) {
    for (let i = 0; i < payload.employees.length; i += 350) {
      const batch = writeBatch(db);
      for (const e of payload.employees.slice(i, i + 350)) {
        if (!/^[0-9]{5,20}$/.test(e.nip)) continue;
        batch.set(doc(db, 'employees', e.nip), {
          nip: e.nip,
          name: (e.name || '').slice(0, 120),
          phone: normalizePhone(e.phone || '').slice(0, 20),
          jabatan: (e.jabatan || '').slice(0, 100),
          status: e.status || '',
          jenisPtk: (e.jenisPtk || '').slice(0, 100),
          golongan: (e.golongan || '').slice(0, 12),
          shift: normalizeShiftCode(e.shift),
          active: e.active !== false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    await syncKioskIndex(payload.employees);
  }

  if (Array.isArray(payload.holidays)) {
    for (const h of payload.holidays) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date)) continue;
      await setDoc(doc(db, 'holidays', h.date), {
        date: h.date,
        description: (h.description || 'Libur').slice(0, 80),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (Array.isArray(payload.attendance)) {
    for (let i = 0; i < payload.attendance.length; i += 350) {
      const batch = writeBatch(db);
      for (const a of payload.attendance.slice(i, i + 350)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date) || !/^[0-9]{5,20}$/.test(a.nip)) continue;
        batch.set(doc(db, 'attendance', `${a.date}_${a.nip}`), {
          date: a.date,
          nip: a.nip,
          name: (a.name || '').slice(0, 120),
          shift: normalizeShiftCode(a.shift),
          status: a.status,
          masukTime: a.masukTime || '-',
          pulangTime: a.pulangTime || '-',
          hasMasukPhoto: Boolean(a.hasMasukPhoto),
          hasPulangPhoto: Boolean(a.hasPulangPhoto),
          hasSurat: Boolean(a.hasSurat),
          notes: (a.notes || '').slice(0, 300),
          waNotifiedMasuk: Boolean(a.waNotifiedMasuk),
          waNotifiedPulang: Boolean(a.waNotifiedPulang),
          recordedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  }

  if (Array.isArray(payload.tukin)) {
    for (const t of payload.tukin) {
      if (!/^\d{4}-\d{2}$/.test(t.month) || !/^[0-9]{5,20}$/.test(t.nip)) continue;
      await setDoc(doc(db, 'tukin', `${t.month}_${t.nip}`), {
        month: t.month,
        nip: t.nip,
        total: Number(t.total || 0),
        pctLate: Number(t.pctLate || 0),
        pctAlpha: Number(t.pctAlpha || 0),
        pctSick: Number(t.pctSick || 0),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (payload.settings?.school) {
    await saveSchoolSettings(payload.settings.school.schoolName, payload.settings.school.logoDataUrl || '');
  }
  if (payload.settings?.signatory) {
    await saveSignatorySettings(payload.settings.signatory);
  }
  if (payload.settings?.locations?.items) {
    await saveLocationsSettings(payload.settings.locations.items);
  }
  if (payload.settings?.schedules) {
    await saveSchedulesSettings(payload.settings.schedules);
  }
  if (payload.settings?.waTemplates) {
    await saveWaTemplates(payload.settings.waTemplates);
  }

  return 'Seluruh data backup berhasil dipulihkan ke Firebase Firestore.';
}
