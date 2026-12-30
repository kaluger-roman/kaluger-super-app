export const NewsText = ({ text }: { text: string }) => (
  <>
    {text
      .split(/\*\*(.+?)\*\*/g)
      .map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : part))}
  </>
);
