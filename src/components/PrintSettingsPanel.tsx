import { useState } from 'react';
import { Printer } from 'lucide-react';
import { DEFAULT_PRINT_CONFIG, PrintConfig } from '../lib/types';

export function usePrintConfig(storageKey: string, defaultOrientasi: 'Potret' | 'Lanskap' = 'Potret') {
  const [config, setConfig] = useState<PrintConfig>(() => {
    try {
      const saved = localStorage.getItem(`print_${storageKey}`);
      if (saved) return { ...DEFAULT_PRINT_CONFIG(defaultOrientasi), ...JSON.parse(saved) };
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_PRINT_CONFIG(defaultOrientasi);
  });

  const update = (next: Partial<PrintConfig>) => {
    setConfig((prev) => {
      const merged = { ...prev, ...next };
      try {
        localStorage.setItem(`print_${storageKey}`, JSON.stringify(merged));
      } catch {
        // Ignore storage errors
      }
      return merged;
    });
  };

  return [config, update] as const;
}

export function PrintSettingsPanel({
  config,
  onChange,
}: {
  config: PrintConfig;
  onChange: (next: Partial<PrintConfig>) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border border-[#DDE4E2] rounded-lg bg-[#FAFCFB]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#142422] hover:bg-[#F1F5F4] transition-colors rounded-lg"
      >
        <span className="flex items-center gap-2">
          <Printer className="w-3.5 h-3.5 text-[#566B68]" />
          Pengaturan Cetak PDF ({config.kertas} · {config.orientasi} · Margin {config.kiri}/{config.kanan}/{config.atas}/{config.bawah} cm)
        </span>
        <span className="text-[#566B68]">{open ? 'Tutup' : 'Ubah'}</span>
      </button>
      {open && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 px-3.5 pb-3.5 pt-2 border-t border-[#DDE4E2]">
          <label className="text-xs text-[#566B68] space-y-1">
            <span className="block">Orientasi</span>
            <select
              value={config.orientasi}
              onChange={(e) => onChange({ orientasi: e.target.value as PrintConfig['orientasi'] })}
              className="w-full px-2.5 py-1.5 text-xs text-[#142422] bg-white border border-[#CDD7D4] rounded-md"
            >
              <option value="Potret">Potret</option>
              <option value="Lanskap">Lanskap</option>
            </select>
          </label>
          <label className="text-xs text-[#566B68] space-y-1">
            <span className="block">Kertas</span>
            <select
              value={config.kertas}
              onChange={(e) => onChange({ kertas: e.target.value as PrintConfig['kertas'] })}
              className="w-full px-2.5 py-1.5 text-xs text-[#142422] bg-white border border-[#CDD7D4] rounded-md"
            >
              <option value="A4">A4</option>
              <option value="F4">F4</option>
            </select>
          </label>
          {(['kiri', 'kanan', 'atas', 'bawah'] as const).map((k) => (
            <label key={k} className="text-xs text-[#566B68] space-y-1">
              <span className="block capitalize">Margin {k} (cm)</span>
              <input
                type="number"
                min={0}
                max={5}
                step={0.1}
                value={config[k]}
                onChange={(e) => onChange({ [k]: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 text-xs text-[#142422] bg-white border border-[#CDD7D4] rounded-md tabular-nums"
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
