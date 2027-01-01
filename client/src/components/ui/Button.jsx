// variant: primary | secondary | danger | link.  busy disables the button and shows busyText.
export default function Button({ variant = 'primary', busy = false, busyText = 'Working...', full = false, disabled, className = '', children, type = 'button', ...props }) {
  const classes = ['btn', `btn-${variant}`, full && 'btn-full', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {busy ? busyText : children}
    </button>
  );
}
