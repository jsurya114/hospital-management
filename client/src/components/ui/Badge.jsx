// tone: neutral | success | warning | danger. Use success/warning/danger only for real status.
export default function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
