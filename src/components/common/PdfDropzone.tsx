'use client';

import React, { useState } from 'react';
import { UploadCloud, FileText, AlertCircle, Plus, Sparkles, Loader2 } from 'lucide-react';

interface PdfDropzoneProps {
  onFilesSelected: (files: File[]) => void | Promise<void>;
  accept?: string;
  multiple?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
  supportedFormats?: string;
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
  const [hasPreparationError, setHasPreparationError] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const preparationInFlightRef = React.useRef(false);

  const selectFiles = async (files: File[]) => {
    if (files.length === 0 || preparationInFlightRef.current) return;
    preparationInFlightRef.current = true;
    setHasPreparationError(false);
    setIsPreparing(true);
    try {
      await onFilesSelected(files);
    } catch {
      setHasPreparationError(true);
    } finally {
      preparationInFlightRef.current = false;
      setIsPreparing(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const filesArray = Array.from(e.dataTransfer.files);
      void selectFiles(filesArray);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files);
      void selectFiles(filesArray);
    }
    // Reset so same file can be chosen again if needed
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div
      tabIndex={0}
      role="button"
      aria-label={`${isPreparing ? 'Preparing your files...' : hasPreparationError ? 'File preparation failed.' : title}. ${isPreparing ? 'Preparing files in your browser...' : hasPreparationError ? 'Please select the files again.' : subtitle}`}
      aria-busy={isPreparing}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInputRef.current?.click();
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
      className={`group relative rounded-md border-2 border-dashed p-8 md:p-12 text-center cursor-pointer transition-all duration-200 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden ${isPreparing ? 'dnx-upload-card-enter border-accent bg-accent/5' : ''} ${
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
        onChange={handleInputChange}
        className="hidden"
      />

      <div className="flex flex-col items-center justify-center space-y-4 max-w-md mx-auto">
        {/* Upload Icon Badge */}
        <div className={`dnx-upload-icon w-16 h-16 rounded-md bg-paper border border-border text-brand flex items-center justify-center group-hover:scale-105 transition-transform duration-150 ${isPreparing ? 'dnx-upload-icon--active' : ''}`}>
          {isPreparing ? <Loader2 size={30} className="animate-spin" aria-hidden="true" /> : <UploadCloud size={32} />}
        </div>

        {/* Text */}
        <div>
          <h3 className="text-lg md:text-xl font-bold text-ink group-hover:text-brand transition-colors">
            {isPreparing ? 'Preparing your files...' : title}
          </h3>
          <p className="text-xs md:text-sm text-muted mt-1">
            {isPreparing ? 'Preparing files in your browser...' : hasPreparationError ? 'Please select the files again.' : subtitle}
          </p>
        </div>

        {/* Action Button Indicator */}
        <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-brand group-hover:bg-brand/90 text-brand-fg text-xs md:text-sm font-semibold shadow-subtle transition-colors">
          {isPreparing ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
          <span>{isPreparing ? 'Preparing...' : hasPreparationError ? 'Try again' : `Choose ${multiple ? 'Files' : 'File'}`}</span>
        </div>

        <span className="sr-only" role="status" aria-live="polite">
          {hasPreparationError ? 'File preparation failed. Please select the files again.' : isPreparing ? 'Preparing files in your browser.' : ''}
        </span>

        {/* Formats & Privacy Guarantee */}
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
