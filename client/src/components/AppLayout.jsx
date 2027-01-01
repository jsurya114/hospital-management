import { Link } from 'react-router-dom';
import AppHeader from './AppHeader.jsx';

// Frame for signed-in pages: header, optional "Back to home" link, page title, content.
export default function AppLayout({ title, description, back = false, children }) {
  return (
    <>
      <AppHeader />
      <main className="page">
        {back && <Link to="/home" className="back-link">Back to home</Link>}
        <div className="page-head">
          <h1 className="page-title">{title}</h1>
          {description && <p className="lead">{description}</p>}
        </div>
        {children}
      </main>
    </>
  );
}
