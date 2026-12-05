'use client';

import React, { useState } from 'react';
import { 
  CheckCircle2, 
  FolderDown, 
  RotateCcw, 
  FileText,
  Share2,
  Sparkles
} from 'lucide-react';
import { downloadFile, isFileSystemAccessSupported, createZipBundle } from '@/lib/cutter';
import { CANONICAL_FORMATS, resolveFormat } from '@/lib/downloadContract';
import { AnimatedDownloadButton } from '@/components/ui/AnimatedDownloadButton';

export interface ResultFileItem {
  name: string;
  bytes: Uint8Array | Blob;
  size?: number;
  detail?: string;
}

interface ResultPanelProps {
  title?: string;
  subtitle?: string;
  files: ResultFileItem[];
  originalSize?: number;
  newSize?: number;
  onReset: () => void;
}

export const ResultPanel: React.FC<ResultPanelProps> = ({
  title = 'Task Completed Successfully!',
  subtitle = 'Your processed files are ready to download. Review each output and its details before using it.',
  files,
  originalSize,
  newSize,
  onReset,
}) => {
  const [isZipping, setIsZipping] = useState(false);
  const [folderSaved, setFolderSaved] = useState<string | null>(null);

  const hasMultiple = files.length > 1;

  // Single file direct download
  const handleDownloadSingle = (file: ResultFileItem) => {
    downloadFile(file.bytes, file.name);
  };

  // Download all files individually with brief delay
  const handleDownloadAll = () => {
    files.forEach((file, index) => {
      setTimeout(() => {
        downloadFile(file.bytes, file.name);
      }, index * 250);
    });
  };

  // Bundle into a ZIP archive
  const handleDownloadZip = async () => {
    setIsZipping(true);
    try {
      const items = files.map((f) => ({
        filename: f.name,
        bytes: f.bytes instanceof Blob ? new Uint8Array() : f.bytes,
      }));
      // For any blob, convert
      const prepared = await Promise.all(
        files.map(async (f) => {
          if (f.bytes instanceof Uint8Array) {
            return { filename: f.name, bytes: f.bytes };
          } else {
            const ab = await (f.bytes as Blob).arrayBuffer();
            return { filename: f.name, bytes: new Uint8Array(ab) };
          }
        })
      );
      const zipBlob = await createZipBundle(prepared);
      downloadFile(zipBlob, `DocuNexa - Processed Files.zip`);
    } catch (err) {
      console.error('ZIP generation error:', err);
      alert('Could not generate ZIP archive.');
    } finally {
      setIsZipping(false);
    }
  };

  // Save directly to folder via File System Access API
  const handleSaveToFolder = async () => {
    if (!isFileSystemAccessSupported()) {
      alert('Your browser does not support the File System Access API. Please use normal download or ZIP.');
      return;
    }
    try {
      const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      for (const file of files) {
        const fileHandle = await dirHandle.getFileHandle(file.name, { create: true });
        const writable = await fileHandle.createWritable();
        writable.write(file.bytes);
        await writable.close();
      }
      setFolderSaved(`Saved to ${dirHandle.name}`);
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        alert(`Could not save to folder: ${err.message || err}`);
      }
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto p-6 md:p-8 rounded-md bg-surface border border-border shadow-subtle space-y-6 text-center animate-in zoom-in-95 duration-200">
      {/* Success Badge */}
      <div className="w-16 h-16 mx-auto rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-subtle shadow-emerald-500/20">
        <CheckCircle2 size={36} />
      </div>

      <div>
        <h3 className="text-xl md:text-2xl font-bold text-ink">{title}</h3>
        <p className="text-xs md:text-sm text-ink mt-1">{subtitle}</p>
      </div>

      {/* Compression stats if provided */}
      {originalSize !== undefined && newSize !== undefined && (
        <div className={`inline-flex items-center gap-4 px-4 py-2 rounded-md border text-xs font-semibold ${newSize <= originalSize ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'}`}>
          <span>Original: {(originalSize / (1024 * 1024)).toFixed(2)} MB</span>
          <span>→</span>
          <span>New: {(newSize / (1024 * 1024)).toFixed(2)} MB</span>
          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${newSize <= originalSize ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}`}>
            {newSize <= originalSize
              ? `${Math.round(((originalSize - newSize) / Math.max(1, originalSize)) * 100)}% smaller`
              : `${Math.round(((newSize - originalSize) / Math.max(1, originalSize)) * 100)}% larger`}
          </span>
        </div>
      )}

      {/* Output Files Summary Box */}
      <div className="max-h-56 overflow-y-auto p-3 rounded-md bg-paper border border-border/60 text-left divide-y divide-slate-200 dark:divide-slate-700/50">
        {files.map((file, idx) => (
          <div key={idx} className="py-2.5 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText size={16} className="text-brand shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-ink truncate block">
                  {file.name}
                </span>
                <span className="text-[10px] text-muted font-medium block">
                  {CANONICAL_FORMATS[resolveFormat(file.name)]?.label || 'File'}
                </span>
                {file.detail && <span className="mt-1 block text-[10px] leading-snug text-muted">{file.detail}</span>}
              </div>
            </div>
            <AnimatedDownloadButton
              compact
              label="Download"
              successLabel="Started"
              ariaLabel={`Download ${file.name}`}
              onDownload={() => handleDownloadSingle(file)}
            />
          </div>
        ))}
      </div>

      {/* Main Download Actions */}
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        {hasMultiple ? (
          <>
            <AnimatedDownloadButton
              label={isZipping ? 'Generating ZIP...' : 'Download ZIP'}
              successLabel="Started"
              ariaLabel="Download all files as a ZIP archive"
              onDownload={handleDownloadZip}
              disabled={isZipping}
            />

            <AnimatedDownloadButton
              label="Download All"
              successLabel="Started"
              ariaLabel="Download files individually"
              onDownload={handleDownloadAll}
            />
          </>
        ) : (
          <AnimatedDownloadButton
            label="Download"
            successLabel="Started"
            ariaLabel={`Download ${files[0]?.name || 'processed file'}`}
            onDownload={() => handleDownloadSingle(files[0])}
          />
        )}

        {/* Browser File System Access */}
        {typeof window !== 'undefined' && 'showDirectoryPicker' in window && (
          <button
            onClick={handleSaveToFolder}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-md bg-paper hover:bg-slate-200 dark:hover:bg-slate-700 text-ink text-sm font-bold transition-all"
          >
            <FolderDown size={17} />
            <span>{folderSaved || 'Save Directly to Folder'}</span>
          </button>
        )}
      </div>

      {/* Reset & Start Over */}
      <div className="pt-2 border-t border-border">
        <button
          onClick={onReset}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-brand transition-colors"
        >
          <RotateCcw size={13} />
          <span>Process another document</span>
        </button>
      </div>
    </div>
  );
};
