import { useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Sheet } from 'lucide-react';
import { downloadFile, errorDetails, qs } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button } from './ui';

type ExportFormat = 'pdf' | 'excel' | 'csv';

export default function ExportButtons({
  path,
  params,
  filename,
  onPrint,
  disabled = false,
  compact = false,
}: {
  path: string;
  params?: Record<string, string | number | boolean | null | undefined>;
  filename: string;
  onPrint?: () => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { has } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  if (!has('reports.export')) return null;

  const run = async (format: ExportFormat) => {
    setBusy(format);
    try {
      await downloadFile(`${path}${qs({ ...params, format })}`, `${filename}.${format === 'excel' ? 'xlsx' : format}`);
      toast.success('Download complete', `${filename}.${format === 'excel' ? 'xlsx' : format} downloaded.`);
    } catch (err) {
      toast.error('Download failed', errorDetails(err));
    } finally {
      setBusy(null);
    }
  };

  const size = compact ? 'sm' : 'md';

  return (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
      <Button
        variant="secondary"
        size={size}
        disabled={disabled || Boolean(busy)}
        loading={busy === 'pdf'}
        icon={<FileText className="h-3.5 w-3.5" />}
        onClick={() => run('pdf')}
      >
        PDF
      </Button>
      <Button
        variant="secondary"
        size={size}
        disabled={disabled || Boolean(busy)}
        loading={busy === 'excel'}
        icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
        onClick={() => run('excel')}
      >
        Excel
      </Button>
      <Button
        variant="secondary"
        size={size}
        disabled={disabled || Boolean(busy)}
        loading={busy === 'csv'}
        icon={<Sheet className="h-3.5 w-3.5" />}
        onClick={() => run('csv')}
      >
        CSV
      </Button>
      <Button
        variant="secondary"
        size={size}
        disabled={disabled}
        icon={<Printer className="h-3.5 w-3.5" />}
        onClick={() => (onPrint ? onPrint() : window.print())}
      >
        Print
      </Button>
    </div>
  );
}
