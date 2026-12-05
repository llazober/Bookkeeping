import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  X,
  CheckCircle2,
  AlertCircle,
  Pencil,
  Check,
} from 'lucide-react';
import { api } from '../api/client';
import type { Client } from '../types';

interface UploadDocumentsPageProps {
  client: Client;
  isAdmin: boolean;
  onClientUpdated: () => void;
}

interface UploadResultItem {
  name: string;
  ok: boolean;
  error?: string;
}

export function UploadDocumentsPage({
  client,
  isAdmin,
  onClientUpdated,
}: UploadDocumentsPageProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<UploadResultItem[] | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Admin inline cust_id + CRM email edit
  const [editingCustId, setEditingCustId] = useState(false);
  const [custIdInput, setCustIdInput] = useState(client.cust_id || '');
  const [crmEmailInput, setCrmEmailInput] = useState(client.email || '');
  const [savingCustId, setSavingCustId] = useState(false);

  function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setFiles((prev) => [...prev, ...Array.from(list)]);
    setResults(null);
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSaveCustId() {
    setSavingCustId(true);
    try {
      await api.updateClient(client.client_id, {
        cust_id: custIdInput.trim() || null,
        email: crmEmailInput.trim(),
      });
      setEditingCustId(false);
      onClientUpdated();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to update client CRM settings');
    } finally {
      setSavingCustId(false);
    }
  }

  async function handleUpload() {
    if (files.length === 0) return;
    setUploading(true);
    setResults(null);

    const out: UploadResultItem[] = [];
    for (const file of files) {
      try {
        await api.uploadDocument(client.client_id, file);
        out.push({ name: file.name, ok: true });
      } catch (err) {
        out.push({
          name: file.name,
          ok: false,
          error: err instanceof Error ? err.message : 'Upload failed',
        });
      }
    }

    setResults(out);
    setUploading(false);
    if (out.every((r) => r.ok)) {
      setFiles([]);
    }
  }

  const hasCustId = Boolean(client.cust_id);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Header Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600">
            <UploadCloud className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Upload Documents — {client.company_name}
            </h2>
            <p className="text-xs text-slate-500">
              Upload bank statements, receipts, invoices, checks, W-2s, 1099s, or PDFs directly to your VRT Inbox.
            </p>
          </div>
        </div>

        {/* Customer ID & CRM Email Badge / Admin Inline Edit */}
        <div className="flex items-center gap-2">
          {editingCustId ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={custIdInput}
                onChange={(e) => setCustIdInput(e.target.value)}
                placeholder="CUST-4059"
                className="w-28 rounded border border-blue-400 px-2 py-1 font-mono-num text-xs focus:outline-none"
                title="CRM Customer ID"
              />
              <input
                type="email"
                value={crmEmailInput}
                onChange={(e) => setCrmEmailInput(e.target.value)}
                placeholder="CRM registered email"
                className="w-52 rounded border border-blue-400 px-2 py-1 text-xs focus:outline-none"
                title="Client CRM Registered Email"
              />
              <button
                onClick={handleSaveCustId}
                disabled={savingCustId}
                className="rounded bg-blue-600 p-1 text-white hover:bg-blue-700"
                title="Save CRM settings"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setEditingCustId(false)}
                className="rounded border border-slate-300 bg-white p-1 text-slate-500 hover:bg-slate-50"
                title="Cancel"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <span
                className={`rounded-full px-2.5 py-1 font-mono-num text-xs font-medium ${
                  hasCustId
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                    : 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20'
                }`}
              >
                {client.cust_id || 'No Customer ID'}
              </span>
              {client.email && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">
                  {client.email}
                </span>
              )}
              {isAdmin && (
                <button
                  onClick={() => {
                    setCustIdInput(client.cust_id || '');
                    setCrmEmailInput(client.email || '');
                    setEditingCustId(true);
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Edit Customer ID & CRM Registered Email"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {!hasCustId && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-4 py-3 text-xs text-amber-800 ring-1 ring-amber-600/20">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            This client does not have a CRM Customer ID configured yet.
            {isAdmin
              ? ' Click the pencil icon above to set it (e.g. CUST-4059).'
              : ' Please contact your bookkeeper to enable document uploads.'}
          </span>
        </div>
      )}

      {/* Dropzone Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div
          onClick={() => hasCustId && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (hasCustId) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (hasCustId) addFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border-2 border-dashed p-10 text-center transition ${
            !hasCustId
              ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
              : dragging
              ? 'cursor-pointer border-blue-500 bg-blue-50/70'
              : 'cursor-pointer border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-slate-50'
          }`}
        >
          <UploadCloud className="mx-auto mb-3 h-10 w-10 text-blue-500" />
          <div className="text-sm font-medium text-slate-800">
            Drag &amp; drop files here, or <span className="text-blue-600">browse</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            PDF, JPG, PNG, CSV, Excel, or Word documents (up to 25 MB per file)
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Selected Files List */}
        {files.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700">
              <span>Selected Files ({files.length})</span>
              <button
                type="button"
                onClick={() => setFiles([])}
                className="text-slate-400 hover:text-slate-600"
              >
                Clear all
              </button>
            </div>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50">
              {files.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="flex items-center justify-between px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate font-medium text-slate-800">{f.name}</span>
                    <span className="shrink-0 font-mono-num text-[11px] text-slate-400">
                      ({(f.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleUpload}
                disabled={uploading || !hasCustId}
                className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
              >
                <UploadCloud className="h-4 w-4" />
                {uploading
                  ? `Uploading ${files.length} file(s)...`
                  : `Upload ${files.length} File${files.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}

        {/* Upload Results */}
        {results && (
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            {results.map((r, i) => (
              <div key={`${r.name}-${i}`} className="flex items-start gap-2">
                {r.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                )}
                <div>
                  <span className={`font-medium ${r.ok ? 'text-emerald-800' : 'text-rose-700'}`}>
                    {r.name}
                  </span>
                  {r.ok ? (
                    <span className="ml-1.5 text-slate-500">— Uploaded to Inbox ({client.cust_id})</span>
                  ) : (
                    <div className="text-[11px] text-rose-600">{r.error}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

