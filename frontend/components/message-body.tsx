export function MessageBody({ content, onCite }: { content: string; onCite?: (index: number) => void }) {
  const parts = content.split(/(\[\d+\])/g);
  return (
    <p className="whitespace-pre-wrap leading-relaxed">
      {parts.map((part, index) => {
        const match = /^\[(\d+)\]$/.exec(part);
        if (!match || !onCite) return <span key={index}>{part}</span>;
        return (
          <button
            key={index}
            type="button"
            onClick={() => onCite(Number(match[1]))}
            className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clay/10 px-1.5 align-super text-xs font-semibold text-clay"
          >
            {match[1]}
          </button>
        );
      })}
    </p>
  );
}
