import React, { useRef, useState } from 'react';
import { Upload, X, FileSpreadsheet, CheckCircle2, Sparkles, ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import type { CsvPreviewResponse } from '../types';

interface ImportCsvModalProps {
  clientId: string;
  clientName: string;
  onClose: () => void;
  onImported: () => void;
}

export function ImportCsvModal({ clientId, clientName, onClose, onImported }: ImportCsvModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);
  const [rejectedAutoFixes, setRejectedAutoFixes] = useState<Set<number>>(new Set());
  const [acceptedSuggestions, setAcceptedSuggestions] = useState<
    Record<number, { description: string; account?: string | null }>
  >({});

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ imported: number; autoFixed: number; fileName: string } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await api.previewCsv(clientId, file);
      setPreview(data);
      setRejectedAutoFixes(new Set());
      const initialAccepted: Record<number, { description: string; account?: string | null }> = {};
      for (const s of data.suggestions) {
        initialAccepted[s.rowIndex] = {
          description: s.suggested_description,
          account: s.suggested_account,
        };
      }
      setAcceptedSuggestions(initialAccepted);
    } catch (err) {
      console.error('CSV preview failed:', err);
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmImport() {
    if (!file) return;
    setSubmitting(true);
    setError(null);
    try {
      const acceptedMap: Record<string, { description: string; account?: string | null }> = {};
      for (const [k, v] of Object.entries(acceptedSuggestions)) {
        acceptedMap[k] = v;
      }
      const res = await api.importCsv(clientId, file, {
        acceptedSuggestions: acceptedMap,
        rejectedAutoFixes: Array.from(rejectedAutoFixes),
      });
      setResult({
        imported: res.imported,
        autoFixed: res.auto_fixed,
        fileName: res.batch.file_name,
      });
      setTimeout(() => {
        onImported();
      }, 1000);
    } catch (err) {
      console.error('Import CSV failed:', err);
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setSubmitting(false);
    }
  }

  function toggleAutoFix(rowIndex: number) {
    setRejectedAutoFixes((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  }

  function toggleSuggestion(rowIndex: number, suggestedDesc: string, suggestedAcct?: string | null) {
    setAcceptedSuggestions((prev) => {
      const next = { ...prev };
      if (next[rowIndex]) delete next[rowIndex];
      else next[rowIndex] = { description: suggestedDesc, account: suggestedAcct };
      return next;
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Import GJ CSV — {clientName}</h2>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div className="max-h-32 overflow-y-auto rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-600/20">
              {error}
            </div>
          )}

          {result ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-500" />
              <div className="text-sm font-semibold text-slate-900">
                Imported {result.imported} transactions
              </div>
              {result.autoFixed > 0 && (
                <div className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                  <Sparkles className="h-3 w-3" />
                  {result.autoFixed} row(s) auto-fixed by OCR rules
                </div>
              )}
              <div className="text-xs text-slate-500">{result.fileName}</div>
            </div>
          ) : !preview ? (
            <form onSubmit={handlePreview} className="space-y-4">
              <div
                onClick={() => inputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) {
                    setFile(dropped);
                    setError(null);
                  }
                }}
                className={`cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition ${
                  dragging
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-slate-50'
                }`}
              >
                <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                <div className="text-xs font-medium text-blue-600">
                  {file ? (
                    <span className="text-slate-800">
                      {file.name}{' '}
                      <span className="text-slate-400">({(file.size / 1024).toFixed(1)} KB)</span>
                    </span>
                  ) : (
                    'Click to choose or drag & drop a GJ CSV file'
                  )}
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".csv,text/csv,application/vnd.ms-excel"
                  className="hidden"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] || null);
                    setError(null);
                  }}
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Columns: Type, Date, Entity Code, Account, Debit, Credit, Description, Reference
                </p>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!file || submitting}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {submitting ? 'Scanning OCR...' : 'Preview & Check OCR'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Preview Summary Banner */}
              <div className="grid grid-cols-3 gap-3 text-center text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-lg font-semibold text-slate-900 font-mono-num">
                    {preview.total_rows}
                  </div>
                  <div className="text-[11px] text-slate-500">Total Rows</div>
                </div>
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5">
                  <div className="text-lg font-semibold text-indigo-700 font-mono-num">
                    {preview.auto_fixes.length - rejectedAutoFixes.size}
                  </div>
                  <div className="text-[11px] text-indigo-600">OCR Auto-Fixes</div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                  <div className="text-lg font-semibold text-amber-700 font-mono-num">
                    {Object.keys(acceptedSuggestions).length} / {preview.suggestions.length}
                  </div>
                  <div className="text-[11px] text-amber-700">Fuzzy Suggestions</div>
                </div>
              </div>

              {/* Auto-fixes list */}
              {preview.auto_fixes.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-800">
                    Auto-Fixes (Exact &amp; High-Confidence Fuzzy)
                  </div>
                  <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
                    {preview.auto_fixes.map((item) => {
                      const kept = !rejectedAutoFixes.has(item.rowIndex);
                      return (
                        <label
                          key={item.rowIndex}
                          className="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={kept}
                            onChange={() => toggleAutoFix(item.rowIndex)}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          <span className="truncate text-rose-700 line-through">
                            {item.raw_description}
                          </span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate font-medium text-emerald-700">
                            {item.corrected_description}
                          </span>
                          {item.corrected_account && (
                            <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 font-mono-num text-[10px] font-medium text-blue-700 ring-1 ring-blue-600/20">
                              Acct {item.account} → {item.corrected_account}
                            </span>
                          )}
                          <span className="ml-auto shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                            {item.match_type === 'exact' ? 'Exact' : `${item.similarity}%`}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Fuzzy Suggestions list */}
              {preview.suggestions.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-800">
                    Fuzzy Suggestions (checked items will be fixed &amp; learned)
                  </div>
                  <div className="max-h-44 overflow-y-auto rounded-lg border border-amber-200 divide-y divide-amber-100 text-xs">
                    {preview.suggestions.map((s) => {
                      const accepted = Boolean(acceptedSuggestions[s.rowIndex]);
                      return (
                        <label
                          key={s.rowIndex}
                          className="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-amber-50/40"
                        >
                          <input
                            type="checkbox"
                            checked={accepted}
                            onChange={() =>
                              toggleSuggestion(s.rowIndex, s.suggested_description, s.suggested_account)
                            }
                            className="rounded border-slate-300 text-amber-600"
                          />
                          <span className="truncate text-slate-600">{s.raw_description}</span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate font-medium text-amber-800">
                            {s.suggested_description}
                          </span>
                          {s.suggested_account && (
                            <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 font-mono-num text-[10px] font-medium text-blue-700 ring-1 ring-blue-600/20">
                              Acct {s.account} → {s.suggested_account}
                            </span>
                          )}
                          <span className="ml-auto shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            {s.similarity}%
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {preview.auto_fixes.length === 0 && preview.suggestions.length === 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-center text-xs text-slate-600">
                  All {preview.total_rows} rows validated and ready to import. (Edit any OCR typo after import to start teaching rules!)
                </div>
              )}

              <div className="flex justify-between border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {submitting ? 'Importing...' : `Confirm & Import ${preview.total_rows} Rows`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
