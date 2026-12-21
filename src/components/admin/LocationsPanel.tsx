import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { LocationPoint, LocationsSettings } from '../../lib/types';
import { saveLocationsSettings } from '../../lib/dataService';

interface LocationsPanelProps {
  locations: LocationsSettings;
  canEdit: boolean;
  onLocationsChange: (next: LocationsSettings) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

const emptyPoint = (): LocationPoint => ({ nama: '', lat: '', lng: '', radius: '' });

export function LocationsPanel({
  locations,
  canEdit,
  onLocationsChange,
  onNotify,
}: LocationsPanelProps) {
  const [items, setItems] = useState<LocationPoint[]>([emptyPoint(), emptyPoint(), emptyPoint()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const src = locations.items || [];
    setItems([0, 1, 2].map((i) => src[i] || emptyPoint()));
  }, [locations]);

  const updatePoint = (idx: number, field: keyof LocationPoint, value: string) => {
    setItems((prev) => prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)));
  };

  const useMyLocation = (idx: number) => {
    if (!navigator.geolocation) {
      onNotify('Perangkat tidak mendukung GPS.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setItems((prev) =>
          prev.map((p, i) =>
            i === idx
              ? {
                  ...p,
                  lat: String(pos.coords.latitude),
                  lng: String(pos.coords.longitude),
                  radius: p.radius || '100',
                }
              : p
          )
        );
        onNotify('Koordinat GPS saat ini berhasil diisi.', 'success');
      },
      () => onNotify('Lokasi tidak terbaca. Izinkan akses lokasi di browser.', 'error'),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveLocationsSettings(items);
      const valid = items.filter((d) => d.lat && d.lng && d.radius);
      onLocationsChange({ items: valid });
      onNotify('Titik lokasi presensi berhasil disimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan lokasi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Lokasi Presensi (Geofencing)</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Maksimal 3 titik. Pegawai dapat melakukan presensi di salah satu titik. Kosongkan semua jika tanpa batas radius.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {items.map((pt, idx) => (
          <div key={idx} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#142422]">Lokasi {idx + 1}</h2>
            <input
              type="text"
              disabled={!canEdit}
              value={pt.nama}
              onChange={(e) => updatePoint(idx, 'nama', e.target.value)}
              placeholder="Nama lokasi (mis: Kampus Utama)"
              className="w-full px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg disabled:bg-[#F5F7F6]"
            />
            <input
              type="text"
              disabled={!canEdit}
              value={pt.lat}
              onChange={(e) => updatePoint(idx, 'lat', e.target.value)}
              placeholder="Lintang (latitude)"
              className="w-full px-3 py-2 text-sm font-mono border border-[#C6D3D0] rounded-lg tabular-nums disabled:bg-[#F5F7F6]"
            />
            <input
              type="text"
              disabled={!canEdit}
              value={pt.lng}
              onChange={(e) => updatePoint(idx, 'lng', e.target.value)}
              placeholder="Bujur (longitude)"
              className="w-full px-3 py-2 text-sm font-mono border border-[#C6D3D0] rounded-lg tabular-nums disabled:bg-[#F5F7F6]"
            />
            <input
              type="number"
              disabled={!canEdit}
              value={pt.radius}
              onChange={(e) => updatePoint(idx, 'radius', e.target.value)}
              placeholder="Radius (meter)"
              className="w-full px-3 py-2 text-sm font-mono border border-[#C6D3D0] rounded-lg tabular-nums disabled:bg-[#F5F7F6]"
            />
            {canEdit && (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => useMyLocation(idx)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Pakai Lokasi Saya</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => prev.map((p, i) => (i === idx ? emptyPoint() : p)))
                  }
                  className="px-3 py-1.5 text-xs font-medium text-[#566B68] hover:text-[#142422]"
                >
                  Kosongkan
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {canEdit && (
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="px-5 py-2.5 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
        >
          {saving ? 'Menyimpan...' : 'Simpan Semua Lokasi'}
        </button>
      )}
    </div>
  );
}
