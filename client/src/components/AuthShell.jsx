import Card from './ui/Card.jsx';

// Page frame for signed-out pages: product name above one centred card.
export default function AuthShell({ title, children, wide = false }) {
  return (
    <main className="auth-page">
      <p className="brand">Healthcare Administration Platform</p>
      <Card title={title} className={wide ? 'card-wide' : ''}>{children}</Card>
    </main>
  );
}
