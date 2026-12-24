export default function Layout({ title, children }) {
  return (
    <main className="card">
      <h1>{title}</h1>
      {children}
    </main>
  );
}
