import Alert from './ui/Alert.jsx';

// Shows an API error (with field details, if any) or a success text, using the shared Alert.
export function ErrorMessage({ error }) {
  if (!error) return null;
  const details = error.details ?? [];
  return (
    <Alert variant="error">
      <p>{error.message}</p>
      {details.length > 0 && (
        <ul>
          {details.map((d, i) => (
            <li key={i}>{d.field}: {d.message}</li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

export function SuccessMessage({ children }) {
  return children ? <Alert variant="success">{children}</Alert> : null;
}
