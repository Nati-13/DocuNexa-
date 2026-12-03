'use client';

import React, { useRef, useState } from 'react';
import { UploadCloud, Plus, Loader2 } from 'lucide-react';

interface PdfDropzoneProps {
  onFilesSelected: (files: File[]) => void | Promise<void>;
  accept?: string;
  multiple?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
  supportedFormats?: string;
}

function acceptsFile(file: File, accept: string): boolean {
  const rules = accept.split(',').map((rule) => rule.trim().toLowerCase()).filter(Boolean);
  if (rules.length === 0 || rules.includes('*/*')) return true;

  const filename = file.name.toLowerCase();
  const mimeType = file.type.toLowerCase();

  return rules.some((rule) => {
    if (rule.startsWith('.')) return filename.endsWith(rule);
    if (rule.endsWith('/*')) return mimeType.startsWith(rule.slice(0, -1));
    return mimeType === rule;
  });
}

export const PdfDropzone: React.FC<PdfDropzoneProps> = ({
  onFilesSelected,
  accept = '.pdf,application/pdf',
  multiple = false,
  title = 'Drop your PDF here',
  subtitle = 'or click to browse your files from your computer',
  className = '',
  supportedFormats = 'PDF documents up to 250 MB',
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const preparationInFlightRef = React.useRef(false);

  const selectFiles = async (files: File[]) => {
    if (files.length === 0 || preparationInFlightRef.current) return;

    const selectedFiles = multiple ? files : files.slice(0, 1);
    const unsupportedFile = selectedFiles.find((file) => !acceptsFile(file, accept));
    if (unsupportedFile) {
      setErrorMessage(`“${unsupportedFile.name}” is not a supported file type. ${supportedFormats}.`);
      return;
    }

    preparationInFlightRef.current = true;
    setErrorMessage(null);
    setIsPreparing(true);

    try {
      await onFilesSelected(selectedFiles);
    } catch {
      setErrorMessage('File preparation failed. Please choose the file again or try another file.');
    } finally {
      preparationInFlightRef.current = false;
      setIsPreparing(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isPreparing) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!isPreparing && e.dataTransfer.files.length > 0) {
      void selectFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void selectFiles(Array.from(e.target.files));
    }
    // Reset the native input so the same file can be retried after a validation or processing error.
    e.currentTarget.value = '';
  };

  return (
    <div
      tabIndex={isPreparing ? -1 : 0}
      role="button"
      aria-label={`${isPreparing ? 'Preparing selected files' : errorMessage ? 'File selection needs attention' : title}. ${isPreparing ? 'Preparing files in your browser.' : errorMessage || subtitle}`}
      aria-busy={isPreparing}
      aria-disabled={isPreparing}
      onKeyDown={(e) => {
        if (isPreparing) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInputRef.current?.click();
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => {
        if (!isPreparing) fileInputRef.current?.click();
      }}
      className={`group relative rounded-md border-2 border-dashed p-8 md:p-12 text-center transition-all duration-200 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden ${isPreparing ? 'cursor-progress opacity-90' : 'cursor-pointer'} ${
        isDragOver
          ? 'border-brand bg-brand/10 scale-[1.01]'
          : 'border-border bg-surface hover:border-brand hover:bg-paper'
      } shadow-subtle ${className}`}
    >
      <input
        ref={fileInputRef}
        id="docunexa-file-input"
        data-testid="file-input"
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={isPreparing}
        onChange={handleInputChange}
        className="hidden"
      />

      <div className="flex flex-col items-center justify-center space-y-4 max-w-md mx-auto">
        <div className={`dnx-upload-icon w-16 h-16 rounded-md bg-paper border border-border text-brand flex items-center justify-center group-hover:scale-105 transition-transform duration-150 ${isPreparing ? 'dnx-upload-icon--active' : ''}`}>
          {isPreparing ? <Loader2 size={30} className="animate-spin" aria-hidden="true" /> : <UploadCloud size={32} aria-hidden="true" />}
        </div>

        <div>
          <h3 className="text-lg md:text-xl font-bold text-ink group-hover:text-brand transition-colors">
            {isPreparing ? 'Preparing your files...' : title}
          </h3>
          <p className="text-xs md:text-sm text-muted mt-1">
            {isPreparing ? 'Preparing files in your browser...' : errorMessage ? 'Please correct the issue and try again.' : subtitle}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-brand group-hover:bg-brand/90 text-brand-fg text-xs md:text-sm font-semibold shadow-subtle transition-colors">
          {isPreparing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
          <span>{isPreparing ? 'Preparing...' : errorMessage ? 'Try again' : `Choose ${multiple ? 'Files' : 'File'}`}</span>
        </div>

        {errorMessage && (
          <p role="alert" className="max-w-md text-xs font-medium text-accent">
            {errorMessage}
          </p>
        )}
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {isPreparing ? 'Preparing selected files in your browser.' : ''}
        </span>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3 text-[11px] text-muted">
          <span>{supportedFormats}</span>
          <span className="hidden sm:inline">•</span>
          <span className="text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Client-Side In-Memory Processing
          </span>
        </div>
      </div>
    </div>
  );
};
