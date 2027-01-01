// title is the page heading (h1) by default. headingLevel={2} makes it a section heading inside a page.
export default function Card({ title, headingLevel = 1, children, className = '', as: Tag = 'section' }) {
  const Heading = `h${headingLevel}`;
  return (
    <Tag className={`card ${className}`}>
      {title && <Heading className={headingLevel === 1 ? 'card-title' : 'card-subtitle'}>{title}</Heading>}
      {children}
    </Tag>
  );
}
