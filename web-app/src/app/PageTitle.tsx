export function PageTitle({ title, intro }: { title: string; intro: string }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      <p className="muted">{intro}</p>
    </div>
  )
}
