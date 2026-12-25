import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { downloadFile, errorDetails, qs } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { addMonths, monthLabel } from '../lib/format';
import { Button, Field, Input, Modal } from './ui';

type ExportFormat = 'pdf' | 'excel';
type StudentScope = 'all' | 'paid';

function monthIndex(period: string): number {
  return Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7));
}

export default function ExportButtons({
  path, params, filename, onPrint, disabled = false, compact = false,
  askMonthlyStudentScope = false, monthlyMonth,
}: {
  path: string;
  params?: Record<string, string | number | boolean | null | undefined>;
  filename: string;
  onPrint?: () => void;
  disabled?: boolean;
  compact?: boolean;
  askMonthlyStudentScope?: boolean;
  monthlyMonth?: string;
}) {
  const { has } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [range, setRange] = useState(false);
  const [scope, setScope] = useState<StudentScope>('all');
  const [fromMonth, setFromMonth] = useState('');
  const [toMonth, setToMonth] = useState('');

  if (!has('reports.export')) return null;

  const rangeError = !range ? null
    : !fromMonth || !toMonth ? 'Choose a start and end month.'
    : monthIndex(toMonth) <= monthIndex(fromMonth) ? 'End month must follow the start month.'
    : monthIndex(toMonth) - monthIndex(fromMonth) + 1 > 120 ? 'Choose up to 120 months.' : null;

  const show = () => {
    setFormat('pdf');
    setRange(false);
    setScope('all');
    setFromMonth(monthlyMonth || '');
    setToMonth(monthlyMonth ? addMonths(monthlyMonth, 1) : '');
    setOpen(true);
  };

  const download = async () => {
    if (busy || rangeError) return;
    setBusy(true);
    try {
      const exportParams: Record<string, string | number | boolean | null | undefined> = { ...params, format };
      let name = filename;
      if (askMonthlyStudentScope && monthlyMonth) {
        exportParams.studentScope = scope;
        if (range) {
          delete exportParams.month;
          exportParams.fromMonth = fromMonth;
          exportParams.toMonth = toMonth;
          name += '-' + fromMonth + '-to-' + toMonth;
        } else {
          exportParams.month = monthlyMonth;
          name += '-' + monthlyMonth;
        }
        if (scope === 'paid') name += '-paid-students';
      }
      const file = name + (format === 'excel' ? '.xlsx' : '.pdf');
      await downloadFile(path + qs(exportParams), file);
      setOpen(false);
      toast.success('Download complete', file + ' downloaded.');
    } catch (err) {
      toast.error('Download failed', errorDetails(err));
    } finally {
      setBusy(false);
    }
  };

  const size = compact ? 'sm' : 'md';
  const choiceClass = (selected: boolean) =>
    'flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border p-3 transition ' +
    (selected ? 'border-primary bg-primary-soft' : 'border-line bg-white hover:border-primary/40');

  return (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
      <Button variant="primary" size={size} disabled={disabled || busy}
        icon={<Download className="h-4 w-4" />} onClick={show}>
        Download
      </Button>
      <Button variant="secondary" size={size} disabled={disabled}
        icon={<Printer className="h-4 w-4" />}
        onClick={() => onPrint ? onPrint() : window.print()}>
        Print
      </Button>
      <Modal open={open} onClose={() => { if (!busy) setOpen(false); }}
        title="Download report" description="Choose a file format and what to include." size="sm"
        footer={<>
          <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={Boolean(rangeError)} onClick={download}
            icon={<Download className="h-4 w-4" />}>Download {format === 'pdf' ? 'PDF' : 'Excel'}</Button>
        </>}>
        <div className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold text-ink">File format</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['pdf', 'excel'] as const).map((item) => (
                <label key={item} className={choiceClass(format === item)}>
                  <input type="radio" name="export-format" checked={format === item}
                    onChange={() => setFormat(item)} className="mt-1 h-5 w-5 accent-primary" />
                  <span className="min-w-0">
                    {item === 'pdf' ? <FileText className="mb-1 h-5 w-5 text-primary" />
                      : <FileSpreadsheet className="mb-1 h-5 w-5 text-emerald-700" />}
                    <strong className="block text-base font-semibold text-ink">{item === 'pdf' ? 'PDF' : 'Excel'}</strong>
                    <span className="text-sm text-muted">{item === 'pdf' ? 'Print or share' : 'Edit in a sheet'}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {askMonthlyStudentScope && monthlyMonth ? <>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold text-ink">Period</legend>
              <label className={choiceClass(!range)}>
                <input type="radio" name="export-period" checked={!range} onChange={() => setRange(false)}
                  className="mt-1 h-5 w-5 accent-primary" />
                <span className="text-sm">Selected month · {monthLabel(monthlyMonth)}</span>
              </label>
              <label className={choiceClass(range)}>
                <input type="radio" name="export-period" checked={range} onChange={() => setRange(true)}
                  className="mt-1 h-5 w-5 accent-primary" />
                <span className="text-sm">Multiple months</span>
              </label>
              {range && <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <Field label="From month" htmlFor="export-from-month" className="!mb-0">
                  <Input id="export-from-month" type="month" value={fromMonth} min="2000-01" max="2100-12"
                    onChange={(event) => setFromMonth(event.target.value)} />
                </Field>
                <Field label="To month" htmlFor="export-to-month" className="!mb-0">
                  <Input id="export-to-month" type="month" value={toMonth} min="2000-01" max="2100-12"
                    onChange={(event) => setToMonth(event.target.value)} />
                </Field>
                {rangeError && <p className="text-sm text-rose-600 sm:col-span-2" role="alert">{rangeError}</p>}
              </div>}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold text-ink">Students to include</legend>
              {(['all', 'paid'] as const).map((item) => (
                <label key={item} className={choiceClass(scope === item)}>
                  <input type="radio" name="export-scope" checked={scope === item}
                    onChange={() => setScope(item)} className="mt-1 h-5 w-5 accent-primary" />
                  <span className="text-sm">{item === 'all' ? 'All students' : 'Fully paid only'}</span>
                </label>
              ))}
            </fieldset>
          </> : <p className="text-sm text-muted">The download uses your current filters.</p>}
        </div>
      </Modal>
    </div>
  );
}
