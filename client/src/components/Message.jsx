// Small helpers for showing errors and success text.
export function ErrorMessage({ error }) {
  if (!error) return null;
  const details = error.details ?? [];
  return (
    <div className="error" role="alert">
      <p>{error.message}</p>
      {details.length > 0 && (
        <ul>
          {details.map((d, i) => (
            <li key={i}>
              {d.field}: {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SuccessMessage({ children }) {
  return children ? <p className="success" role="status">{children}</p> : null;
}
