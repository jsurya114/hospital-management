// Wrapper for a data table. On narrow screens each row becomes a small card: give every <td> a data-label.
export default function Table({ caption, children }) {
  return (
    <div className="table-wrap">
      <table className="table">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}
