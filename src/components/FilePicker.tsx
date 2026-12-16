import { formatFileSize } from "../utils";

interface Props {
  fileName: string;
  fileSize: number;
  error?: string;
  uploading?: boolean;
  /** Adds a second "Take photo" button that opens the device camera directly
   * (via capture="environment") instead of the gallery/file picker -- on
   * desktop, where `capture` is ignored, it just behaves like a second,
   * images-only file picker. */
  allowCamera?: boolean;
  onChange: (file: File | null) => void;
  onClear: () => void;
}

export function FilePicker({ fileName, fileSize, error, uploading, allowCamera, onChange, onClear }: Props) {
  const inputId = `file-${Math.random().toString(36).slice(2, 8)}`;
  const cameraInputId = `camera-${Math.random().toString(36).slice(2, 8)}`;

  return (
    <div className="file-picker">
      {fileName ? (
        <div className="file-picker-selected">
          <span className="file-picker-name">{fileName}</span>
          <span className="file-picker-size">{formatFileSize(fileSize)}</span>
          <button type="button" className="icon-btn-sm" aria-label="Remove file" onClick={onClear}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6 6 18" />
              <path d="M6 6l12 12" />
            </svg>
          </button>
        </div>
      ) : uploading ? (
        <span className="file-picker-btn file-picker-btn--uploading">Uploading…</span>
      ) : (
        <div className="file-picker-actions">
          <label htmlFor={inputId} className="file-picker-btn">
            Choose file
            <input
              id={inputId}
              type="file"
              className="file-picker-input"
              onChange={(e) => onChange(e.target.files?.[0] ?? null)}
            />
          </label>
          {allowCamera && (
            <label htmlFor={cameraInputId} className="file-picker-btn">
              Take photo
              <input
                id={cameraInputId}
                type="file"
                accept="image/*"
                capture="environment"
                className="file-picker-input"
                onChange={(e) => onChange(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </div>
      )}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}
