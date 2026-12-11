import Link from 'next/link';

const points = [
  {
    title: 'A passage, or no answer',
    body: 'Every claim cites the page it came from. If the files do not support an answer, Folio says so instead of guessing.',
  },
  {
    title: 'The current file only',
    body: 'Uploading a new version takes the old one out of search, and removes answers that were drawn from it.',
  },
  {
    title: 'Delete means gone',
    body: 'Deleting a document removes the file, its searchable text, and the answers that quoted it. Nothing is shared with other accounts.',
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col px-6 py-10">
      <header className="flex items-center justify-between">
        <p className="font-serif text-2xl tracking-tight">Folio</p>
        <Link href="/login" className="text-sm font-medium text-teal">
          Sign in
        </Link>
      </header>
      <section className="mt-20 max-w-2xl">
        <p className="text-sm font-medium uppercase tracking-[0.16em] text-teal">Private document chat</p>
        <h1 className="mt-4 font-serif text-5xl leading-[1.05] tracking-tight text-ink sm:text-6xl">
          Ask your documents. See the passage.
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
          Upload a contract, policy, or report. Folio answers from those pages, shows where each claim came from, and
          stays inside your account.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className="rounded-full bg-teal px-5 py-3 text-sm font-medium text-card">
            Create an account
          </Link>
          <Link href="/login" className="rounded-full border border-line bg-card px-5 py-3 text-sm font-medium">
            I already have one
          </Link>
        </div>
      </section>
      <section className="mt-20 grid gap-4 sm:grid-cols-3">
        {points.map((point) => (
          <article key={point.title} className="rounded-2xl border border-line bg-card p-5">
            <h2 className="font-serif text-2xl leading-tight">{point.title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">{point.body}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
