import { useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Sheet } from 'lucide-react';
import { downloadFile, errorDetails, qs } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button, Modal } from './ui';

type ExportFormat = 'pdf' | 'excel' | 'csv';

export default function ExportButtons({
  path,
  params,
  filename,
  onPrint,
  disabled = false,
  compact = false,
  askMonthlyStudentScope = false,
}: {
  path: string;
  params?: Record<string, string | number | boolean | null | undefined>;
  filename: string;
  onPrint?: () => void;
  disabled?: boolean;
  compact?: boolean;
  askMonthlyStudentScope?: boolean;
}) {
  const { has } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [pendingFormat, setPendingFormat] = useState<ExportFormat | null>(null);
  const [studentScope, setStudentScope] = useState<'all' | 'paid'>('all');

  if (!has('reports.export')) return null;

  const run = async (format: ExportFormat, scope: 'all' | 'paid' = 'all') => {
    setBusy(format);
    try {
      const exportParams = askMonthlyStudentScope ? { ...params, format, studentScope: scope } : { ...params, format };
      const suffix = askMonthlyStudentScope && scope === 'paid' ? '-paid-students' : '';
      await downloadFile(`${path}${qs(exportParams)}`, `${filename}${suffix}.${format === 'excel' ? 'xlsx' : format}`);
      toast.success('Download complete', `${filename}.${format === 'excel' ? 'xlsx' : format} downloaded.`);
    } catch (err) {
      toast.error('Download failed', errorDetails(err));
    } finally {
      setBusy(null);
    }
  };

  const chooseFormat = (format: ExportFormat) => {
    if (askMonthlyStudentScope) {
      setStudentScope('all');
      setPendingFormat(format);
    } else {
      void run(format);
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
        onClick={() => chooseFormat('pdf')}
      >
        PDF
      </Button>
      <Button
        variant="secondary"
        size={size}
        disabled={disabled || Boolean(busy)}
        loading={busy === 'excel'}
        icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
        onClick={() => chooseFormat('excel')}
      >
        Excel
      </Button>
      <Button
        variant="secondary"
        size={size}
        disabled={disabled || Boolean(busy)}
        loading={busy === 'csv'}
        icon={<Sheet className="h-3.5 w-3.5" />}
        onClick={() => chooseFormat('csv')}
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
      <Modal
        open={Boolean(pendingFormat)}
        onClose={() => setPendingFormat(null)}
        title="Choose students for download"
        description="Select which students to include in this monthly report."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPendingFormat(null)} disabled={Boolean(busy)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={Boolean(busy)}
              disabled={!pendingFormat}
              onClick={() => {
                if (pendingFormat) void run(pendingFormat, studentScope).then(() => setPendingFormat(null));
              }}
            >
              Download {pendingFormat === 'excel' ? 'Excel' : pendingFormat?.toUpperCase()}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-3.5 hover:bg-slate-50">
            <input type="radio" name="monthly-student-scope" value="all" checked={studentScope === 'all'} onChange={() => setStudentScope('all')} />
            <span><strong className="block text-sm text-slate-800">All students</strong><span className="text-xs text-slate-500">Fully paid, partially paid, and unpaid.</span></span>
          </label>
          <label className="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-3.5 hover:bg-slate-50">
            <input type="radio" name="monthly-student-scope" value="paid" checked={studentScope === 'paid'} onChange={() => setStudentScope('paid')} />
            <span><strong className="block text-sm text-slate-800">Fully paid students only</strong><span className="text-xs text-slate-500">Students whose selected month is fully paid. Partial payments are excluded.</span></span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
