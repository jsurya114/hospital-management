// variant: error | success | warning | info. Errors are announced at once; the others politely.
export default function Alert({ variant = 'info', title, children }) {
  return (
    <div className={`alert alert-${variant}`} role={variant === 'error' ? 'alert' : 'status'}>
      {title && <p className="alert-title">{title}</p>}
      {children}
    </div>
  );
}
