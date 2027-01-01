import { useId } from 'react';

// A visible label, the input, an optional hint and an optional error. `action` is a node shown beside the input.
export default function Input({ label, hint, error, action, className = '', id, ...props }) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = [hint && `${inputId}-hint`, error && `${inputId}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <div className="input-row">
        <input
          id={inputId}
          className={`input ${className}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...props}
        />
        {action}
      </div>
      {hint && <p id={`${inputId}-hint`} className="hint">{hint}</p>}
      {error && <p id={`${inputId}-error`} className="field-error">{error}</p>}
    </div>
  );
}
