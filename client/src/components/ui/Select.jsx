import { useId } from 'react';

// hideLabel keeps the label for screen readers only (used inside tables, where the column header shows it).
export default function Select({ label, hint, error, hideLabel = false, className = '', id, children, ...props }) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const describedBy = [hint && `${selectId}-hint`, error && `${selectId}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={selectId} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <select id={selectId} className={`input ${className}`} aria-invalid={error ? true : undefined} aria-describedby={describedBy || undefined} {...props}>
        {children}
      </select>
      {hint && <p id={`${selectId}-hint`} className="hint">{hint}</p>}
      {error && <p id={`${selectId}-error`} className="field-error">{error}</p>}
    </div>
  );
}
